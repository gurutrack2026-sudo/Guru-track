import express from 'express';
import { z } from 'zod';
import { Student, getStudentMissingRequirements } from '../models/Student.js';
import { School } from '../models/School.js';
import { CardTemplate } from '../models/CardTemplate.js';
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
import {
  generateSingleStudentPdfBuffer,
  generateClassGridPdfBuffer,
} from '../utils/pdfGenerator.js';
import { recordAudit } from '../utils/audit.js';
import { assertValidObjectId } from '../utils/fileValidation.js';

const router = express.Router();

router.use(authenticate, requireRoles('PRINCIPAL', 'CLERK', 'TEACHER'), csrfProtect, heavyOpRateLimiter);

async function resolveTemplateForSchool(school, requestedTemplateId) {
  await ensureSchoolTemplates(school);
  if (requestedTemplateId !== undefined && requestedTemplateId !== '') {
    assertValidObjectId(String(requestedTemplateId), 'templateId');
  }
  const templateId = requestedTemplateId || school.activeTemplateId;
  const template = templateId
    ? await CardTemplate.findOne({ _id: templateId, schoolId: school._id }).lean()
    : await CardTemplate.findOne({ schoolId: school._id }).lean();

  if (!template) {
    throw new AppError(404, 'No active ID card template found.', 'TEMPLATE_NOT_FOUND');
  }
  return template;
}

router.get(
  '/student/:studentId',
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

    const missing = getStudentMissingRequirements(student);
    if (missing.length > 0) {
      throw new AppError(
        422,
        `Cannot print ID card for ${student.fullName} (${student.admissionNumber}). Missing required items: ${missing.join(', ')}.`,
        'INCOMPLETE_CARD_DATA',
        { studentId: student._id, admissionNumber: student.admissionNumber, missing }
      );
    }

    const template = await resolveTemplateForSchool(school, req.query.templateId);
    const pdfBuffer = await generateSingleStudentPdfBuffer({
      template,
      school: school.toObject(),
      student,
    });

    await recordAudit({
      schoolId,
      actor: req.user,
      action: 'PDF_SINGLE_GENERATE',
      entityType: 'Student',
      entityId: student._id,
      summary: `Generated front/back ID card PDF for ${student.admissionNumber}`,
    });

    const safeAdm = student.admissionNumber.replace(/[^A-Za-z0-9_-]/g, '_');
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="identicard-${safeAdm}.pdf"`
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
});

router.post(
  '/class-grid',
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
      for (const id of data.studentIds) {
        assertValidObjectId(id, 'studentId');
      }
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

    const incompleteList = [];
    for (const s of students) {
      const missing = getStudentMissingRequirements(s);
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

    const template = await resolveTemplateForSchool(school, data.templateId);
    const pdfBuffer = await generateClassGridPdfBuffer({
      template,
      school: school.toObject(),
      students,
      includeSide: data.includeSide,
    });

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
      `attachment; filename="identicard-class-grid-${Date.now()}.pdf"`
    );
    res.send(pdfBuffer);
  })
);

export default router;
