import express from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import { ClassRoom } from '../models/ClassRoom.js';
import { School } from '../models/School.js';
import { Student } from '../models/Student.js';
import { User } from '../models/User.js';
import {
  authenticate,
  csrfProtect,
  requireRoles,
  resolveSchoolId,
} from '../middleware/auth.js';
import { AppError, asyncHandler } from '../middleware/errorHandler.js';
import { ensureSchoolDefaultClasses } from '../utils/bootstrap.js';
import { recordAudit } from '../utils/audit.js';
import { assertValidObjectId } from '../utils/fileValidation.js';

const router = express.Router();

router.use(authenticate, requireRoles('PRINCIPAL', 'CLERK', 'TEACHER'), csrfProtect);

const createClassSchema = z.object({
  name: z.string().min(1, 'Class name is required').max(60),
  numericOrder: z.number().int().min(0).max(999).optional().default(99),
  divisions: z
    .array(z.string().min(1).max(10))
    .min(1, 'At least one division is required'),
  academicYear: z.string().min(4).max(20),
});

const updateClassSchema = z.object({
  name: z.string().min(1).max(60).optional(),
  numericOrder: z.number().int().min(0).max(999).optional(),
  divisions: z.array(z.string().min(1).max(10)).min(1).optional(),
  academicYear: z.string().min(4).max(20).optional(),
  isActive: z.boolean().optional(),
});

function inferOrder(name) {
  const match = String(name).match(/(\d+)/);
  return match ? Number(match[1]) : 99;
}

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const schoolId = resolveSchoolId(req);
    const filter = { schoolId };
    if (typeof req.query.academicYear === 'string' && req.query.academicYear.trim()) {
      filter.academicYear = req.query.academicYear.trim();
    }

    if (req.user.role === 'TEACHER') {
      const assignedIds = (req.user.assignedClasses || []).map((a) => a.classId);
      filter._id = { $in: assignedIds };
    }

    let classes = await ClassRoom.find(filter)
      .sort({ numericOrder: 1, name: 1 })
      .lean();

    if (req.user.role === 'TEACHER') {
      // Narrow divisions visible to Teacher if teacher is assigned to specific divisions
      const assignedByClass = new Map();
      for (const a of req.user.assignedClasses || []) {
        const key = String(a.classId);
        if (!assignedByClass.has(key)) assignedByClass.set(key, []);
        assignedByClass.get(key).push(a.division || '');
      }
      classes = classes.map((cls) => {
        const divs = assignedByClass.get(String(cls._id)) || [];
        if (divs.includes('')) return cls;
        return {
          ...cls,
          divisions: cls.divisions.filter((d) => divs.includes(d)),
        };
      });
    }

    // Attach student counts per class scoped to the school and caller's authorized classes
    const classIdsForCounts = classes.map((c) => c._id);
    const counts = classIdsForCounts.length
      ? await Student.aggregate([
          {
            $match: {
              schoolId: new mongoose.Types.ObjectId(schoolId),
              classId: { $in: classIdsForCounts },
              isArchived: false,
            },
          },
          {
            $group: {
              _id: '$classId',
              studentCount: { $sum: 1 },
              readyCount: {
                $sum: { $cond: [{ $eq: ['$cardStatus', 'READY'] }, 1, 0] },
              },
            },
          },
        ])
      : [];
    const countMap = new Map(counts.map((c) => [String(c._id), c]));

    res.json({
      classes: classes.map((c) => ({
        ...c,
        studentCount: countMap.get(String(c._id))?.studentCount || 0,
        readyCount: countMap.get(String(c._id))?.readyCount || 0,
      })),
    });
  })
);

router.post(
  '/seed-defaults',
  requireRoles('PRINCIPAL', 'CLERK'),
  asyncHandler(async (req, res) => {
    const schoolId = resolveSchoolId(req);
    const school = await School.findById(schoolId).lean();
    if (!school) {
      throw new AppError(404, 'School not found', 'SCHOOL_NOT_FOUND');
    }
    const { classes, createdCount } = await ensureSchoolDefaultClasses(school);
    if (createdCount > 0) {
      await recordAudit({
        schoolId,
        actor: req.user,
        action: 'CLASS_DEFAULT_SEEDED',
        entityType: 'ClassRoom',
        entityId: school._id,
        summary: `Created ${createdCount} default classes (Standard 1–10, Divisions A & B)`,
      });
    }
    res.status(createdCount > 0 ? 201 : 200).json({ classes, createdCount });
  })
);

router.post(
  '/',
  requireRoles('PRINCIPAL', 'CLERK'),
  asyncHandler(async (req, res) => {
    const schoolId = resolveSchoolId(req);
    const data = createClassSchema.parse(req.body);
    const divisions = [
      ...new Set(data.divisions.map((d) => d.trim().toUpperCase()).filter(Boolean)),
    ];
    if (divisions.length === 0) {
      throw new AppError(400, 'At least one valid division is required', 'DIVISION_REQUIRED');
    }

    const classroom = await ClassRoom.create({
      schoolId,
      name: data.name.trim(),
      numericOrder:
        data.numericOrder !== 99 ? data.numericOrder : inferOrder(data.name),
      divisions,
      academicYear: data.academicYear.trim(),
      isActive: true,
    });

    await recordAudit({
      schoolId,
      actor: req.user,
      action: 'CLASS_CREATE',
      entityType: 'ClassRoom',
      entityId: classroom._id,
      summary: `Created class "${classroom.name}" (${divisions.join(', ')}) for ${classroom.academicYear}`,
    });

    res.status(201).json({ classroom });
  })
);

router.patch(
  '/:id',
  requireRoles('PRINCIPAL', 'CLERK'),
  asyncHandler(async (req, res) => {
    assertValidObjectId(req.params.id, 'class id');
    const schoolId = resolveSchoolId(req);
    const data = updateClassSchema.parse(req.body);

    const classroom = await ClassRoom.findOne({ _id: req.params.id, schoolId });
    if (!classroom) {
      throw new AppError(404, 'Class not found', 'CLASS_NOT_FOUND');
    }

    const previousName = classroom.name;
    if (data.name !== undefined) classroom.name = data.name.trim();
    if (data.numericOrder !== undefined) classroom.numericOrder = data.numericOrder;
    if (data.divisions !== undefined) {
      const divisions = [
        ...new Set(data.divisions.map((d) => d.trim().toUpperCase()).filter(Boolean)),
      ];
      if (divisions.length === 0) {
        throw new AppError(400, 'At least one division is required', 'DIVISION_REQUIRED');
      }
      classroom.divisions = divisions;
    }
    if (data.academicYear !== undefined) {
      classroom.academicYear = data.academicYear.trim();
    }
    if (data.isActive !== undefined) classroom.isActive = data.isActive;

    await classroom.save();

    if (previousName !== classroom.name) {
      await Promise.all([
        Student.updateMany(
          { schoolId, classId: classroom._id },
          { $set: { className: classroom.name } }
        ),
        User.updateMany(
          { schoolId, 'assignedClasses.classId': classroom._id },
          { $set: { 'assignedClasses.$[elem].className': classroom.name } },
          { arrayFilters: [{ 'elem.classId': classroom._id }] }
        ),
      ]);
    }

    await recordAudit({
      schoolId,
      actor: req.user,
      action: 'CLASS_UPDATE',
      entityType: 'ClassRoom',
      entityId: classroom._id,
      summary: `Updated class "${classroom.name}"`,
    });

    res.json({ classroom });
  })
);

export default router;
