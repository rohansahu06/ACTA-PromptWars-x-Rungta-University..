# ACTA — Autonomous Intelligence & Execution Platform

**Think. Decide. Execute.**

ACTA is an autonomous AI agent platform built with **Google Gemini** (`@google/genai`), React 19, TypeScript, and Express. Developed for **PromptWars × Rungta University**, ACTA unifies goal-driven autonomous execution, real-time native voice conversation (`gemini-4-live`), deterministic dataset intelligence, multimodal document/image workflows, PDF report compilation, and software engineering tooling in a single full-stack workbench.

---

## Problem Statement

Most AI interfaces operate as passive single-turn chatbots that return unverified text checklists without executing real operations or checking intermediate results. Complex real-world tasks require:

1. Structured decomposition into dependency-aware steps.
2. Strict tool allowlisting and schema-validated backend execution.
3. Result observation, bounded retries, and adaptive replanning on failure.
4. Human approval gates for sensitive actions.
5. Verifiable outputs—downloadable PDFs, generated visuals, grounded citations, and audit logs.

ACTA addresses this by routing every workspace through a shared Express + TypeScript intelligence engine backed by server-side Gemini models and deterministic computation engines.

---

## Key Features & Capabilities

### 1. Autonomous Execution Engine (`/autonomous`)
- **8-Stage Agent Lifecycle:** Goal Analysis → Dependency Planning → Optional User Approval Gate (`AWAITING_APPROVAL`) → Gemini Function Calling → Validated Tool Execution → Outcome Evaluation → Adaptive Replanning → Final Execution Report.
- **Allowlisted Backend Tools:**
  - `web_research`: Public web research with Google Search grounding (`googleSearch`) and verified source URLs.
  - `calculate`: Safe recursive-descent math evaluator (arithmetic, exponents, roots, rounding, logarithms) with zero `eval()` or `Function()`.
  - `manage_tasks`: Dynamic runtime task graph updates (`add_task`, `skip_task`, `update_note`).
  - `analyze_dataset`: Executes deterministic statistics, anomaly checks, and forecasting on uploaded datasets.
  - `generate_report`: Compiles verified findings, failed/skipped tasks, sources, and limitations into structured reports exportable as Markdown or PDF.

### 2. Real-Time Gemini 4 Live Voice (`/voice` & Composer Drawer)
- **Native Bidirectional Audio:** Powered by `gemini-4-live` over WebSockets (`/api/v1/live`) streaming 16kHz PCM microphone audio in and 24kHz PCM speech out via `AudioWorkletNode` (with `ScriptProcessorNode` fallback).
- **Voice Activity Detection & Interruption:** Automatic turn-taking and instant barge-in playback interruption.
- **Multilingual Fluency:** Natural conversations and code-switching across **English**, **Hindi**, and **Hinglish**.
- **Voice-to-Tool Execution:** Triggers `run_quick_research`, `calculate_math`, `start_autonomous_task`, `check_autonomous_task`, `run_developer_assistant`, and `generate_pdf` mid-conversation while syncing transcripts into shared memory.

### 3. Multimodal Interaction, PDFs & AI Image Generation (`/`, `/interaction`)
- **Universal File Support:** Drag-and-drop, paste from clipboard, or browse PDFs, images (`PNG`, `JPEG`, `WEBP`), `CSV`/`JSON` datasets, and code/Markdown/text files.
- **Real Downloadable PDFs:** Server-side `pdfkit` PDF engine converts Markdown reports and chat outputs into branded A4 PDFs with inline preview and download (`/api/v1/documents/pdf/:pdfId`).
- **Prompt-to-Image Generation:** Generates custom images via `gemini-3.1-flash-lite-image` (Standard) or `gemini-nano-banana-3` (HD) with selectable aspect ratios (`1:1`, `16:9`, `9:16`, `4:3`, `3:4`) and inline download cards (`/api/v1/images/generate`). *(Requires a billing-enabled Gemini API key.)*

### 4. Intelligence & Prediction (`/intelligence`)
- **Deterministic Backend Analytics:** Parses CSV and JSON datasets to compute column profiles, missing/duplicate cell audits, summary statistics (`count`, `sum`, `mean`, `median`, `min`, `max`, `stdDev`), grouped aggregations, and z-score anomalies without consuming LLM tokens on arithmetic.
- **OLS Linear Trend Forecasting:** Projects multi-step linear trends with 95% confidence bounds and explicit refusal on datasets with fewer than 5 numeric observations.
- **Gemini Interpretation:** Adds grounded executive observations over verified metrics.

### 5. Developer Studio & Brand Identity (`/developer`, `/brand`, `/history`)
- **Static Engineering Workflows:** Code review, root-cause debugging, unit test synthesis, documentation generation, and refactoring without executing untrusted user code.
- **Execution History & Brand Showcase:** Inspect historical agent runs, dataset analyses, and ACTA's interactive geometric brand system (`/brand`).

---

## Architecture Overview

```text
┌──────────────────────────────────────────────────────────────────────┐
│                       React 19 + Vite SPA (src/)                     │
│  Home · Autonomous · Intelligence · Interaction · Live Voice · Dev   │
└───────────────────┬──────────────────────────────┬───────────────────┘
                    │ HTTPS REST (/api/v1/*)       │ WSS (/api/v1/live)
                    │ resolved via VITE_API_BASE_URL │ VITE_WS_BASE_URL
                    ▼                              ▼
┌─────────────────────────────────┐  ┌─────────────────────────────────┐
│  Express 4 Backend / Vercel API │  │   Node WebSocket Live Bridge    │
│  server/src/app.ts + api/index  │  │   server/src/services/live.ts   │
│  · Zod Validation & Rate Limit  │  │   · 16kHz/24kHz PCM Streaming   │
│  · Agent Orchestrator (8-stage) │  │   · Server VAD & Barge-in       │
│  · Deterministic Stats & PDFKit │  │   · Tool Execution Dispatch     │
└───────────────────┬─────────────┘  └────────────────┬────────────────┘
                    │                                 │
                    └───────────────┬─────────────────┘
                                    ▼
                 ┌─────────────────────────────────────┐
                 │    Google GenAI SDK (@google/genai) │
                 │  · gemini-4-hydrogen (Core/Vision)  │
                 │  · gemini-3.1-flash-lite (Fallback) │
                 │  · gemini-4-live (Native Audio)     │
                 │  · gemini-3.1-flash-lite-image      │
                 │  · gemini-nano-banana-3             │
                 │  · Google Search Grounding          │
                 └─────────────────────────────────────┘
```

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) and [GOOGLE_INTEGRATIONS.md](GOOGLE_INTEGRATIONS.md) for deeper technical details.

---

## Technology Stack

| Layer | Technologies |
|---|---|
| **Frontend** | React 19, TypeScript, Vite 8, Tailwind CSS v4, React Router v7, Motion, Lucide Icons |
| **Backend** | Node.js 22+, Express 4, `tsx`, WebSockets (`ws`), Zod v4, `pdfkit`, `dotenv` |
| **AI & Google Ecosystem** | `@google/genai`, Gemini 4 Hydrogen, Gemini 3.1 Flash Lite, Gemini 4 Live, Gemini Image Models, Google Search Grounding |
| **Testing & CI** | Vitest, `tsc --noEmit`, `esbuild`, GitHub Actions |
| **Deployment** | Vercel (SPA + Serverless REST API via `api/index.ts`), Node.js / Google Cloud Run (Full-stack + Live Voice WebSockets) |

---

## Project Structure

```text
├── api/
│   └── index.ts                       # Vercel serverless handler forwarding /api/* to Express
├── docs/                              # Architecture, API, Security, and Demo guides
├── public/                            # Static favicon assets
├── server/
│   └── src/
│       ├── agent/                     # Goal analyzer & planner, orchestrator, evaluator, replanner
│       ├── config/env.ts              # Environment parsing, model allowlist, Vercel /tmp fallback
│       ├── middleware/                # Error handler & sliding-window rate limiter
│       ├── modules/
│       │   ├── developer/             # Static code review, debug, tests, docs, refactor
│       │   ├── intelligence/          # Deterministic CSV/JSON analytics & OLS forecast
│       │   └── interaction/           # Chat, PDF compilation, image gen, vision & docs
│       ├── routes/v1.routes.ts        # Versioned /api/v1 endpoints
│       ├── schemas/validation.ts      # Zod payload schemas & prompt-injection guards
│       ├── services/                  # Gemini client, Live Voice, PDF, Image, Router, Persistence
│       ├── tools/                     # Allowlisted agent tools & safe calculator parser
│       └── utils/logger.ts            # Structured JSON logger with secret redaction
├── src/
│   ├── assets/images/                 # Editorial hero visuals
│   ├── components/                    # AppShell, Logos, PDF/Image cards, LiveVoiceWorkspace
│   ├── features/                      # Home, Autonomous, Intelligence, Interaction, Voice, Developer, History, Brand
│   ├── hooks/useGeminiLiveVoice.ts    # AudioWorklet mic capture & bidirectional PCM playback hook
│   ├── services/api.ts                # Typed API client with VITE_API_BASE_URL / VITE_WS_BASE_URL resolution
│   ├── shared/types.ts                # End-to-end TypeScript contracts
│   └── utils/fileAttachment.ts        # Universal file/paste/drop parser
├── tests/                             # Vitest unit & integration test suites
├── .github/                           # CI workflow, PR template, and Issue templates
├── .env.example                       # Safe environment variable reference
├── server.ts                          # Full-stack Node + Vite + WebSocket server (port 3000)
└── vercel.json                        # Vercel build, function bundling, and rewrite configuration
```

---

## Installation & Local Development

### Prerequisites
- **Node.js** `20+` (`22` recommended) and **npm**
- A **Google Gemini API key** from Google AI Studio *(required for live AI features; deterministic unit/integration tests run without a key)*

### Steps
1. **Clone the repository:**
   ```bash
   git clone https://github.com/rohansahu06/ACTA-PromptWars-x-Rungta-University.git
   cd ACTA-PromptWars-x-Rungta-University
   ```
2. **Install dependencies:**
   ```bash
   npm install
   ```
3. **Configure environment variables:**
   ```bash
   cp .env.example .env
   ```
   Open `.env` and set `GEMINI_API_KEY`.
4. **Start the local server:**
   ```bash
   npm run dev
   ```
   Open `http://localhost:3000`.

### Production Local Run
```bash
npm run build
npm start
```

---

## Environment Variables

Defined in [`.env.example`](.env.example):

| Variable | Required | Default | Description |
|---|---|---|---|
| `GEMINI_API_KEY` | Yes (for AI) | — | Server-side Gemini API key (`process.env.GEMINI_API_KEY`). Never expose to client code. |
| `GEMINI_MODEL` | No | `gemini-4-hydrogen` | Primary Gemini model ID override. |
| `PORT` | No | `3000` | HTTP + WebSocket port for `server.ts`. |
| `APP_URL` | No | `http://localhost:3000` | Public application URL. |
| `ALLOWED_ORIGIN` | No | — | Comma-separated CORS origin allowlist (Vercel preview/prod origins are auto-included on Vercel). |
| `ACTA_DATA_DIR` | No | `.data` (`/tmp/.data` on Vercel) | Directory for persisted JSON state, PDFs, and generated images. |
| `VITE_API_BASE_URL` | No | `""` (same-origin) | Optional external backend base URL for REST calls when frontend and backend are hosted separately. |
| `VITE_WS_BASE_URL` | No | `""` (same-origin) | Optional external WebSocket origin (`wss://...`) for Live Voice (`/api/v1/live`). |

---

## API Endpoints (`/api/v1`)

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/api/v1/health` | Service status, model name, and key configuration boolean (no secrets). |
| `POST` | `/api/v1/route` | Classifies natural language input into target workspace. |
| `POST` | `/api/v1/agent/execute` | Starts an autonomous multi-step agent execution session. |
| `GET` | `/api/v1/agent/:sessionId` | Retrieves live session tasks, tool records, and final report. |
| `POST` | `/api/v1/agent/:sessionId/approve` | Approves or rejects a pending `AWAITING_APPROVAL` action. |
| `POST` | `/api/v1/agent/:sessionId/cancel` | Cancels an active execution session safely. |
| `GET` | `/api/v1/agent/:sessionId/report` | Returns structured execution report JSON. |
| `GET` | `/api/v1/agent/:sessionId/report/pdf` | Compiles and streams session report PDF (`?view=1` for inline preview). |
| `POST` | `/api/v1/intelligence/upload` | Validates and profiles CSV/JSON datasets. |
| `POST` | `/api/v1/intelligence/analyze` | Computes stats, anomalies, OLS forecast, and optional AI insights. |
| `POST` | `/api/v1/intelligence/forecast` | Runs standalone OLS linear trend forecasting. |
| `GET` / `DELETE` | `/api/v1/interaction/history` | Reads or clears shared conversation history. |
| `POST` | `/api/v1/interaction/chat` | Conversational chat with automatic PDF or image generation detection. |
| `POST` | `/api/v1/interaction/vision` | Multimodal image inspection (`PNG`, `JPEG`, `WEBP`). |
| `POST` | `/api/v1/interaction/document` | PDF, Markdown, and code/text document analysis. |
| `POST` | `/api/v1/documents/pdf` | Generates a downloadable Markdown-to-PDF artifact. |
| `GET` | `/api/v1/documents/pdf/:pdfId` | Serves stored PDF binary (`?view=1` for inline preview). |
| `POST` | `/api/v1/images/generate` | Generates AI images (`standard` or `hd` quality, selectable aspect ratio). |
| `GET` | `/api/v1/images/:imageId` | Serves generated image binary (`?download=1` for attachment download). |
| `POST` | `/api/v1/developer/:operation` | Runs static `review`, `debug`, `tests`, `docs`, or `refactor`. |
| `GET` | `/api/v1/history` | Returns execution, dataset analysis, and developer review history. |
| `WS` | `/api/v1/live` | Bidirectional audio WebSocket bridged to `gemini-4-live` (Node/Cloud Run). |

Full request/response details are documented in [docs/API.md](docs/API.md).

---

## Testing

```bash
npm run lint     # TypeScript type-checking (tsc --noEmit)
npm test         # Vitest unit & integration tests (vitest run)
npm run build    # Vite production frontend bundle
```

All automated tests run without requiring a private `GEMINI_API_KEY` and verify Express routing, Vercel serverless URL restoration, Zod validation, prompt-injection rejection, deterministic math/analytics, PDF binary creation, and image storage guards.

---

## Deployment

### Option A: Google Cloud Run (Recommended Full-Stack Runtime)
Running ACTA on Google Cloud Run (`npm run build` followed by `npm start` via `server.ts`) serves the React SPA, all `/api/v1/*` REST routes, and persistent WebSocket Live Voice (`/api/v1/live`) from a single origin on `0.0.0.0:$PORT`:

1. Set `GEMINI_API_KEY` in Cloud Run environment variables / secrets (`GEMINI_MODEL=gemini-4-hydrogen` optional).
2. Build Command: `npm run build`
3. Start Command: `npm start`
4. Verify `GET /api/v1/health` returns `{ "status": "ok", "geminiConfigured": true }`.

### Option B: Vercel (Frontend + Serverless REST API)
ACTA includes `vercel.json` and `api/index.ts` to deploy the Vite frontend and all `/api/v1/*` REST endpoints together on Vercel:

1. Import `rohansahu06/ACTA-PromptWars-x-Rungta-University` into Vercel with Root Directory `.`, Build Command `npm run build`, and Output Directory `dist`.
2. Add environment variables in **Vercel Project → Settings → Environment Variables**:
   - `GEMINI_API_KEY` (required)
   - `GEMINI_MODEL` = `gemini-4-hydrogen` (optional)
   - `ALLOWED_ORIGIN` = `https://your-vercel-domain.vercel.app` (recommended)
   - Optional Live Voice bridge: set `VITE_WS_BASE_URL=wss://<your-cloud-run-host>` on Vercel and `ALLOWED_ORIGIN=https://<your-vercel-domain>` on Cloud Run.
3. Deploy. All `/api/:path*` traffic is routed to `api/index.ts` via `vercel.json` while preserving the original `/api/v1/...` path and query string.

### Serverless Runtime Notes
- **Live Voice WebSockets (`/api/v1/live`):** Vercel Serverless Functions do not support persistent WebSocket upgrades; deploy on Google Cloud Run (`server.ts`) or connect `VITE_WS_BASE_URL` to a Cloud Run backend.
- **Ephemeral `/tmp` Persistence:** Vercel serverless containers use `/tmp/.data`, which resets on cold starts.

---

## Security Considerations

- **Server-Only Credentials:** `GEMINI_API_KEY` is accessed strictly on the backend and never exposed to the browser bundle or `/api/v1/health`.
- **Input & Tool Validation:** All request payloads and LLM-proposed tool arguments pass strict Zod schemas (`server/src/schemas/validation.ts`) and an explicit `ALLOWED_TOOLS` allowlist.
- **WebSocket Origin & Abuse Protection:** `/api/v1/live` validates browser `Origin` headers against same-origin and `ALLOWED_ORIGIN` (rejecting cross-site hijack attempts with HTTP `403`) alongside per-IP rate and concurrency caps.
- **No Code Execution on Untrusted Input:** Calculator evaluation uses a recursive-descent parser; Developer Studio performs static analysis only.
- **Path Confinement & Secret Redaction:** PDF and image IDs validate against strict alphanumeric regexes and resolve inside confined directories (`baseDir + path.sep`); structured logs (`server/src/utils/logger.ts`) redact API keys and secrets.

See [docs/SECURITY.md](docs/SECURITY.md) for the complete security architecture.

---

## Workspaces Overview

| Route | Workspace | Core Capability |
|---|---|---|
| `/` | **Home & Unified Composer** | Natural-language intent classification, multi-file drag/drop/paste, and inline voice drawer |
| `/autonomous` | **Autonomous Execution** | 8-stage planning, human approval gates, parallel tool DAGs, replanning, and PDF reports |
| `/voice` | **Gemini 4 Live Voice** | 16kHz/24kHz native bidirectional audio, barge-in interruption, and mid-call tool triggers |
| `/intelligence` | **Intelligence & Prediction** | Deterministic CSV/JSON profiling, anomaly detection, OLS forecasting, and AI insights |
| `/interaction` | **Interaction & Media Studio** | Multimodal chat, vision inspection, PDF compilation, and image generation |
| `/developer` | **Developer Studio** | Static code review, root-cause debugging, test synthesis, docs, and refactoring |
| `/history` | **Execution History** | Persisted execution sessions, dataset audits, and developer review logs |

---

## Contributing & License

- Contributions are welcome—please read [CONTRIBUTING.md](CONTRIBUTING.md) and review [CHANGELOG.md](CHANGELOG.md).
- Licensed under the [MIT License](LICENSE).
