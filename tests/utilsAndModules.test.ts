import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { handleInteractionChat } from '../server/src/modules/interaction/interaction.service.js';
import { geminiService } from '../server/src/services/gemini.service.js';
import { PersistenceService } from '../server/src/services/persistence.service.js';
import { MemoryLruCache } from '../server/src/utils/lruCache.js';
import type { ExecutionSession } from '../src/shared/types.js';
import {
  base64Pcm16ToFloat32,
  downsampleTo16k,
  floatToPcm16Base64,
} from '../src/utils/pcmAudio.js';
import {
  buildExecutionReportMarkdownDocument,
  formatReportAsMarkdown,
} from '../src/utils/reportExport.js';

describe('Extracted Utilities, LRU Cache, Event Pub/Sub & Interaction Workflows', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('evicts least-recently-used entries and promotes accessed items in MemoryLruCache', () => {
    const cache = new MemoryLruCache<number>(2);
    cache.set('a', 1);
    cache.set('b', 2);
    expect(cache.get('a')).toBe(1); // promotes 'a'; 'b' becomes oldest
    cache.set('c', 3); // evicts 'b'
    expect(cache.size).toBe(2);
    expect(cache.get('b')).toBeUndefined();
    expect(cache.get('a')).toBe(1);
    expect(cache.get('c')).toBe(3);
  });

  it('resamples PCM audio accurately and round-trips PCM16 base64 encoding', () => {
    const identical = new Float32Array([0.1, -0.25, 0.5]);
    expect(downsampleTo16k(identical, 16000)).toBe(identical);

    const stereo48k = new Float32Array(480);
    for (let i = 0; i < stereo48k.length; i += 1) {
      stereo48k[i] = Math.sin((2 * Math.PI * 440 * i) / 48000) * 0.5;
    }
    const downsampled = downsampleTo16k(stereo48k, 48000);
    expect(downsampled).toHaveLength(160);

    const upsampled = downsampleTo16k(new Float32Array([0, 0.5, 1, 0.5]), 8000);
    expect(upsampled).toHaveLength(8);

    const encoded = floatToPcm16Base64(downsampled);
    const decoded = base64Pcm16ToFloat32(encoded);
    expect(decoded).toHaveLength(downsampled.length);
    for (let i = 0; i < decoded.length; i += 1) {
      expect(Math.abs(decoded[i] - downsampled[i])).toBeLessThan(0.001);
    }
  });

  it('formats Markdown reports consistently with optional task breakdown', () => {
    const baseSession: ExecutionSession = {
      id: 'sess_test_1',
      goal: 'Compare Cloud Run and Cloud Functions',
      status: 'COMPLETED',
      tasks: [],
      toolExecutions: [],
      adaptations: [],
      stepCount: 2,
      maxSteps: 12,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:01:00.000Z',
    };

    expect(formatReportAsMarkdown(baseSession)).toBe('');
    expect(buildExecutionReportMarkdownDocument(baseSession, true)).toBeNull();

    const withReport: ExecutionSession = {
      ...baseSession,
      report: {
        sessionId: 'sess_test_1',
        originalGoal: baseSession.goal,
        outcome: 'SUCCESS',
        executiveSummary: 'Cloud Run offers container flexibility and longer timeouts.',
        completedTasks: [
          {
            id: 't1',
            title: 'Research specs',
            resultSummary: 'Verified concurrency limits.',
          },
        ],
        failedTasks: [],
        skippedTasks: [],
        findings: ['Max request timeout on Cloud Run is up to 60 minutes.'],
        sources: [{ title: 'Cloud Run Docs', uri: 'https://cloud.google.com/run/docs' }],
        limitations: ['Regional pricing may vary.'],
        toolsUsed: ['web_research', 'generate_report'],
        generatedAt: '2026-01-01T00:01:00.000Z',
      },
    };

    const summaryMd = formatReportAsMarkdown(withReport);
    expect(summaryMd).toContain('Cloud Run offers container flexibility');
    expect(summaryMd).toContain('### Key Findings');

    const fullMd = buildExecutionReportMarkdownDocument(withReport, true);
    expect(fullMd).toContain('## Completed Tasks');
    expect(fullMd).toContain('Research specs');
    expect(fullMd).toContain('https://cloud.google.com/run/docs');
  });

  it('notifies execution subscribers in real time and cleans up unsubscribed listeners', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'acta-pubsub-'));
    try {
      const store = new PersistenceService(tmpDir);
      const statuses: string[] = [];
      const unsubscribe = store.subscribeExecution('sess_live_1', (session) => {
        statuses.push(session.status);
      });

      const base: ExecutionSession = {
        id: 'sess_live_1',
        goal: 'Stream session updates',
        status: 'RUNNING',
        tasks: [],
        toolExecutions: [],
        adaptations: [],
        stepCount: 1,
        maxSteps: 10,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      store.saveExecution(base);
      store.saveExecution({ ...base, status: 'COMPLETED' });

      unsubscribe();
      store.saveExecution({ ...base, status: 'FAILED' });

      expect(statuses).toEqual(['RUNNING', 'COMPLETED']);
      store.flush();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('compiles a downloadable PDF when interaction chat receives a PDF request', async () => {
    vi.spyOn(geminiService, 'generateChatReply').mockResolvedValueOnce(
      '# Quarterly Cloud Cost Analysis\n\n## Overview\n\nCompute spend decreased 14% quarter-over-quarter.',
    );

    const { assistantMessage } = await handleInteractionChat({
      message: 'Create a PDF report of quarterly cloud cost analysis',
      history: [],
    });

    expect(assistantMessage.generatedPdf).toBeDefined();
    expect(assistantMessage.generatedPdf?.title).toBe('Quarterly Cloud Cost Analysis');
    expect(assistantMessage.generatedPdf?.fileName).toBe('quarterly-cloud-cost-analysis.pdf');
    expect(assistantMessage.generatedPdf?.downloadUrl).toMatch(/^\/api\/v1\/documents\/pdf\/pdf_/);
    // Non-Vercel default should keep REST responses lean without embedding large base64 dataUrl
    if (!process.env.VERCEL) {
      expect(assistantMessage.generatedPdf?.dataUrl).toBeUndefined();
    }
  });

  it('routes image-creation chat prompts directly to Gemini image generation', async () => {
    const tinyPngBase64 =
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    vi.spyOn(geminiService, 'generateImage').mockResolvedValueOnce({
      imageBase64: tinyPngBase64,
      mimeType: 'image/png',
      model: 'gemini-3.1-flash-lite-image',
      revisedText: 'Generated sapphire crystal artwork.',
    });

    const { assistantMessage } = await handleInteractionChat({
      message: 'Generate an image of a sapphire crystal prism',
      history: [],
    });

    expect(assistantMessage.generatedImage).toBeDefined();
    expect(assistantMessage.generatedImage?.imageUrl).toMatch(/^\/api\/v1\/images\/img_/);
    expect(assistantMessage.text).toBe('Generated sapphire crystal artwork.');
  });
});
