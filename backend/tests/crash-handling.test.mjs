import test, { before, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import express from 'express';
import ApiError from '../src/utils/ApiError.js';
import errorHandler from '../src/middleware/error.middleware.js';
import { requestLogger } from '../src/middleware/requestLogger.middleware.js';
import { notFoundHandler } from '../src/middleware/notFound.middleware.js';
import { createShutdown, installProcessGuards } from '../src/utils/processGuards.js';

const quietLogger = () => {
  const calls = { info: [], warn: [], error: [] };
  return { calls, info: (...a) => calls.info.push(a), warn: (...a) => calls.warn.push(a), error: (...a) => calls.error.push(a) };
};

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------- shutdown
test('shutdown: closes the server, closes resources, exits 0 - and only once', async () => {
  const log = quietLogger();
  let closed = 0;
  let resources = 0;
  let exitCode = null;
  let exits = 0;
  const server = { close(cb) { closed++; setImmediate(cb); } };
  const shutdown = createShutdown({
    server, logger: log, closeResources: async () => { resources++; },
    exit: (c) => { exits++; exitCode = c; },
  });
  shutdown('SIGTERM');
  shutdown('SIGTERM'); // second call must be ignored
  await wait(20);
  assert.equal(closed, 1);
  assert.equal(resources, 1);
  assert.equal(exits, 1);
  assert.equal(exitCode, 0);
});

test('shutdown: a failing resource close is logged but we still exit', async () => {
  const log = quietLogger();
  let exitCode = null;
  const server = { close(cb) { setImmediate(cb); } };
  createShutdown({
    server, logger: log, closeResources: async () => { throw new Error('mongo gone'); },
    exit: (c) => { exitCode = c; },
  })('SIGTERM');
  await wait(20);
  assert.equal(exitCode, 0);
  assert.ok(log.calls.error.some((a) => String(a[0]).includes('error while closing resources')));
});

test('shutdown: if requests never finish, it forces exit after the timeout', async () => {
  const log = quietLogger();
  let exitCode = null;
  const server = { close() { /* never calls back: a stuck request */ } };
  createShutdown({ server, logger: log, closeResources: async () => {}, exit: (c) => { exitCode = c; }, timeoutMs: 30 })('SIGTERM');
  await wait(80);
  assert.equal(exitCode, 1);
});

test('process guards: unhandledRejection is logged without exiting; uncaughtException shuts down with 1', async () => {
  const log = quietLogger();
  const proc = new EventEmitter();
  let exitCode = null;
  const server = { close(cb) { setImmediate(cb); } };
  installProcessGuards({ logger: log, server, closeResources: async () => {}, proc, exit: (c) => { exitCode = c; } });

  proc.emit('unhandledRejection', new Error('background email failed'));
  await wait(10);
  assert.equal(exitCode, null);
  assert.ok(log.calls.error.some((a) => a[0] === '[unhandledRejection]'));

  proc.emit('uncaughtException', new Error('boom'));
  await wait(20);
  assert.equal(exitCode, 1);
});

test('process guards: SIGTERM triggers a clean exit 0', async () => {
  const log = quietLogger();
  const proc = new EventEmitter();
  let exitCode = null;
  const server = { close(cb) { setImmediate(cb); } };
  installProcessGuards({ logger: log, server, closeResources: async () => {}, proc, exit: (c) => { exitCode = c; } });
  proc.emit('SIGTERM');
  await wait(20);
  assert.equal(exitCode, 0);
});

// ------------------------------------------------- HTTP level (real requests)
const app = express();
app.use(requestLogger);
app.get('/ok', (req, res) => res.json({ ok: true }));
app.get('/health', (req, res) => res.status(500).json({ x: 1 })); // even a failing /health is not logged
app.get('/bad', (req, res) => { throw new ApiError(400, 'bad input'); });
app.get('/boom', () => { throw new Error('secret db path /srv/app/db.js exploded'); });
app.get('/apierr500', () => { throw new ApiError(500, 'Invoice engine is down'); });
app.use(notFoundHandler);
app.use(errorHandler);

let server;
let base;
before(async () => {
  await new Promise((resolve) => { server = app.listen(0, resolve); });
  base = `http://localhost:${server.address().port}`;
});
after(() => server.close());

const withEnv = async (nodeEnv, fn) => {
  const old = process.env.NODE_ENV;
  process.env.NODE_ENV = nodeEnv;
  try { return await fn(); } finally { process.env.NODE_ENV = old; }
};

test('unknown URL -> JSON 404 (not an HTML page)', async () => {
  const r = await fetch(`${base}/nope`);
  assert.equal(r.status, 404);
  assert.equal((await r.json()).message, 'Route not found');
});

test('production: unexpected 500 hides internals, gives a requestId, and is logged with stack', async () => {
  await withEnv('production', async () => {
    const errSpy = mock.method(console, 'error', () => {});
    const r = await fetch(`${base}/boom?token=SECRET123`);
    const j = await r.json();
    const logged = errSpy.mock.calls.map((c) => c.arguments.join(' ')).join('\n');
    errSpy.mock.restore();

    assert.equal(r.status, 500);
    assert.equal(j.message, 'Internal Server Error');
    assert.ok(!JSON.stringify(j).includes('secret db path'));
    assert.match(j.requestId, /^[0-9a-f]{8}$/);
    assert.equal(r.headers.get('x-request-id'), j.requestId);
    assert.ok(logged.includes('GET /boom'), 'log has method + path');
    assert.ok(logged.includes('secret db path'), 'log keeps the real reason');
    assert.ok(!logged.includes('SECRET123'), 'query string is never logged');
  });
});

test('development: the real message is still shown', async () => {
  await withEnv('development', async () => {
    const errSpy = mock.method(console, 'error', () => {});
    const r = await fetch(`${base}/boom`);
    errSpy.mock.restore();
    assert.ok((await r.json()).message.includes('secret db path'));
  });
});

test('an ApiError you throw yourself keeps its message, even as a 500', async () => {
  await withEnv('production', async () => {
    const errSpy = mock.method(console, 'error', () => {});
    const r = await fetch(`${base}/apierr500`);
    errSpy.mock.restore();
    assert.equal(r.status, 500);
    assert.equal((await r.json()).message, 'Invoice engine is down');
  });
});

test('4xx stays a normal client error: message kept, no requestId noise', async () => {
  const warnSpy = mock.method(console, 'warn', () => {});
  const r = await fetch(`${base}/bad`);
  const logged = warnSpy.mock.calls.map((c) => c.arguments.join(' ')).join('\n');
  warnSpy.mock.restore();
  const j = await r.json();
  assert.equal(r.status, 400);
  assert.equal(j.message, 'bad input');
  assert.equal(j.requestId, undefined);
  assert.ok(logged.includes('GET /bad 400'));
});

test('request log: fast 2xx and /health are silent', async () => {
  const warnSpy = mock.method(console, 'warn', () => {});
  const errSpy = mock.method(console, 'error', () => {});
  await fetch(`${base}/ok`);
  await fetch(`${base}/health`);
  await wait(30);
  const n = warnSpy.mock.calls.length + errSpy.mock.calls.length;
  warnSpy.mock.restore();
  errSpy.mock.restore();
  assert.equal(n, 0);
});
