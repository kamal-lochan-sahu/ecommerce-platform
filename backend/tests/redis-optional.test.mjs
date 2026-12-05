import test from 'node:test';
import assert from 'node:assert/strict';
import * as redisModule from '../src/config/redis.js';

// Round 6 / B1: Redis (Upstash) is optional and must never block or crash startup.
// Before: connectRedis() printed "Connected" even with empty keys and never checked anything.

test('not configured -> returns null, redis stays null, nothing throws', async () => {
  assert.equal(redisModule.isRedisConfigured({}), false);
  assert.equal(await redisModule.connectRedis({}), null);
  assert.equal(redisModule.redis, null);
});

test('only one of URL / TOKEN counts as NOT configured', async () => {
  assert.equal(redisModule.isRedisConfigured({ UPSTASH_REDIS_REST_URL: 'https://x.upstash.io' }), false);
  assert.equal(redisModule.isRedisConfigured({ UPSTASH_REDIS_REST_TOKEN: 't' }), false);
  assert.equal(redisModule.isRedisConfigured({ UPSTASH_REDIS_REST_URL: '  ', UPSTASH_REDIS_REST_TOKEN: 't' }), false);
  assert.equal(redisModule.isRedisConfigured({ UPSTASH_REDIS_REST_URL: 'https://x.upstash.io', UPSTASH_REDIS_REST_TOKEN: 't' }), true);
  assert.equal(await redisModule.connectRedis({ UPSTASH_REDIS_REST_URL: 'https://x.upstash.io' }), null);
});

test('configured but unreachable -> warns, returns null quickly, server can still start', async () => {
  const started = Date.now();
  const result = await redisModule.connectRedis({
    UPSTASH_REDIS_REST_URL: 'http://127.0.0.1:9', // nothing listens here
    UPSTASH_REDIS_REST_TOKEN: 'x',
  });
  assert.equal(result, null);
  assert.equal(redisModule.redis, null);
  assert.ok(Date.now() - started < 6000, 'startup must not hang on a dead Redis');
});
