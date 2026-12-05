// Startup configuration check (Round 5, Group 9B).
//
// Idea: fail fast. A production server with a missing / placeholder JWT secret
// still "works", but anyone who guesses the secret can forge login tokens.
// So in production we refuse to start and say exactly what is wrong.
//
// - checkEnv() is a pure function (takes an env object, returns lists), so it
//   is easy to unit-test.
// - assertEnv() logs the result and exits the process if there are errors.
// - Escape hatch: ENV_CHECK=warn logs the errors but still starts the server.
// - Values are NEVER printed, only the variable names and the rule that failed.

const PLACEHOLDER = /change[-_]?me|dev-only|placeholder|your[-_]secret/i;

const val = (env, name) => String(env[name] ?? '').trim();

const checkSecret = (env, name, errors, warnings) => {
  const v = val(env, name);
  if (!v) {
    errors.push(`${name} is not set. Set a long random value (32+ characters) in the Render dashboard.`);
    return;
  }
  if (PLACEHOLDER.test(v)) {
    errors.push(`${name} still looks like a placeholder from .env.example. Generate a real random value.`);
    return;
  }
  if (v.length < 16) {
    errors.push(`${name} is too short (${v.length} characters). Use 32+ random characters.`);
  } else if (v.length < 32) {
    warnings.push(`${name} is only ${v.length} characters. 32+ random characters is recommended.`);
  }
};

export const checkEnv = (env = process.env) => {
  const errors = [];
  const warnings = [];
  const isProduction = env.NODE_ENV === 'production';

  if (!env.NODE_ENV) {
    warnings.push('NODE_ENV is not set. Set NODE_ENV=production on the live server.');
  }

  // Strict checks apply only in production: local .env files legitimately
  // carry the placeholder values from .env.example.
  if (!isProduction) return { errors, warnings, isProduction };

  checkSecret(env, 'JWT_SECRET', errors, warnings);
  checkSecret(env, 'REFRESH_TOKEN_SECRET', errors, warnings);
  if (val(env, 'JWT_SECRET') && val(env, 'JWT_SECRET') === val(env, 'REFRESH_TOKEN_SECRET')) {
    errors.push('JWT_SECRET and REFRESH_TOKEN_SECRET must be different values.');
  }

  if (!val(env, 'OTP_SECRET')) {
    warnings.push('OTP_SECRET is not set, so OTP codes are hashed with JWT_SECRET. Set a separate OTP_SECRET.');
  } else if (PLACEHOLDER.test(val(env, 'OTP_SECRET'))) {
    warnings.push('OTP_SECRET still looks like a placeholder from .env.example.');
  }

  // CORS: the browser origin must match FRONTEND_URL exactly.
  const origin = val(env, 'FRONTEND_URL') || val(env, 'CLIENT_URL');
  if (!origin) {
    errors.push('FRONTEND_URL (or CLIENT_URL) is not set, so CORS cannot allow your storefront.');
  } else if (!/^https?:\/\/[^\s*]+$/i.test(origin)) {
    errors.push('FRONTEND_URL must be a full URL like https://store.example.com (no spaces, no "*").');
  } else if (origin.endsWith('/')) {
    errors.push('FRONTEND_URL must not end with "/" - browsers send the origin without it, so CORS would reject every request.');
  } else if (/localhost|127\.0\.0\.1/.test(origin)) {
    warnings.push('FRONTEND_URL points to localhost while NODE_ENV=production.');
  }

  if (!val(env, 'MONGODB_URI')) {
    errors.push('MONGODB_URI is not set.');
  }

  // Messaging providers (same names as messaging.service.js).
  const sms = val(env, 'SMS_PROVIDER');
  if (sms === 'console') {
    warnings.push('SMS_PROVIDER=console: OTP codes are printed in the server log, no real SMS is sent. Switch before launch.');
  } else if (sms && sms !== 'twilio') {
    errors.push(`SMS_PROVIDER="${sms}" is not a known provider (use console or twilio).`);
  }
  const mail = val(env, 'EMAIL_PROVIDER');
  if (mail === 'console') {
    warnings.push('EMAIL_PROVIDER=console: emails are printed in the server log, none are sent. Switch before launch.');
  } else if (mail && mail !== 'smtp' && mail !== 'gmail') {
    errors.push(`EMAIL_PROVIDER="${mail}" is not a known provider (use console or smtp).`);
  }

  // Payments. Stripe has NO verify endpoint: the webhook is the ONLY thing that marks an
  // order paid. Without STRIPE_WEBHOOK_SECRET every webhook is rejected, the customer's
  // money is taken but the order stays unpaid and the stale-order job cancels it.
  if (val(env, 'STRIPE_ENABLED') === 'true') {
    if (!val(env, 'STRIPE_SECRET_KEY')) {
      errors.push('STRIPE_ENABLED=true but STRIPE_SECRET_KEY is not set.');
    }
    if (!val(env, 'STRIPE_WEBHOOK_SECRET')) {
      errors.push('STRIPE_ENABLED=true but STRIPE_WEBHOOK_SECRET is not set. Every Stripe webhook would be rejected, so paid orders would stay unpaid and be auto-cancelled.');
    }
  }
  if (val(env, 'RAZORPAY_ENABLED') === 'true') {
    if (!val(env, 'RAZORPAY_KEY_ID') || !val(env, 'RAZORPAY_KEY_SECRET')) {
      errors.push('RAZORPAY_ENABLED=true but RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET is not set.');
    }
    if (!val(env, 'RAZORPAY_WEBHOOK_SECRET')) {
      warnings.push('RAZORPAY_WEBHOOK_SECRET is not set: the Razorpay webhook stays off, so a customer who pays and closes the tab is not confirmed automatically.');
    }
  }

  // Image uploads (products, categories, avatars) need all three Cloudinary values.
  const cloudinaryKeys = ['CLOUDINARY_CLOUD_NAME', 'CLOUDINARY_API_KEY', 'CLOUDINARY_API_SECRET'];
  if (cloudinaryKeys.some((k) => !val(env, k))) {
    warnings.push('CLOUDINARY_CLOUD_NAME / CLOUDINARY_API_KEY / CLOUDINARY_API_SECRET are not all set: image uploads will fail.');
  }

  // Redis (Upstash) is optional, but half a configuration is always a mistake.
  const upstash = [val(env, 'UPSTASH_REDIS_REST_URL'), val(env, 'UPSTASH_REDIS_REST_TOKEN')];
  if (upstash.filter(Boolean).length === 1) {
    warnings.push('Set BOTH UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN (or neither). With only one of them Redis stays off.');
  }

  return { errors, warnings, isProduction };
};

export const assertEnv = (env = process.env, log = console, exit = process.exit) => {
  const { errors, warnings } = checkEnv(env);
  warnings.forEach((w) => log.warn(`[config] ${w}`));
  if (errors.length === 0) return true;

  errors.forEach((e) => log.error(`[config] ${e}`));
  if (env.ENV_CHECK === 'warn') {
    log.warn('[config] ENV_CHECK=warn: starting anyway. Fix the errors above and remove ENV_CHECK.');
    return false;
  }
  log.error('[config] Refusing to start with an unsafe production configuration. (Emergency override: ENV_CHECK=warn)');
  exit(1);
  return false;
};
