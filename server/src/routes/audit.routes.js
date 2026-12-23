import express from 'express';
import { AuditLog } from '../models/AuditLog.js';
import {
  authenticate,
  requireRoles,
} from '../middleware/auth.js';
import { asyncHandler } from '../middleware/errorHandler.js';

const router = express.Router();

// Strictly restricted to Super Admin (platform-wide) and Principal (own school only)
router.use(authenticate, requireRoles('SUPER_ADMIN', 'PRINCIPAL'));

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const pageRaw = Number(req.query.page);
    const limitRaw = Number(req.query.limit);
    const page = Number.isInteger(pageRaw) && pageRaw >= 1 ? pageRaw : 1;
    const limit = Number.isInteger(limitRaw) && limitRaw >= 1 ? Math.min(100, limitRaw) : 30;
    const skip = (page - 1) * limit;

    const filter = {};
    if (req.user.role === 'PRINCIPAL') {
      filter.schoolId = req.user.schoolId;
    } else if (typeof req.query.schoolId === 'string' && req.query.schoolId.trim()) {
      filter.schoolId = req.query.schoolId.trim();
    }

    if (typeof req.query.action === 'string' && /^[A-Z0-9_]{2,60}$/.test(req.query.action)) {
      filter.action = req.query.action;
    }

    const [logs, total] = await Promise.all([
      AuditLog.find(filter)
        .select('schoolId actorRole action entityType entityId summary metadata createdAt')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      AuditLog.countDocuments(filter),
    ]);

    res.json({
      logs,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
      retentionNotice:
        'Audit log retention period is pending owner confirmation ([DATA RETENTION PERIOD]).',
    });
  })
);

export default router;
