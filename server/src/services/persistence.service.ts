import fs from 'node:fs';
import path from 'node:path';
import type {
  ChatMessage,
  DatasetAnalysis,
  DeveloperAnalysisResult,
  ExecutionSession,
  HistorySummary,
} from '../../../src/shared/types.js';
import { config } from '../config/env.js';

interface RawDatasetRecord {
  id: string;
  datasetName: string;
  format: 'csv' | 'json';
  content: string;
  createdAt: string;
}

interface StoreSnapshot {
  executions: ExecutionSession[];
  analyses: DatasetAnalysis[];
  rawDatasets: RawDatasetRecord[];
  developerReviews: DeveloperAnalysisResult[];
  chatMessages: ChatMessage[];
}

const EMPTY_SNAPSHOT: StoreSnapshot = {
  executions: [],
  analyses: [],
  rawDatasets: [],
  developerReviews: [],
  chatMessages: [],
};

type ExecutionListener = (session: ExecutionSession) => void;

export class PersistenceService {
  private readonly filePath: string;
  private state: StoreSnapshot;
  private readonly executionById = new Map<string, ExecutionSession>();
  private readonly datasetById = new Map<string, RawDatasetRecord>();
  private readonly analysisById = new Map<string, DatasetAnalysis>();
  private readonly executionListeners = new Map<string, Set<ExecutionListener>>();
  private flushTimer: ReturnType<typeof setTimeout> | null = null;
  private writeQueue: Promise<void> = Promise.resolve();

  constructor(baseDir = config.dataDir) {
    const resolvedBase = path.resolve(process.cwd(), baseDir);
    this.filePath = path.join(resolvedBase, 'acta-store.json');
    if (!this.filePath.startsWith(resolvedBase + path.sep)) {
      throw new Error('Invalid persistence file path.');
    }
    this.state = this.loadFromDisk(resolvedBase);
    this.rebuildIndexes();
  }

  private rebuildIndexes(): void {
    this.executionById.clear();
    for (const item of this.state.executions) {
      this.executionById.set(item.id, item);
    }
    this.datasetById.clear();
    for (const item of this.state.rawDatasets) {
      this.datasetById.set(item.id, item);
    }
    this.analysisById.clear();
    for (const item of this.state.analyses) {
      this.analysisById.set(item.id, item);
    }
  }

  private loadFromDisk(resolvedBase: string): StoreSnapshot {
    try {
      fs.mkdirSync(resolvedBase, { recursive: true });
      if (!fs.existsSync(this.filePath)) {
        return structuredClone(EMPTY_SNAPSHOT);
      }
      const raw = fs.readFileSync(this.filePath, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<StoreSnapshot>;
      return {
        executions: Array.isArray(parsed.executions) ? parsed.executions : [],
        analyses: Array.isArray(parsed.analyses) ? parsed.analyses : [],
        rawDatasets: Array.isArray(parsed.rawDatasets) ? parsed.rawDatasets : [],
        developerReviews: Array.isArray(parsed.developerReviews) ? parsed.developerReviews : [],
        chatMessages: Array.isArray(parsed.chatMessages) ? parsed.chatMessages : [],
      };
    } catch {
      return structuredClone(EMPTY_SNAPSHOT);
    }
  }

  public flush(): void {
    if (this.flushTimer) {
      clearTimeout(this.flushTimer);
      this.flushTimer = null;
    }
    try {
      const dir = path.dirname(this.filePath);
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(this.filePath, JSON.stringify(this.state), 'utf-8');
    } catch {
      // Non-fatal in read-only or ephemeral test environments; state stays in memory.
    }
  }

  private enqueueAsyncFlush(): void {
    const payload = JSON.stringify(this.state);
    const dir = path.dirname(this.filePath);
    this.writeQueue = this.writeQueue
      .then(async () => {
        await fs.promises.mkdir(dir, { recursive: true });
        await fs.promises.writeFile(this.filePath, payload, 'utf-8');
      })
      .catch(() => {
        // Non-fatal in read-only or ephemeral runtimes; state stays in memory.
      });
  }

  private scheduleFlush(delayMs = 80): void {
    if (this.flushTimer) return;
    this.flushTimer = setTimeout(() => {
      this.flushTimer = null;
      this.enqueueAsyncFlush();
    }, delayMs);
    this.flushTimer.unref?.();
  }

  public subscribeExecution(sessionId: string, listener: ExecutionListener): () => void {
    let set = this.executionListeners.get(sessionId);
    if (!set) {
      set = new Set();
      this.executionListeners.set(sessionId, set);
    }
    set.add(listener);
    return () => {
      const current = this.executionListeners.get(sessionId);
      if (!current) return;
      current.delete(listener);
      if (current.size === 0) {
        this.executionListeners.delete(sessionId);
      }
    };
  }

  saveExecution(session: ExecutionSession): void {
    const existing = this.executionById.has(session.id);
    if (existing) {
      const index = this.state.executions.findIndex((s) => s.id === session.id);
      if (index >= 0) {
        this.state.executions[index] = session;
      }
    } else {
      this.state.executions.unshift(session);
      if (this.state.executions.length > 50) {
        const evicted = this.state.executions.slice(50);
        this.state.executions = this.state.executions.slice(0, 50);
        for (const old of evicted) {
          this.executionById.delete(old.id);
        }
      }
    }
    this.executionById.set(session.id, session);

    const listeners = this.executionListeners.get(session.id);
    if (listeners) {
      for (const notify of listeners) {
        try {
          notify(session);
        } catch {
          // Ignore subscriber errors
        }
      }
    }

    if (existing && session.status === 'RUNNING') {
      this.scheduleFlush(120);
    } else {
      this.enqueueAsyncFlush();
    }
  }

  getExecution(sessionId: string): ExecutionSession | undefined {
    return this.executionById.get(sessionId);
  }

  listExecutions(): ExecutionSession[] {
    return this.state.executions;
  }

  saveRawDataset(record: RawDatasetRecord): void {
    if (this.datasetById.has(record.id)) {
      const index = this.state.rawDatasets.findIndex((d) => d.id === record.id);
      if (index >= 0) {
        this.state.rawDatasets[index] = record;
      }
    } else {
      this.state.rawDatasets.unshift(record);
      if (this.state.rawDatasets.length > 20) {
        const evicted = this.state.rawDatasets.slice(20);
        this.state.rawDatasets = this.state.rawDatasets.slice(0, 20);
        for (const old of evicted) {
          this.datasetById.delete(old.id);
        }
      }
    }
    this.datasetById.set(record.id, record);
    this.enqueueAsyncFlush();
  }

  getRawDataset(id: string): RawDatasetRecord | undefined {
    return this.datasetById.get(id);
  }

  saveAnalysis(analysis: DatasetAnalysis): void {
    this.state.analyses.unshift(analysis);
    if (this.state.analyses.length > 30) {
      const evicted = this.state.analyses.slice(30);
      this.state.analyses = this.state.analyses.slice(0, 30);
      for (const old of evicted) {
        this.analysisById.delete(old.id);
      }
    }
    this.analysisById.set(analysis.id, analysis);
    this.enqueueAsyncFlush();
  }

  getAnalysis(id: string): DatasetAnalysis | undefined {
    return this.analysisById.get(id);
  }

  saveDeveloperReview(review: DeveloperAnalysisResult): void {
    this.state.developerReviews.unshift(review);
    this.state.developerReviews = this.state.developerReviews.slice(0, 40);
    this.enqueueAsyncFlush();
  }

  appendChatMessages(messages: ChatMessage[]): void {
    const sanitized = messages.map((msg) => {
      if (!msg.generatedImage?.dataUrl && !msg.generatedPdf?.dataUrl) {
        return msg;
      }
      return {
        ...msg,
        ...(msg.generatedImage?.dataUrl
          ? { generatedImage: { ...msg.generatedImage, dataUrl: undefined } }
          : {}),
        ...(msg.generatedPdf?.dataUrl
          ? { generatedPdf: { ...msg.generatedPdf, dataUrl: undefined } }
          : {}),
      };
    });
    this.state.chatMessages.push(...sanitized);
    this.state.chatMessages = this.state.chatMessages.slice(-60);
    this.enqueueAsyncFlush();
  }

  listChatMessages(): ChatMessage[] {
    return this.state.chatMessages;
  }

  clearChatMessages(): void {
    this.state.chatMessages = [];
    this.enqueueAsyncFlush();
  }

  getHistorySummary(): HistorySummary {
    const executions = this.state.executions;
    let completedExecutions = 0;
    let partialExecutions = 0;
    let totalToolCalls = 0;
    for (const e of executions) {
      if (e.status === 'COMPLETED') completedExecutions += 1;
      else if (e.status === 'PARTIAL') partialExecutions += 1;
      totalToolCalls += e.toolExecutions.length;
    }

    return {
      executions,
      analyses: this.state.analyses,
      developerReviews: this.state.developerReviews,
      stats: {
        totalExecutions: executions.length,
        completedExecutions,
        partialExecutions,
        totalToolCalls,
        totalAnalyses: this.state.analyses.length,
        totalDeveloperReviews: this.state.developerReviews.length,
      },
    };
  }
}

export const persistenceService = new PersistenceService();
