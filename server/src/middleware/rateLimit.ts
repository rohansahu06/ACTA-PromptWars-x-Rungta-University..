import type { NextFunction, Request, Response } from 'express';

interface Bucket {
  count: number;
  resetAt: number;
}

export function createRateLimiter(options: {
  windowMs: number;
  maxRequests: number;
  maxBuckets?: number;
}) {
  const buckets = new Map<string, Bucket>();
  const maxBuckets = options.maxBuckets ?? 5000;

  function pruneExpired(now: number) {
    for (const [key, bucket] of buckets.entries()) {
      if (now >= bucket.resetAt) {
        buckets.delete(key);
      }
    }
    if (buckets.size >= maxBuckets) {
      const excess = buckets.size - maxBuckets + 1;
      let removed = 0;
      for (const oldestKey of buckets.keys()) {
        buckets.delete(oldestKey);
        removed += 1;
        if (removed >= excess) break;
      }
    }
  }

  return (req: Request, res: Response, next: NextFunction): void => {
    const now = Date.now();
    const key = req.ip || req.socket.remoteAddress || 'unknown';
    const current = buckets.get(key);

    if (!current || now >= current.resetAt) {
      if (!current && buckets.size >= Math.min(maxBuckets, 500)) {
        pruneExpired(now);
      }
      buckets.set(key, { count: 1, resetAt: now + options.windowMs });
      next();
      return;
    }

    if (current.count >= options.maxRequests) {
      const retryAfterSec = Math.max(1, Math.ceil((current.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      res.status(429).json({
        error: {
          code: 'RATE_LIMIT_EXCEEDED',
          message: `Too many requests. Retry in ${retryAfterSec}s.`,
        },
      });
      return;
    }

    current.count += 1;
    next();
  };
}
