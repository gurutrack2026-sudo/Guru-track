import crypto from 'crypto';
import mongoose from 'mongoose';
import { RateLimitBucket } from '../models/RateLimitBucket.js';
import { env } from '../config/env.js';

function hashKeyPart(raw) {
  return crypto
    .createHash('sha256')
    .update(String(raw || 'unknown'))
    .digest('hex')
    .slice(0, 24);
}

/**
 * Shared MongoDB-backed rate limiter so counters work consistently across
 * multiple server instances and survive process restarts.
 * Sets standard RateLimit-* headers and Retry-After on HTTP 429.
 */
export function createRateLimiter({
  prefix,
  windowMs,
  max,
  keyGenerator,
  message = 'Too many requests. Please try again later.',
  skip,
}) {
  return async (req, res, next) => {
    try {
      if (skip && skip(req)) return next();

      // Fall back cleanly if DB isn't connected yet
      if (mongoose.connection.readyState !== 1) return next();

      const now = Date.now();
      const windowBucket = Math.floor(now / windowMs);
      const rawKey = keyGenerator ? keyGenerator(req) : req.ip || 'unknown';
      const bucketKey = `${prefix}:${windowBucket}:${hashKeyPart(rawKey)}`;
      const resetAt = new Date((windowBucket + 1) * windowMs);

      let doc;
      try {
        doc = await RateLimitBucket.findOneAndUpdate(
          { key: bucketKey },
          {
            $inc: { count: 1 },
            $setOnInsert: { resetAt },
          },
          { upsert: true, new: true }
        ).lean();
      } catch (err) {
        // Handle upsert race on unique key by incrementing existing bucket
        if (err?.code === 11000) {
          doc = await RateLimitBucket.findOneAndUpdate(
            { key: bucketKey },
            { $inc: { count: 1 } },
            { new: true }
          ).lean();
        } else {
          throw err;
        }
      }

      const count = doc?.count || 1;
      const effectiveReset = doc?.resetAt ? new Date(doc.resetAt).getTime() : resetAt.getTime();
      const retryAfterSec = Math.max(1, Math.ceil((effectiveReset - now) / 1000));
      const remaining = Math.max(0, max - count);

      res.setHeader('RateLimit-Limit', String(max));
      res.setHeader('RateLimit-Remaining', String(remaining));
      res.setHeader('RateLimit-Reset', String(retryAfterSec));

      if (count > max) {
        res.setHeader('Retry-After', String(retryAfterSec));
        return res.status(429).json({
          error: {
            code: 'RATE_LIMITED',
            message,
            retryAfterSeconds: retryAfterSec,
          },
        });
      }

      return next();
    } catch (err) {
      console.error('[RateLimit] Store error:', err.message);
      return next();
    }
  };
}

export const loginIpRateLimiter = createRateLimiter({
  prefix: 'login-ip',
  windowMs: env.rateLimits.authWindowMs,
  max: env.rateLimits.loginMaxPerIp,
  keyGenerator: (req) => req.ip || 'unknown',
  message: 'Too many login attempts from this network. Please wait before trying again.',
});

export const loginAccountRateLimiter = createRateLimiter({
  prefix: 'login-acct',
  windowMs: env.rateLimits.authWindowMs,
  max: env.rateLimits.loginMaxPerAccount,
  keyGenerator: (req) => {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    return `${req.ip || 'unknown'}|${email}`;
  },
  message: 'Too many sign-in attempts for this account. Please try again later.',
});

export const resetIpRateLimiter = createRateLimiter({
  prefix: 'reset-ip',
  windowMs: env.rateLimits.authWindowMs,
  max: env.rateLimits.resetMaxPerIp,
  keyGenerator: (req) => req.ip || 'unknown',
  message: 'Too many password-reset requests. Please wait before trying again.',
});

export const resetAccountRateLimiter = createRateLimiter({
  prefix: 'reset-acct',
  windowMs: env.rateLimits.authWindowMs,
  max: env.rateLimits.resetMaxPerAccount,
  keyGenerator: (req) => {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    return email || req.ip || 'unknown';
  },
  message: 'Too many password-reset requests for this email. Please try again later.',
});

export const inviteVerifyRateLimiter = createRateLimiter({
  prefix: 'invite-verify',
  windowMs: env.rateLimits.authWindowMs,
  max: env.rateLimits.inviteVerifyMaxPerIp,
  keyGenerator: (req) => req.ip || 'unknown',
  message: 'Too many invitation verification attempts. Please try again later.',
});

export const inviteCreateRateLimiter = createRateLimiter({
  prefix: 'invite-create',
  windowMs: env.rateLimits.authWindowMs,
  max: env.rateLimits.inviteCreateMaxPerUser,
  keyGenerator: (req) =>
    req.user ? `${req.user.schoolId || 'platform'}:${req.user._id}` : req.ip || 'unknown',
  message: 'Too many invitation requests. Please wait before sending more.',
});

export const generalApiRateLimiter = createRateLimiter({
  prefix: 'api-general',
  windowMs: env.rateLimits.apiWindowMs,
  max: env.rateLimits.apiMax,
  keyGenerator: (req) =>
    req.user ? `u:${req.user.schoolId || 'platform'}:${req.user._id}` : `ip:${req.ip || 'unknown'}`,
  message: 'API rate limit exceeded. Please slow down and try again shortly.',
  skip: (req) => req.path === '/health',
});

export const uploadRateLimiter = createRateLimiter({
  prefix: 'upload',
  windowMs: env.rateLimits.uploadWindowMs,
  max: env.rateLimits.uploadMax,
  keyGenerator: (req) =>
    req.user
      ? `${req.user.schoolId || 'platform'}:${req.user._id}:${req.ip || 'unknown'}`
      : req.ip || 'unknown',
  message: 'Upload rate limit exceeded. Please try again later.',
});

export const heavyOpRateLimiter = createRateLimiter({
  prefix: 'heavy-op',
  windowMs: env.rateLimits.heavyWindowMs,
  max: env.rateLimits.heavyMax,
  keyGenerator: (req) =>
    req.user
      ? `${req.user.schoolId || 'platform'}:${req.user._id}`
      : req.ip || 'unknown',
  message: 'Too many import, PDF, or export requests. Please wait before trying again.',
});
