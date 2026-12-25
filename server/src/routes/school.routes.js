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
import {
  resolveSchoolFieldSchema,
  studentFieldDefinitionSchema,
  BUILT_IN_FIELD_KEYS,
  RESERVED_KEYS,
  BLOOD_GROUPS,
  getMissingRequirementsForSchema,
} from '../utils/studentFields.js';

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

async function serializeSchoolWithAssets(schoolDoc) {
  const s = typeof schoolDoc.toObject === 'function' ? schoolDoc.toObject() : { ...schoolDoc };
  const [logoUrl, signatureUrl, stampUrl] = await Promise.all([
    resolveAccessibleFileUrl(s.logoFileRef, s._id),
    resolveAccessibleFileUrl(s.signatureFileRef, s._id),
    resolveAccessibleFileUrl(s.stampFileRef, s._id),
  ]);
  return {
    ...s,
    logoUrl,
    signatureUrl,
    stampUrl,
  };
}

router.get(
  '/current',
  asyncHandler(async (req, res) => {
    const schoolId = resolveSchoolId(req);
    const school = await School.findById(schoolId).lean();
    if (!school) {
      throw new AppError(404, 'School not found', 'SCHOOL_NOT_FOUND');
    }
    res.json({
      school: await serializeSchoolWithAssets(school),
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
      school: await serializeSchoolWithAssets(school),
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
      school: await serializeSchoolWithAssets(school),
    });
  })
);

/**
 * Unified Principal-only asset upload/replace/remove for school logo, signature, and stamp.
 * Preserves transparent PNG alpha channels; never reuses another school's assets.
 */
router.post(
  '/assets/:kind',
  requireRoles('PRINCIPAL'),
  uploadRateLimiter,
  upload.single('image'),
  asyncHandler(async (req, res) => {
    const kind = String(req.params.kind || '').toLowerCase();
    const fieldMap = {
      logo: { field: 'logoFileRef', urlKey: 'logoUrl', folder: 'logos', label: 'School logo' },
      signature: { field: 'signatureFileRef', urlKey: 'signatureUrl', folder: 'signatures', label: 'Principal signature' },
      stamp: { field: 'stampFileRef', urlKey: 'stampUrl', folder: 'stamps', label: 'School stamp' },
    };
    if (!fieldMap[kind]) {
      throw new AppError(400, 'Asset kind must be logo, signature, or stamp.', 'INVALID_ASSET_KIND');
    }
    if (!req.file) {
      throw new AppError(400, 'Please select a PNG, JPG, or WebP image file.', 'FILE_REQUIRED');
    }

    const schoolId = resolveSchoolId(req);
    const { buffer: optimized } = await validateAndNormalizeImage(req.file.buffer, {
      claimedMimeType: req.file.mimetype,
      width: 600,
      height: 600,
      fit: 'inside',
      withoutEnlargement: true,
      outputFormat: 'png',
    });

    const school = await School.findById(schoolId);
    if (!school) throw new AppError(404, 'School not found', 'SCHOOL_NOT_FOUND');

    const storage = getStorageProvider();
    const meta = fieldMap[kind];
    const key = generateSafeStorageKey(`schools/${schoolId}/${meta.folder}`, 'png');
    const newRef = await storage.putObject({
      key,
      buffer: optimized,
      contentType: 'image/png',
      metadata: { schoolId: String(schoolId), assetType: `SCHOOL_${kind.toUpperCase()}` },
    });

    if (school[meta.field]) {
      await storage.deleteObject(school[meta.field]);
    }
    school[meta.field] = newRef;
    school.cardRenderVersion = (school.cardRenderVersion || 1) + 1;
    await school.save();

    await recordAudit({
      schoolId,
      actor: req.user,
      action: `SCHOOL_${kind.toUpperCase()}_UPDATED`,
      entityType: 'School',
      entityId: school._id,
      summary: `Uploaded new ${meta.label.toLowerCase()}`,
    });

    const serialized = await serializeSchoolWithAssets(school);
    res.json({
      kind,
      assetRef: newRef,
      assetUrl: serialized[meta.urlKey],
      school: serialized,
    });
  })
);

router.delete(
  '/assets/:kind',
  requireRoles('PRINCIPAL'),
  asyncHandler(async (req, res) => {
    const kind = String(req.params.kind || '').toLowerCase();
    const fieldMap = {
      logo: { field: 'logoFileRef', label: 'School logo' },
      signature: { field: 'signatureFileRef', label: 'Principal signature' },
      stamp: { field: 'stampFileRef', label: 'School stamp' },
    };
    if (!fieldMap[kind]) {
      throw new AppError(400, 'Asset kind must be logo, signature, or stamp.', 'INVALID_ASSET_KIND');
    }

    const schoolId = resolveSchoolId(req);
    const school = await School.findById(schoolId);
    if (!school) throw new AppError(404, 'School not found', 'SCHOOL_NOT_FOUND');

    const meta = fieldMap[kind];
    if (school[meta.field]) {
      await getStorageProvider().deleteObject(school[meta.field]);
      school[meta.field] = null;
      school.cardRenderVersion = (school.cardRenderVersion || 1) + 1;
      await school.save();

      await recordAudit({
        schoolId,
        actor: req.user,
        action: `SCHOOL_${kind.toUpperCase()}_REMOVED`,
        entityType: 'School',
        entityId: school._id,
        summary: `Removed ${meta.label.toLowerCase()}`,
      });
    }

    res.json({
      message: `${meta.label} removed.`,
      school: await serializeSchoolWithAssets(school),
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

/**
 * School-scoped student field schema (single source of truth for admission form,
 * bulk import validation, and card-readiness checks).
 * Readable by Principal, Clerk, and Class Teacher so entry forms reflect live rules.
 */
router.get(
  '/student-fields',
  asyncHandler(async (req, res) => {
    const schoolId = resolveSchoolId(req);
    const school = await School.findById(schoolId)
      .select('studentFieldSchema studentFieldSchemaVersion studentFieldSchemaPublishedAt')
      .lean();
    if (!school) {
      throw new AppError(404, 'School not found', 'SCHOOL_NOT_FOUND');
    }

    const fields = resolveSchoolFieldSchema(school);

    let fieldUsageCounts = {};
    let incompleteStudentCount = 0;
    if (req.user.role === 'PRINCIPAL') {
      const students = await Student.find({ schoolId, isArchived: false })
        .select(
          'fullName admissionNumber className division rollNumber dateOfBirth bloodGroup mobileNumber address academicYear customFields originalPhotoRef processedPhotoRef'
        )
        .lean();

      for (const f of fields) {
        if (BUILT_IN_FIELD_KEYS.has(f.key)) continue;
        let count = 0;
        for (const s of students) {
          const v = s.customFields?.[f.key];
          if (v !== undefined && v !== null && String(v).trim() !== '') {
            count += 1;
          }
        }
        fieldUsageCounts[f.key] = count;
      }

      for (const s of students) {
        if (getMissingRequirementsForSchema(s, fields).length > 0) {
          incompleteStudentCount += 1;
        }
      }
    }

    res.json({
      fields,
      version: school.studentFieldSchemaVersion || 1,
      publishedAt: school.studentFieldSchemaPublishedAt || null,
      ...(req.user.role === 'PRINCIPAL'
        ? { fieldUsageCounts, incompleteStudentCount }
        : {}),
    });
  })
);

const publishFieldsSchema = z.object({
  fields: z.array(studentFieldDefinitionSchema).min(1).max(60),
  confirmDeleteWithData: z.boolean().optional().default(false),
});

router.put(
  '/student-fields',
  requireRoles('PRINCIPAL'),
  asyncHandler(async (req, res) => {
    const schoolId = resolveSchoolId(req);
    const { fields: rawFields, confirmDeleteWithData } = publishFieldsSchema.parse(req.body);

    const school = await School.findById(schoolId);
    if (!school) {
      throw new AppError(404, 'School not found', 'SCHOOL_NOT_FOUND');
    }

    const previousFields = resolveSchoolFieldSchema(school);
    const prevCustomKeys = new Set(
      previousFields.filter((f) => !BUILT_IN_FIELD_KEYS.has(f.key)).map((f) => f.key)
    );

    // Ensure unique keys and prevent reserved key injection
    const seenKeys = new Set();
    const cleaned = [];
    for (let i = 0; i < rawFields.length; i += 1) {
      const f = rawFields[i];
      const key = f.key.trim();
      if (RESERVED_KEYS.has(key)) {
        throw new AppError(400, `Field key "${key}" is reserved.`, 'RESERVED_FIELD_KEY');
      }
      if (seenKeys.has(key)) {
        throw new AppError(400, `Duplicate field key "${key}".`, 'DUPLICATE_FIELD_KEY');
      }
      seenKeys.add(key);

      if (f.type === 'select' && f.key !== 'bloodGroup' && (!f.options || f.options.length === 0)) {
        throw new AppError(
          400,
          `Select field "${f.label}" requires at least one option.`,
          'SELECT_OPTIONS_REQUIRED'
        );
      }

      const isBuiltIn = BUILT_IN_FIELD_KEYS.has(key);
      const isSystemLocked =
        key === 'fullName' ||
        key === 'admissionNumber' ||
        key === 'classDivision' ||
        key === 'rollNumber';

      const archived = isSystemLocked ? false : Boolean(f.archived);
      const collected = isSystemLocked ? true : archived ? false : Boolean(f.collected);
      const required = isSystemLocked ? true : collected ? Boolean(f.required) : false;

      cleaned.push({
        key,
        label: f.label.trim(),
        helpText: (f.helpText || '').trim(),
        type: key === 'bloodGroup' ? 'select' : f.type,
        options:
          key === 'bloodGroup'
            ? [...BLOOD_GROUPS]
            : f.type === 'select'
            ? [...new Set((f.options || []).map((o) => o.trim()).filter(Boolean))]
            : [],
        collected,
        required,
        builtIn: isBuiltIn,
        systemLocked: isSystemLocked,
        archived,
        order: Number.isFinite(f.order) ? f.order : i + 1,
      });
    }

    // Ensure every built-in field stays present in school schema
    for (const prev of previousFields) {
      if (BUILT_IN_FIELD_KEYS.has(prev.key) && !seenKeys.has(prev.key)) {
        cleaned.push({
          ...prev,
          collected: prev.systemLocked ? true : false,
          required: prev.systemLocked ? true : false,
          archived: prev.systemLocked ? false : true,
        });
      }
    }

    // Protect saved student data when a custom field definition is removed (not archived)
    const removedCustomKeys = [...prevCustomKeys].filter((k) => !seenKeys.has(k));
    if (removedCustomKeys.length > 0 && !confirmDeleteWithData) {
      const studentsWithData = [];
      for (const k of removedCustomKeys) {
        const count = await Student.countDocuments({
          schoolId,
          [`customFields.${k}`]: { $exists: true, $nin: ['', null] },
        });
        if (count > 0) {
          studentsWithData.push({ key: k, studentCount: count });
        }
      }
      if (studentsWithData.length > 0) {
        throw new AppError(
          409,
          `Cannot remove field(s) that have saved student values without confirmation. Consider archiving instead to preserve history.`,
          'FIELD_HAS_SAVED_DATA',
          { fieldsWithData: studentsWithData }
        );
      }
    }

    school.studentFieldSchema = cleaned;
    school.studentFieldSchemaVersion = (school.studentFieldSchemaVersion || 1) + 1;
    school.studentFieldSchemaPublishedAt = new Date();
    await school.save();

    const effectiveSchema = resolveSchoolFieldSchema(school);

    // Recalculate cardStatus for all students in this school WITHOUT modifying/deleting field values
    const students = await Student.find({ schoolId }).select(
      'fullName admissionNumber className division rollNumber dateOfBirth bloodGroup mobileNumber address academicYear customFields originalPhotoRef processedPhotoRef cardStatus'
    );

    let incompleteCount = 0;
    const bulkOps = [];
    for (const s of students) {
      const nextStatus =
        getMissingRequirementsForSchema(s, effectiveSchema).length === 0
          ? 'READY'
          : 'INCOMPLETE';
      if (nextStatus === 'INCOMPLETE' && !s.isArchived) {
        incompleteCount += 1;
      }
      if (s.cardStatus !== nextStatus) {
        bulkOps.push({
          updateOne: {
            filter: { _id: s._id, schoolId },
            update: { $set: { cardStatus: nextStatus } },
          },
        });
      }
    }
    if (bulkOps.length > 0) {
      await Student.bulkWrite(bulkOps);
    }

    await recordAudit({
      schoolId,
      actor: req.user,
      action: 'STUDENT_FIELDS_UPDATED',
      entityType: 'School',
      entityId: school._id,
      summary: `Published student field schema v${school.studentFieldSchemaVersion} (${effectiveSchema.length} field definitions)`,
      metadata: {
        version: school.studentFieldSchemaVersion,
        removedCustomKeysCount: removedCustomKeys.length,
        recalculatedStudents: bulkOps.length,
      },
    });

    res.json({
      fields: effectiveSchema,
      version: school.studentFieldSchemaVersion,
      publishedAt: school.studentFieldSchemaPublishedAt,
      incompleteStudentCount: incompleteCount,
      recalculatedCount: bulkOps.length,
    });
  })
);

export default router;
