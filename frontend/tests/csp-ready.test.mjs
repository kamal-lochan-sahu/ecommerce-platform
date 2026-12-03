// Round 5 Group 9E: the app must not need 'unsafe-eval', and the CSP must allow the Inter font hosts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Runs a tiny script in a fresh Node process, counting calls to `new Function`.
const countFunctionCalls = (configFirst) => {
  const code = `
    let n = 0;
    const Real = globalThis.Function;
    globalThis.Function = new Proxy(Real, { construct(t, a, nt) { n++; return Reflect.construct(t, a, nt); } });
    ${configFirst ? `await import(${JSON.stringify(path.join(root, 'src/utils/zodConfig.js'))});` : ''}
    const { z } = await import('zod');
    const s = z.object({ email: z.string().email(), password: z.string().min(6) });
    const good = s.safeParse({ email: 'a@b.com', password: 'secret1' }).success;
    const bad = s.safeParse({ email: 'nope', password: '1' }).success;
    console.log(JSON.stringify({ n, good, bad }));
  `;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', code], { cwd: root, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout.trim().split('\n').pop());
};

test('control: plain Zod does call new Function (so the test below means something)', () => {
  const r = countFunctionCalls(false);
  assert.ok(r.n > 0);
});

test('with zodConfig.js Zod never calls new Function, and validation is unchanged', () => {
  const r = countFunctionCalls(true);
  assert.equal(r.n, 0);
  assert.equal(r.good, true);
  assert.equal(r.bad, false);
});

test('main.jsx imports zodConfig before anything else', () => {
  const lines = readFileSync(path.join(root, 'src/main.jsx'), 'utf8').split('\n').filter((l) => l.startsWith('import '));
  assert.match(lines[0], /zodConfig/);
});

test('vercel.json: CSP allows the Inter font hosts (and nothing wider)', () => {
  const v = JSON.parse(readFileSync(path.join(root, 'vercel.json'), 'utf8'));
  const h = v.headers[0].headers;
  const csp = h.find((x) => x.key === 'Content-Security-Policy').value;
  assert.match(csp, /style-src 'self' 'unsafe-inline' https:\/\/fonts\.googleapis\.com;/);
  assert.match(csp, /font-src 'self' data: https:\/\/fonts\.gstatic\.com;/);
  assert.ok(!csp.includes("'unsafe-eval'"));
});

test('vercel.json: a missing /assets/ file is not rewritten to index.html', () => {
  const v = JSON.parse(readFileSync(path.join(root, 'vercel.json'), 'utf8'));
  const last = v.rewrites[v.rewrites.length - 1];
  assert.equal(last.destination, '/index.html');
  const re = new RegExp('^' + last.source + '$');
  assert.ok(!re.test('/assets/gone-abc123.js'));
  assert.ok(re.test('/products'));
  assert.ok(re.test('/orders/abc'));
});

test('vercel.json: the CSP is ENFORCED (no Report-Only header left)', () => {
  const v = JSON.parse(readFileSync(path.join(root, 'vercel.json'), 'utf8'));
  const keys = v.headers[0].headers.map((x) => x.key);
  assert.ok(keys.includes('Content-Security-Policy'));
  assert.ok(!keys.includes('Content-Security-Policy-Report-Only'));
});

test('vercel.json: script-src stays strict (self + the two Razorpay hosts, no inline, no eval, no wildcard)', () => {
  const v = JSON.parse(readFileSync(path.join(root, 'vercel.json'), 'utf8'));
  const csp = v.headers[0].headers.find((x) => x.key === 'Content-Security-Policy').value;
  const scriptSrc = csp.split(';').map((s) => s.trim()).find((s) => s.startsWith('script-src'));
  assert.equal(scriptSrc, "script-src 'self' https://checkout.razorpay.com https://cdn.razorpay.com");
  assert.match(csp, /frame-ancestors 'none'/);
  assert.match(csp, /object-src 'none'/);
});

test('vercel.json: Razorpay risk-detection script host and the confetti blob worker are allowed, nothing else widened', () => {
  const v = JSON.parse(readFileSync(path.join(root, 'vercel.json'), 'utf8'));
  const csp = v.headers[0].headers.find((x) => x.key === 'Content-Security-Policy').value;
  const dir = (name) => csp.split(';').map((s) => s.trim()).find((s) => s.startsWith(name + ' '));
  assert.match(dir('script-src'), /https:\/\/cdn\.razorpay\.com/);
  assert.equal(dir('worker-src'), "worker-src 'self' blob:");
  assert.equal(dir('default-src'), "default-src 'self'");
  assert.ok(!csp.includes("'unsafe-eval'"));
  assert.ok(!/script-src[^;]*\*/.test(csp), 'no wildcard in script-src');
});
