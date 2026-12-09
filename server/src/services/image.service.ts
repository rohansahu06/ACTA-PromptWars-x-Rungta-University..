import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  GeneratedImageArtifact,
  ImageAspectRatio,
} from '../../../src/shared/types.js';
import { config } from '../config/env.js';
import { MemoryLruCache } from '../utils/lruCache.js';

interface ImageMetadataRecord {
  id: string;
  prompt: string;
  mimeType: string;
  fileName: string;
  aspectRatio: ImageAspectRatio;
  model: string;
  sizeBytes: number;
  createdAt: string;
}

const SAFE_IMAGE_ID_REGEX = /^[a-zA-Z0-9_-]{4,64}$/;
const MAX_IMAGE_MEMORY_CACHE = 40;
const MAX_IMAGE_DISK_RECORDS = 60;

function extensionForMime(mimeType: string): string {
  if (mimeType === 'image/jpeg') return 'jpg';
  if (mimeType === 'image/webp') return 'webp';
  return 'png';
}

function sanitizeImageFileName(prompt: string, id: string, mimeType: string): string {
  const slug = prompt
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  const ext = extensionForMime(mimeType);
  return `${slug || id}.${ext}`;
}

class ImageStorageService {
  private readonly imageDir: string;
  private readonly indexFile: string;
  private readonly memoryCache = new MemoryLruCache<{
    meta: ImageMetadataRecord;
    buffer: Buffer;
  }>(MAX_IMAGE_MEMORY_CACHE);
  private indexCache: Record<string, ImageMetadataRecord> | null = null;
  private diskQueue: Promise<void> = Promise.resolve();

  constructor(baseDir = config.dataDir) {
    const resolvedBase = path.resolve(process.cwd(), baseDir);
    this.imageDir = path.join(resolvedBase, 'images');
    this.indexFile = path.join(this.imageDir, 'index.json');
  }

  private readIndex(): Record<string, ImageMetadataRecord> {
    if (this.indexCache) return this.indexCache;
    try {
      if (!fs.existsSync(this.indexFile)) {
        this.indexCache = {};
        return this.indexCache;
      }
      const parsed = JSON.parse(fs.readFileSync(this.indexFile, 'utf-8'));
      this.indexCache =
        parsed && typeof parsed === 'object' ? (parsed as Record<string, ImageMetadataRecord>) : {};
      return this.indexCache;
    } catch {
      this.indexCache = {};
      return this.indexCache;
    }
  }

  private scheduleDiskWrite(id: string, meta: ImageMetadataRecord, buffer: Buffer): void {
    const nextIndex = { ...this.readIndex(), [id]: meta };
    const evictedFiles: string[] = [];
    const keys = Object.keys(nextIndex);
    if (keys.length > MAX_IMAGE_DISK_RECORDS) {
      for (const oldKey of keys.slice(0, keys.length - MAX_IMAGE_DISK_RECORDS)) {
        const oldRec = nextIndex[oldKey];
        delete nextIndex[oldKey];
        this.memoryCache.delete(oldKey);
        const oldExt = extensionForMime(oldRec?.mimeType ?? 'image/png');
        const oldPath = path.join(this.imageDir, `${oldKey}.${oldExt}`);
        if (oldPath.startsWith(this.imageDir + path.sep)) {
          evictedFiles.push(oldPath);
        }
      }
    }
    this.indexCache = nextIndex;
    const serializedIndex = JSON.stringify(nextIndex);

    this.diskQueue = this.diskQueue
      .then(async () => {
        await fs.promises.mkdir(this.imageDir, { recursive: true });
        const ext = extensionForMime(meta.mimeType);
        const filePath = path.join(this.imageDir, `${id}.${ext}`);
        if (!filePath.startsWith(this.imageDir + path.sep)) {
          throw new Error('Unsafe image output path.');
        }
        await fs.promises.writeFile(filePath, buffer);
        await Promise.all(evictedFiles.map((p) => fs.promises.unlink(p).catch(() => {})));
        await fs.promises.writeFile(this.indexFile, serializedIndex, 'utf-8');
      })
      .catch(() => {
        // Non-fatal in ephemeral environments; memory cache remains active
      });
  }

  createImage(options: {
    prompt: string;
    imageBase64: string;
    mimeType: string;
    aspectRatio: ImageAspectRatio;
    model: string;
    revisedText?: string;
  }): { artifact: GeneratedImageArtifact; buffer: Buffer } {
    const buffer = Buffer.from(options.imageBase64, 'base64');
    const id = `img_${crypto.randomUUID().slice(0, 10)}`;
    const fileName = sanitizeImageFileName(options.prompt, id, options.mimeType);
    const createdAt = new Date().toISOString();

    const meta: ImageMetadataRecord = {
      id,
      prompt: options.prompt,
      mimeType: options.mimeType,
      fileName,
      aspectRatio: options.aspectRatio,
      model: options.model,
      sizeBytes: buffer.length,
      createdAt,
    };

    this.memoryCache.set(id, { meta, buffer });
    this.scheduleDiskWrite(id, meta, buffer);

    const artifact: GeneratedImageArtifact = {
      id,
      prompt: options.prompt,
      mimeType: options.mimeType,
      aspectRatio: options.aspectRatio,
      model: options.model,
      imageUrl: `/api/v1/images/${id}`,
      downloadUrl: `/api/v1/images/${id}?download=1`,
      dataUrl: `data:${options.mimeType};base64,${options.imageBase64}`,
      sizeBytes: buffer.length,
      ...(options.revisedText ? { revisedText: options.revisedText } : {}),
      createdAt,
    };

    return { artifact, buffer };
  }

  getImage(imageId: string): { meta: ImageMetadataRecord; buffer: Buffer } | null {
    if (!SAFE_IMAGE_ID_REGEX.test(imageId)) {
      return null;
    }

    const cached = this.memoryCache.get(imageId);
    if (cached) {
      return cached;
    }

    try {
      const index = this.readIndex();
      const meta = index[imageId];
      const extCandidates = meta
        ? [extensionForMime(meta.mimeType)]
        : ['png', 'jpg', 'webp'];

      for (const ext of extCandidates) {
        const filePath = path.join(this.imageDir, `${imageId}.${ext}`);
        if (!filePath.startsWith(this.imageDir + path.sep)) {
          return null;
        }
        if (fs.existsSync(filePath)) {
          const buffer = fs.readFileSync(filePath);
          const resolvedMeta: ImageMetadataRecord = meta ?? {
            id: imageId,
            prompt: 'Generated Image',
            mimeType: ext === 'jpg' ? 'image/jpeg' : ext === 'webp' ? 'image/webp' : 'image/png',
            fileName: `${imageId}.${ext}`,
            aspectRatio: '1:1',
            model: 'gemini-3.1-flash-lite-image',
            sizeBytes: buffer.length,
            createdAt: new Date().toISOString(),
          };
          this.memoryCache.set(imageId, { meta: resolvedMeta, buffer });
          return { meta: resolvedMeta, buffer };
        }
      }
      return null;
    } catch {
      return null;
    }
  }
}

export const imageService = new ImageStorageService();
