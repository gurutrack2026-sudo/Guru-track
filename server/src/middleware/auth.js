import crypto from 'crypto';
import mongoose from 'mongoose';
import { env } from '../config/env.js';
import { User } from '../models/User.js';
import { School } from '../models/School.js';
import { Session } from '../models/Session.js';
import { AppError } from './errorHandler.js';
import { generateOpaqueToken, hashOpaqueToken } from '../utils/password.js';

export function parseCookies(cookieHeader) {
  const out = {};
  if (!cookieHeader || typeof cookieHeader !== 'string') return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const rawVal = part.slice(idx + 1).trim();
    try {
      out[key] = decodeURIComponent(rawVal);
    } catch {
      out[key] = rawVal;
    }
  }
  return out;
}

function getCookieOptions(maxAgeMs) {
  const opts = {
    httpOnly: true,
    secure: env.cookieSecure,
    sameSite: env.cookieSameSite,
    path: '/',
  };
  if (env.cookieDomain) {
    opts.domain = env.cookieDomain;
  }
  if (typeof maxAgeMs === 'number') {
    opts.maxAge = maxAgeMs;
  }
  return opts;
}

function hashIp(ip) {
  if (!ip) return '';
  return crypto.createHash('sha256').update(String(ip)).digest('hex').slice(0, 16);
}

/**
 * Issues a server-side session stored hashed in MongoDB and attaches it via an HttpOnly cookie.
 * Returns only the per-session CSRF token (kept in browser memory, never localStorage).
 */
export async function createSession(req, res, user) {
  const rawToken = generateOpaqueToken(32);
  const tokenHash = hashOpaqueToken(rawToken);
  const csrfToken = generateOpaqueToken(32);

  const now = Date.now();
  const idleMs = env.sessionIdleTimeoutMinutes * 60 * 1000;
  const absoluteMs = env.sessionAbsoluteTimeoutHours * 60 * 60 * 1000;

  const absoluteExpiresAt = new Date(now + absoluteMs);
  const idleExpiresAt = new Date(Math.min(now + idleMs, absoluteExpiresAt.getTime()));

  await Session.create({
    tokenHash,
    csrfToken,
    userId: user._id,
    schoolId: user.schoolId || null,
    role: user.role,
    lastActiveAt: new Date(now),
    idleExpiresAt,
    absoluteExpiresAt,
    expiresAt: absoluteExpiresAt,
    ipHash: hashIp(req.ip),
    userAgent: String(req.headers['user-agent'] || '').slice(0, 200),
  });

  res.cookie(env.sessionCookieName, rawToken, getCookieOptions(absoluteMs));
  return {
    csrfToken,
    idleExpiresAt: idleExpiresAt.toISOString(),
    absoluteExpiresAt: absoluteExpiresAt.toISOString(),
    idleTimeoutMinutes: env.sessionIdleTimeoutMinutes,
  };
}

export function clearSessionCookie(res) {
  const opts = getCookieOptions();
  res.clearCookie(env.sessionCookieName, opts);
}

export function extractSessionToken(req) {
  const cookies = parseCookies(req.headers.cookie);
  const raw = cookies[env.sessionCookieName];
  return typeof raw === 'string' && raw.length >= 32 ? raw : null;
}

export async function revokeSingleSession(rawToken, reason = 'LOGOUT') {
  if (!rawToken) return;
  await Session.findOneAndUpdate(
    { tokenHash: hashOpaqueToken(rawToken), revokedAt: null },
    { $set: { revokedAt: new Date(), revokeReason: reason } }
  );
}

export async function revokeUserSessions(userId, reason = 'SECURITY_EVENT') {
  if (!userId) return;
  await Session.updateMany(
    { userId, revokedAt: null },
    { $set: { revokedAt: new Date(), revokeReason: reason } }
  );
}

export async function revokeSchoolSessions(schoolId, reason = 'SCHOOL_DEACTIVATED') {
  if (!schoolId) return;
  await Session.updateMany(
    { schoolId, revokedAt: null },
    { $set: { revokedAt: new Date(), revokeReason: reason } }
  );
}

function timingSafeMatch(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || !a || !b) return false;
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export async function authenticate(req, res, next) {
  try {
    const rawToken = extractSessionToken(req);
    if (!rawToken) {
      throw new AppError(401, 'Authentication required', 'UNAUTHORIZED');
    }

    const session = await Session.findOne({
      tokenHash: hashOpaqueToken(rawToken),
      revokedAt: null,
    });

    if (!session) {
      clearSessionCookie(res);
      throw new AppError(401, 'Invalid or revoked session. Please sign in again.', 'INVALID_SESSION');
    }

    const now = Date.now();
    if (
      now >= session.absoluteExpiresAt.getTime() ||
      now >= session.idleExpiresAt.getTime()
    ) {
      session.revokedAt = new Date();
      session.revokeReason =
        now >= session.absoluteExpiresAt.getTime() ? 'ABSOLUTE_EXPIRED' : 'IDLE_EXPIRED';
      await session.save();
      clearSessionCookie(res);
      throw new AppError(401, 'Your session has expired. Please sign in again.', 'SESSION_EXPIRED');
    }

    const user = await User.findById(session.userId);
    if (!user || user.status !== 'ACTIVE' || user.role !== session.role) {
      session.revokedAt = new Date();
      session.revokeReason = 'ACCOUNT_CHANGED_OR_INACTIVE';
      await session.save();
      clearSessionCookie(res);
      throw new AppError(401, 'Account is inactive or permissions changed. Please sign in again.', 'ACCOUNT_INACTIVE');
    }

    if (user.role !== 'SUPER_ADMIN') {
      if (!user.schoolId) {
        throw new AppError(403, 'User is not assigned to any school', 'NO_SCHOOL');
      }
      const school = await School.findById(user.schoolId).select('status name code');
      if (!school || school.status !== 'ACTIVE') {
        session.revokedAt = new Date();
        session.revokeReason = 'SCHOOL_INACTIVE';
        await session.save();
        clearSessionCookie(res);
        throw new AppError(
          403,
          'This school is currently inactive. Contact the platform administrator.',
          'SCHOOL_INACTIVE'
        );
      }
      req.school = school;
    }

    // Slide idle expiry (throttled to reduce write contention)
    const idleMs = env.sessionIdleTimeoutMinutes * 60 * 1000;
    const elapsedSinceActive = now - session.lastActiveAt.getTime();
    if (elapsedSinceActive > 60 * 1000) {
      const nextIdle = new Date(Math.min(now + idleMs, session.absoluteExpiresAt.getTime()));
      session.lastActiveAt = new Date(now);
      session.idleExpiresAt = nextIdle;
      await session.save();
    }

    req.user = user;
    req.session = session;
    req.csrfToken = session.csrfToken;
    next();
  } catch (err) {
    next(err);
  }
}

const STATE_CHANGING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/**
 * Enforces CSRF token + Origin verification on cookie-authenticated
 * state-changing API requests.
 */
export function csrfProtect(req, _res, next) {
  if (!STATE_CHANGING_METHODS.has(req.method)) return next();

  const origin = req.headers.origin;
  if (origin) {
    const clean = origin.replace(/\/+$/, '');
    if (!env.frontendUrls.includes(clean)) {
      return next(
        new AppError(403, 'Request origin is not permitted.', 'ORIGIN_FORBIDDEN')
      );
    }
  }

  const provided = req.headers['x-csrf-token'];
  const expected = req.session?.csrfToken;
  if (!timingSafeMatch(provided, expected)) {
    return next(
      new AppError(403, 'Invalid or missing CSRF token.', 'CSRF_INVALID')
    );
  }
  return next();
}

export function verifyOriginOnly(req, _res, next) {
  if (!STATE_CHANGING_METHODS.has(req.method)) return next();
  const origin = req.headers.origin;
  if (origin) {
    const clean = origin.replace(/\/+$/, '');
    if (!env.frontendUrls.includes(clean)) {
      return next(
        new AppError(403, 'Request origin is not permitted.', 'ORIGIN_FORBIDDEN')
      );
    }
  }
  return next();
}

export function requireRoles(...allowedRoles) {
  return (req, _res, next) => {
    if (!req.user) {
      return next(new AppError(401, 'Authentication required', 'UNAUTHORIZED'));
    }
    if (!allowedRoles.includes(req.user.role)) {
      return next(
        new AppError(
          403,
          'You do not have permission to perform this action',
          'FORBIDDEN'
        )
      );
    }
    next();
  };
}

/**
 * Resolves the effective schoolId for school-scoped endpoints.
 * Non-super-admins are strictly locked to req.user.schoolId derived from the server session.
 */
export function resolveSchoolId(req) {
  if (req.user.role === 'SUPER_ADMIN') {
    const requested =
      req.query?.schoolId || req.body?.schoolId || req.params?.schoolId;
    if (typeof requested !== 'string' || !mongoose.Types.ObjectId.isValid(requested)) {
      throw new AppError(400, 'A valid schoolId is required for Super Admin', 'SCHOOL_REQUIRED');
    }
    return requested;
  }
  if (!req.user.schoolId) {
    throw new AppError(403, 'No school assigned to this account', 'NO_SCHOOL');
  }
  return String(req.user.schoolId);
}

/**
 * Checks whether a TEACHER user is assigned to the given class/division.
 */
export function isTeacherAssignedTo(user, classId, className, division) {
  if (user.role !== 'TEACHER') return true;
  const assigned = user.assignedClasses || [];
  if (assigned.length === 0) return false;
  const normDiv = (division || '').trim().toUpperCase();
  return assigned.some((a) => {
    const idMatch = classId && String(a.classId) === String(classId);
    const nameMatch =
      className && a.className.toLowerCase() === String(className).trim().toLowerCase();
    if (!idMatch && !nameMatch) return false;
    if (!a.division) return true;
    if (!normDiv) return true;
    return a.division.toUpperCase() === normDiv;
  });
}

export function assertTeacherClassAccess(user, classId, className, division) {
  if (!isTeacherAssignedTo(user, classId, className, division)) {
    throw new AppError(
      403,
      'Access denied: you are only authorized for your assigned class(es)',
      'CLASS_ACCESS_DENIED'
    );
  }
}

export function buildTeacherStudentFilter(user) {
  if (user.role !== 'TEACHER') return {};
  const assigned = user.assignedClasses || [];
  if (assigned.length === 0) {
    return { _id: null };
  }
  return {
    $or: assigned.map((a) => {
      const cond = { classId: a.classId };
      if (a.division) {
        cond.division = a.division.toUpperCase();
      }
      return cond;
    }),
  };
}
