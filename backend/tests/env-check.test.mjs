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
  CLOUDINARY_CLOUD_NAME: 'demo',
  CLOUDINARY_API_KEY: '123456789012345',
  CLOUDINARY_API_SECRET: 'cloudinary-secret-value',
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

// ---- Round 6 / B1: payments, uploads, optional Redis ------------------------------------------

test('Stripe on without STRIPE_WEBHOOK_SECRET / STRIPE_SECRET_KEY is an error (paid orders would never confirm)', () => {
  const on = { ...good(), STRIPE_ENABLED: 'true' };
  const r = checkEnv(on);
  assert.ok(r.errors.some((e) => e.startsWith('STRIPE_ENABLED=true but STRIPE_WEBHOOK_SECRET')));
  assert.ok(r.errors.some((e) => e.startsWith('STRIPE_ENABLED=true but STRIPE_SECRET_KEY')));

  const ok = checkEnv({ ...on, STRIPE_SECRET_KEY: 'sk_live_x', STRIPE_WEBHOOK_SECRET: 'whsec_x' });
  assert.deepEqual(ok.errors, []);

  // Stripe off: nothing is asked of the owner.
  assert.deepEqual(checkEnv({ ...good(), STRIPE_ENABLED: 'false' }).errors, []);
});

test('Razorpay on: keys are required (error), webhook secret is only a warning', () => {
  const on = { ...good(), RAZORPAY_ENABLED: 'true' };
  let r = checkEnv(on);
  assert.ok(r.errors.some((e) => e.startsWith('RAZORPAY_ENABLED=true but RAZORPAY_KEY_ID')));

  r = checkEnv({ ...on, RAZORPAY_KEY_ID: 'rzp_live_x', RAZORPAY_KEY_SECRET: 'secret_x' });
  assert.deepEqual(r.errors, []);
  assert.ok(r.warnings.some((w) => w.startsWith('RAZORPAY_WEBHOOK_SECRET')));

  r = checkEnv({ ...on, RAZORPAY_KEY_ID: 'rzp_live_x', RAZORPAY_KEY_SECRET: 'secret_x', RAZORPAY_WEBHOOK_SECRET: 'wh_x' });
  assert.deepEqual(r.warnings, []);
});

test('incomplete Cloudinary keys warn (do not block); half-set Upstash warns; none/both are silent', () => {
  const env = good();
  delete env.CLOUDINARY_API_SECRET;
  let r = checkEnv(env);
  assert.deepEqual(r.errors, []);
  assert.ok(r.warnings.some((w) => w.startsWith('CLOUDINARY_')));

  r = checkEnv({ ...good(), UPSTASH_REDIS_REST_URL: 'https://x.upstash.io' });
  assert.ok(r.warnings.some((w) => w.includes('UPSTASH_REDIS_REST_URL')));

  r = checkEnv({ ...good(), UPSTASH_REDIS_REST_URL: 'https://x.upstash.io', UPSTASH_REDIS_REST_TOKEN: 't' });
  assert.deepEqual(r.warnings, []);
});

test('the new payment/upload messages never contain the secret values', () => {
  const env = { ...good(), STRIPE_ENABLED: 'true', STRIPE_SECRET_KEY: 'sk_live_TOPSECRETVALUE' };
  assert.ok(!JSON.stringify(checkEnv(env)).includes('TOPSECRETVALUE'));
});
