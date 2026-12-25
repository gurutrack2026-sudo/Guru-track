import express from 'express';
import { z } from 'zod';
import { School } from '../models/School.js';
import { User } from '../models/User.js';
import { Invitation } from '../models/Invitation.js';
import {
  authenticate,
  csrfProtect,
  requireRoles,
  revokeSchoolSessions,
  revokeUserSessions,
} from '../middleware/auth.js';
import { inviteCreateRateLimiter } from '../middleware/rateLimit.js';
import { AppError, asyncHandler } from '../middleware/errorHandler.js';
import { ensureSchoolTemplates, ensureSchoolDefaultClasses } from '../utils/bootstrap.js';
import { recordAudit } from '../utils/audit.js';
import { sendTransactionalEmail } from '../utils/email.js';
import { env } from '../config/env.js';
import {
  hashPassword,
  normalizeEmail,
  maskEmail,
  hashOpaqueToken,
  generateOpaqueToken,
  escapeHtml,
} from '../utils/password.js';
import { assertValidObjectId, isSafeHttpUrl } from '../utils/fileValidation.js';

const router = express.Router();

router.use(authenticate, requireRoles('SUPER_ADMIN'), csrfProtect);

const createSchoolSchema = z.object({
  name: z.string().min(2, 'School name is required').max(160),
  code: z
    .string()
    .min(2, 'School code is required')
    .max(24)
    .regex(/^[A-Za-z0-9_-]+$/, 'School code may contain letters, numbers, - and _'),
  address: z.string().max(300).optional().default(''),
  phone: z.string().max(30).optional().default(''),
  email: z.string().email().optional().or(z.literal('')).default(''),
  website: z
    .string()
    .max(160)
    .refine(isSafeHttpUrl, 'Website must start with http:// or https://')
    .optional()
    .default(''),
  currentAcademicYear: z.string().min(4).max(20).optional().default('2026-27'),
});

const updateSchoolSchema = z.object({
  name: z.string().min(2).max(160).optional(),
  code: z
    .string()
    .min(2)
    .max(24)
    .regex(/^[A-Za-z0-9_-]+$/)
    .optional(),
  address: z.string().max(300).optional(),
  phone: z.string().max(30).optional(),
  email: z.string().email().optional().or(z.literal('')),
  website: z
    .string()
    .max(160)
    .refine(isSafeHttpUrl, 'Website must start with http:// or https://')
    .optional(),
  currentAcademicYear: z.string().min(4).max(20).optional(),
  status: z.enum(['ACTIVE', 'INACTIVE']).optional(),
});

const invitePrincipalSchema = z.object({
  schoolId: z.string().min(1, 'School is required'),
  email: z.string().email('Valid Principal email is required').max(254),
  fullName: z.string().min(2, 'Principal full name is required').max(120),
  initialPassword: z.string().min(8).max(128).optional(),
});

router.get(
  '/overview',
  asyncHandler(async (_req, res) => {
    const [schools, principals, pendingInvites, staffCounts] = await Promise.all([
      School.find().sort({ createdAt: -1 }).lean(),
      User.find({ role: 'PRINCIPAL' })
        .select('schoolId email fullName role status lastLoginAt createdAt')
        .populate('schoolId', 'name code status')
        .sort({ createdAt: -1 })
        .lean(),
      Invitation.find({ role: 'PRINCIPAL', status: 'PENDING' })
        .select('schoolId email fullName role status expiresAt createdAt')
        .populate('schoolId', 'name code')
        .sort({ createdAt: -1 })
        .lean(),
      User.aggregate([
        { $match: { schoolId: { $ne: null } } },
        { $group: { _id: '$schoolId', userCount: { $sum: 1 } } },
      ]),
    ]);

    const userCountBySchool = new Map(
      staffCounts.map((row) => [String(row._id), row.userCount])
    );

    const schoolsSummary = schools.map((s) => ({
      ...s,
      userCount: userCountBySchool.get(String(s._id)) || 0,
    }));

    res.json({
      stats: {
        totalSchools: schools.length,
        activeSchools: schools.filter((s) => s.status === 'ACTIVE').length,
        authorizedPrincipals: principals.length,
        pendingPrincipalInvites: pendingInvites.length,
      },
      schools: schoolsSummary,
      principals,
      pendingInvites,
    });
  })
);

router.post(
  '/schools',
  asyncHandler(async (req, res) => {
    const data = createSchoolSchema.parse(req.body);
    const school = await School.create({
      ...data,
      code: data.code.toUpperCase(),
      status: 'ACTIVE',
    });

    await ensureSchoolTemplates(school);
    await ensureSchoolDefaultClasses(school);

    await recordAudit({
      schoolId: school._id,
      actor: req.user,
      action: 'SCHOOL_CREATE',
      entityType: 'School',
      entityId: school._id,
      summary: `Created school "${school.name}" (${school.code})`,
    });

    res.status(201).json({ school });
  })
);

router.patch(
  '/schools/:id',
  asyncHandler(async (req, res) => {
    assertValidObjectId(req.params.id, 'school id');
    const data = updateSchoolSchema.parse(req.body);
    if (data.code) data.code = data.code.toUpperCase();

    const school = await School.findByIdAndUpdate(req.params.id, data, {
      new: true,
      runValidators: true,
    });
    if (!school) {
      throw new AppError(404, 'School not found', 'SCHOOL_NOT_FOUND');
    }

    if (data.status === 'INACTIVE') {
      await revokeSchoolSessions(school._id, 'SCHOOL_DEACTIVATED');
    }

    await recordAudit({
      schoolId: school._id,
      actor: req.user,
      action: 'SCHOOL_UPDATE',
      entityType: 'School',
      entityId: school._id,
      summary: `Updated school "${school.name}" (status: ${school.status})`,
    });

    res.json({ school });
  })
);

router.post(
  '/principals/invite',
  inviteCreateRateLimiter,
  asyncHandler(async (req, res) => {
    const data = invitePrincipalSchema.parse(req.body);
    assertValidObjectId(data.schoolId, 'schoolId');
    const school = await School.findById(data.schoolId);
    if (!school) {
      throw new AppError(404, 'School not found', 'SCHOOL_NOT_FOUND');
    }

    const email = normalizeEmail(data.email);
    const existingUser = await User.findOne({ email });
    if (existingUser) {
      throw new AppError(
        409,
        'A user with this email already exists on Identicard.',
        'EMAIL_IN_USE'
      );
    }

    if (data.initialPassword) {
      const passwordHash = await hashPassword(data.initialPassword);
      const principal = await User.create({
        schoolId: school._id,
        email,
        fullName: data.fullName.trim(),
        passwordHash,
        role: 'PRINCIPAL',
        status: 'ACTIVE',
      });
      school.principalName = principal.fullName;
      await school.save();

      await recordAudit({
        schoolId: school._id,
        actor: req.user,
        action: 'PRINCIPAL_CREATED',
        entityType: 'User',
        entityId: principal._id,
        summary: `Authorized and created Principal ${maskEmail(principal.email)} for ${school.name}`,
      });

      return res.status(201).json({
        mode: 'DIRECT_ACCOUNT',
        principal: {
          _id: principal._id,
          email: principal.email,
          fullName: principal.fullName,
          role: principal.role,
          status: principal.status,
          schoolId: school._id,
        },
      });
    }

    await Invitation.updateMany(
      { email, status: 'PENDING' },
      { status: 'REVOKED' }
    );

    const rawToken = generateOpaqueToken(32);
    const tokenHash = hashOpaqueToken(rawToken);

    const invitation = await Invitation.create({
      schoolId: school._id,
      email,
      fullName: data.fullName.trim(),
      role: 'PRINCIPAL',
      tokenHash,
      status: 'PENDING',
      expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      invitedBy: req.user._id,
    });

    // Always use configured frontend origin — never trust request Origin/Host header
    const origin = env.frontendUrls[0] || 'http://localhost:5173';
    const invitePath = `/accept-invite?token=${encodeURIComponent(rawToken)}`;
    const inviteUrl = `${origin}${invitePath}`;

    const mailResult = await sendTransactionalEmail({
      to: email,
      subject: `Identicard — Principal Invitation for ${school.name}`,
      text: `You have been authorized as Principal for ${school.name}. Accept your invitation here: ${inviteUrl}`,
      html: `<p>You have been authorized as <strong>Principal</strong> for <strong>${escapeHtml(school.name)}</strong>.</p><p><a href="${escapeHtml(inviteUrl)}">Accept Invitation</a></p>`,
    });

    await recordAudit({
      schoolId: school._id,
      actor: req.user,
      action: 'PRINCIPAL_INVITED',
      entityType: 'Invitation',
      entityId: invitation._id,
      summary: `Invited Principal ${maskEmail(email)} for ${school.name}`,
    });

    res.status(201).json({
      mode: 'INVITATION',
      invitation: {
        _id: invitation._id,
        email: invitation.email,
        fullName: invitation.fullName,
        role: invitation.role,
        status: invitation.status,
        expiresAt: invitation.expiresAt,
      },
      invitePath,
      inviteUrl,
      emailSent: mailResult.sent,
    });
  })
);

router.patch(
  '/users/:id/status',
  asyncHandler(async (req, res) => {
    assertValidObjectId(req.params.id, 'user id');
    const schema = z.object({ status: z.enum(['ACTIVE', 'INACTIVE']) });
    const { status } = schema.parse(req.body);

    const target = await User.findById(req.params.id).select(
      'schoolId email fullName role status'
    );
    if (!target) {
      throw new AppError(404, 'User not found', 'USER_NOT_FOUND');
    }
    if (target.role === 'SUPER_ADMIN') {
      throw new AppError(403, 'Cannot deactivate Super Admin via this endpoint', 'FORBIDDEN');
    }

    target.status = status;
    await target.save();

    if (status === 'INACTIVE') {
      await revokeUserSessions(target._id, 'ACCOUNT_DISABLED');
    }

    await recordAudit({
      schoolId: target.schoolId,
      actor: req.user,
      action: 'USER_STATUS_UPDATE',
      entityType: 'User',
      entityId: target._id,
      summary: `Changed status of ${maskEmail(target.email)} (${target.role}) to ${status}`,
    });

    res.json({ user: target });
  })
);

router.delete(
  '/invitations/:id',
  asyncHandler(async (req, res) => {
    assertValidObjectId(req.params.id, 'invitation id');
    const invite = await Invitation.findByIdAndUpdate(
      req.params.id,
      { status: 'REVOKED' },
      { new: true }
    ).select('schoolId email role status expiresAt');
    if (!invite) {
      throw new AppError(404, 'Invitation not found', 'INVITE_NOT_FOUND');
    }

    await recordAudit({
      schoolId: invite.schoolId,
      actor: req.user,
      action: 'INVITATION_REVOKED',
      entityType: 'Invitation',
      entityId: invite._id,
      summary: `Revoked ${invite.role} invitation (${maskEmail(invite.email)})`,
    });

    res.json({ message: 'Invitation revoked', invitation: invite });
  })
);

export default router;
