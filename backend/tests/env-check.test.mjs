import test from 'node:test';
import assert from 'node:assert/strict';
import { checkEnv, assertEnv } from '../src/config/validateEnv.js';

const good = () => ({
  NODE_ENV: 'production',
  JWT_SECRET: 'a'.repeat(20) + 'Xk9' + 'q'.repeat(12),
  REFRESH_TOKEN_SECRET: 'b'.repeat(20) + 'Zp3' + 'm'.repeat(12),
  OTP_SECRET: 'c'.repeat(20) + 'Rt7' + 'w'.repeat(12),
  FRONTEND_URL: 'https://store.example.com',
  MONGODB_URI: 'mongodb+srv://u:p@cluster.mongodb.net/luxora',
});

test('a proper production config has no errors and no warnings', () => {
  const r = checkEnv(good());
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.warnings, []);
});

test('development is not checked strictly (placeholders allowed)', () => {
  const r = checkEnv({ NODE_ENV: 'development', JWT_SECRET: 'change-me-long-random-string' });
  assert.deepEqual(r.errors, []);
});

test('missing JWT_SECRET / REFRESH_TOKEN_SECRET are errors in production', () => {
  const env = good();
  delete env.JWT_SECRET;
  delete env.REFRESH_TOKEN_SECRET;
  const r = checkEnv(env);
  assert.equal(r.errors.filter((e) => e.startsWith('JWT_SECRET')).length, 1);
  assert.equal(r.errors.filter((e) => e.startsWith('REFRESH_TOKEN_SECRET')).length, 1);
});

test('placeholder and too-short secrets are errors; 16-31 chars is only a warning', () => {
  let env = { ...good(), JWT_SECRET: 'change-me-long-random-string' };
  assert.ok(checkEnv(env).errors.some((e) => e.startsWith('JWT_SECRET') && e.includes('placeholder')));

  env = { ...good(), JWT_SECRET: 'Xk9q' };
  assert.ok(checkEnv(env).errors.some((e) => e.startsWith('JWT_SECRET') && e.includes('too short')));

  env = { ...good(), JWT_SECRET: 'Xk9qZp3mRt7wLb2nHd5s' };
  const r = checkEnv(env);
  assert.deepEqual(r.errors, []);
  assert.ok(r.warnings.some((w) => w.startsWith('JWT_SECRET')));
});

test('JWT_SECRET and REFRESH_TOKEN_SECRET must differ', () => {
  const env = good();
  env.REFRESH_TOKEN_SECRET = env.JWT_SECRET;
  assert.ok(checkEnv(env).errors.some((e) => e.includes('must be different')));
});

test('missing OTP_SECRET is only a warning', () => {
  const env = good();
  delete env.OTP_SECRET;
  const r = checkEnv(env);
  assert.deepEqual(r.errors, []);
  assert.ok(r.warnings.some((w) => w.startsWith('OTP_SECRET')));
});

test('CORS origin: missing, trailing slash, wildcard are errors; localhost is a warning', () => {
  let env = good();
  delete env.FRONTEND_URL;
  assert.ok(checkEnv(env).errors.some((e) => e.startsWith('FRONTEND_URL')));

  env = { ...good(), FRONTEND_URL: 'https://store.example.com/' };
  assert.ok(checkEnv(env).errors.some((e) => e.includes('must not end with')));

  env = { ...good(), FRONTEND_URL: '*' };
  assert.ok(checkEnv(env).errors.some((e) => e.includes('full URL')));

  env = { ...good(), FRONTEND_URL: 'http://localhost:5173' };
  const r = checkEnv(env);
  assert.deepEqual(r.errors, []);
  assert.ok(r.warnings.some((w) => w.includes('localhost')));

  env = good();
  delete env.FRONTEND_URL;
  env.CLIENT_URL = 'https://store.example.com';
  assert.deepEqual(checkEnv(env).errors, []);
});

test('console providers warn but do not block; unknown provider names block', () => {
  let env = { ...good(), SMS_PROVIDER: 'console', EMAIL_PROVIDER: 'console' };
  let r = checkEnv(env);
  assert.deepEqual(r.errors, []);
  assert.equal(r.warnings.filter((w) => w.includes('console')).length, 2);

  env = { ...good(), SMS_PROVIDER: 'twillio', EMAIL_PROVIDER: 'sendgrid' };
  r = checkEnv(env);
  assert.equal(r.errors.length, 2);

  env = { ...good(), SMS_PROVIDER: 'twilio', EMAIL_PROVIDER: 'smtp' };
  assert.deepEqual(checkEnv(env).errors, []);
});

test('error messages never contain the secret values', () => {
  const env = { ...good(), JWT_SECRET: 'change-me-supersecretvalue' };
  const text = JSON.stringify(checkEnv(env));
  assert.ok(!text.includes('supersecretvalue'));
});

test('assertEnv exits on errors, but not with ENV_CHECK=warn or a good config', () => {
  const log = { warn() {}, error() {} };
  let code = null;
  const exit = (c) => { code = c; };

  assertEnv({ ...good(), JWT_SECRET: '' }, log, exit);
  assert.equal(code, 1);

  code = null;
  assertEnv({ ...good(), JWT_SECRET: '', ENV_CHECK: 'warn' }, log, exit);
  assert.equal(code, null);

  assertEnv(good(), log, exit);
  assert.equal(code, null);
});
