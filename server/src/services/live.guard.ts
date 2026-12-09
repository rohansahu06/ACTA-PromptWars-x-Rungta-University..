import type { ChatMessage, ExecutionSession } from '../../../src/shared/types.js';
import { detectPromptInjection } from '../schemas/validation.js';
import { MAX_AUDIO_BASE64_LEN, MAX_TEXT_CUE_LEN } from './live.constants.js';

export type ValidatedLiveFrame =
  | { type: 'audio'; data: string }
  | { type: 'audio_stream_end' }
  | { type: 'text'; text: string }
  | { type: 'interrupt' }
  | { type: 'ping'; ts?: number }
  | { type: 'approve_session'; sessionId: string; approved: boolean }
  | { type: 'cancel_session'; sessionId: string }
  | { type: 'close' };

export function isLiveOriginAllowed(
  originHeader: string | undefined,
  hostHeader: string | undefined,
  allowedOrigins: readonly string[],
): boolean {
  // Non-browser WS clients (Node tests, CLI health probes) omit Origin
  if (!originHeader) {
    return true;
  }

  let originUrl: URL;
  try {
    originUrl = new URL(originHeader);
  } catch {
    return false;
  }

  if (allowedOrigins.includes(originHeader) || allowedOrigins.includes(originUrl.origin)) {
    return true;
  }

  if (hostHeader && originUrl.host.toLowerCase() === hostHeader.toLowerCase()) {
    return true;
  }

  return false;
}

export function validateLiveClientFrame(raw: string):
  | { ok: true; frame: ValidatedLiveFrame }
  | { ok: false; error: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ok: false, error: 'Malformed JSON frame.' };
  }

  if (!parsed || typeof parsed !== 'object') {
    return { ok: false, error: 'Frame must be a JSON object.' };
  }

  const msg = parsed as Record<string, unknown>;
  const type = msg.type;

  if (type === 'audio') {
    if (
      typeof msg.data !== 'string' ||
      msg.data.length === 0 ||
      msg.data.length > MAX_AUDIO_BASE64_LEN
    ) {
      return { ok: false, error: 'Invalid audio frame size.' };
    }
    return { ok: true, frame: { type: 'audio', data: msg.data } };
  }

  if (type === 'audio_stream_end') {
    return { ok: true, frame: { type: 'audio_stream_end' } };
  }

  if (type === 'text') {
    if (typeof msg.text !== 'string') {
      return { ok: false, error: 'Text cue must be a string.' };
    }
    const trimmed = msg.text.trim();
    if (!trimmed) {
      return { ok: false, error: 'Text cue cannot be empty.' };
    }
    if (trimmed.length > MAX_TEXT_CUE_LEN) {
      return { ok: false, error: 'Text cue exceeds maximum length.' };
    }
    if (detectPromptInjection(trimmed).flagged) {
      return { ok: false, error: 'Input rejected by ACTA safety validation.' };
    }
    return { ok: true, frame: { type: 'text', text: trimmed } };
  }

  if (type === 'interrupt') {
    return { ok: true, frame: { type: 'interrupt' } };
  }

  if (type === 'ping') {
    return {
      ok: true,
      frame: { type: 'ping', ts: typeof msg.ts === 'number' ? msg.ts : undefined },
    };
  }

  if (type === 'approve_session') {
    if (typeof msg.sessionId !== 'string' || !/^[a-zA-Z0-9_-]{3,80}$/.test(msg.sessionId)) {
      return { ok: false, error: 'Invalid sessionId for approval.' };
    }
    return {
      ok: true,
      frame: {
        type: 'approve_session',
        sessionId: msg.sessionId,
        approved: Boolean(msg.approved),
      },
    };
  }

  if (type === 'cancel_session') {
    if (typeof msg.sessionId !== 'string' || !/^[a-zA-Z0-9_-]{3,80}$/.test(msg.sessionId)) {
      return { ok: false, error: 'Invalid sessionId for cancellation.' };
    }
    return { ok: true, frame: { type: 'cancel_session', sessionId: msg.sessionId } };
  }

  if (type === 'close') {
    return { ok: true, frame: { type: 'close' } };
  }

  return { ok: false, error: 'Unsupported frame type.' };
}

export class LiveConnectionGuard {
  private readonly maxPerMinute: number;
  private readonly maxConcurrentPerIp: number;
  private readonly maxBuckets = 5000;
  private readonly rateBuckets = new Map<string, { count: number; resetAt: number }>();
  private readonly activeByIp = new Map<string, number>();

  constructor(maxPerMinute = 20, maxConcurrentPerIp = 4) {
    this.maxPerMinute = maxPerMinute;
    this.maxConcurrentPerIp = maxConcurrentPerIp;
  }

  private pruneExpiredBuckets(now: number): void {
    for (const [key, b] of this.rateBuckets.entries()) {
      if (now >= b.resetAt) {
        this.rateBuckets.delete(key);
      }
    }
    while (this.rateBuckets.size >= this.maxBuckets) {
      const oldest = this.rateBuckets.keys().next().value;
      if (!oldest) break;
      this.rateBuckets.delete(oldest);
    }
  }

  tryAcquire(ip: string, now = Date.now()): { allowed: true } | { allowed: false; reason: string } {
    const bucket = this.rateBuckets.get(ip);
    if (!bucket || now >= bucket.resetAt) {
      if (!bucket && this.rateBuckets.size >= Math.min(this.maxBuckets, 500)) {
        this.pruneExpiredBuckets(now);
      }
      this.rateBuckets.set(ip, { count: 1, resetAt: now + 60_000 });
    } else if (bucket.count >= this.maxPerMinute) {
      return { allowed: false, reason: 'Too many live voice connection attempts. Wait briefly and retry.' };
    } else {
      bucket.count += 1;
    }

    const active = this.activeByIp.get(ip) ?? 0;
    if (active >= this.maxConcurrentPerIp) {
      return { allowed: false, reason: 'Too many concurrent live voice sessions from this client.' };
    }

    this.activeByIp.set(ip, active + 1);
    return { allowed: true };
  }

  release(ip: string): void {
    const active = this.activeByIp.get(ip) ?? 0;
    if (active <= 1) {
      this.activeByIp.delete(ip);
    } else {
      this.activeByIp.set(ip, active - 1);
    }
  }
}

export function buildSharedContextSummary(
  recentMessages: ChatMessage[],
  recentExecutions: ExecutionSession[],
): string {
  const sections: string[] = [];

  if (recentMessages.length > 0) {
    const lines = recentMessages.slice(-8).map((m) => {
      const prefix = m.role === 'user' ? 'User' : 'ACTA';
      const cleaned = m.text.replace(/\s+/g, ' ').slice(0, 260);
      return `- ${prefix}: ${cleaned}`;
    });
    sections.push(`Recent conversation context (shared across text and voice):\n${lines.join('\n')}`);
  }

  if (recentExecutions.length > 0) {
    const execLines = recentExecutions.slice(0, 3).map((s) => {
      const summary = s.report?.executiveSummary
        ? ` — Summary: ${s.report.executiveSummary.replace(/\s+/g, ' ').slice(0, 180)}`
        : '';
      return `- Session ${s.id} [${s.status}]: "${s.goal.slice(0, 120)}"${summary}`;
    });
    sections.push(`Recent autonomous executions:\n${execLines.join('\n')}`);
  }

  return sections.join('\n\n');
}
