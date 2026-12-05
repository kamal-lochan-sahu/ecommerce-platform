import { Redis } from '@upstash/redis';
import logger from '../utils/logger.js';

// Redis (Upstash) is OPTIONAL infrastructure: shared cache and shared rate limits once the
// API runs on more than one server. The shop must work without it, so:
//   - not configured       -> say so, carry on (redis stays null)
//   - configured, reachable -> real PING first, only then say "connected"
//   - configured, down      -> warn, carry on (redis stays null); never block startup
// Callers must treat `redis === null` as "no Redis, use the fallback".

const PING_TIMEOUT_MS = 3000;

let redis = null; // live binding: importers see the value assigned by connectRedis()

const isRedisConfigured = (env = process.env) =>
  Boolean(String(env.UPSTASH_REDIS_REST_URL ?? '').trim() && String(env.UPSTASH_REDIS_REST_TOKEN ?? '').trim());

const connectRedis = async (env = process.env) => {
  if (!isRedisConfigured(env)) {
    redis = null;
    logger.info('Redis not configured (optional): shared cache / rate limits are off.');
    return null;
  }

  let timer;
  try {
    const client = new Redis({
      url: String(env.UPSTASH_REDIS_REST_URL).trim(),
      token: String(env.UPSTASH_REDIS_REST_TOKEN).trim(),
      retry: { retries: 1, backoff: () => 200 },
    });
    await Promise.race([
      client.ping(),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(`ping timed out after ${PING_TIMEOUT_MS} ms`)), PING_TIMEOUT_MS);
        if (timer.unref) timer.unref();
      }),
    ]);
    redis = client;
    logger.info('Redis (Upstash) connected');
    return client;
  } catch (error) {
    redis = null;
    logger.warn(`Redis unreachable, continuing without it: ${error.message}`);
    return null;
  } finally {
    clearTimeout(timer);
  }
};

export { connectRedis, isRedisConfigured, redis };
