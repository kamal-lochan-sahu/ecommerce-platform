import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { jsonParser, urlencodedParser } from '../src/middleware/bodyParsers.js';
import { ensureBody } from '../src/middleware/ensureBody.middleware.js';
import { rejectOperatorKeys, findUnsafeInput } from '../src/middleware/rejectOperators.middleware.js';
import errorHandler from '../src/middleware/error.middleware.js';

// Same middleware order as src/app.js, on a tiny app, so these are real HTTP tests.
const app = express();
app.use(jsonParser);
app.use(urlencodedParser);
app.use(ensureBody);
app.use(rejectOperatorKeys);
app.post('/echo', (req, res) => res.json({ ok: true, body: req.body }));
app.get('/q', (req, res) => res.json({ ok: true, query: req.query }));
app.use(errorHandler);

let server;
let base;
before(async () => {
  await new Promise((resolve) => { server = app.listen(0, resolve); });
  base = `http://localhost:${server.address().port}`;
});
after(() => server.close());

const postJson = (obj) => fetch(`${base}/echo`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: typeof obj === 'string' ? obj : JSON.stringify(obj),
});

test('normal JSON passes, including "$" inside VALUES', async () => {
  const r = await postJson({ email: 'a@b.com', note: 'costs $100', nested: { list: [1, 2, { x: 'y' }] } });
  assert.equal(r.status, 200);
  assert.equal((await r.json()).body.note, 'costs $100');
});

test('operator field names in JSON are rejected with 400', async () => {
  for (const payload of [
    { email: { $ne: '' } },
    { a: { b: { $gt: '' } } },
    { items: [{ ok: 1 }, { price: { $lt: 1 } }] },
    { $where: 'sleep(1000)' },
  ]) {
    const r = await postJson(payload);
    assert.equal(r.status, 400, JSON.stringify(payload));
    assert.equal((await r.json()).success, false);
  }
});

test('form-encoded "email[$ne]=x" is rejected', async () => {
  const r = await fetch(`${base}/echo`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: 'email[$ne]=x',
  });
  assert.equal(r.status, 400);
});

test('operator-looking query strings are rejected, normal ones pass', async () => {
  assert.equal((await fetch(`${base}/q?status[$ne]=x`)).status, 400);
  assert.equal((await fetch(`${base}/q?$where=1`)).status, 400);
  const ok = await fetch(`${base}/q?page=2&sort=price`);
  assert.equal(ok.status, 200);
});

test('absurdly deep nesting is rejected', async () => {
  let deep = { v: 1 };
  for (let i = 0; i < 30; i++) deep = { a: deep };
  assert.equal((await postJson(deep)).status, 400);
});

test('JSON bigger than the limit gets 413, a request just under it passes', async () => {
  const big = await postJson({ blob: 'x'.repeat(1_200_000) });
  assert.equal(big.status, 413);
  const fine = await postJson({ blob: 'x'.repeat(500_000) });
  assert.equal(fine.status, 200);
});

test('broken JSON gets a clean 400 (parser message is not leaked)', async () => {
  const r = await postJson('{bad json');
  assert.equal(r.status, 400);
  const j = await r.json();
  assert.equal(j.message, 'Request body is not valid JSON');
});

test('form bodies over 100 KB get 413', async () => {
  const r = await fetch(`${base}/echo`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: 'a=' + 'x'.repeat(200_000),
  });
  assert.equal(r.status, 413);
});

test('a request with no body at all still works (Express 5 ensureBody)', async () => {
  const r = await fetch(`${base}/echo`, { method: 'POST' });
  assert.equal(r.status, 200);
});

test('findUnsafeInput ignores Buffers (webhook raw bodies) and null bodies', () => {
  assert.equal(findUnsafeInput({ body: Buffer.from('{"$ne":1}'), query: {} }), null);
  assert.equal(findUnsafeInput({ body: null, query: undefined }), null);
});
