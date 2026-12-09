import type { Request, Response } from 'express';
import { createApp } from '../server/src/app.js';

const app = createApp();

export function restoreOriginalApiUrl(rawUrl: string, headers: Record<string, unknown>): string {
  const parsed = new URL(rawUrl || '/', 'http://localhost');
  const capturedPath = parsed.searchParams.get('__acta_path');
  if (capturedPath !== null) {
    parsed.searchParams.delete('__acta_path');
  }

  let pathname = parsed.pathname;

  if (pathname === '/api/index' || pathname === '/api' || pathname === '/api/') {
    if (capturedPath && capturedPath.trim()) {
      const normalized = capturedPath.trim().replace(/^\/+/, '').replace(/^api\/+/, '');
      pathname = normalized ? `/api/${normalized}` : '/api';
    } else {
      const headerPath = headers['x-vercel-original-path'] ?? headers['x-matched-path'];
      if (
        typeof headerPath === 'string' &&
        headerPath.startsWith('/api/') &&
        headerPath !== '/api/index'
      ) {
        pathname = headerPath;
      }
    }
  }

  const queryString = parsed.searchParams.toString();
  return queryString ? `${pathname}?${queryString}` : pathname;
}

export default function handler(req: Request, res: Response): void {
  req.url = restoreOriginalApiUrl(
    req.url ?? '/',
    req.headers as Record<string, unknown>,
  );
  app(req, res);
}
