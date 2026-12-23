import express from 'express';
import archiver from 'archiver';
import { School } from '../models/School.js';
import { ClassRoom } from '../models/ClassRoom.js';
import { Student } from '../models/Student.js';
import { CardTemplate } from '../models/CardTemplate.js';
import { ExportMetadata } from '../models/ExportMetadata.js';
import {
  authenticate,
  csrfProtect,
  requireRoles,
  resolveSchoolId,
} from '../middleware/auth.js';
import { heavyOpRateLimiter } from '../middleware/rateLimit.js';
import { AppError, asyncHandler } from '../middleware/errorHandler.js';
import { getStorageProvider, getStorageMode } from '../storage/index.js';
import { recordAudit } from '../utils/audit.js';

const router = express.Router();

router.use(authenticate, requireRoles('PRINCIPAL'), csrfProtect);

router.get(
  '/history',
  asyncHandler(async (req, res) => {
    const schoolId = resolveSchoolId(req);
    const exports = await ExportMetadata.find({ schoolId })
      .populate('exportedBy', 'fullName email')
      .sort({ createdAt: -1 })
      .limit(20)
      .lean();
    res.json({ exports });
  })
);

router.post(
  '/export',
  heavyOpRateLimiter,
  asyncHandler(async (req, res) => {
    const schoolId = resolveSchoolId(req);
    const school = await School.findById(schoolId).lean();
    if (!school) {
      throw new AppError(404, 'School not found', 'SCHOOL_NOT_FOUND');
    }

    const [classes, students, templates] = await Promise.all([
      ClassRoom.find({ schoolId }).sort({ numericOrder: 1, name: 1 }).lean(),
      Student.find({ schoolId }).sort({ className: 1, division: 1, rollNumber: 1 }).lean(),
      CardTemplate.find({ schoolId }).sort({ createdAt: 1 }).lean(),
    ]);

    const now = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const timestamp = `${now.getUTCFullYear()}${pad(now.getUTCMonth() + 1)}${pad(
      now.getUTCDate()
    )}-${pad(now.getUTCHours())}${pad(now.getUTCMinutes())}${pad(now.getUTCSeconds())}`;
    const safeSchoolSlug = school.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48);
    const filename = `${safeSchoolSlug || 'school'}-backup-${timestamp}.zip`;

    const storage = getStorageProvider();
    const archive = archiver('zip', { zlib: { level: 6 } });

    const zipChunks = [];
    archive.on('data', (chunk) => zipChunks.push(chunk));

    const archiveFinished = new Promise((resolve, reject) => {
      archive.on('end', () => resolve(Buffer.concat(zipChunks)));
      archive.on('error', reject);
    });

    let photosIncluded = 0;

    // Sanitized school profile (no secrets)
    const safeSchool = {
      _id: String(school._id),
      name: school.name,
      code: school.code,
      address: school.address,
      phone: school.phone,
      email: school.email,
      website: school.website,
      principalName: school.principalName,
      currentAcademicYear: school.currentAcademicYear,
      status: school.status,
      activeTemplateId: school.activeTemplateId ? String(school.activeTemplateId) : null,
      logoZipPath: null,
    };

    if (school.logoFileRef) {
      try {
        const logoObj = await storage.getObjectBuffer(school.logoFileRef);
        if (logoObj?.buffer) {
          const logoPath = 'assets/school-logo.png';
          archive.append(logoObj.buffer, { name: logoPath });
          safeSchool.logoZipPath = logoPath;
        }
      } catch {
        // Ignore unreadable asset
      }
    }

    const exportedStudents = [];
    for (const s of students) {
      const safeAdm = s.admissionNumber.replace(/[^A-Za-z0-9_-]/g, '_');
      let originalZipPath = null;
      let processedZipPath = null;

      if (s.originalPhotoRef) {
        try {
          const origObj = await storage.getObjectBuffer(s.originalPhotoRef);
          if (origObj?.buffer) {
            originalZipPath = `photos/original/${safeAdm}.jpg`;
            archive.append(origObj.buffer, { name: originalZipPath });
            photosIncluded += 1;
          }
        } catch {
          // Skip missing binary gracefully
        }
      }

      if (s.processedPhotoRef) {
        try {
          const procObj = await storage.getObjectBuffer(s.processedPhotoRef);
          if (procObj?.buffer) {
            processedZipPath = `photos/processed/${safeAdm}.jpg`;
            archive.append(procObj.buffer, { name: processedZipPath });
            photosIncluded += 1;
          }
        } catch {
          // Skip missing binary gracefully
        }
      }

      exportedStudents.push({
        _id: String(s._id),
        fullName: s.fullName,
        admissionNumber: s.admissionNumber,
        dateOfBirth: s.dateOfBirth,
        bloodGroup: s.bloodGroup,
        address: s.address,
        mobileNumber: s.mobileNumber,
        className: s.className,
        division: s.division,
        rollNumber: s.rollNumber,
        academicYear: s.academicYear,
        photoStatus: s.photoStatus,
        cardStatus: s.cardStatus,
        isArchived: s.isArchived,
        originalPhotoZipPath: originalZipPath,
        processedPhotoZipPath: processedZipPath,
      });
    }

    const exportedTemplates = [];
    for (const t of templates) {
      let frontBgZipPath = null;
      let backBgZipPath = null;
      if (t.frontBackgroundRef) {
        try {
          const obj = await storage.getObjectBuffer(t.frontBackgroundRef);
          if (obj?.buffer) {
            frontBgZipPath = `assets/templates/${t._id}-front.png`;
            archive.append(obj.buffer, { name: frontBgZipPath });
          }
        } catch {
          // Ignore
        }
      }
      if (t.backBackgroundRef) {
        try {
          const obj = await storage.getObjectBuffer(t.backBackgroundRef);
          if (obj?.buffer) {
            backBgZipPath = `assets/templates/${t._id}-back.png`;
            archive.append(obj.buffer, { name: backBgZipPath });
          }
        } catch {
          // Ignore
        }
      }
      exportedTemplates.push({
        ...t,
        _id: String(t._id),
        schoolId: String(t.schoolId),
        frontBgZipPath,
        backBgZipPath,
      });
    }

    const activeCount = students.filter((s) => !s.isArchived).length;
    const archivedCount = students.length - activeCount;

    const manifest = {
      product: 'Identicard',
      schoolId: String(school._id),
      schoolName: school.name,
      exportDate: now.toISOString(),
      academicYear: school.currentAcademicYear,
      storageProvider: getStorageMode(),
      snapshotNotice:
        'This archive is a point-in-time snapshot. Download a fresh backup after making new changes.',
      recordCounts: {
        classes: classes.length,
        students: activeCount,
        archivedStudents: archivedCount,
        templates: templates.length,
        photosIncluded,
      },
    };

    archive.append(JSON.stringify(manifest, null, 2), { name: 'manifest.json' });
    archive.append(JSON.stringify(safeSchool, null, 2), { name: 'school.json' });
    archive.append(JSON.stringify(classes, null, 2), { name: 'classes.json' });
    archive.append(JSON.stringify(exportedStudents, null, 2), { name: 'students.json' });
    archive.append(JSON.stringify(exportedTemplates, null, 2), { name: 'templates.json' });

    await archive.finalize();
    const zipBuffer = await archiveFinished;

    await ExportMetadata.create({
      schoolId,
      exportedBy: req.user._id,
      academicYear: school.currentAcademicYear,
      filename,
      storageProvider: getStorageMode(),
      recordCounts: manifest.recordCounts,
      fileSizeBytes: zipBuffer.length,
    });

    await recordAudit({
      schoolId,
      actor: req.user,
      action: 'BACKUP_ZIP_EXPORT',
      entityType: 'ExportMetadata',
      entityId: filename,
      summary: `Exported backup ZIP "${filename}" (${students.length} students, ${photosIncluded} photos)`,
    });

    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('X-Export-Filename', filename);
    res.send(zipBuffer);
  })
);

export default router;
