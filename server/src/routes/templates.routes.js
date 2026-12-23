import express from 'express';
import multer from 'multer';
import { z } from 'zod';
import { CardTemplate } from '../models/CardTemplate.js';
import { School } from '../models/School.js';
import {
  authenticate,
  csrfProtect,
  requireRoles,
  resolveSchoolId,
} from '../middleware/auth.js';
import { uploadRateLimiter } from '../middleware/rateLimit.js';
import { AppError, asyncHandler } from '../middleware/errorHandler.js';
import { ensureSchoolTemplates } from '../utils/bootstrap.js';
import { getStorageProvider, resolveAccessibleFileUrl } from '../storage/index.js';
import { recordAudit } from '../utils/audit.js';
import {
  validateAndNormalizeImage,
  generateSafeStorageKey,
  assertValidObjectId,
  isSafeHexColor,
} from '../utils/fileValidation.js';

const router = express.Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
});

router.use(authenticate, requireRoles('PRINCIPAL', 'CLERK', 'TEACHER'), csrfProtect);

const elementSchema = z.object({
  id: z.string().min(1),
  type: z.enum([
    'SCHOOL_LOGO',
    'SCHOOL_NAME',
    'HEADER_TEXT',
    'FOOTER_TEXT',
    'STUDENT_PHOTO',
    'FIELD',
    'CUSTOM_TEXT',
    'BADGE',
  ]),
  fieldKey: z.string().optional().default(''),
  label: z.string().optional().default(''),
  showLabel: z.boolean().optional().default(true),
  text: z.string().optional().default(''),
  visible: z.boolean().optional().default(true),
  xMm: z.number(),
  yMm: z.number(),
  widthMm: z.number().min(2),
  heightMm: z.number().min(2),
  fontSizePt: z.number().min(4).max(40).optional().default(8),
  fontWeight: z.enum(['normal', 'bold']).optional().default('normal'),
  color: z
    .string()
    .refine(isSafeHexColor, 'Invalid color value')
    .optional()
    .default('#18181b'),
  backgroundColor: z
    .string()
    .refine(isSafeHexColor, 'Invalid background color value')
    .optional()
    .default(''),
  align: z.enum(['left', 'center', 'right']).optional().default('left'),
  borderRadiusMm: z.number().min(0).max(20).optional().default(0),
  zIndex: z.number().optional().default(1),
});

const templateSchema = z.object({
  name: z.string().min(2, 'Template name is required').max(100),
  description: z.string().max(300).optional().default(''),
  cardSize: z.object({
    preset: z.enum(['CR80_LANDSCAPE', 'CR80_PORTRAIT', 'BADGE_90X60', 'CUSTOM']),
    widthMm: z.number().min(30).max(210),
    heightMm: z.number().min(30).max(297),
    safeMarginMm: z.number().min(1).max(10).default(3),
  }),
  theme: z.object({
    primaryColor: z.string().refine(isSafeHexColor, 'Invalid color').default('#059669'),
    accentColor: z.string().refine(isSafeHexColor, 'Invalid color').default('#D97706'),
    backgroundColor: z.string().refine(isSafeHexColor, 'Invalid color').default('#FFFFFF'),
    textColor: z.string().refine(isSafeHexColor, 'Invalid color').default('#18181B'),
    fontFamily: z.enum(['Helvetica', 'Times-Roman', 'Courier']).default('Helvetica'),
  }),
  frontElements: z.array(elementSchema),
  backElements: z.array(elementSchema),
});

async function serializeTemplate(t, activeTemplateId) {
  const obj = typeof t.toObject === 'function' ? t.toObject() : { ...t };
  const [frontBackgroundUrl, backBackgroundUrl] = await Promise.all([
    resolveAccessibleFileUrl(obj.frontBackgroundRef, obj.schoolId),
    resolveAccessibleFileUrl(obj.backBackgroundRef, obj.schoolId),
  ]);
  return {
    ...obj,
    frontBackgroundUrl,
    backBackgroundUrl,
    isActive: activeTemplateId && String(obj._id) === String(activeTemplateId),
  };
}

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const schoolId = resolveSchoolId(req);
    const school = await School.findById(schoolId);
    if (!school) {
      throw new AppError(404, 'School not found', 'SCHOOL_NOT_FOUND');
    }

    const templates = await ensureSchoolTemplates(school);
    const serialized = await Promise.all(
      templates.map((t) => serializeTemplate(t, school.activeTemplateId))
    );

    res.json({
      templates: serialized,
      activeTemplateId: school.activeTemplateId ? String(school.activeTemplateId) : null,
    });
  })
);

router.post(
  '/',
  requireRoles('PRINCIPAL', 'CLERK'),
  asyncHandler(async (req, res) => {
    const schoolId = resolveSchoolId(req);
    const data = templateSchema.parse(req.body);
    const school = await School.findById(schoolId);
    if (!school) throw new AppError(404, 'School not found', 'SCHOOL_NOT_FOUND');

    const template = await CardTemplate.create({
      schoolId,
      ...data,
      isBuiltIn: false,
      presetKey: 'custom',
    });

    await recordAudit({
      schoolId,
      actor: req.user,
      action: 'TEMPLATE_CREATE',
      entityType: 'CardTemplate',
      entityId: template._id,
      summary: `Created card template "${template.name}"`,
    });

    res.status(201).json({
      template: await serializeTemplate(template, school.activeTemplateId),
    });
  })
);

router.put(
  '/:id',
  requireRoles('PRINCIPAL', 'CLERK'),
  asyncHandler(async (req, res) => {
    assertValidObjectId(req.params.id, 'template id');
    const schoolId = resolveSchoolId(req);
    const data = templateSchema.parse(req.body);
    const school = await School.findById(schoolId);
    if (!school) throw new AppError(404, 'School not found', 'SCHOOL_NOT_FOUND');

    const template = await CardTemplate.findOne({ _id: req.params.id, schoolId });
    if (!template) {
      throw new AppError(404, 'Template not found', 'TEMPLATE_NOT_FOUND');
    }

    template.name = data.name;
    template.description = data.description;
    template.cardSize = data.cardSize;
    template.theme = data.theme;
    template.frontElements = data.frontElements;
    template.backElements = data.backElements;
    await template.save();

    await recordAudit({
      schoolId,
      actor: req.user,
      action: 'TEMPLATE_UPDATE',
      entityType: 'CardTemplate',
      entityId: template._id,
      summary: `Updated card template "${template.name}"`,
    });

    res.json({
      template: await serializeTemplate(template, school.activeTemplateId),
    });
  })
);

router.post(
  '/:id/duplicate',
  requireRoles('PRINCIPAL', 'CLERK'),
  asyncHandler(async (req, res) => {
    assertValidObjectId(req.params.id, 'template id');
    const schoolId = resolveSchoolId(req);
    const school = await School.findById(schoolId);
    const source = await CardTemplate.findOne({ _id: req.params.id, schoolId }).lean();
    if (!source) {
      throw new AppError(404, 'Template not found', 'TEMPLATE_NOT_FOUND');
    }

    const copy = await CardTemplate.create({
      schoolId,
      name: `${source.name} (Copy)`,
      description: source.description,
      isBuiltIn: false,
      presetKey: 'custom',
      cardSize: source.cardSize,
      frontBackgroundRef: source.frontBackgroundRef,
      backBackgroundRef: source.backBackgroundRef,
      theme: source.theme,
      frontElements: source.frontElements,
      backElements: source.backElements,
    });

    await recordAudit({
      schoolId,
      actor: req.user,
      action: 'TEMPLATE_DUPLICATE',
      entityType: 'CardTemplate',
      entityId: copy._id,
      summary: `Duplicated template "${source.name}"`,
    });

    res.status(201).json({
      template: await serializeTemplate(copy, school?.activeTemplateId),
    });
  })
);

router.post(
  '/:id/activate',
  requireRoles('PRINCIPAL'),
  asyncHandler(async (req, res) => {
    assertValidObjectId(req.params.id, 'template id');
    const schoolId = resolveSchoolId(req);
    const template = await CardTemplate.findOne({ _id: req.params.id, schoolId });
    if (!template) {
      throw new AppError(404, 'Template not found', 'TEMPLATE_NOT_FOUND');
    }

    await School.findByIdAndUpdate(schoolId, { activeTemplateId: template._id });

    await recordAudit({
      schoolId,
      actor: req.user,
      action: 'TEMPLATE_ACTIVATE',
      entityType: 'CardTemplate',
      entityId: template._id,
      summary: `Set active ID card template to "${template.name}"`,
    });

    res.json({
      activeTemplateId: String(template._id),
      template: await serializeTemplate(template, template._id),
    });
  })
);

router.post(
  '/:id/background/:side',
  requireRoles('PRINCIPAL', 'CLERK'),
  uploadRateLimiter,
  upload.single('background'),
  asyncHandler(async (req, res) => {
    assertValidObjectId(req.params.id, 'template id');
    const schoolId = resolveSchoolId(req);
    const side = req.params.side;
    if (!['front', 'back'].includes(side)) {
      throw new AppError(400, 'Side must be front or back', 'INVALID_SIDE');
    }
    if (!req.file) {
      throw new AppError(400, 'Please select a background image file.', 'FILE_REQUIRED');
    }

    const template = await CardTemplate.findOne({ _id: req.params.id, schoolId });
    if (!template) {
      throw new AppError(404, 'Template not found', 'TEMPLATE_NOT_FOUND');
    }

    const { buffer: optimized } = await validateAndNormalizeImage(req.file.buffer, {
      claimedMimeType: req.file.mimetype,
      width: 1200,
      height: 1200,
      fit: 'inside',
      withoutEnlargement: true,
      outputFormat: 'png',
    });

    const storage = getStorageProvider();
    const key = generateSafeStorageKey(`schools/${schoolId}/templates/${template._id}/${side}`, 'png');
    const newRef = await storage.putObject({
      key,
      buffer: optimized,
      contentType: 'image/png',
      metadata: { schoolId: String(schoolId), templateId: String(template._id), side },
    });

    const field = side === 'front' ? 'frontBackgroundRef' : 'backBackgroundRef';
    if (template[field]) {
      await storage.deleteObject(template[field]);
    }
    template[field] = newRef;
    await template.save();

    await recordAudit({
      schoolId,
      actor: req.user,
      action: 'TEMPLATE_BACKGROUND_UPDATE',
      entityType: 'CardTemplate',
      entityId: template._id,
      summary: `Updated ${side} background for template "${template.name}"`,
    });

    const school = await School.findById(schoolId).select('activeTemplateId').lean();
    res.json({
      template: await serializeTemplate(template, school?.activeTemplateId),
    });
  })
);

router.delete(
  '/:id/background/:side',
  requireRoles('PRINCIPAL', 'CLERK'),
  asyncHandler(async (req, res) => {
    assertValidObjectId(req.params.id, 'template id');
    const schoolId = resolveSchoolId(req);
    const side = req.params.side;
    if (!['front', 'back'].includes(side)) {
      throw new AppError(400, 'Side must be front or back', 'INVALID_SIDE');
    }

    const template = await CardTemplate.findOne({ _id: req.params.id, schoolId });
    if (!template) {
      throw new AppError(404, 'Template not found', 'TEMPLATE_NOT_FOUND');
    }

    const field = side === 'front' ? 'frontBackgroundRef' : 'backBackgroundRef';
    if (template[field]) {
      await getStorageProvider().deleteObject(template[field]);
      template[field] = null;
      await template.save();
      await recordAudit({
        schoolId,
        actor: req.user,
        action: 'TEMPLATE_BACKGROUND_REMOVE',
        entityType: 'CardTemplate',
        entityId: template._id,
        summary: `Removed ${side} background for template "${template.name}"`,
      });
    }

    const school = await School.findById(schoolId).select('activeTemplateId').lean();
    res.json({
      template: await serializeTemplate(template, school?.activeTemplateId),
    });
  })
);

router.delete(
  '/:id',
  requireRoles('PRINCIPAL'),
  asyncHandler(async (req, res) => {
    assertValidObjectId(req.params.id, 'template id');
    const schoolId = resolveSchoolId(req);
    const school = await School.findById(schoolId);
    const template = await CardTemplate.findOne({ _id: req.params.id, schoolId });
    if (!template) {
      throw new AppError(404, 'Template not found', 'TEMPLATE_NOT_FOUND');
    }
    if (template.isBuiltIn) {
      throw new AppError(400, 'Built-in templates cannot be deleted', 'BUILTIN_PROTECTED');
    }
    if (String(school.activeTemplateId) === String(template._id)) {
      throw new AppError(
        400,
        'Activate another template before deleting the currently active template.',
        'ACTIVE_TEMPLATE_PROTECTED'
      );
    }

    const storage = getStorageProvider();
    await Promise.all([
      storage.deleteObject(template.frontBackgroundRef),
      storage.deleteObject(template.backBackgroundRef),
      template.deleteOne(),
    ]);

    await recordAudit({
      schoolId,
      actor: req.user,
      action: 'TEMPLATE_DELETE',
      entityType: 'CardTemplate',
      entityId: template._id,
      summary: `Deleted card template "${template.name}"`,
    });

    res.json({ message: 'Template deleted' });
  })
);

export default router;
