import { ThinkingLevel, Type } from '@google/genai';
import { z } from 'zod';
import type { IntentRouteResult } from '../../../src/shared/types.js';
import { geminiService } from './gemini.service.js';

const intentRouteSchema = z.object({
  workspace: z.enum(['autonomous', 'intelligence', 'interaction', 'developer', 'clarify']),
  confidence: z.enum(['high', 'medium', 'low']),
  reason: z.string().min(1),
  clarificationQuestion: z.string().optional(),
});

function deterministicClassify(input: string): IntentRouteResult | null {
  const lower = input.toLowerCase();
  if (/(csv|json|dataset|forecast|anomaly|statistics|mean|median)/.test(lower)) {
    return {
      workspace: 'intelligence',
      confidence: 'high',
      reason: 'Detected dataset analytics keywords.',
    };
  }
  if (/(review code|debug|stack trace|unit test|refactor|typescript|python|bug)/.test(lower)) {
    return {
      workspace: 'developer',
      confidence: 'high',
      reason: 'Detected software engineering keywords.',
    };
  }
  if (
    /\bpdf\b/.test(lower) &&
    !/(calculate|forecast|dataset|csv|json|automate|workflow)/.test(lower)
  ) {
    return {
      workspace: 'interaction',
      confidence: 'high',
      reason: 'Detected direct PDF document generation request.',
    };
  }
  if (
    (/\b(generate|create|draw|make|render|design|paint|illustrate|banao|banaye)\b.*\b(image|picture|photo|illustration|artwork|poster|wallpaper|portrait|logo|sketch|banner|icon|tasveer)\b/.test(
      lower,
    ) ||
      /^(draw|paint|sketch|render)\s+/.test(lower)) &&
    !/(analyze|inspect|describe|read|upload|calculate|dataset|csv|json)/.test(lower)
  ) {
    return {
      workspace: 'interaction',
      confidence: 'high',
      reason: 'Detected AI image generation prompt.',
    };
  }
  if (/(research|plan|calculate|compare|report|steps|execute|automate)/.test(lower)) {
    return {
      workspace: 'autonomous',
      confidence: 'high',
      reason: 'Detected multi-step goal execution keywords.',
    };
  }
  return null;
}

const ROUTE_CACHE_TTL_MS = 5 * 60_000;
const ROUTE_CACHE_MAX = 200;
const routeCache = new Map<string, { value: IntentRouteResult; expiresAt: number }>();

function getCachedRoute(key: string): IntentRouteResult | null {
  const entry = routeCache.get(key);
  if (!entry) return null;
  if (Date.now() >= entry.expiresAt) {
    routeCache.delete(key);
    return null;
  }
  routeCache.delete(key);
  routeCache.set(key, entry);
  return entry.value;
}

function setCachedRoute(key: string, value: IntentRouteResult): void {
  if (routeCache.has(key)) {
    routeCache.delete(key);
  }
  routeCache.set(key, { value, expiresAt: Date.now() + ROUTE_CACHE_TTL_MS });
  while (routeCache.size > ROUTE_CACHE_MAX) {
    const oldest = routeCache.keys().next().value;
    if (!oldest) break;
    routeCache.delete(oldest);
  }
}

export async function classifyWorkspaceIntent(input: string): Promise<IntentRouteResult> {
  const fastMatch = deterministicClassify(input);
  if (fastMatch) {
    return fastMatch;
  }

  const normalizedKey = input.trim().toLowerCase().replace(/\s+/g, ' ');
  const cached = getCachedRoute(normalizedKey);
  if (cached) {
    return cached;
  }

  if (!geminiService.isConfigured()) {
    return {
      workspace: 'interaction',
      confidence: 'low',
      reason: 'General conversational query.',
    };
  }

  try {
    const result = await geminiService.generateStructuredJson<IntentRouteResult>({
      systemInstruction:
        'You are ACTA workspace intent router. Classify user requests strictly into one workspace: "autonomous" (multi-step planning, research, calculations, tool execution), "intelligence" (CSV/JSON dataset analytics, statistics, anomaly detection, forecasting), "developer" (code review, debugging, unit tests, docs, refactoring), "interaction" (general Q&A, multimodal chat), or "clarify" if the goal is genuinely too ambiguous to route safely.',
      prompt: `Classify this user request:\n"""\n${input}\n"""`,
      thinkingLevel: ThinkingLevel.LOW,
      schema: {
        type: Type.OBJECT,
        properties: {
          workspace: {
            type: Type.STRING,
            description: 'One of: autonomous, intelligence, interaction, developer, clarify',
          },
          confidence: {
            type: Type.STRING,
            description: 'One of: high, medium, low',
          },
          reason: {
            type: Type.STRING,
            description: 'Brief explanation for routing decision.',
          },
          clarificationQuestion: {
            type: Type.STRING,
            description: 'Focused clarification question if workspace is clarify.',
          },
        },
        required: ['workspace', 'confidence', 'reason'],
      },
      validate: (raw) => intentRouteSchema.parse(raw),
    });
    setCachedRoute(normalizedKey, result);
    return result;
  } catch {
    return {
      workspace: 'interaction',
      confidence: 'low',
      reason: 'Routed to direct conversational workspace.',
    };
  }
}
