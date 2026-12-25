import express from 'express';
import {
  getStorageProvider,
  verifyGridFsFileToken,
} from '../storage/index.js';
import {
  extractSessionToken,
  isTeacherAssignedTo,
} from '../middleware/auth.js';
import { Session } from '../models/Session.js';
import { User } from '../models/User.js';
import { School } from '../models/School.js';
import { Student } from '../models/Student.js';
import { AppError, asyncHandler } from '../middleware/errorHandler.js';
import { hashOpaqueToken } from '../utils/password.js';

const router = express.Router();

/**
 * Serves private files from GridFS (or redirects to short-lived R2 presigned URL) ONLY via:
 * 1) Valid short-lived HMAC-signed URL bound to the file's schoolId (?exp=...&sig=...&schoolId=...)
 * 2) Valid HttpOnly session cookie with verified school-level (and teacher class-level) authorization
 */
router.get(
  '/:fileRef',
  asyncHandler(async (req, res) => {
    const rawParam = req.params.fileRef || '';
    let fileRef;
    try {
      fileRef = decodeURIComponent(rawParam);
    } catch {
      throw new AppError(400, 'Invalid file reference', 'INVALID_FILE_REF');
    }

    if (!/^gridfs:[a-f0-9]{24}$/i.test(fileRef) && !fileRef.startsWith('r2:')) {
      throw new AppError(400, 'Invalid file reference', 'INVALID_FILE_REF');
    }

    const storage = getStorageProvider();

    const { exp, sig, schoolId } = req.query;
    let authorizedSchoolId = null;
    let sessionUser = null;

    if (exp && sig) {
      if (typeof schoolId !== 'string' || !schoolId) {
        throw new AppError(403, 'Signed file URL missing school scope', 'INVALID_FILE_URL');
      }
      const valid = verifyGridFsFileToken(fileRef, schoolId, String(exp), String(sig));
      if (!valid) {
        throw new AppError(403, 'Signed file URL is invalid or expired', 'INVALID_FILE_URL');
      }
      authorizedSchoolId = schoolId;
    } else {
      const rawToken = extractSessionToken(req);
      if (!rawToken) {
        throw new AppError(401, 'File authorization required', 'UNAUTHORIZED');
      }
      const session = await Session.findOne({
        tokenHash: hashOpaqueToken(rawToken),
        revokedAt: null,
      });
      const now = Date.now();
      if (
        !session ||
        now >= session.absoluteExpiresAt.getTime() ||
        now >= session.idleExpiresAt.getTime()
      ) {
        throw new AppError(401, 'Session is invalid or expired', 'UNAUTHORIZED');
      }
      const user = await User.findById(session.userId);
      if (!user || user.status !== 'ACTIVE' || user.role !== session.role) {
        throw new AppError(401, 'Account is inactive', 'UNAUTHORIZED');
      }
      if (user.role !== 'SUPER_ADMIN') {
        const school = await School.findById(user.schoolId).select('status');
        if (!school || school.status !== 'ACTIVE') {
          throw new AppError(403, 'School is inactive', 'SCHOOL_INACTIVE');
        }
        authorizedSchoolId = String(user.schoolId);
      }
      sessionUser = user;
    }

    if (storage.mode === 'r2') {
      if (!sessionUser) {
        throw new AppError(401, 'Session authorization required for R2 file redirect', 'UNAUTHORIZED');
      }
      // Enforce school prefix check on R2 key
      if (
        sessionUser.role !== 'SUPER_ADMIN' &&
        !fileRef.startsWith(`r2:schools/${authorizedSchoolId}/`)
      ) {
        throw new AppError(403, 'Cross-school file access is forbidden', 'FORBIDDEN');
      }
      const signedUrl = await storage.getSignedReadUrl(fileRef, 300);
      res.setHeader('Cache-Control', 'no-store');
      return res.redirect(signedUrl);
    }

    const fileObj = await storage.getObjectStream(fileRef);
    if (!fileObj) {
      throw new AppError(404, 'File not found', 'FILE_NOT_FOUND');
    }

    const fileSchoolId = fileObj.metadata?.schoolId
      ? String(fileObj.metadata.schoolId)
      : null;

    if (!fileSchoolId) {
      if (sessionUser?.role !== 'SUPER_ADMIN') {
        throw new AppError(403, 'File lacks valid school ownership metadata', 'FORBIDDEN');
      }
    } else if (sessionUser?.role !== 'SUPER_ADMIN') {
      if (!authorizedSchoolId || fileSchoolId !== String(authorizedSchoolId)) {
        throw new AppError(403, 'Cross-school file access is forbidden', 'FORBIDDEN');
      }
    }

    // If accessed via a Teacher session, enforce class/division scope on student photos
    if (sessionUser?.role === 'TEACHER' && fileObj.metadata?.studentId) {
      const student = await Student.findOne({
        _id: fileObj.metadata.studentId,
        schoolId: authorizedSchoolId,
      })
        .select('classId className division')
        .lean();
      if (
        !student ||
        !isTeacherAssignedTo(sessionUser, student.classId, student.className, student.division)
      ) {
        throw new AppError(403, 'Access denied to this student photo', 'FORBIDDEN');
      }
    }

    const allowedContentTypes = new Set(['image/jpeg', 'image/png', 'image/webp']);
    const safeContentType = allowedContentTypes.has(fileObj.contentType)
      ? fileObj.contentType
      : 'application/octet-stream';

    res.setHeader('Content-Type', safeContentType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader(
      'Cache-Control',
      exp && sig ? 'private, max-age=600, immutable' : 'private, max-age=180'
    );
    fileObj.stream.pipe(res);
  })
);

export default router;
