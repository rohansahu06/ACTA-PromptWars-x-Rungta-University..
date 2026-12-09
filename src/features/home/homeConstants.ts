import type {
  DatasetAnalysis,
  GeneratedImageArtifact,
  GeneratedPdfArtifact,
  ImageAspectRatio,
} from '../../shared/types';

export interface HeroSlide {
  src: string;
  alt: string;
  eyebrow: string;
  title: string;
  subtitle: string;
}

export const HERO_SLIDES: HeroSlide[] = [
  {
    src: `${import.meta.env.BASE_URL}src/assets/images/hero_futuristic_architecture_1796795224015.jpg`,
    alt: 'Minimal dark architectural glass atrium illuminated by cool sapphire light',
    eyebrow: 'Autonomous Intelligence',
    title: 'Think. Decide. Execute.',
    subtitle: 'Plan multi-step objectives, verify real tool outputs, and deliver structured results.',
  },
  {
    src: `${import.meta.env.BASE_URL}src/assets/images/hero_modern_workspace_1796795225202.jpg`,
    alt: 'Editorial executive engineering studio overlooking city lights at dusk',
    eyebrow: 'Research & Engineering',
    title: 'From inquiry to verified outcome.',
    subtitle: 'Grounded web research, code intelligence, and deterministic calculations in one thread.',
  },
  {
    src: `${import.meta.env.BASE_URL}src/assets/images/hero_orbital_horizon_1796795225266.jpg`,
    alt: 'Earth horizon curving into deep space with crisp solar rim lighting',
    eyebrow: 'Global Context',
    title: 'Grounded answers at orbital clarity.',
    subtitle: 'Inspect live sources, statistical anomalies, and forecast models without guesswork.',
  },
  {
    src: `${import.meta.env.BASE_URL}src/assets/images/hero_quantum_optics_1796795226100.jpg`,
    alt: 'Precision dark cobalt crystal optics refracting fine sapphire light beams',
    eyebrow: 'Multimodal Precision',
    title: 'Reason across text, data, and vision.',
    subtitle: 'Attach datasets, spreadsheets, or visual references directly into the conversation.',
  },
];

export const SUGGESTION_CHIPS = [
  {
    label: 'Research a topic',
    prompt:
      'Research Cloud Run vs Cloud Functions for an API handling 2M requests per month, calculate estimated compute cost at 200ms latency, and summarize recommendations.',
    mode: 'autonomous' as const,
  },
  {
    label: 'Build an application',
    prompt:
      'Design a production-ready TypeScript REST API architecture for a task queue service with Zod validation, retries, and clean error boundaries.',
    mode: 'chat' as const,
  },
  {
    label: 'Analyze documents',
    prompt:
      'Help me structure and analyze key operational metrics, anomalies, and cost trends from my data or documents.',
    mode: 'chat' as const,
  },
  {
    label: 'Automate a workflow',
    prompt:
      'Plan an automated release verification workflow that validates dependencies, computes rollout risk windows, and generates a deployment checklist report.',
    mode: 'autonomous' as const,
  },
  {
    label: 'Generate a report',
    prompt:
      'Calculate 5-year compound growth of a $12,000 infrastructure budget growing 14% annually and produce a structured executive report.',
    mode: 'autonomous' as const,
  },
  {
    label: 'Generate an image',
    prompt:
      'Minimalist futuristic architectural workspace at twilight with warm tungsten desk light and panoramic glass windows overlooking a dark city skyline',
    mode: 'image' as const,
  },
];

export const ASPECT_RATIOS: ImageAspectRatio[] = ['1:1', '16:9', '9:16', '4:3', '3:4'];

export type ComposerMode = 'auto' | 'autonomous' | 'chat' | 'image';

export interface ThreadItem {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  attachmentLabel?: string;
  imagePreviewUrl?: string;
  generatedPdf?: GeneratedPdfArtifact;
  generatedImage?: GeneratedImageArtifact;
  sessionId?: string;
  datasetId?: string;
  datasetAnalysis?: DatasetAnalysis;
  actionLink?: { label: string; to: string; state?: Record<string, unknown> };
  timestamp: string;
}
