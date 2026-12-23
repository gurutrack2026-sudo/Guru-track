import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import mongoose from 'mongoose';
import { env } from './config/env.js';
import { errorHandler } from './middleware/errorHandler.js';
import { generalApiRateLimiter } from './middleware/rateLimit.js';

import authRoutes from './routes/auth.routes.js';
import superAdminRoutes from './routes/superAdmin.routes.js';
import schoolRoutes from './routes/school.routes.js';
import staffRoutes from './routes/staff.routes.js';
import classesRoutes from './routes/classes.routes.js';
import studentsRoutes from './routes/students.routes.js';
import templatesRoutes from './routes/templates.routes.js';
import importRoutes from './routes/import.routes.js';
import pdfRoutes from './routes/pdf.routes.js';
import backupRoutes from './routes/backup.routes.js';
import filesRoutes from './routes/files.routes.js';
import auditRoutes from './routes/audit.routes.js';

export function createApp() {
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', env.trustProxy);

  app.use(
    helmet({
      contentSecurityPolicy: {
        useDefaults: false,
        directives: {
          defaultSrc: ["'none'"],
          frameAncestors: ["'none'"],
          baseUri: ["'none'"],
          formAction: ["'none'"],
        },
      },
      crossOriginResourcePolicy: { policy: 'cross-origin' },
      referrerPolicy: { policy: 'no-referrer' },
      hsts:
        env.nodeEnv === 'production'
          ? { maxAge: 31536000, includeSubDomains: true }
          : false,
    })
  );

  app.use(
    cors({
      origin(origin, callback) {
        // Non-browser clients (health probes, curl) have no Origin header
        if (!origin) return callback(null, true);
        const clean = origin.replace(/\/+$/, '');
        if (env.frontendUrls.includes(clean)) {
          return callback(null, true);
        }
        return callback(null, false);
      },
      credentials: true,
      allowedHeaders: ['Content-Type', 'X-CSRF-Token'],
      exposedHeaders: [
        'Content-Disposition',
        'X-Export-Filename',
        'Retry-After',
        'RateLimit-Limit',
        'RateLimit-Remaining',
        'RateLimit-Reset',
      ],
    })
  );

  if (env.nodeEnv !== 'test') {
    app.use(morgan(':method :url :status :response-time ms'));
  }

  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: false, limit: '200kb' }));

  app.use('/api', generalApiRateLimiter);

  // Minimal public health probe — does not expose storage, SMTP, or API-key config flags
  app.get('/api/health', (_req, res) => {
    const dbReady = mongoose.connection.readyState === 1;
    res.status(dbReady ? 200 : 503).json({
      status: dbReady ? 'ok' : 'degraded',
      service: 'identicard-api',
      database: dbReady ? 'connected' : 'disconnected',
      timestamp: new Date().toISOString(),
    });
  });

  app.use('/api/auth', authRoutes);
  app.use('/api/super-admin', superAdminRoutes);
  app.use('/api/school', schoolRoutes);
  app.use('/api/staff', staffRoutes);
  app.use('/api/classes', classesRoutes);
  app.use('/api/students', studentsRoutes);
  app.use('/api/templates', templatesRoutes);
  app.use('/api/import', importRoutes);
  app.use('/api/pdf', pdfRoutes);
  app.use('/api/backup', backupRoutes);
  app.use('/api/files', filesRoutes);
  app.use('/api/audit-logs', auditRoutes);

  app.use((_req, res) => {
    res.status(404).json({
      error: {
        code: 'NOT_FOUND',
        message: 'API route not found',
      },
    });
  });

  app.use(errorHandler);

  return app;
}
