import type {
  ChatMessage,
  DatasetAnalysis,
  DeveloperAnalysisResult,
  DeveloperOperation,
  ExecutionSession,
  ForecastResult,
  GeneratedImageArtifact,
  GeneratedPdfArtifact,
  HealthResponse,
  HistorySummary,
  ImageAspectRatio,
  ImageQuality,
  IntentRouteResult,
  SourceReference,
} from '../shared/types';

function normalizeBaseUrl(raw: string | undefined): string {
  return (raw ?? '').trim().replace(/\/+$/, '');
}

const CONFIGURED_API_BASE = normalizeBaseUrl(import.meta.env.VITE_API_BASE_URL);
const CONFIGURED_WS_BASE = normalizeBaseUrl(import.meta.env.VITE_WS_BASE_URL);

export function resolveApiUrl(
  path: string,
  overrideBase: string = CONFIGURED_API_BASE,
): string {
  const base = normalizeBaseUrl(overrideBase);
  if (!path) return base;
  if (/^https?:\/\//i.test(path) || /^data:/i.test(path)) return path;
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return base ? `${base}${normalizedPath}` : normalizedPath;
}

export function resolveWsUrl(
  path: string,
  overrideWsBase: string = CONFIGURED_WS_BASE,
  overrideApiBase: string = CONFIGURED_API_BASE,
): string {
  const wsBase = normalizeBaseUrl(overrideWsBase);
  const apiBase = normalizeBaseUrl(overrideApiBase);
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  if (wsBase) {
    return `${wsBase}${normalizedPath}`;
  }
  if (apiBase) {
    const wsOrigin = apiBase
      .replace(/^https:/i, 'wss:')
      .replace(/^http:/i, 'ws:');
    return `${wsOrigin}${normalizedPath}`;
  }
  const wsProtocol =
    typeof window !== 'undefined' && window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const host = typeof window !== 'undefined' ? window.location.host : 'localhost:3000';
  return `${wsProtocol}//${host}${normalizedPath}`;
}

export class ApiClientError extends Error {
  public readonly status: number;
  public readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
    this.name = 'ApiClientError';
  }
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const targetUrl = resolveApiUrl(url);
  const response = await fetch(targetUrl, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  });

  const contentType = response.headers.get('content-type') || '';
  const body = contentType.includes('application/json') ? await response.json() : null;

  if (!response.ok) {
    const code = body?.error?.code || (response.status === 404 ? 'ENDPOINT_NOT_FOUND' : 'REQUEST_FAILED');
    const message =
      body?.error?.message ||
      (response.status === 404
        ? `API endpoint not found (${url}). Verify backend deployment or VITE_API_BASE_URL configuration.`
        : `Request failed with status ${response.status}`);
    throw new ApiClientError(response.status, code, message);
  }

  if (body === null) {
    throw new ApiClientError(
      502,
      'INVALID_API_RESPONSE',
      `Expected JSON from ${url}, received ${contentType || 'empty response'}.`,
    );
  }

  return body as T;
}

const HISTORY_CACHE_TTL_MS = 4_000;
let historyCache: { data: HistorySummary; expiresAt: number } | null = null;
let historyInFlight: Promise<HistorySummary> | null = null;

export function invalidateHistoryCache(): void {
  historyCache = null;
}

export const actaApi = {
  getHealth: () => requestJson<HealthResponse>('/api/v1/health'),

  routeIntent: (input: string) =>
    requestJson<IntentRouteResult>('/api/v1/route', {
      method: 'POST',
      body: JSON.stringify({ input }),
    }),

  executeGoal: async (payload: {
    goal: string;
    requireApprovalForExternalActions?: boolean;
    datasetId?: string;
    awaitCompletion?: boolean;
  }) => {
    invalidateHistoryCache();
    return requestJson<{ session: ExecutionSession }>('/api/v1/agent/execute', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  getSession: (sessionId: string) =>
    requestJson<{ session: ExecutionSession }>(`/api/v1/agent/${encodeURIComponent(sessionId)}`),

  getSessionReportPdfUrl: (sessionId: string, inline = false) =>
    resolveApiUrl(
      `/api/v1/agent/${encodeURIComponent(sessionId)}/report/pdf${inline ? '?view=1' : ''}`,
    ),

  approveSession: async (sessionId: string, approved: boolean, note?: string) => {
    invalidateHistoryCache();
    return requestJson<{ session: ExecutionSession }>(
      `/api/v1/agent/${encodeURIComponent(sessionId)}/approve`,
      {
        method: 'POST',
        body: JSON.stringify({ approved, note }),
      },
    );
  },

  cancelSession: async (sessionId: string) => {
    invalidateHistoryCache();
    return requestJson<{ session: ExecutionSession }>(
      `/api/v1/agent/${encodeURIComponent(sessionId)}/cancel`,
      { method: 'POST' },
    );
  },

  analyzeDataset: async (payload: {
    datasetName: string;
    format: 'csv' | 'json';
    content: string;
    groupColumn?: string;
    valueColumn?: string;
    includeAiInterpretation?: boolean;
  }) => {
    invalidateHistoryCache();
    return requestJson<{ datasetId: string; analysis: DatasetAnalysis }>('/api/v1/intelligence/analyze', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  forecastDataset: (payload: {
    datasetName: string;
    format: 'csv' | 'json';
    content: string;
    targetColumn: string;
    horizon?: number;
  }) =>
    requestJson<{ forecast: ForecastResult }>('/api/v1/intelligence/forecast', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getChatHistory: () => requestJson<{ messages: ChatMessage[] }>('/api/v1/interaction/history'),

  clearChatHistory: () =>
    requestJson<{ cleared: boolean }>('/api/v1/interaction/history', { method: 'DELETE' }),

  sendChat: (payload: {
    message: string;
    history: Array<{ role: 'user' | 'assistant'; text: string }>;
  }) =>
    requestJson<{ userMessage: ChatMessage; assistantMessage: ChatMessage }>(
      '/api/v1/interaction/chat',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    ),

  createPdf: (payload: {
    title: string;
    subtitle?: string;
    content: string;
    fileName?: string;
    sources?: SourceReference[];
  }) =>
    requestJson<{ pdf: GeneratedPdfArtifact }>('/api/v1/documents/pdf', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  generateImage: (payload: {
    prompt: string;
    aspectRatio?: ImageAspectRatio;
    quality?: ImageQuality;
    recordInHistory?: boolean;
  }) =>
    requestJson<{
      image: GeneratedImageArtifact;
      userMessage?: ChatMessage;
      assistantMessage?: ChatMessage;
    }>('/api/v1/images/generate', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  analyzeImage: (payload: {
    prompt: string;
    mimeType: 'image/png' | 'image/jpeg' | 'image/webp';
    imageBase64: string;
    imageName?: string;
  }) =>
    requestJson<{ userMessage: ChatMessage; assistantMessage: ChatMessage }>(
      '/api/v1/interaction/vision',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    ),

  analyzeDocument: (payload: {
    prompt: string;
    fileName: string;
    mimeType: string;
    fileBase64?: string;
    textContent?: string;
  }) =>
    requestJson<{ userMessage: ChatMessage; assistantMessage: ChatMessage }>(
      '/api/v1/interaction/document',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    ),

  runDeveloperTool: async (
    operation: DeveloperOperation,
    payload: {
      language: string;
      fileName?: string;
      code: string;
      errorMessage?: string;
      context?: string;
    },
  ) => {
    invalidateHistoryCache();
    return requestJson<{ result: DeveloperAnalysisResult }>(`/api/v1/developer/${operation}`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  getHistory: async (force = false): Promise<HistorySummary> => {
    if (!force && historyCache && Date.now() < historyCache.expiresAt) {
      return historyCache.data;
    }
    if (!force && historyInFlight) {
      return historyInFlight;
    }
    const req = requestJson<HistorySummary>('/api/v1/history')
      .then((data) => {
        historyCache = { data, expiresAt: Date.now() + HISTORY_CACHE_TTL_MS };
        return data;
      })
      .finally(() => {
        historyInFlight = null;
      });
    historyInFlight = req;
    return req;
  },
};
