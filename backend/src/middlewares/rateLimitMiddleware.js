import { env } from "../config/env.js";
import { AppError } from "../utils/AppError.js";

/**
 * Lightweight in-memory fixed-window rate limiter.
 * Stores hit counts per key and automatically purges expired windows.
 */
export const createRateLimiter = ({
  windowMs = 15 * 60 * 1000,
  max = 20,
  keyPrefix = "global",
  message = "Too many requests. Please try again later.",
  skipInTest = env.NODE_ENV === "test",
} = {}) => {
  const hits = new Map();

  const cleanupTimer = setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of hits.entries()) {
      if (entry.resetAt <= now) {
        hits.delete(key);
      }
    }
  }, Math.min(windowMs, 60_000));

  cleanupTimer.unref();

  return (req, res, next) => {
    if (skipInTest) {
      next();
      return;
    }

    const now = Date.now();
    const clientIp = req.ip || req.socket?.remoteAddress || "unknown";
    const key = `${keyPrefix}:${clientIp}`;

    let entry = hits.get(key);
    if (!entry || entry.resetAt <= now) {
      entry = { count: 0, resetAt: now + windowMs };
      hits.set(key, entry);
    }

    entry.count += 1;

    const remaining = Math.max(0, max - entry.count);
    const retryAfterSec = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));

    res.setHeader("X-RateLimit-Limit", String(max));
    res.setHeader("X-RateLimit-Remaining", String(remaining));

    if (entry.count > max) {
      res.setHeader("Retry-After", String(retryAfterSec));
      next(new AppError(message, 429));
      return;
    }

    next();
  };
};
