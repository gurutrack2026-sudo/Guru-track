import express from 'express';
import multer from 'multer';
import { z } from 'zod';
import {
  Student,
  BLOOD_GROUPS,
  getStudentMissingRequirements,
} from '../models/Student.js';
import { ClassRoom } from '../models/ClassRoom.js';
import { School } from '../models/School.js';
import {
  authenticate,
  csrfProtect,
  requireRoles,
  resolveSchoolId,
  assertTeacherClassAccess,
  buildTeacherStudentFilter,
} from '../middleware/auth.js';
import {
  resolveSchoolFieldSchema,
  BUILT_IN_FIELD_KEYS,
  RESERVED_KEYS,
  validateSingleFieldValue,
  readStudentCustomFieldsPlain,
} from '../utils/studentFields.js';
import { uploadRateLimiter } from '../middleware/rateLimit.js';
import { AppError, asyncHandler } from '../middleware/errorHandler.js';
import {
  getStorageProvider,
  resolveAccessibleFileUrl,
} from '../storage/index.js';
import { env } from '../config/env.js';
import { recordAudit } from '../utils/audit.js';
import {
  validateAndNormalizeImage,
  generateSafeStorageKey,
  assertValidObjectId,
} from '../utils/fileValidation.js';

const router = express.Router();

const photoUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 6 * 1024 * 1024, files: 2 },
});

router.use(authenticate, requireRoles('PRINCIPAL', 'CLERK', 'TEACHER'), csrfProtect);

const ALLOWED_STUDENT_SORTS = {
  default: { className: 1, division: 1, rollNumber: 1, fullName: 1 },
  name_asc: { fullName: 1 },
  name_desc: { fullName: -1 },
  admission_asc: { admissionNumber: 1 },
  newest: { createdAt: -1 },
};

const studentPayloadSchema = z.object({
  fullName: z.string().min(2, 'Full name is required').max(140),
  admissionNumber: z
    .string()
    .min(2, 'Admission number is required')
    .max(40),
  dateOfBirth: z.string().max(40).optional().default(''),
  bloodGroup: z.string().max(10).optional().default(''),
  address: z.string().max(500).optional().default(''),
  mobileNumber: z.string().max(25).optional().default(''),
  classId: z.string().min(1, 'Class is required'),
  division: z.string().min(1, 'Division is required').max(10),
  rollNumber: z.string().min(1, 'Roll number is required').max(20),
  academicYear: z.string().max(20).optional().default(''),
  customFields: z.record(z.string(), z.union([z.string(), z.number(), z.null()])).optional().default({}),
});

async function loadSchoolFieldSchema(schoolId) {
  const school = await School.findById(schoolId).select('studentFieldSchema').lean();
  return resolveSchoolFieldSchema(school);
}

function validateAndExtractStudentFields(data, fieldSchema, existingStudent = null) {
  const errors = [];
  const builtInUpdates = {
    dateOfBirth: String(data.dateOfBirth ?? existingStudent?.dateOfBirth ?? '').trim(),
    bloodGroup: String(data.bloodGroup ?? existingStudent?.bloodGroup ?? '').trim(),
    address: String(data.address ?? existingStudent?.address ?? '').trim(),
    mobileNumber: String(data.mobileNumber ?? existingStudent?.mobileNumber ?? '').trim(),
    academicYear: String(data.academicYear ?? '').trim(),
  };

  // Preserve historic custom field values even if hidden/archived!
  const customUpdates = existingStudent ? readStudentCustomFieldsPlain(existingStudent) : {};
  const incomingCustom = data.customFields && typeof data.customFields === 'object' ? data.customFields : {};
  const schemaByKey = new Map(fieldSchema.map((f) => [f.key, f]));

  // Validate built-in configurable fields against active school schema
  for (const fieldDef of fieldSchema) {
    if (fieldDef.systemLocked) continue;

    if (BUILT_IN_FIELD_KEYS.has(fieldDef.key)) {
      if (fieldDef.archived || !fieldDef.collected) {
        // Keep historic value untouched on edits; allow blank on creates
        if (existingStudent) {
          builtInUpdates[fieldDef.key] = existingStudent[fieldDef.key] || '';
        }
        continue;
      }
      const rawVal =
        fieldDef.key === 'academicYear'
          ? builtInUpdates.academicYear
          : data[fieldDef.key];
      const check = validateSingleFieldValue(fieldDef, rawVal);
      if (check.error) errors.push(check.error);
      else builtInUpdates[fieldDef.key] = check.value;
    } else {
      if (fieldDef.archived || !fieldDef.collected) continue;
      const rawVal = Object.prototype.hasOwnProperty.call(incomingCustom, fieldDef.key)
        ? incomingCustom[fieldDef.key]
        : existingStudent
        ? customUpdates[fieldDef.key]
        : '';
      const check = validateSingleFieldValue(fieldDef, rawVal);
      if (check.error) errors.push(check.error);
      else customUpdates[fieldDef.key] = check.value;
    }
  }

  // Reject foreign / unknown custom field keys submitted from the browser
  for (const k of Object.keys(incomingCustom)) {
    if (RESERVED_KEYS.has(k) || (!schemaByKey.has(k) && !Object.prototype.hasOwnProperty.call(customUpdates, k))) {
      errors.push(`Unknown student field "${k}" is not configured for your school.`);
    }
  }

  if (errors.length > 0) {
    throw new AppError(400, errors[0], 'FIELD_VALIDATION_FAILED', { errors });
  }

  return { builtInUpdates, customUpdates };
}

async function serializeStudent(doc, fieldSchema) {
  const s = typeof doc.toObject === 'function' ? doc.toObject() : { ...doc };
  const customFields = readStudentCustomFieldsPlain(s);
  const [originalPhotoUrl, processedPhotoUrl] = await Promise.all([
    resolveAccessibleFileUrl(s.originalPhotoRef, s.schoolId),
    resolveAccessibleFileUrl(s.processedPhotoRef, s.schoolId),
  ]);
  const missingRequirements = getStudentMissingRequirements({ ...s, customFields }, fieldSchema);
  return {
    ...s,
    customFields,
    cardStatus: missingRequirements.length === 0 ? 'READY' : 'INCOMPLETE',
    originalPhotoUrl,
    processedPhotoUrl,
    displayPhotoUrl: processedPhotoUrl || originalPhotoUrl || null,
    missingRequirements,
  };
}

async function callRemoveBgApi(imageBuffer) {
  if (!env.removeBgApiKey) {
    throw new AppError(
      400,
      'External background removal API key (REMOVE_BG_API_KEY) is not configured.',
      'REMOVE_BG_NOT_CONFIGURED'
    );
  }
  const formData = new FormData();
  const blob = new Blob([imageBuffer], { type: 'image/png' });
  formData.append('image_file', blob, 'portrait.png');
  formData.append('size', 'auto');
  formData.append('bg_color', 'ffffff');
  formData.append('format', 'png');

  const response = await fetch('https://api.remove.bg/v1.0/removebg', {
    method: 'POST',
    headers: { 'X-Api-Key': env.removeBgApiKey },
    body: formData,
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new AppError(
      502,
      `Background removal provider error (${response.status}): ${errText.slice(0, 200)}`,
      'REMOVE_BG_FAILED'
    );
  }

  const arrayBuffer = await response.arrayBuffer();
  return Buffer.from(arrayBuffer);
}

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const schoolId = resolveSchoolId(req);
    const page = Math.max(1, Number(req.query.page || 1));
    const limit = Math.min(100, Math.max(1, Number(req.query.limit || 20)));
    const skip = (page - 1) * limit;

    const filter = {
      schoolId,
      isArchived: req.query.archived === 'true',
      ...buildTeacherStudentFilter(req.user),
    };

    if (typeof req.query.classId === 'string' && req.query.classId.trim()) {
      assertValidObjectId(req.query.classId.trim(), 'classId');
      filter.classId = req.query.classId.trim();
    }
    if (typeof req.query.className === 'string' && req.query.className.trim()) {
      filter.className = req.query.className.trim().slice(0, 60);
    }
    if (typeof req.query.division === 'string' && req.query.division.trim()) {
      filter.division = req.query.division.trim().toUpperCase().slice(0, 10);
    }
    if (typeof req.query.academicYear === 'string' && req.query.academicYear.trim()) {
      filter.academicYear = req.query.academicYear.trim().slice(0, 20);
    }
    if (
      typeof req.query.cardStatus === 'string' &&
      ['READY', 'INCOMPLETE'].includes(req.query.cardStatus)
    ) {
      filter.cardStatus = req.query.cardStatus;
    }
    if (
      typeof req.query.photoStatus === 'string' &&
      ['MISSING', 'UPLOADED', 'PROCESSED', 'FAILED'].includes(req.query.photoStatus)
    ) {
      filter.photoStatus = req.query.photoStatus;
    }

    if (typeof req.query.q === 'string' && req.query.q.trim()) {
      const q = req.query.q.trim().slice(0, 80).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(q, 'i');
      filter.$and = filter.$and || [];
      filter.$and.push({
        $or: [
          { fullName: regex },
          { admissionNumber: regex },
          { mobileNumber: regex },
          { rollNumber: regex },
        ],
      });
    }

    const sortKey =
      typeof req.query.sort === 'string' &&
      Object.prototype.hasOwnProperty.call(ALLOWED_STUDENT_SORTS, req.query.sort)
        ? req.query.sort
        : 'default';

    const [items, total, fieldSchema] = await Promise.all([
      Student.find(filter)
        .sort(ALLOWED_STUDENT_SORTS[sortKey])
        .skip(skip)
        .limit(limit)
        .lean(),
      Student.countDocuments(filter),
      loadSchoolFieldSchema(schoolId),
    ]);

    const students = await Promise.all(items.map((item) => serializeStudent(item, fieldSchema)));

    res.json({
      students,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
      serverRemoveBgConfigured: Boolean(env.removeBgApiKey),
    });
  })
);

router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    assertValidObjectId(req.params.id, 'student id');
    const schoolId = resolveSchoolId(req);
    const [student, fieldSchema] = await Promise.all([
      Student.findOne({ _id: req.params.id, schoolId }),
      loadSchoolFieldSchema(schoolId),
    ]);
    if (!student) {
      throw new AppError(404, 'Student not found', 'STUDENT_NOT_FOUND');
    }
    assertTeacherClassAccess(req.user, student.classId, student.className, student.division);
    res.json({
      student: await serializeStudent(student, fieldSchema),
      serverRemoveBgConfigured: Boolean(env.removeBgApiKey),
    });
  })
);

router.post(
  '/',
  asyncHandler(async (req, res) => {
    const schoolId = resolveSchoolId(req);
    const data = studentPayloadSchema.parse(req.body);
    assertValidObjectId(data.classId, 'classId');

    const classroom = await ClassRoom.findOne({
      _id: data.classId,
      schoolId,
    });
    if (!classroom) {
      throw new AppError(400, 'Selected class not found in your school', 'INVALID_CLASS');
    }

    const division = data.division.trim().toUpperCase();
    if (!classroom.divisions.includes(division)) {
      throw new AppError(
        400,
        `Division "${division}" is not configured for ${classroom.name}`,
        'INVALID_DIVISION'
      );
    }

    assertTeacherClassAccess(req.user, classroom._id, classroom.name, division);

    const admissionNumber = data.admissionNumber.trim().toUpperCase();
    const duplicate = await Student.findOne({ schoolId, admissionNumber }).lean();
    if (duplicate) {
      throw new AppError(
        409,
        `A student with Admission Number "${admissionNumber}" already exists in this school.`,
        'DUPLICATE_ADMISSION_NUMBER'
      );
    }

    const fieldSchema = await loadSchoolFieldSchema(schoolId);
    const { builtInUpdates, customUpdates } = validateAndExtractStudentFields(
      data,
      fieldSchema,
      null
    );

    const student = new Student({
      schoolId,
      fullName: data.fullName.trim(),
      admissionNumber,
      dateOfBirth: builtInUpdates.dateOfBirth,
      bloodGroup: builtInUpdates.bloodGroup,
      address: builtInUpdates.address,
      mobileNumber: builtInUpdates.mobileNumber,
      classId: classroom._id,
      className: classroom.name,
      division,
      rollNumber: data.rollNumber.trim(),
      academicYear: (builtInUpdates.academicYear || classroom.academicYear).trim(),
      customFields: customUpdates,
    });
    student.$locals = { fieldSchema };
    await student.save();

    await recordAudit({
      schoolId,
      actor: req.user,
      action: 'STUDENT_CREATE',
      entityType: 'Student',
      entityId: student._id,
      summary: `Created student record (${student.admissionNumber})`,
    });

    res.status(201).json({ student: await serializeStudent(student, fieldSchema) });
  })
);

router.put(
  '/:id',
  asyncHandler(async (req, res) => {
    assertValidObjectId(req.params.id, 'student id');
    const schoolId = resolveSchoolId(req);
    const data = studentPayloadSchema.parse(req.body);
    assertValidObjectId(data.classId, 'classId');

    const student = await Student.findOne({ _id: req.params.id, schoolId });
    if (!student) {
      throw new AppError(404, 'Student not found', 'STUDENT_NOT_FOUND');
    }

    assertTeacherClassAccess(req.user, student.classId, student.className, student.division);

    const classroom = await ClassRoom.findOne({
      _id: data.classId,
      schoolId,
    });
    if (!classroom) {
      throw new AppError(400, 'Selected class not found', 'INVALID_CLASS');
    }

    const division = data.division.trim().toUpperCase();
    if (!classroom.divisions.includes(division)) {
      throw new AppError(
        400,
        `Division "${division}" is not configured for ${classroom.name}`,
        'INVALID_DIVISION'
      );
    }

    assertTeacherClassAccess(req.user, classroom._id, classroom.name, division);

    const admissionNumber = data.admissionNumber.trim().toUpperCase();
    if (admissionNumber !== student.admissionNumber) {
      const duplicate = await Student.findOne({
        schoolId,
        admissionNumber,
        _id: { $ne: student._id },
      }).lean();
      if (duplicate) {
        throw new AppError(
          409,
          `Admission Number "${admissionNumber}" is already assigned to another student.`,
          'DUPLICATE_ADMISSION_NUMBER'
        );
      }
    }

    const fieldSchema = await loadSchoolFieldSchema(schoolId);
    const { builtInUpdates, customUpdates } = validateAndExtractStudentFields(
      data,
      fieldSchema,
      student
    );

    student.fullName = data.fullName.trim();
    student.admissionNumber = admissionNumber;
    student.dateOfBirth = builtInUpdates.dateOfBirth;
    student.bloodGroup = builtInUpdates.bloodGroup;
    student.address = builtInUpdates.address;
    student.mobileNumber = builtInUpdates.mobileNumber;
    student.classId = classroom._id;
    student.className = classroom.name;
    student.division = division;
    student.rollNumber = data.rollNumber.trim();
    student.academicYear = (
      builtInUpdates.academicYear ||
      student.academicYear ||
      classroom.academicYear
    ).trim();
    student.customFields = customUpdates;
    student.markModified('customFields');
    student.$locals = { fieldSchema };

    await student.save();

    await recordAudit({
      schoolId,
      actor: req.user,
      action: 'STUDENT_UPDATE',
      entityType: 'Student',
      entityId: student._id,
      summary: `Updated student record (${student.admissionNumber})`,
    });

    res.json({ student: await serializeStudent(student, fieldSchema) });
  })
);

router.patch(
  '/:id/archive',
  asyncHandler(async (req, res) => {
    assertValidObjectId(req.params.id, 'student id');
    const schoolId = resolveSchoolId(req);
    const schema = z.object({ archived: z.boolean() });
    const { archived } = schema.parse(req.body);

    const [student, fieldSchema] = await Promise.all([
      Student.findOne({ _id: req.params.id, schoolId }),
      loadSchoolFieldSchema(schoolId),
    ]);
    if (!student) {
      throw new AppError(404, 'Student not found', 'STUDENT_NOT_FOUND');
    }

    assertTeacherClassAccess(req.user, student.classId, student.className, student.division);

    student.isArchived = archived;
    student.archivedAt = archived ? new Date() : null;
    student.$locals = { fieldSchema };
    await student.save();

    await recordAudit({
      schoolId,
      actor: req.user,
      action: archived ? 'STUDENT_ARCHIVE' : 'STUDENT_RESTORE',
      entityType: 'Student',
      entityId: student._id,
      summary: `${archived ? 'Archived' : 'Restored'} student ${student.admissionNumber}`,
    });

    res.json({ student: await serializeStudent(student, fieldSchema) });
  })
);

/**
 * Upload student photo (original + optional processed image from browser ML model,
 * or triggers server-side remove.bg if useServerRemoveBg=true & REMOVE_BG_API_KEY is set).
 * Always preserves original photo even if background removal fails!
 */
router.post(
  '/:id/photo',
  uploadRateLimiter,
  photoUpload.fields([
    { name: 'original', maxCount: 1 },
    { name: 'processed', maxCount: 1 },
  ]),
  asyncHandler(async (req, res) => {
    assertValidObjectId(req.params.id, 'student id');
    const schoolId = resolveSchoolId(req);
    const student = await Student.findOne({ _id: req.params.id, schoolId });
    if (!student) {
      throw new AppError(404, 'Student not found', 'STUDENT_NOT_FOUND');
    }

    assertTeacherClassAccess(req.user, student.classId, student.className, student.division);

    const originalFile = req.files?.original?.[0];
    const processedFile = req.files?.processed?.[0];

    if (!originalFile) {
      throw new AppError(400, 'Original portrait photo is required.', 'PHOTO_REQUIRED');
    }

    const origResult = await validateAndNormalizeImage(originalFile.buffer, {
      claimedMimeType: originalFile.mimetype,
      width: 700,
      height: 900,
      fit: 'cover',
      outputFormat: 'jpeg',
      quality: 92,
    });
    const normalizedOriginal = origResult.buffer;

    const storage = getStorageProvider();

    const origKey = generateSafeStorageKey(`schools/${schoolId}/students/${student._id}`, 'jpg');
    const newOrigRef = await storage.putObject({
      key: origKey,
      buffer: normalizedOriginal,
      contentType: 'image/jpeg',
      metadata: {
        schoolId: String(schoolId),
        studentId: String(student._id),
        kind: 'original',
      },
    });

    if (student.originalPhotoRef) {
      await storage.deleteObject(student.originalPhotoRef);
    }
    student.originalPhotoRef = newOrigRef;
    student.photoMeta = {
      mimeType: 'image/jpeg',
      width: origResult.width || 700,
      height: origResult.height || 900,
      updatedAt: new Date(),
    };

    const bgRemovalFailedMessage = req.body?.bgRemovalError || '';
    const useServerRemoveBg = req.body?.useServerRemoveBg === 'true';

    if (processedFile) {
      const procResult = await validateAndNormalizeImage(processedFile.buffer, {
        claimedMimeType: processedFile.mimetype,
        width: 700,
        height: 900,
        fit: 'cover',
        flattenWhite: true,
        outputFormat: 'jpeg',
        quality: 94,
      });

      const procKey = generateSafeStorageKey(`schools/${schoolId}/students/${student._id}`, 'jpg');
      const newProcRef = await storage.putObject({
        key: procKey,
        buffer: procResult.buffer,
        contentType: 'image/jpeg',
        metadata: {
          schoolId: String(schoolId),
          studentId: String(student._id),
          kind: 'processed',
        },
      });
      if (student.processedPhotoRef) {
        await storage.deleteObject(student.processedPhotoRef);
      }
      student.processedPhotoRef = newProcRef;
      student.photoStatus = 'PROCESSED';
      student.photoProcessingError = null;
    } else if (useServerRemoveBg) {
      try {
        const bgRemovedPng = await callRemoveBgApi(normalizedOriginal);
        const procResult = await validateAndNormalizeImage(bgRemovedPng, {
          flattenWhite: true,
          outputFormat: 'jpeg',
          quality: 94,
        });

        const procKey = generateSafeStorageKey(`schools/${schoolId}/students/${student._id}`, 'jpg');
        const newProcRef = await storage.putObject({
          key: procKey,
          buffer: procResult.buffer,
          contentType: 'image/jpeg',
          metadata: {
            schoolId: String(schoolId),
            studentId: String(student._id),
            kind: 'processed',
          },
        });
        if (student.processedPhotoRef) {
          await storage.deleteObject(student.processedPhotoRef);
        }
        student.processedPhotoRef = newProcRef;
        student.photoStatus = 'PROCESSED';
        student.photoProcessingError = null;
      } catch (err) {
        // Preserve original photo and report honest failure status
        if (student.processedPhotoRef) {
          await storage.deleteObject(student.processedPhotoRef);
          student.processedPhotoRef = null;
        }
        student.photoStatus = 'FAILED';
        student.photoProcessingError = err.message;
      }
    } else if (bgRemovalFailedMessage) {
      if (student.processedPhotoRef) {
        await storage.deleteObject(student.processedPhotoRef);
        student.processedPhotoRef = null;
      }
      student.photoStatus = 'FAILED';
      student.photoProcessingError = String(bgRemovalFailedMessage).slice(0, 300);
    } else {
      if (student.processedPhotoRef) {
        await storage.deleteObject(student.processedPhotoRef);
        student.processedPhotoRef = null;
      }
      student.photoStatus = 'UPLOADED';
      student.photoProcessingError = null;
    }

    const fieldSchema = await loadSchoolFieldSchema(schoolId);
    student.$locals = { fieldSchema };
    await student.save();

    await recordAudit({
      schoolId,
      actor: req.user,
      action: 'STUDENT_PHOTO_UPLOAD',
      entityType: 'Student',
      entityId: student._id,
      summary: `Uploaded photo for ${student.admissionNumber} (status: ${student.photoStatus})`,
    });

    res.json({ student: await serializeStudent(student, fieldSchema) });
  })
);

router.post(
  '/:id/photo/remove-bg',
  uploadRateLimiter,
  asyncHandler(async (req, res) => {
    assertValidObjectId(req.params.id, 'student id');
    const schoolId = resolveSchoolId(req);
    const student = await Student.findOne({ _id: req.params.id, schoolId });
    if (!student) {
      throw new AppError(404, 'Student not found', 'STUDENT_NOT_FOUND');
    }

    assertTeacherClassAccess(req.user, student.classId, student.className, student.division);

    if (!student.originalPhotoRef) {
      throw new AppError(400, 'No original photo exists for this student.', 'PHOTO_MISSING');
    }

    const storage = getStorageProvider();
    const origObj = await storage.getObjectBuffer(student.originalPhotoRef);
    if (!origObj) {
      throw new AppError(404, 'Original photo missing from storage', 'FILE_NOT_FOUND');
    }

    try {
      const bgRemovedPng = await callRemoveBgApi(origObj.buffer);
      const procResult = await validateAndNormalizeImage(bgRemovedPng, {
        flattenWhite: true,
        outputFormat: 'jpeg',
        quality: 94,
      });

      const procKey = generateSafeStorageKey(`schools/${schoolId}/students/${student._id}`, 'jpg');
      const newProcRef = await storage.putObject({
        key: procKey,
        buffer: procResult.buffer,
        contentType: 'image/jpeg',
        metadata: {
          schoolId: String(schoolId),
          studentId: String(student._id),
          kind: 'processed',
        },
      });
      if (student.processedPhotoRef) {
        await storage.deleteObject(student.processedPhotoRef);
      }
      student.processedPhotoRef = newProcRef;
      student.photoStatus = 'PROCESSED';
      student.photoProcessingError = null;
      const fieldSchema = await loadSchoolFieldSchema(schoolId);
      student.$locals = { fieldSchema };
      await student.save();

      await recordAudit({
        schoolId,
        actor: req.user,
        action: 'STUDENT_PHOTO_REMOVE_BG',
        entityType: 'Student',
        entityId: student._id,
        summary: `Processed background removal for ${student.admissionNumber}`,
      });

      res.json({ student: await serializeStudent(student, fieldSchema) });
    } catch (err) {
      student.photoStatus = 'FAILED';
      student.photoProcessingError = err.message;
      await student.save();
      throw err;
    }
  })
);

router.post(
  '/:id/photo/revert',
  asyncHandler(async (req, res) => {
    assertValidObjectId(req.params.id, 'student id');
    const schoolId = resolveSchoolId(req);
    const student = await Student.findOne({ _id: req.params.id, schoolId });
    if (!student) {
      throw new AppError(404, 'Student not found', 'STUDENT_NOT_FOUND');
    }

    assertTeacherClassAccess(req.user, student.classId, student.className, student.division);

    if (!student.originalPhotoRef) {
      throw new AppError(400, 'No original photo to revert to.', 'PHOTO_MISSING');
    }

    const storage = getStorageProvider();
    if (student.processedPhotoRef) {
      await storage.deleteObject(student.processedPhotoRef);
      student.processedPhotoRef = null;
    }
    student.photoStatus = 'UPLOADED';
    student.photoProcessingError = null;
    const fieldSchema = await loadSchoolFieldSchema(schoolId);
    student.$locals = { fieldSchema };
    await student.save();

    await recordAudit({
      schoolId,
      actor: req.user,
      action: 'STUDENT_PHOTO_REVERT',
      entityType: 'Student',
      entityId: student._id,
      summary: `Reverted processed photo to original for ${student.admissionNumber}`,
    });

    res.json({ student: await serializeStudent(student, fieldSchema) });
  })
);

export default router;
