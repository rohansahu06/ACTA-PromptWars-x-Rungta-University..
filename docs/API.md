# ACTA API Reference (`/api/v1`)

All endpoints return JSON (except binary PDF and image download endpoints). Validation errors return `400`, missing resources `404`, rate limits `429`, missing server API key `503`, billing-gated models `402`, and upstream Gemini errors `502`/`504`.

## Health & Intent Routing

- `GET /api/v1/health` — Returns `{ status: "ok", service, timestamp, geminiConfigured, model, persistenceMode }`.
- `POST /api/v1/route` — Body `{ input: string }`. Classifies request into `autonomous | intelligence | interaction | developer | clarify`.

## Autonomous Execution

- `POST /api/v1/agent/execute` — Body `{ goal: string, requireApprovalForExternalActions?: boolean, datasetId?: string }`. Runs Goal Analysis + Planning and starts bounded execution. Returns `201 { session }`.
- `GET /api/v1/agent/:sessionId` — Returns current `{ session }` including live tasks, tool execution records, adaptations, and final report.
- `POST /api/v1/agent/:sessionId/approve` — Body `{ approved: boolean, note?: string }`. Resumes or cancels a session in `AWAITING_APPROVAL`.
- `POST /api/v1/agent/:sessionId/cancel` — Cancels a running session and generates a partial/cancelled final report.
- `GET /api/v1/agent/:sessionId/report` — Returns `{ report }` when generated.
- `GET /api/v1/agent/:sessionId/report/pdf` — Generates and serves the session execution report as a formatted PDF (`?view=1` for inline preview).

## Intelligence & Prediction

- `POST /api/v1/intelligence/upload` — Body `{ datasetName, format: "csv" | "json", content }`. Validates, parses, and returns `datasetId` + column profiles.
- `POST /api/v1/intelligence/analyze` — Body `{ datasetName, format, content, groupColumn?, valueColumn?, includeAiInterpretation? }`. Computes deterministic stats, anomalies, OLS forecast, and optional Gemini interpretation.
- `POST /api/v1/intelligence/forecast` — Body `{ datasetName, format, content, targetColumn, horizon? }`. Computes OLS forecast and explicit limitations for `targetColumn`.

## Human-AI Interaction (Chat, Vision, Documents, Images)

- `GET /api/v1/interaction/history` — Returns persisted `{ messages }`.
- `DELETE /api/v1/interaction/history` — Clears persisted chat history.
- `POST /api/v1/interaction/chat` — Body `{ message, history? }`. Handles conversational chat, automatic Markdown-to-PDF compilation for PDF prompts, and image generation prompts. Returns `{ userMessage, assistantMessage }`.
- `POST /api/v1/interaction/vision` — Body `{ prompt, mimeType: "image/png" | "image/jpeg" | "image/webp", imageBase64, imageName? }`.
- `POST /api/v1/interaction/document` — Body `{ prompt, fileName, mimeType, fileBase64?, textContent? }`. Supports PDFs, code files, Markdown, and text documents.

## Documents & Generated Images

- `POST /api/v1/documents/pdf` — Body `{ title, subtitle?, content, fileName?, sources? }`. Compiles Markdown to a downloadable PDF artifact (`201 { pdf }`).
- `GET /api/v1/documents/pdf/:pdfId` — Serves stored PDF binary (`?view=1` for inline preview).
- `POST /api/v1/images/generate` — Body `{ prompt, aspectRatio?: "1:1" | "16:9" | "9:16" | "4:3" | "3:4", quality?: "standard" | "hd", recordInHistory?: boolean }`. Generates an image via Gemini (`201 { image, userMessage?, assistantMessage? }`).
- `GET /api/v1/images/:imageId` — Serves stored image binary (`?download=1` for attachment disposition).

## Real-Time Live Voice WebSocket

- `WS /api/v1/live?voice=Zephyr|Kore|Puck|Charon|Fenrir` — Bidirectional 16kHz PCM audio input / 24kHz PCM audio output bridged server-side to Gemini Live API (`gemini-4-live`) with automatic VAD, interruption support, shared conversation memory, and live tool execution (`run_quick_research`, `calculate_math`, `start_autonomous_task`, `check_autonomous_task`, `run_developer_assistant`, `generate_pdf`). *(Requires persistent Node/Cloud Run server runtime; not supported on stateless serverless platforms.)*

## Developer Tools & History

- `POST /api/v1/developer/:operation` (`review | debug | tests | docs | refactor`) — Body `{ language, fileName?, code, errorMessage?, context? }`.
- `GET /api/v1/history` — Returns `{ executions, analyses, developerReviews, stats }`.
