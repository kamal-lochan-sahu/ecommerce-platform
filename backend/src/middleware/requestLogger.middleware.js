import { randomUUID } from 'node:crypto';
import logger from '../utils/logger.js';

// Production request log (Round 5, Group 9D).
// One line only for requests that FAILED (status >= 400) or were SLOW, so Render's
// short free-tier log stays readable. /health is skipped. The query string is never
// logged (it can contain emails or tokens). X-Request-Id lets you match a customer's
// screenshot to a log line.

export const SLOW_MS = 1500;

export const requestLogger = (req, res, next) => {
  const started = process.hrtime.bigint();
  req.id = randomUUID().slice(0, 8);
  res.setHeader('X-Request-Id', req.id);

  res.on('finish', () => {
    const path = req.originalUrl.split('?')[0];
    if (path === '/health') return;
    const ms = Number(process.hrtime.bigint() - started) / 1e6;
    if (res.statusCode < 400 && ms < SLOW_MS) return;

    const line = `[${req.id}] ${req.method} ${path} ${res.statusCode} ${Math.round(ms)}ms`;
    if (res.statusCode >= 500) logger.error(line);
    else logger.warn(ms >= SLOW_MS ? `${line} (slow)` : line);
  });

  next();
};
