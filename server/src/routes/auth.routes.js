import express from 'express';
import { z } from 'zod';
import { User } from '../models/User.js';
import { School } from '../models/School.js';
import { Invitation } from '../models/Invitation.js';
import {
  authenticate,
  csrfProtect,
  verifyOriginOnly,
  createSession,
  clearSessionCookie,
  extractSessionToken,
  revokeSingleSession,
  revokeUserSessions,
} from '../middleware/auth.js';
import {
  loginIpRateLimiter,
  loginAccountRateLimiter,
  resetIpRateLimiter,
  resetAccountRateLimiter,
  inviteVerifyRateLimiter,
} from '../middleware/rateLimit.js';
import { AppError, asyncHandler } from '../middleware/errorHandler.js';
import { env, isSmtpConfigured } from '../config/env.js';
import { sendTransactionalEmail } from '../utils/email.js';
import { recordAudit } from '../utils/audit.js';
import { resolveAccessibleFileUrl } from '../storage/index.js';
import {
  hashPassword,
  verifyPassword,
  verifyDummyPassword,
  normalizeEmail,
  maskEmail,
  hashOpaqueToken,
  generateOpaqueToken,
  escapeHtml,
} from '../utils/password.js';

const router = express.Router();

const loginSchema = z.object({
  email: z.string().email('Valid email is required').max(254),
  password: z.string().min(1, 'Password is required').max(128),
});

const forgotSchema = z.object({
  email: z.string().email('Valid email is required').max(254),
});

const resetSchema = z.object({
  token: z.string().min(10, 'Reset token is required').max(256),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .max(128, 'Password must be 128 characters or fewer'),
});

const acceptInviteSchema = z.object({
  token: z.string().min(10, 'Invitation token is required').max(256),
  fullName: z.string().min(2, 'Full name is required').max(120),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .max(128, 'Password must be 128 characters or fewer'),
});

async function formatUserSession(user, sessionMeta = {}) {
  let school = null;
  if (user.schoolId) {
    const s = await School.findById(user.schoolId)
      .select(
        'name code address phone email website principalName currentAcademicYear logoFileRef signatureFileRef stampFileRef status activeTemplateId activeTemplateVersion cardRenderVersion'
      )
      .lean();
    if (s) {
      const [logoUrl, signatureUrl, stampUrl] = await Promise.all([
        resolveAccessibleFileUrl(s.logoFileRef, s._id),
        resolveAccessibleFileUrl(s.signatureFileRef, s._id),
        resolveAccessibleFileUrl(s.stampFileRef, s._id),
      ]);
      school = {
        ...s,
        logoUrl,
        signatureUrl,
        stampUrl,
      };
    }
  }
  return {
    user: {
      id: String(user._id),
      email: user.email,
      fullName: user.fullName,
      role: user.role,
      schoolId: user.schoolId ? String(user.schoolId) : null,
      assignedClasses: user.assignedClasses || [],
    },
    school,
    ...sessionMeta,
  };
}

router.post(
  '/login',
  verifyOriginOnly,
  loginIpRateLimiter,
  loginAccountRateLimiter,
  asyncHandler(async (req, res) => {
    const { email, password } = loginSchema.parse(req.body);
    const normalizedEmail = normalizeEmail(email);

    const user = await User.findOne({ email: normalizedEmail }).select('+passwordHash');
    if (!user) {
      await verifyDummyPassword(password);
      await recordAudit({
        actorEmailOverride: maskEmail(normalizedEmail),
        actorRoleOverride: 'ANONYMOUS',
        action: 'LOGIN_FAILED',
        entityType: 'User',
        summary: `Failed sign-in attempt (${maskEmail(normalizedEmail)})`,
      });
      throw new AppError(401, 'Invalid email or password', 'INVALID_CREDENTIALS');
    }

    const { valid, needsRehash } = await verifyPassword(password, user.passwordHash);
    if (!valid || user.status !== 'ACTIVE') {
      await recordAudit({
        schoolId: user.schoolId,
        actor: user,
        actorEmailOverride: maskEmail(user.email),
        action: 'LOGIN_FAILED',
        entityType: 'User',
        entityId: user._id,
        summary: `Failed sign-in attempt (${maskEmail(user.email)})`,
        metadata: { reason: valid ? 'account_inactive' : 'invalid_password' },
      });
      throw new AppError(401, 'Invalid email or password', 'INVALID_CREDENTIALS');
    }

    if (user.role !== 'SUPER_ADMIN') {
      const school = await School.findById(user.schoolId).select('status');
      if (!school || school.status !== 'ACTIVE') {
        await recordAudit({
          schoolId: user.schoolId,
          actor: user,
          actorEmailOverride: maskEmail(user.email),
          action: 'LOGIN_FAILED',
          entityType: 'User',
          entityId: user._id,
          summary: `Sign-in blocked because school is inactive (${maskEmail(user.email)})`,
          metadata: { reason: 'school_inactive' },
        });
        throw new AppError(
          403,
          'This school account is currently inactive. Please contact the platform administrator.',
          'SCHOOL_INACTIVE'
        );
      }
    }

    // Transparently upgrade legacy bcrypt hashes to Argon2id after successful authentication
    if (needsRehash) {
      user.passwordHash = await hashPassword(password);
    }
    user.lastLoginAt = new Date();
    await user.save();

    // Rotate any existing cookie session
    const prevRaw = extractSessionToken(req);
    if (prevRaw) {
      await revokeSingleSession(prevRaw, 'REPLACED_BY_LOGIN');
    }

    const sessionMeta = await createSession(req, res, user);
    const session = await formatUserSession(user, sessionMeta);

    await recordAudit({
      schoolId: user.schoolId,
      actor: user,
      action: 'LOGIN_SUCCESS',
      entityType: 'User',
      entityId: user._id,
      summary: `User ${maskEmail(user.email)} (${user.role}) signed in`,
      metadata: { upgradedHash: needsRehash },
    });

    res.json(session);
  })
);

router.post(
  '/logout',
  authenticate,
  csrfProtect,
  asyncHandler(async (req, res) => {
    const rawToken = extractSessionToken(req);
    if (rawToken) {
      await revokeSingleSession(rawToken, 'LOGOUT');
    }
    clearSessionCookie(res);

    await recordAudit({
      schoolId: req.user.schoolId,
      actor: req.user,
      action: 'LOGOUT',
      entityType: 'User',
      entityId: req.user._id,
      summary: `User ${maskEmail(req.user.email)} signed out`,
    });

    res.json({ message: 'Signed out successfully.' });
  })
);

router.get(
  '/me',
  authenticate,
  asyncHandler(async (req, res) => {
    const session = await formatUserSession(req.user, {
      csrfToken: req.csrfToken,
      idleExpiresAt: req.session.idleExpiresAt.toISOString(),
      absoluteExpiresAt: req.session.absoluteExpiresAt.toISOString(),
      idleTimeoutMinutes: env.sessionIdleTimeoutMinutes,
    });
    res.json(session);
  })
);

router.post(
  '/forgot-password',
  verifyOriginOnly,
  resetIpRateLimiter,
  resetAccountRateLimiter,
  asyncHandler(async (req, res) => {
    const { email } = forgotSchema.parse(req.body);
    const normalizedEmail = normalizeEmail(email);

    const genericMessage =
      'If an active account exists for this email, password reset instructions have been prepared.';

    const user = await User.findOne({ email: normalizedEmail });
    if (!user || user.status !== 'ACTIVE') {
      await recordAudit({
        actorEmailOverride: maskEmail(normalizedEmail),
        actorRoleOverride: 'ANONYMOUS',
        action: 'PASSWORD_RESET_REQUESTED',
        entityType: 'User',
        summary: `Password reset requested (${maskEmail(normalizedEmail)})`,
        metadata: { matched: false },
      });
      return res.json({ message: genericMessage });
    }

    const rawToken = generateOpaqueToken(32);
    user.resetTokenHash = hashOpaqueToken(rawToken);
    user.resetTokenExpiresAt = new Date(Date.now() + 60 * 60 * 1000);
    await user.save();

    // Always use configured frontend origin — never trust request Origin/Host headers
    const origin = env.frontendUrls[0] || 'http://localhost:5173';
    const resetPath = `/reset-password?token=${encodeURIComponent(rawToken)}`;
    const resetUrl = `${origin}${resetPath}`;
    const safeUrl = escapeHtml(resetUrl);

    const mailResult = await sendTransactionalEmail({
      to: user.email,
      subject: 'Identicard — Password Reset Request',
      text: `Reset your Identicard password using this one-time link (valid for 1 hour): ${resetUrl}`,
      html: `<p>Use the one-time link below to reset your Identicard password (valid for 1 hour):</p><p><a href="${safeUrl}">${safeUrl}</a></p><p>If you did not request this, you can ignore this email.</p>`,
    });

    await recordAudit({
      schoolId: user.schoolId,
      actor: user,
      action: 'PASSWORD_RESET_REQUESTED',
      entityType: 'User',
      entityId: user._id,
      summary: `Password reset requested for ${maskEmail(user.email)}`,
      metadata: { matched: true, emailSent: mailResult.sent },
    });

    const response = { message: genericMessage };

    // Demo-only reset link strictly restricted to non-production when SMTP is unconfigured
    if (!mailResult.sent && env.allowDemoResetLink) {
      response.demoMode = true;
      response.demoResetPath = resetPath;
      response.demoResetToken = rawToken;
      response.message =
        'Development/demo mode: SMTP email is not configured. One-time reset link generated below (valid for 1 hour).';
    }

    res.json(response);
  })
);

router.post(
  '/reset-password',
  verifyOriginOnly,
  resetIpRateLimiter,
  asyncHandler(async (req, res) => {
    const { token, password } = resetSchema.parse(req.body);
    const tokenHash = hashOpaqueToken(token);

    const user = await User.findOne({
      resetTokenHash: tokenHash,
      resetTokenExpiresAt: { $gt: new Date() },
    }).select('+resetTokenHash +resetTokenExpiresAt');

    if (!user) {
      throw new AppError(
        400,
        'Reset token is invalid or has expired. Please request a new reset.',
        'INVALID_RESET_TOKEN'
      );
    }

    user.passwordHash = await hashPassword(password);
    user.resetTokenHash = null;
    user.resetTokenExpiresAt = null;
    await user.save();

    // Immediately revoke all active sessions after password reset
    await revokeUserSessions(user._id, 'PASSWORD_RESET');
    clearSessionCookie(res);

    await recordAudit({
      schoolId: user.schoolId,
      actor: user,
      action: 'PASSWORD_RESET_COMPLETED',
      entityType: 'User',
      entityId: user._id,
      summary: `Password reset completed and sessions revoked for ${maskEmail(user.email)}`,
    });

    res.json({
      message: 'Password has been reset successfully. All previous sessions have been signed out.',
    });
  })
);

router.get(
  '/invites/verify',
  inviteVerifyRateLimiter,
  asyncHandler(async (req, res) => {
    const token = typeof req.query.token === 'string' ? req.query.token.trim() : '';
    if (!token || token.length < 16 || token.length > 256) {
      throw new AppError(400, 'Invitation token is invalid or missing', 'TOKEN_REQUIRED');
    }

    const tokenHash = hashOpaqueToken(token);
    const invite = await Invitation.findOne({ tokenHash })
      .populate('schoolId', 'name code status')
      .lean();

    if (!invite || invite.status !== 'PENDING' || new Date(invite.expiresAt) < new Date()) {
      throw new AppError(400, 'Invitation is invalid, used, or expired.', 'INVITE_INVALID');
    }

    if (invite.schoolId?.status && invite.schoolId.status !== 'ACTIVE') {
      throw new AppError(403, 'The school associated with this invitation is inactive.', 'SCHOOL_INACTIVE');
    }

    res.json({
      invitation: {
        email: invite.email,
        fullName: invite.fullName,
        role: invite.role,
        assignedClasses: invite.assignedClasses || [],
        schoolName: invite.schoolId?.name || 'School',
        schoolCode: invite.schoolId?.code || '',
        expiresAt: invite.expiresAt,
      },
    });
  })
);

router.post(
  '/invites/accept',
  verifyOriginOnly,
  inviteVerifyRateLimiter,
  asyncHandler(async (req, res) => {
    const { token, fullName, password } = acceptInviteSchema.parse(req.body);
    const tokenHash = hashOpaqueToken(token);

    // Atomically mark invitation accepted only if still PENDING and unexpired
    const invite = await Invitation.findOneAndUpdate(
      {
        tokenHash,
        status: 'PENDING',
        expiresAt: { $gt: new Date() },
      },
      { $set: { status: 'ACCEPTED', acceptedAt: new Date() } },
      { new: true }
    );

    if (!invite) {
      throw new AppError(400, 'Invitation is invalid, already used, or expired.', 'INVALID_INVITE');
    }

    const school = await School.findById(invite.schoolId).select('status');
    if (!school || school.status !== 'ACTIVE') {
      await Invitation.findByIdAndUpdate(invite._id, { status: 'PENDING', acceptedAt: null });
      throw new AppError(403, 'Associated school is not active.', 'SCHOOL_INACTIVE');
    }

    const existingUser = await User.findOne({ email: invite.email });
    if (existingUser) {
      throw new AppError(
        409,
        'An account with this email already exists.',
        'USER_EXISTS'
      );
    }

    const passwordHash = await hashPassword(password);
    const user = await User.create({
      schoolId: invite.schoolId,
      email: invite.email,
      fullName: fullName.trim(),
      passwordHash,
      role: invite.role,
      status: 'ACTIVE',
      assignedClasses: invite.role === 'TEACHER' ? invite.assignedClasses : [],
      lastLoginAt: new Date(),
    });

    if (invite.role === 'PRINCIPAL') {
      await School.findByIdAndUpdate(invite.schoolId, {
        principalName: user.fullName,
      });
    }

    await recordAudit({
      schoolId: invite.schoolId,
      actor: user,
      action: 'INVITE_ACCEPTED',
      entityType: 'User',
      entityId: user._id,
      summary: `${maskEmail(user.email)} accepted ${user.role} invitation`,
    });

    const sessionMeta = await createSession(req, res, user);
    const session = await formatUserSession(user, sessionMeta);
    res.status(201).json(session);
  })
);

export default router;
