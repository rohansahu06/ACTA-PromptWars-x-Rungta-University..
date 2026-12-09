import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  ExecutionSession,
  GeneratedPdfArtifact,
  SourceReference,
} from '../../../src/shared/types.js';
import { config } from '../config/env.js';
import { MemoryLruCache } from '../utils/lruCache.js';
import { renderMarkdownPdfBuffer, sanitizePdfFileName } from './pdf-renderer.js';

export { renderMarkdownPdfBuffer };

interface PdfMetadataRecord {
  id: string;
  title: string;
  fileName: string;
  sizeBytes: number;
  createdAt: string;
}

const SAFE_PDF_ID_REGEX = /^[a-zA-Z0-9_-]{4,64}$/;
const MAX_PDF_MEMORY_CACHE = 40;
const MAX_PDF_DISK_RECORDS = 80;

class PdfStorageService {
  private readonly pdfDir: string;
  private readonly indexFile: string;
  private readonly memoryCache = new MemoryLruCache<{ meta: PdfMetadataRecord; buffer: Buffer }>(
    MAX_PDF_MEMORY_CACHE,
  );
  private indexCache: Record<string, PdfMetadataRecord> | null = null;

  constructor(baseDir = config.dataDir) {
    const resolvedBase = path.resolve(process.cwd(), baseDir);
    this.pdfDir = path.join(resolvedBase, 'pdfs');
    this.indexFile = path.join(this.pdfDir, 'index.json');
  }

  private readIndex(): Record<string, PdfMetadataRecord> {
    if (this.indexCache) return this.indexCache;
    try {
      if (!fs.existsSync(this.indexFile)) {
        this.indexCache = {};
        return this.indexCache;
      }
      const parsed = JSON.parse(fs.readFileSync(this.indexFile, 'utf-8'));
      this.indexCache =
        parsed && typeof parsed === 'object' ? (parsed as Record<string, PdfMetadataRecord>) : {};
      return this.indexCache;
    } catch {
      this.indexCache = {};
      return this.indexCache;
    }
  }

  private async persistPdfToDisk(
    id: string,
    meta: PdfMetadataRecord,
    buffer: Buffer,
  ): Promise<void> {
    try {
      await fs.promises.mkdir(this.pdfDir, { recursive: true });
      const filePath = path.join(this.pdfDir, `${id}.pdf`);
      if (!filePath.startsWith(this.pdfDir + path.sep)) {
        throw new Error('Unsafe PDF output path.');
      }
      await fs.promises.writeFile(filePath, buffer);

      const index = { ...this.readIndex(), [id]: meta };
      const keys = Object.keys(index);
      if (keys.length > MAX_PDF_DISK_RECORDS) {
        const unlinkPromises: Promise<void>[] = [];
        for (const oldKey of keys.slice(0, keys.length - MAX_PDF_DISK_RECORDS)) {
          delete index[oldKey];
          this.memoryCache.delete(oldKey);
          const oldPath = path.join(this.pdfDir, `${oldKey}.pdf`);
          if (oldPath.startsWith(this.pdfDir + path.sep)) {
            unlinkPromises.push(fs.promises.unlink(oldPath).catch(() => {}));
          }
        }
        await Promise.all(unlinkPromises);
      }

      this.indexCache = index;
      await fs.promises.writeFile(this.indexFile, JSON.stringify(index), 'utf-8');
    } catch {
      // Keep in-memory cache active in read-only or ephemeral runtimes
    }
  }

  async createPdf(options: {
    title: string;
    subtitle?: string;
    content: string;
    sources?: SourceReference[];
    fileName?: string;
  }): Promise<{ artifact: GeneratedPdfArtifact; buffer: Buffer }> {
    const buffer = await renderMarkdownPdfBuffer(options);
    const id = `pdf_${crypto.randomUUID().slice(0, 10)}`;
    const fileName = sanitizePdfFileName(options.fileName, options.title);
    const createdAt = new Date().toISOString();

    const meta: PdfMetadataRecord = {
      id,
      title: options.title,
      fileName,
      sizeBytes: buffer.length,
      createdAt,
    };

    this.memoryCache.set(id, { meta, buffer });
    await this.persistPdfToDisk(id, meta, buffer);

    const includeInlineDataUrl = Boolean(process.env.VERCEL) && buffer.length <= 2_500_000;

    const artifact: GeneratedPdfArtifact = {
      id,
      title: options.title,
      fileName,
      downloadUrl: `/api/v1/documents/pdf/${id}`,
      viewUrl: `/api/v1/documents/pdf/${id}?view=1`,
      ...(includeInlineDataUrl
        ? { dataUrl: `data:application/pdf;base64,${buffer.toString('base64')}` }
        : {}),
      sizeBytes: buffer.length,
      createdAt,
    };

    return { artifact, buffer };
  }

  getPdf(pdfId: string): { meta: PdfMetadataRecord; buffer: Buffer } | null {
    if (!SAFE_PDF_ID_REGEX.test(pdfId)) {
      return null;
    }

    const cached = this.memoryCache.get(pdfId);
    if (cached) {
      return cached;
    }

    try {
      const filePath = path.join(this.pdfDir, `${pdfId}.pdf`);
      if (!filePath.startsWith(this.pdfDir + path.sep) || !fs.existsSync(filePath)) {
        return null;
      }
      const buffer = fs.readFileSync(filePath);
      const index = this.readIndex();
      const meta: PdfMetadataRecord = index[pdfId] ?? {
        id: pdfId,
        title: 'ACTA Report',
        fileName: `${pdfId}.pdf`,
        sizeBytes: buffer.length,
        createdAt: new Date().toISOString(),
      };
      this.memoryCache.set(pdfId, { meta, buffer });
      return { meta, buffer };
    } catch {
      return null;
    }
  }
}

export const pdfService = new PdfStorageService();

export async function buildSessionReportPdfBuffer(session: ExecutionSession): Promise<{
  fileName: string;
  buffer: Buffer;
}> {
  if (!session.report) {
    throw new Error('Execution report is not available yet.');
  }

  const r = session.report;
  const sections: string[] = ['## Executive Summary', r.executiveSummary];

  if (r.findings.length > 0) {
    sections.push('## Verified Findings', ...r.findings.map((f) => `- ${f}`));
  }

  if (r.completedTasks.length > 0) {
    sections.push(
      '## Completed Tasks',
      ...r.completedTasks.map((t) => `- **${t.title} (${t.id}):** ${t.resultSummary}`),
    );
  }

  if (r.failedTasks.length > 0) {
    sections.push(
      '## Failed Tasks',
      ...r.failedTasks.map((t) => `- **${t.title} (${t.id}):** ${t.error}`),
    );
  }

  if (r.limitations.length > 0) {
    sections.push('## Limitations & Verification Notes', ...r.limitations.map((l) => `- ${l}`));
  }

  const buffer = await renderMarkdownPdfBuffer({
    title: session.goalAnalysis?.mainObjective || r.originalGoal,
    subtitle: `Session ${r.sessionId}  ·  Outcome: ${r.outcome}  ·  Tools: ${r.toolsUsed.join(', ') || 'None'}`,
    content: sections.join('\n\n'),
    sources: r.sources,
  });

  return {
    fileName: `acta-report-${r.sessionId}.pdf`,
    buffer,
  };
}
