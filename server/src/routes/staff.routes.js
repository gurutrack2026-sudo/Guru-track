import express from 'express';
import { z } from 'zod';
import { User } from '../models/User.js';
import { Invitation } from '../models/Invitation.js';
import { ClassRoom } from '../models/ClassRoom.js';
import { School } from '../models/School.js';
import {
  authenticate,
  csrfProtect,
  requireRoles,
  resolveSchoolId,
  revokeUserSessions,
} from '../middleware/auth.js';
import { inviteCreateRateLimiter } from '../middleware/rateLimit.js';
import { AppError, asyncHandler } from '../middleware/errorHandler.js';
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
import { assertValidObjectId } from '../utils/fileValidation.js';

const router = express.Router();

router.use(authenticate, requireRoles('PRINCIPAL'), csrfProtect);

const assignedClassInput = z.object({
  classId: z.string().min(1),
  division: z.string().max(10).optional().default(''),
});

const createStaffSchema = z.object({
  email: z.string().email('Valid email is required').max(254),
  fullName: z.string().min(2, 'Full name is required').max(120),
  role: z.enum(['CLERK', 'TEACHER']),
  assignedClasses: z.array(assignedClassInput).optional().default([]),
  initialPassword: z.string().min(8).max(128).optional(),
});

const updateStaffSchema = z.object({
  fullName: z.string().min(2).max(120).optional(),
  status: z.enum(['ACTIVE', 'INACTIVE']).optional(),
  assignedClasses: z.array(assignedClassInput).optional(),
});

async function resolveAssignedClasses(schoolId, inputs) {
  if (!inputs || inputs.length === 0) return [];
  for (const item of inputs) {
    assertValidObjectId(item.classId, 'classId');
  }
  const classIds = inputs.map((i) => i.classId);
  const classes = await ClassRoom.find({
    schoolId,
    _id: { $in: classIds },
  }).lean();

  const classMap = new Map(classes.map((c) => [String(c._id), c]));
  return inputs.map((item) => {
    const cls = classMap.get(String(item.classId));
    if (!cls) {
      throw new AppError(
        400,
        'One or more selected classes do not belong to your school.',
        'INVALID_CLASS_ASSIGNMENT'
      );
    }
    const division = (item.division || '').trim().toUpperCase();
    if (division && !cls.divisions.includes(division)) {
      throw new AppError(
        400,
        `Division ${division} does not exist in ${cls.name}.`,
        'INVALID_DIVISION_ASSIGNMENT'
      );
    }
    return {
      classId: cls._id,
      className: cls.name,
      division,
    };
  });
}

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const schoolId = resolveSchoolId(req);
    const [staff, pendingInvites, classes] = await Promise.all([
      User.find({
        schoolId,
        role: { $in: ['CLERK', 'TEACHER'] },
      })
        .select('email fullName role status assignedClasses lastLoginAt createdAt')
        .sort({ role: 1, fullName: 1 })
        .lean(),
      Invitation.find({
        schoolId,
        role: { $in: ['CLERK', 'TEACHER'] },
        status: 'PENDING',
      })
        .select('email fullName role assignedClasses status expiresAt createdAt')
        .sort({ createdAt: -1 })
        .lean(),
      ClassRoom.find({ schoolId, isActive: true })
        .sort({ numericOrder: 1, name: 1 })
        .lean(),
    ]);

    res.json({ staff, pendingInvites, classes });
  })
);

router.post(
  '/',
  inviteCreateRateLimiter,
  asyncHandler(async (req, res) => {
    const schoolId = resolveSchoolId(req);
    const data = createStaffSchema.parse(req.body);
    const email = normalizeEmail(data.email);

    const existing = await User.findOne({ email });
    if (existing) {
      throw new AppError(
        409,
        'An account with this email already exists.',
        'EMAIL_IN_USE'
      );
    }

    let resolvedClasses = [];
    if (data.role === 'TEACHER') {
      if (!data.assignedClasses || data.assignedClasses.length === 0) {
        throw new AppError(
          400,
          'A Class Teacher must be assigned to at least one class/division.',
          'ASSIGNED_CLASS_REQUIRED'
        );
      }
      resolvedClasses = await resolveAssignedClasses(schoolId, data.assignedClasses);
    }

    if (data.initialPassword) {
      const passwordHash = await hashPassword(data.initialPassword);
      const user = await User.create({
        schoolId,
        email,
        fullName: data.fullName.trim(),
        passwordHash,
        role: data.role,
        status: 'ACTIVE',
        assignedClasses: resolvedClasses,
      });

      await recordAudit({
        schoolId,
        actor: req.user,
        action: 'STAFF_CREATED',
        entityType: 'User',
        entityId: user._id,
        summary: `Created ${data.role} account (${maskEmail(email)})`,
      });

      return res.status(201).json({
        mode: 'DIRECT_ACCOUNT',
        staff: {
          _id: user._id,
          email: user.email,
          fullName: user.fullName,
          role: user.role,
          status: user.status,
          assignedClasses: user.assignedClasses,
        },
      });
    }

    await Invitation.updateMany(
      { schoolId, email, status: 'PENDING' },
      { status: 'REVOKED' }
    );

    const rawToken = generateOpaqueToken(32);
    const tokenHash = hashOpaqueToken(rawToken);

    const invitation = await Invitation.create({
      schoolId,
      email,
      fullName: data.fullName.trim(),
      role: data.role,
      assignedClasses: resolvedClasses,
      tokenHash,
      status: 'PENDING',
      expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      invitedBy: req.user._id,
    });

    const school = await School.findById(schoolId).select('name').lean();
    const origin = env.frontendUrls[0] || 'http://localhost:5173';
    const invitePath = `/accept-invite?token=${encodeURIComponent(rawToken)}`;
    const inviteUrl = `${origin}${invitePath}`;
    const safeSchoolName = escapeHtml(school?.name || 'your school');
    const safeRole = escapeHtml(data.role);
    const safeInviteUrl = escapeHtml(inviteUrl);

    const mailResult = await sendTransactionalEmail({
      to: email,
      subject: `Identicard — ${data.role} Invitation for ${school?.name || 'School'}`,
      text: `You have been invited as ${data.role} at ${school?.name || 'your school'}. Accept your invitation: ${inviteUrl}`,
      html: `<p>You have been invited as <strong>${safeRole}</strong> at <strong>${safeSchoolName}</strong>.</p><p><a href="${safeInviteUrl}">Accept Invitation</a></p>`,
    });

    await recordAudit({
      schoolId,
      actor: req.user,
      action: 'STAFF_INVITED',
      entityType: 'Invitation',
      entityId: invitation._id,
      summary: `Invited ${data.role} (${maskEmail(email)})`,
    });

    res.status(201).json({
      mode: 'INVITATION',
      invitation: {
        _id: invitation._id,
        email: invitation.email,
        fullName: invitation.fullName,
        role: invitation.role,
        assignedClasses: invitation.assignedClasses,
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
  '/:id',
  asyncHandler(async (req, res) => {
    assertValidObjectId(req.params.id, 'staff id');
    const schoolId = resolveSchoolId(req);
    const data = updateStaffSchema.parse(req.body);

    const staff = await User.findOne({
      _id: req.params.id,
      schoolId,
      role: { $in: ['CLERK', 'TEACHER'] },
    });
    if (!staff) {
      throw new AppError(404, 'Staff member not found in your school', 'STAFF_NOT_FOUND');
    }

    const previousStatus = staff.status;
    if (data.fullName !== undefined) staff.fullName = data.fullName.trim();
    if (data.status !== undefined) staff.status = data.status;

    if (data.assignedClasses !== undefined) {
      if (staff.role === 'TEACHER' && data.assignedClasses.length === 0) {
        throw new AppError(
          400,
          'A Class Teacher must keep at least one assigned class.',
          'ASSIGNED_CLASS_REQUIRED'
        );
      }
      staff.assignedClasses =
        staff.role === 'TEACHER'
          ? await resolveAssignedClasses(schoolId, data.assignedClasses)
          : [];
    }

    await staff.save();

    if (data.status === 'INACTIVE' || data.assignedClasses !== undefined) {
      await revokeUserSessions(
        staff._id,
        data.status === 'INACTIVE' ? 'STAFF_DISABLED' : 'ASSIGNMENTS_CHANGED'
      );
    }

    await recordAudit({
      schoolId,
      actor: req.user,
      action:
        data.status !== undefined && data.status !== previousStatus
          ? 'STAFF_STATUS_UPDATED'
          : 'STAFF_UPDATED',
      entityType: 'User',
      entityId: staff._id,
      summary: `Updated staff account (${maskEmail(staff.email)})`,
      metadata: {
        role: staff.role,
        status: staff.status,
        classesUpdated: data.assignedClasses !== undefined,
      },
    });

    res.json({
      staff: {
        _id: staff._id,
        email: staff.email,
        fullName: staff.fullName,
        role: staff.role,
        status: staff.status,
        assignedClasses: staff.assignedClasses,
      },
    });
  })
);

router.delete(
  '/invitations/:id',
  asyncHandler(async (req, res) => {
    assertValidObjectId(req.params.id, 'invitation id');
    const schoolId = resolveSchoolId(req);
    const invite = await Invitation.findOneAndUpdate(
      { _id: req.params.id, schoolId },
      { status: 'REVOKED' },
      { new: true }
    ).select('email role status expiresAt');
    if (!invite) {
      throw new AppError(404, 'Invitation not found', 'INVITE_NOT_FOUND');
    }

    await recordAudit({
      schoolId,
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
