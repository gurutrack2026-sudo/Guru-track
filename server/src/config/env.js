import dotenv from 'dotenv';

dotenv.config();

const parseOrigins = (raw) =>
  (raw || 'http://localhost:5173')
    .split(',')
    .map((s) => s.trim().replace(/\/+$/, ''))
    .filter(Boolean);

function parsePositiveInt(raw, fallback) {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : fallback;
}

const nodeEnv = process.env.NODE_ENV || 'development';
const rawSameSite = (process.env.COOKIE_SAMESITE || 'lax').trim().toLowerCase();
const cookieSameSite = ['lax', 'strict', 'none'].includes(rawSameSite)
  ? rawSameSite
  : 'lax';
const cookieSecure =
  cookieSameSite === 'none'
    ? true
    : process.env.COOKIE_SECURE === 'true' ||
      (process.env.COOKIE_SECURE !== 'false' && nodeEnv === 'production');

export const env = {
  port: Number(process.env.PORT || 5000),
  nodeEnv,
  frontendUrls: parseOrigins(process.env.FRONTEND_URL),
  mongoUri: process.env.MONGODB_URI || '',
  jwtSecret: process.env.JWT_SECRET || '',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '12h',
  fileSigningSecret: process.env.FILE_SIGNING_SECRET || '',
  sessionCookieName: (process.env.SESSION_COOKIE_NAME || 'identicard_sid').trim(),
  sessionIdleTimeoutMinutes: parsePositiveInt(
    process.env.SESSION_IDLE_TIMEOUT_MINUTES,
    30
  ),
  sessionAbsoluteTimeoutHours: parsePositiveInt(
    process.env.SESSION_ABSOLUTE_TIMEOUT_HOURS,
    12
  ),
  cookieSecure,
  cookieSameSite,
  cookieDomain: (process.env.COOKIE_DOMAIN || '').trim() || undefined,
  trustProxy:
    process.env.TRUST_PROXY !== undefined
      ? process.env.TRUST_PROXY === 'true'
        ? true
        : process.env.TRUST_PROXY === 'false'
        ? false
        : Number(process.env.TRUST_PROXY) || 1
      : 1,
  rateLimits: {
    authWindowMs: parsePositiveInt(process.env.RATE_LIMIT_AUTH_WINDOW_MS, 15 * 60 * 1000),
    loginMaxPerIp: parsePositiveInt(process.env.RATE_LIMIT_LOGIN_IP_MAX, 30),
    loginMaxPerAccount: parsePositiveInt(process.env.RATE_LIMIT_LOGIN_ACCOUNT_MAX, 10),
    resetMaxPerIp: parsePositiveInt(process.env.RATE_LIMIT_RESET_IP_MAX, 15),
    resetMaxPerAccount: parsePositiveInt(process.env.RATE_LIMIT_RESET_ACCOUNT_MAX, 5),
    inviteVerifyMaxPerIp: parsePositiveInt(process.env.RATE_LIMIT_INVITE_VERIFY_MAX, 30),
    inviteCreateMaxPerUser: parsePositiveInt(process.env.RATE_LIMIT_INVITE_CREATE_MAX, 30),
    apiWindowMs: parsePositiveInt(process.env.RATE_LIMIT_API_WINDOW_MS, 60 * 1000),
    apiMax: parsePositiveInt(process.env.RATE_LIMIT_API_MAX, 180),
    uploadWindowMs: parsePositiveInt(process.env.RATE_LIMIT_UPLOAD_WINDOW_MS, 15 * 60 * 1000),
    uploadMax: parsePositiveInt(process.env.RATE_LIMIT_UPLOAD_MAX, 60),
    heavyWindowMs: parsePositiveInt(process.env.RATE_LIMIT_HEAVY_WINDOW_MS, 15 * 60 * 1000),
    heavyMax: parsePositiveInt(process.env.RATE_LIMIT_HEAVY_MAX, 30),
  },
  superAdminEmail: (process.env.SUPER_ADMIN_EMAIL || '').trim().toLowerCase(),
  superAdminPassword: process.env.SUPER_ADMIN_PASSWORD || '',
  superAdminName: process.env.SUPER_ADMIN_NAME || 'Platform Super Admin',
  demoSeedPassword: process.env.DEMO_SEED_PASSWORD || '',
  allowDemoSeed: process.env.ALLOW_DEMO_SEED === 'true',
  // Demo reset links are strictly disabled in production regardless of env flags
  allowDemoResetLink:
    process.env.ALLOW_DEMO_RESET_LINK === 'true' && nodeEnv !== 'production',
  r2: {
    accountId: (process.env.R2_ACCOUNT_ID || '').trim(),
    accessKeyId: (process.env.R2_ACCESS_KEY_ID || '').trim(),
    secretAccessKey: (process.env.R2_SECRET_ACCESS_KEY || '').trim(),
    bucketName: (process.env.R2_BUCKET_NAME || '').trim(),
    endpoint: (process.env.R2_ENDPOINT || '').trim(),
  },
  removeBgApiKey: (process.env.REMOVE_BG_API_KEY || '').trim(),
  geminiApiKey: (process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '').trim(),
  geminiModel: (process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite').trim(),
  geminiFastModel: (process.env.GEMINI_FAST_MODEL || 'gemini-3.1-flash-lite').trim(),
  geminiThinkingLevel: (process.env.GEMINI_THINKING_LEVEL || '').trim(),
  localAiWorkerUrl: (process.env.LOCAL_AI_WORKER_URL || 'http://127.0.0.1:8090')
    .trim()
    .replace(/\/+$/, ''),
  localAiWorkerToken: (process.env.LOCAL_AI_WORKER_TOKEN || '').trim(),
  pdfUnicodeFontPath: (process.env.PDF_UNICODE_FONT_PATH || '').trim(),
  pdfUnicodeFontBoldPath: (process.env.PDF_UNICODE_FONT_BOLD_PATH || '').trim(),
  smtp: {
    host: (process.env.SMTP_HOST || '').trim(),
    port: Number(process.env.SMTP_PORT || 587),
    secure: process.env.SMTP_SECURE === 'true',
    user: (process.env.SMTP_USER || '').trim(),
    pass: (process.env.SMTP_PASS || '').trim(),
    from: (process.env.SMTP_FROM || 'Identicard <no-reply@identicard.local>').trim(),
  },
};

export function validateRequiredEnv() {
  const missing = [];
  if (!env.mongoUri) missing.push('MONGODB_URI');
  if (!env.fileSigningSecret) missing.push('FILE_SIGNING_SECRET');
  if (missing.length > 0) {
    throw new Error(
      `Missing required backend environment variables: ${missing.join(', ')}`
    );
  }
  if (env.nodeEnv === 'production' && env.fileSigningSecret.length < 32) {
    throw new Error('FILE_SIGNING_SECRET must be at least 32 characters in production.');
  }
  if (
    env.nodeEnv === 'production' &&
    env.frontendUrls.some((url) => !url.startsWith('https://'))
  ) {
    console.warn(
      '[Security] One or more FRONTEND_URL origins are not HTTPS in production mode.'
    );
  }
}

export function isR2Configured() {
  const { accountId, accessKeyId, secretAccessKey, bucketName } = env.r2;
  return Boolean(accountId && accessKeyId && secretAccessKey && bucketName);
}

export function isSmtpConfigured() {
  return Boolean(env.smtp.host && env.smtp.user && env.smtp.pass);
}
