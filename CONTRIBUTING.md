# Contributing to ACTA

Thank you for your interest in contributing to **ACTA — Autonomous Intelligence & Execution Platform**!

## Development Setup

1. Fork and clone the repository:
   ```bash
   git clone https://github.com/rohansahu06/ACTA-PromptWars-x-Rungta-University.git
   cd ACTA-PromptWars-x-Rungta-University
   ```
2. Install dependencies:
   ```bash
   npm ci
   ```
3. Configure local environment variables:
   ```bash
   cp .env.example .env
   ```
   Set `GEMINI_API_KEY` inside `.env` (never commit `.env` or API keys).
4. Start the local full-stack development server:
   ```bash
   npm run dev
   ```

## Engineering Standards

- **TypeScript Strictness:** Keep shared contracts in `src/shared/types.ts` aligned across frontend and backend, and ensure `npm run lint` (`tsc --noEmit`) passes cleanly.
- **Validation & Security:** All backend API inputs and AI tool arguments must use Zod schemas (`server/src/schemas/validation.ts`). Never call Gemini APIs from frontend browser code, never expose secrets, and never use `eval()`/`Function()` on untrusted inputs.
- **Real Execution Over Mocks:** New backend features and tools must integrate real execution logic rather than hardcoded placeholder outputs.
- **Testing:** Add unit or integration tests under `tests/` for new endpoints, tools, or schemas, and verify `npm test` passes without requiring external API keys for baseline CI checks.

## Verification Checklist Before Opening a PR

Run all checks locally before submitting a pull request:

```bash
npm run lint
npm test
npm run build
```

1. Keep pull requests focused and describe what changed and why.
2. Update `README.md` or `docs/` if you add or modify endpoints, environment variables, or architecture behavior.
3. Confirm no `.env` files, build outputs (`dist/`), or local runtime data (`.data/`) are staged.
