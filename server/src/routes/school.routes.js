import express from 'express';
import mongoose from 'mongoose';
import multer from 'multer';
import { z } from 'zod';
import { School } from '../models/School.js';
import { ClassRoom } from '../models/ClassRoom.js';
import { Student } from '../models/Student.js';
import { User } from '../models/User.js';
import { CardTemplate } from '../models/CardTemplate.js';
import {
  authenticate,
  csrfProtect,
  requireRoles,
  resolveSchoolId,
  buildTeacherStudentFilter,
} from '../middleware/auth.js';
import { uploadRateLimiter } from '../middleware/rateLimit.js';
import { AppError, asyncHandler } from '../middleware/errorHandler.js';
import { getStorageProvider, getStorageMode, resolveAccessibleFileUrl } from '../storage/index.js';
import { recordAudit } from '../utils/audit.js';
import {
  validateAndNormalizeImage,
  generateSafeStorageKey,
  isSafeHttpUrl,
} from '../utils/fileValidation.js';

const router = express.Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 3 * 1024 * 1024, files: 1 },
});

router.use(authenticate, requireRoles('PRINCIPAL', 'CLERK', 'TEACHER'), csrfProtect);

const settingsSchema = z.object({
  name: z.string().min(2, 'School name is required').max(160),
  address: z.string().max(300).optional().default(''),
  phone: z.string().max(30).optional().default(''),
  email: z.string().email('Invalid email').optional().or(z.literal('')).default(''),
  website: z
    .string()
    .max(160)
    .refine(isSafeHttpUrl, 'Website must start with http:// or https://')
    .optional()
    .default(''),
  principalName: z.string().max(120).optional().default(''),
  currentAcademicYear: z.string().min(4).max(20),
});

router.get(
  '/current',
  asyncHandler(async (req, res) => {
    const schoolId = resolveSchoolId(req);
    const school = await School.findById(schoolId).lean();
    if (!school) {
      throw new AppError(404, 'School not found', 'SCHOOL_NOT_FOUND');
    }
    res.json({
      school: {
        ...school,
        logoUrl: await resolveAccessibleFileUrl(school.logoFileRef, school._id),
      },
      storageMode: getStorageMode(),
    });
  })
);

router.get(
  '/dashboard',
  asyncHandler(async (req, res) => {
    const schoolId = resolveSchoolId(req);
    const school = await School.findById(schoolId).lean();
    if (!school) {
      throw new AppError(404, 'School not found', 'SCHOOL_NOT_FOUND');
    }

    const teacherFilter = buildTeacherStudentFilter(req.user);
    const baseStudentFilter = { schoolId, isArchived: false, ...teacherFilter };

    const classFilter = { schoolId, isActive: true };
    if (req.user.role === 'TEACHER') {
      const assignedIds = (req.user.assignedClasses || []).map((a) => a.classId);
      classFilter._id = { $in: assignedIds };
    }

    // Prevent teachers with empty assignedClasses from receiving school-wide aggregates
    const shouldSkipBreakdown =
      req.user.role === 'TEACHER' && (req.user.assignedClasses || []).length === 0;

    const breakdownPromise = shouldSkipBreakdown
      ? Promise.resolve([])
      : Student.aggregate([
          {
            $match: {
              schoolId: new mongoose.Types.ObjectId(school._id),
              isArchived: false,
              ...(req.user.role === 'TEACHER' ? teacherFilter : {}),
            },
          },
          {
            $group: {
              _id: { className: '$className', division: '$division' },
              total: { $sum: 1 },
              ready: {
                $sum: { $cond: [{ $eq: ['$cardStatus', 'READY'] }, 1, 0] },
              },
              incomplete: {
                $sum: { $cond: [{ $eq: ['$cardStatus', 'INCOMPLETE'] }, 1, 0] },
              },
            },
          },
          { $sort: { '_id.className': 1, '_id.division': 1 } },
        ]);

    const [
      totalStudents,
      readyCards,
      incompleteCards,
      archivedStudents,
      totalClasses,
      staffCount,
      templateCount,
      classBreakdown,
    ] = await Promise.all([
      Student.countDocuments(baseStudentFilter),
      Student.countDocuments({ ...baseStudentFilter, cardStatus: 'READY' }),
      Student.countDocuments({ ...baseStudentFilter, cardStatus: 'INCOMPLETE' }),
      Student.countDocuments({ schoolId, isArchived: true, ...teacherFilter }),
      ClassRoom.countDocuments(classFilter),
      req.user.role === 'PRINCIPAL'
        ? User.countDocuments({
            schoolId,
            role: { $in: ['CLERK', 'TEACHER'] },
            status: 'ACTIVE',
          })
        : Promise.resolve(null),
      CardTemplate.countDocuments({ schoolId }),
      breakdownPromise,
    ]);

    res.json({
      school: {
        ...school,
        logoUrl: await resolveAccessibleFileUrl(school.logoFileRef, school._id),
      },
      summary: {
        totalStudents,
        readyCards,
        incompleteCards,
        archivedStudents,
        totalClasses,
        staffCount,
        templateCount,
        storageMode: getStorageMode(),
      },
      classBreakdown: classBreakdown.map((item) => ({
        className: item._id.className,
        division: item._id.division,
        total: item.total,
        ready: item.ready,
        incomplete: item.incomplete,
      })),
    });
  })
);

router.patch(
  '/settings',
  requireRoles('PRINCIPAL'),
  asyncHandler(async (req, res) => {
    const schoolId = resolveSchoolId(req);
    const data = settingsSchema.parse(req.body);

    const school = await School.findByIdAndUpdate(schoolId, data, {
      new: true,
      runValidators: true,
    });
    if (!school) {
      throw new AppError(404, 'School not found', 'SCHOOL_NOT_FOUND');
    }

    await recordAudit({
      schoolId,
      actor: req.user,
      action: 'SCHOOL_SETTINGS_UPDATED',
      entityType: 'School',
      entityId: school._id,
      summary: `Updated school settings for "${school.name}"`,
    });

    res.json({
      school: {
        ...school.toObject(),
        logoUrl: await resolveAccessibleFileUrl(school.logoFileRef, school._id),
      },
    });
  })
);

router.post(
  '/logo',
  requireRoles('PRINCIPAL'),
  uploadRateLimiter,
  upload.single('logo'),
  asyncHandler(async (req, res) => {
    const schoolId = resolveSchoolId(req);
    if (!req.file) {
      throw new AppError(400, 'Please select a logo image file.', 'FILE_REQUIRED');
    }

    const { buffer: optimized } = await validateAndNormalizeImage(req.file.buffer, {
      claimedMimeType: req.file.mimetype,
      width: 512,
      height: 512,
      fit: 'inside',
      withoutEnlargement: true,
      outputFormat: 'png',
    });

    const school = await School.findById(schoolId);
    if (!school) {
      throw new AppError(404, 'School not found', 'SCHOOL_NOT_FOUND');
    }

    const storage = getStorageProvider();
    const key = generateSafeStorageKey(`schools/${schoolId}/logos`, 'png');
    const newRef = await storage.putObject({
      key,
      buffer: optimized,
      contentType: 'image/png',
      metadata: { schoolId: String(schoolId), assetType: 'SCHOOL_LOGO' },
    });

    if (school.logoFileRef) {
      await storage.deleteObject(school.logoFileRef);
    }

    school.logoFileRef = newRef;
    await school.save();

    await recordAudit({
      schoolId,
      actor: req.user,
      action: 'SCHOOL_LOGO_UPDATED',
      entityType: 'School',
      entityId: school._id,
      summary: 'Uploaded new school logo',
    });

    res.json({
      logoFileRef: newRef,
      logoUrl: await resolveAccessibleFileUrl(newRef, school._id),
    });
  })
);

router.delete(
  '/logo',
  requireRoles('PRINCIPAL'),
  asyncHandler(async (req, res) => {
    const schoolId = resolveSchoolId(req);
    const school = await School.findById(schoolId);
    if (!school) {
      throw new AppError(404, 'School not found', 'SCHOOL_NOT_FOUND');
    }

    if (school.logoFileRef) {
      await getStorageProvider().deleteObject(school.logoFileRef);
      school.logoFileRef = null;
      await school.save();

      await recordAudit({
        schoolId,
        actor: req.user,
        action: 'SCHOOL_LOGO_REMOVED',
        entityType: 'School',
        entityId: school._id,
        summary: 'Removed custom school logo',
      });
    }

    res.json({ message: 'School logo removed; reverted to placeholder.', logoUrl: null });
  })
);

export default router;
