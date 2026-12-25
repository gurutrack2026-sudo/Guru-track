import express from 'express';
import { z } from 'zod';
import { Student, getStudentMissingRequirements } from '../models/Student.js';
import { School } from '../models/School.js';
import { CardTemplate } from '../models/CardTemplate.js';
import { ExportJob } from '../models/ExportJob.js';
import {
  authenticate,
  csrfProtect,
  requireRoles,
  resolveSchoolId,
  assertTeacherClassAccess,
  buildTeacherStudentFilter,
} from '../middleware/auth.js';
import { heavyOpRateLimiter } from '../middleware/rateLimit.js';
import { AppError, asyncHandler } from '../middleware/errorHandler.js';
import { ensureSchoolTemplates } from '../utils/bootstrap.js';
import { resolveSchoolFieldSchema } from '../utils/studentFields.js';
import { hasUsableSide } from '../utils/placeholderRules.js';
import {
  generateSingleStudentPdfBuffer,
  generateClassGridPdfBuffer,
  renderCardSideSvgBuffer,
  normalizePdfQuality,
  checkStudentFitErrors,
} from '../utils/pdfGenerator.js';
import { enqueueExportJob, formatExportErrorCsv } from '../utils/exportJobRunner.js';
import { getStorageProvider } from '../storage/index.js';
import { recordAudit } from '../utils/audit.js';
import { assertValidObjectId } from '../utils/fileValidation.js';

const router = express.Router();

router.use(authenticate, requireRoles('PRINCIPAL', 'CLERK', 'TEACHER'), csrfProtect);

async function resolveTemplateForSchool(school, requestedTemplateId, userRole = 'TEACHER') {
  await ensureSchoolTemplates(school);
  // Teachers and Clerks ALWAYS use the single active published template
  if (userRole !== 'PRINCIPAL' || !requestedTemplateId) {
    const active = school.activeTemplateId
      ? await CardTemplate.findOne({ _id: school.activeTemplateId, schoolId: school._id }).lean()
      : await CardTemplate.findOne({ schoolId: school._id, isArchived: false }).lean();
    if (!active) {
      throw new AppError(404, 'No active ID card template found.', 'TEMPLATE_NOT_FOUND');
    }
    return active;
  }
  assertValidObjectId(String(requestedTemplateId), 'templateId');
  const template = await CardTemplate.findOne({
    _id: requestedTemplateId,
    schoolId: school._id,
  }).lean();
  if (!template) {
    throw new AppError(404, 'ID card template not found.', 'TEMPLATE_NOT_FOUND');
  }
  return template;
}

function assertSideAvailable(template, includeSide) {
  if ((includeSide === 'front' || includeSide === 'both') && !hasUsableSide(template, 'front')) {
    throw new AppError(
      422,
      `Template "${template.name}" has no printable front-side elements.`,
      'FRONT_SIDE_MISSING'
    );
  }
  if ((includeSide === 'back' || includeSide === 'both') && !hasUsableSide(template, 'back')) {
    throw new AppError(
      422,
      `Template "${template.name}" has no usable back-side design. Choose Front-Only export or publish a back side in the Card Designer.`,
      'BACK_SIDE_MISSING'
    );
  }
}

router.get(
  '/preview/:studentId/:side.svg',
  asyncHandler(async (req, res) => {
    assertValidObjectId(req.params.studentId, 'studentId');
    const side = req.params.side === 'back' ? 'back' : 'front';
    const schoolId = resolveSchoolId(req);
    const [school, student] = await Promise.all([
      School.findById(schoolId),
      Student.findOne({ _id: req.params.studentId, schoolId, isArchived: false }).lean(),
    ]);

    if (!school) throw new AppError(404, 'School not found', 'SCHOOL_NOT_FOUND');
    if (!student) throw new AppError(404, 'Student not found', 'STUDENT_NOT_FOUND');

    assertTeacherClassAccess(req.user, student.classId, student.className, student.division);

    const template = await resolveTemplateForSchool(school, req.query.templateId, req.user.role);
    assertSideAvailable(template, side);

    const rendered = await renderCardSideSvgBuffer({
      template,
      school: school.toObject(),
      student,
      side,
      strictAssets: false,
    });

    res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
    res.setHeader('Content-Security-Policy', "default-src 'none'; img-src data:; style-src 'unsafe-inline'");
    res.setHeader('Cache-Control', 'no-store');
    res.send(rendered.buffer);
  })
);

router.get(
  '/student/:studentId',
  heavyOpRateLimiter,
  asyncHandler(async (req, res) => {
    assertValidObjectId(req.params.studentId, 'studentId');
    const schoolId = resolveSchoolId(req);
    const [school, student] = await Promise.all([
      School.findById(schoolId),
      Student.findOne({ _id: req.params.studentId, schoolId, isArchived: false }).lean(),
    ]);

    if (!school) throw new AppError(404, 'School not found', 'SCHOOL_NOT_FOUND');
    if (!student) throw new AppError(404, 'Student not found', 'STUDENT_NOT_FOUND');

    assertTeacherClassAccess(req.user, student.classId, student.className, student.division);

    const fieldSchema = resolveSchoolFieldSchema(school);
    const missing = getStudentMissingRequirements(student, fieldSchema);
    if (missing.length > 0) {
      throw new AppError(
        422,
        `Cannot print ID card for ${student.fullName} (${student.admissionNumber}). Missing required items: ${missing.join(', ')}.`,
        'INCOMPLETE_CARD_DATA',
        { studentId: student._id, admissionNumber: student.admissionNumber, missing }
      );
    }

    const template = await resolveTemplateForSchool(school, req.query.templateId, req.user.role);
    const includeSide =
      req.query.includeSide === 'front'
        ? 'front'
        : req.query.includeSide === 'back'
        ? 'back'
        : 'both';

    assertSideAvailable(template, includeSide);

    const fitErrors = checkStudentFitErrors({
      template,
      student,
      school: school.toObject(),
      includeSide,
    });
    if (fitErrors.length > 0) {
      throw new AppError(
        422,
        `Cannot export ID card without truncating data: ${fitErrors[0]}`,
        'TEXT_OVERFLOW_BLOCK',
        { fitErrors }
      );
    }

    const quality = normalizePdfQuality(req.query.quality);
    let pdfBuffer;
    try {
      pdfBuffer = await generateSingleStudentPdfBuffer({
        template,
        school: school.toObject(),
        student,
        includeSide,
        quality,
        strictAssets: true,
      });
    } catch (err) {
      if (err?.code === 'MISSING_CARD_ASSETS') {
        throw new AppError(422, err.message, err.code, err.details);
      }
      throw err;
    }

    await recordAudit({
      schoolId,
      actor: req.user,
      action: 'PDF_SINGLE_GENERATE',
      entityType: 'Student',
      entityId: student._id,
      summary: `Generated ${includeSide} ID card PDF for ${student.admissionNumber} (template v${template.version || 1})`,
    });

    const safeAdm = student.admissionNumber.replace(/[^A-Za-z0-9_-]/g, '_');
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="gurutrack-${safeAdm}.pdf"`
    );
    res.send(pdfBuffer);
  })
);

const classGridSchema = z.object({
  classId: z.string().optional(),
  division: z.string().optional(),
  academicYear: z.string().optional(),
  studentIds: z.array(z.string()).optional(),
  templateId: z.string().optional(),
  includeSide: z.enum(['front', 'back', 'both']).optional().default('both'),
  quality: z.enum(['vector', 'raster300', 'raster600']).optional().default('vector'),
});

router.post(
  '/class-grid',
  heavyOpRateLimiter,
  asyncHandler(async (req, res) => {
    const schoolId = resolveSchoolId(req);
    const data = classGridSchema.parse(req.body || {});
    const school = await School.findById(schoolId);
    if (!school) throw new AppError(404, 'School not found', 'SCHOOL_NOT_FOUND');

    const filter = {
      schoolId,
      isArchived: false,
      ...buildTeacherStudentFilter(req.user),
    };

    if (data.classId) {
      assertValidObjectId(data.classId, 'classId');
      filter.classId = data.classId;
    }
    if (data.division) filter.division = data.division.trim().toUpperCase();
    if (data.academicYear) filter.academicYear = data.academicYear.trim();
    if (data.studentIds && data.studentIds.length > 0) {
      for (const id of data.studentIds) assertValidObjectId(id, 'studentId');
      filter._id = { $in: data.studentIds };
    }

    const students = await Student.find(filter)
      .sort({ className: 1, division: 1, rollNumber: 1, fullName: 1 })
      .lean();

    if (students.length === 0) {
      throw new AppError(
        404,
        'No matching active students found for the selected filter.',
        'NO_STUDENTS_FOUND'
      );
    }

    const fieldSchema = resolveSchoolFieldSchema(school);
    const incompleteList = [];
    for (const s of students) {
      const missing = getStudentMissingRequirements(s, fieldSchema);
      if (missing.length > 0) {
        incompleteList.push({
          id: String(s._id),
          fullName: s.fullName,
          admissionNumber: s.admissionNumber,
          classDivision: `${s.className} ${s.division}`,
          missing,
        });
      }
    }

    if (incompleteList.length > 0) {
      throw new AppError(
        422,
        `Cannot generate class PDF: ${incompleteList.length} selected student(s) have incomplete data or missing photos.`,
        'INCOMPLETE_STUDENTS_IN_SELECTION',
        { incompleteStudents: incompleteList }
      );
    }

    const template = await resolveTemplateForSchool(school, data.templateId, req.user.role);
    assertSideAvailable(template, data.includeSide);

    let pdfBuffer;
    try {
      pdfBuffer = await generateClassGridPdfBuffer({
        template,
        school: school.toObject(),
        students,
        includeSide: data.includeSide,
        quality: data.quality,
        strictAssets: true,
      });
    } catch (err) {
      if (err?.code === 'MISSING_CARD_ASSETS') {
        throw new AppError(422, err.message, err.code, err.details);
      }
      throw err;
    }

    await recordAudit({
      schoolId,
      actor: req.user,
      action: 'PDF_CLASS_GRID_GENERATE',
      entityType: 'ClassRoom',
      entityId: data.classId || 'filtered',
      summary: `Generated class grid PDF for ${students.length} student(s)`,
      metadata: { count: students.length, includeSide: data.includeSide },
    });

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="gurutrack-class-grid-${Date.now()}.pdf"`
    );
    res.send(pdfBuffer);
  })
);

// === Background Bulk Export Jobs (supports 1,400+ students safely) ===

const createJobSchema = z.object({
  format: z.enum(['grid_pdf', 'zip_individual_pdfs']).default('grid_pdf'),
  includeSide: z.enum(['front', 'back', 'both']).default('both'),
  quality: z.enum(['vector', 'raster300', 'raster600']).optional().default('vector'),
  allSchool: z.boolean().optional().default(false),
  classId: z.string().optional().default(''),
  division: z.string().optional().default(''),
  academicYear: z.string().optional().default(''),
  studentIds: z.array(z.string()).optional().default([]),
});

function serializeJob(j) {
  const obj = typeof j.toObject === 'function' ? j.toObject() : { ...j };
  return {
    _id: String(obj._id),
    format: obj.format,
    includeSide: obj.includeSide,
    scope: obj.scope,
    templateName: obj.templateName,
    templateVersion: obj.templateVersion,
    status: obj.status,
    total: obj.total,
    succeeded: obj.succeeded,
    pending: obj.pending,
    failed: obj.failed,
    missingInfoCount: obj.missingInfoCount,
    failedItems: (obj.failedItems || []).slice(0, 100),
    hasDownload: Boolean(obj.outputFileRef),
    outputFilename: obj.outputFilename || '',
    outputSizeBytes: obj.outputSizeBytes || 0,
    errorMessage: obj.errorMessage || '',
    createdAt: obj.createdAt,
    startedAt: obj.startedAt,
    completedAt: obj.completedAt,
  };
}

router.get(
  '/jobs',
  asyncHandler(async (req, res) => {
    const schoolId = resolveSchoolId(req);
    const filter = { schoolId };
    if (req.user.role === 'TEACHER') {
      filter.createdBy = req.user._id;
    }
    const jobs = await ExportJob.find(filter).sort({ createdAt: -1 }).limit(15).lean();
    res.json({ jobs: jobs.map(serializeJob) });
  })
);

router.post(
  '/jobs',
  heavyOpRateLimiter,
  asyncHandler(async (req, res) => {
    const schoolId = resolveSchoolId(req);
    const data = createJobSchema.parse(req.body || {});
    if (data.allSchool && req.user.role !== 'PRINCIPAL') {
      throw new AppError(403, 'Only the Principal can export all school ID cards at once.', 'FORBIDDEN');
    }

    const school = await School.findById(schoolId);
    if (!school) throw new AppError(404, 'School not found', 'SCHOOL_NOT_FOUND');

    const template = await resolveTemplateForSchool(school, null, req.user.role);
    assertSideAvailable(template, data.includeSide);

    const filter = {
      schoolId,
      isArchived: false,
      ...buildTeacherStudentFilter(req.user),
    };
    if (!data.allSchool) {
      if (data.classId) {
        assertValidObjectId(data.classId, 'classId');
        filter.classId = data.classId;
      }
      if (data.division) filter.division = data.division.trim().toUpperCase();
      if (data.academicYear) filter.academicYear = data.academicYear.trim();
      if (data.studentIds?.length > 0) {
        for (const id of data.studentIds) assertValidObjectId(id, 'studentId');
        filter._id = { $in: data.studentIds };
      }
    }

    const studentDocs = await Student.find(filter)
      .select('_id')
      .sort({ className: 1, division: 1, rollNumber: 1, fullName: 1 })
      .lean();

    if (studentDocs.length === 0) {
      throw new AppError(404, 'No active students match this export scope.', 'NO_STUDENTS_FOUND');
    }

    const targetIds = studentDocs.map((s) => String(s._id));
    const job = await ExportJob.create({
      schoolId,
      createdBy: req.user._id,
      createdByRole: req.user.role,
      format: data.format,
      includeSide: data.includeSide,
      quality: data.quality,
      scope: {
        allSchool: data.allSchool,
        classId: data.classId || '',
        division: data.division || '',
        academicYear: data.academicYear || '',
        studentIds: data.studentIds || [],
      },
      templateId: template._id,
      templateVersion: template.version || school.activeTemplateVersion || 1,
      templateName: template.name,
      status: 'QUEUED',
      total: targetIds.length,
      succeeded: 0,
      pending: targetIds.length,
      failed: 0,
      missingInfoCount: 0,
      targetStudentIds: targetIds,
    });

    await recordAudit({
      schoolId,
      actor: req.user,
      action: 'EXPORT_JOB_CREATED',
      entityType: 'ExportJob',
      entityId: job._id,
      summary: `Queued bulk ${data.format} export for ${targetIds.length} student(s)`,
    });

    enqueueExportJob(job._id);
    res.status(202).json({ job: serializeJob(job) });
  })
);

router.get(
  '/jobs/:jobId',
  asyncHandler(async (req, res) => {
    assertValidObjectId(req.params.jobId, 'jobId');
    const schoolId = resolveSchoolId(req);
    const job = await ExportJob.findOne({ _id: req.params.jobId, schoolId }).lean();
    if (!job) throw new AppError(404, 'Export job not found.', 'JOB_NOT_FOUND');
    if (req.user.role === 'TEACHER' && String(job.createdBy) !== String(req.user._id)) {
      throw new AppError(403, 'Access denied.', 'FORBIDDEN');
    }
    res.json({ job: serializeJob(job) });
  })
);

router.get(
  '/jobs/:jobId/download',
  asyncHandler(async (req, res) => {
    assertValidObjectId(req.params.jobId, 'jobId');
    const schoolId = resolveSchoolId(req);
    const job = await ExportJob.findOne({ _id: req.params.jobId, schoolId }).lean();
    if (!job) throw new AppError(404, 'Export job not found.', 'JOB_NOT_FOUND');
    if (req.user.role === 'TEACHER' && String(job.createdBy) !== String(req.user._id)) {
      throw new AppError(403, 'Access denied.', 'FORBIDDEN');
    }
    if (!job.outputFileRef) {
      throw new AppError(404, 'Export file is not ready yet.', 'FILE_NOT_READY');
    }
    const obj = await getStorageProvider().getObjectBuffer(job.outputFileRef);
    if (!obj?.buffer) {
      throw new AppError(404, 'Export file missing from storage.', 'FILE_NOT_FOUND');
    }
    res.setHeader('Content-Type', job.outputMimeType || 'application/octet-stream');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${job.outputFilename || 'gurutrack-export'}"`
    );
    res.send(obj.buffer);
  })
);

router.get(
  '/jobs/:jobId/errors.csv',
  asyncHandler(async (req, res) => {
    assertValidObjectId(req.params.jobId, 'jobId');
    const schoolId = resolveSchoolId(req);
    const job = await ExportJob.findOne({ _id: req.params.jobId, schoolId }).lean();
    if (!job) throw new AppError(404, 'Export job not found.', 'JOB_NOT_FOUND');
    if (req.user.role === 'TEACHER' && String(job.createdBy) !== String(req.user._id)) {
      throw new AppError(403, 'Access denied.', 'FORBIDDEN');
    }
    const csv = formatExportErrorCsv(job.failedItems || []);
    res.setHeader('Content-Type', 'text/csv;charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="gurutrack-export-errors-${job._id}.csv"`
    );
    res.send(csv);
  })
);

router.post(
  '/jobs/:jobId/retry',
  heavyOpRateLimiter,
  asyncHandler(async (req, res) => {
    assertValidObjectId(req.params.jobId, 'jobId');
    const schoolId = resolveSchoolId(req);
    const job = await ExportJob.findOne({ _id: req.params.jobId, schoolId });
    if (!job) throw new AppError(404, 'Export job not found.', 'JOB_NOT_FOUND');
    if (req.user.role === 'TEACHER' && String(job.createdBy) !== String(req.user._id)) {
      throw new AppError(403, 'Access denied.', 'FORBIDDEN');
    }
    if (job.status === 'RUNNING' || job.status === 'QUEUED') {
      throw new AppError(409, 'This export job is already running.', 'JOB_ACTIVE');
    }
    const retryIds = (job.failedItems || []).filter((i) => i.retryable !== false).map((i) => i.studentId);
    if (retryIds.length === 0) {
      throw new AppError(400, 'No retryable failed cards in this job.', 'NOTHING_TO_RETRY');
    }

    job.status = 'QUEUED';
    job.pending = retryIds.length;
    job.failed = 0;
    job.errorMessage = '';
    await job.save();

    enqueueExportJob(job._id);
    res.status(202).json({ job: serializeJob(job) });
  })
);

export default router;
