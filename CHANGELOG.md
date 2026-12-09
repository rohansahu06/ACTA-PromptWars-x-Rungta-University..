# Changelog

All notable changes to **ACTA — Autonomous Intelligence & Execution Platform** are documented in this file.

## [1.0.0] - 2026-12-09

### Added
- **Autonomous Execution Engine:** 8-stage goal understanding, dependency-aware task planning, Gemini function calling, bounded retries, adaptive replanning, human approval gate (`AWAITING_APPROVAL`), and verified final reporting (`server/src/agent/*`).
- **Gemini 4 Live Voice Assistant:** Real-time bidirectional WebSocket audio-to-audio bridge (`/api/v1/live`) using `gemini-4-live` with server-side VAD, interruption support, multilingual English/Hindi/Hinglish fluency, live transcription, shared memory, and tool execution (`server/src/services/live.service.ts`, `src/hooks/useGeminiLiveVoice.ts`).
- **Multimodal Document, Vision & PDF Intelligence:** Universal drag-and-drop, clipboard paste, and file browsing for PDFs, images (`PNG`/`JPEG`/`WEBP`), CSV/JSON datasets, and code/text documents (`src/utils/fileAttachment.ts`), plus `pdfkit`-backed PDF generation and serving (`/api/v1/documents/pdf`, `/api/v1/agent/:sessionId/report/pdf`).
- **AI Image Generation:** Prompt-to-image workflow via `gemini-3.1-flash-lite-image` and `gemini-nano-banana-3` with aspect ratio selection (`1:1`, `16:9`, `9:16`, `4:3`, `3:4`) and inline download cards (`POST /api/v1/images/generate`, `GET /api/v1/images/:imageId`).
- **Intelligence & Prediction Workspace:** Deterministic CSV/JSON parsing, column profiling, missing/duplicate audits, z-score anomaly detection, OLS linear forecasting with 95% bounds, and Gemini interpretation.
- **Developer Studio & Brand Identity:** Static code review, debugging, unit test synthesis, documentation, refactoring (`POST /api/v1/developer/:operation`), and interactive ACTA Brand Identity showcase (`/brand`).
- **Vercel Serverless Support & Configurable API Base URLs:** Serverless entrypoint (`api/index.ts`), `vercel.json` routing rewrites preserving `/api/*` paths, `/tmp/.data` runtime compatibility, and `VITE_API_BASE_URL` / `VITE_WS_BASE_URL` support (`src/services/api.ts`).
- **GitHub Publication & CI:** Added MIT `LICENSE`, `CONTRIBUTING.md`, `CHANGELOG.md`, GitHub issue/PR templates, and GitHub Actions CI workflow (`.github/workflows/ci.yml`).
