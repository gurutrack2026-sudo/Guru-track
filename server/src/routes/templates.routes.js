import express from 'express';
import crypto from 'crypto';
import multer from 'multer';
import path from 'path';
import { z } from 'zod';
import { CardTemplate, ELEMENT_TYPES } from '../models/CardTemplate.js';
import { DesignAnalysisDraft } from '../models/DesignAnalysisDraft.js';
import { School } from '../models/School.js';
import { Student } from '../models/Student.js';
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
import { parseSafeLayeredSvg } from '../utils/svgImport.js';
import { extractEditableTemplateFromVectorPdf } from '../utils/pdfVectorExtractor.js';
import { parseNativeJsonTemplate } from '../utils/jsonTemplateImport.js';
import {
  hasUsableSide,
  hasUsableBackSide,
  findTemplatePlaceholderElements,
  findTemplateGuideIssues,
  findTemplateUncleanIssues,
  findTemplateBindingIssues,
} from '../utils/placeholderRules.js';
import {
  resolveUnicodeFontConfig,
  detectElementCollisions,
} from '../utils/layoutEngine.js';
import {
  resolveSchoolFieldSchema,
  studentFieldDefinitionSchema,
  BUILT_IN_FIELD_KEYS,
  RESERVED_KEYS,
  BLOOD_GROUPS,
  getMissingRequirementsForSchema,
} from '../utils/studentFields.js';
import {
  detectSourceOrientation,
  checkDesignEngineHealth,
  analyzeCardWithGemini,
  analyzeUploadedDesign,
  convertDraftToTemplate,
  repairTemplateInPlace,
} from '../utils/designAnalyzer.js';
import {
  sanitizeSvgPathData,
  sanitizePolygonPoints,
} from '../../../shared/vectorCodes.mjs';

const router = express.Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 2 },
});

const draftUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024, files: 2 },
});

router.use(authenticate, requireRoles('PRINCIPAL', 'CLERK', 'TEACHER'), csrfProtect);

const cropSchema = z.object({
  x: z.number().min(0).max(0.99).default(0),
  y: z.number().min(0).max(0.99).default(0),
  width: z.number().min(0.01).max(1).default(1),
  height: z.number().min(0.01).max(1).default(1),
});

const controlPointSchema = z.object({
  xMm: z.number().finite().min(-50).max(260),
  yMm: z.number().finite().min(-50).max(340),
});

const fillGradientSchema = z.object({
  angle: z.number().finite().min(-360).max(360).default(180),
  from: z.string().refine(isSafeHexColor, 'Invalid gradient color').default('#0F2B4E'),
  to: z.string().refine(isSafeHexColor, 'Invalid gradient color').default('#193B5C'),
});

const elementSchema = z.object({
  id: z.string().min(1),
  type: z.enum(ELEMENT_TYPES),
  name: z.string().max(100).optional().default(''),
  fieldKey: z.string().optional().default(''),
  groupId: z.string().optional().default(''),
  label: z.string().optional().default(''),
  showLabel: z.boolean().optional().default(true),
  valueFormat: z
    .enum(['', 'full', 'short_dash', 'numeric_dash', 'short_only', 'numeric_only', 'roman_dash', 'roman_only'])
    .optional()
    .default('full'),
  text: z.string().optional().default(''),
  assetRef: z.string().optional().default(''),
  visible: z.boolean().optional().default(true),
  locked: z.boolean().optional().default(false),
  printable: z.boolean().optional().default(true),
  isGuide: z.boolean().optional().default(false),
  needsManualClean: z.boolean().optional().default(false),
  needsReview: z.boolean().optional().default(false),
  isUnresolved: z.boolean().optional().default(false),
  confidence: z.number().min(0).max(1).optional(),
  role: z
    .enum(['', 'static', 'student_field', 'school_info', 'asset', 'guide', 'uncertain'])
    .optional()
    .default(''),
  autoFit: z.boolean().optional().default(true),
  allowWrap: z.boolean().optional().default(true),
  minFontSizePt: z.number().min(3.5).max(24).optional().default(5),
  crop: cropSchema.optional(),
  opacity: z.number().min(0).max(1).optional().default(1),
  rotation: z.number().min(-360).max(360).optional().default(0),
  svgShape: z.enum(['', 'rect', 'circle', 'line']).optional().default(''),
  pathData: z
    .string()
    .max(32000)
    .optional()
    .default('')
    .transform((v) => sanitizeSvgPathData(v)),
  pathViewBox: z.string().max(80).optional().default(''),
  points: z
    .string()
    .max(4000)
    .optional()
    .default('')
    .transform((v) => sanitizePolygonPoints(v)),
  controlPoints: z.array(controlPointSchema).max(12).optional(),
  fillGradient: fillGradientSchema.optional(),
  iconName: z.string().max(32).optional().default(''),
  barcodeFormat: z.enum(['', 'CODE128', 'CODE39']).optional().default('CODE128'),
  qrPayloadMode: z.enum(['', 'admissionNumber', 'verificationUrl']).optional().default('admissionNumber'),
  photoShape: z.enum(['', 'rect', 'rounded', 'circle']).optional().default(''),
  photoFit: z.enum(['', 'cover', 'contain']).optional().default('cover'),
  photoZoom: z.number().min(1).max(3).optional().default(1),
  photoOffsetX: z.number().min(-0.5).max(0.5).optional().default(0),
  photoOffsetY: z.number().min(-0.5).max(0.5).optional().default(0),
  linkedColorGroup: z.string().max(40).optional().default(''),
  strokeColor: z.string().refine(isSafeHexColor, 'Invalid stroke color').optional().default(''),
  strokeWidthMm: z.number().min(0).max(10).optional().default(0),
  xMm: z.number(),
  yMm: z.number(),
  widthMm: z.number().min(0.2),
  heightMm: z.number().min(0.2),
  fontFamily: z.string().max(40).optional().default(''),
  fontSizePt: z.number().min(3.5).max(40).optional().default(8),
  fontWeight: z.enum(['normal', 'bold']).optional().default('normal'),
  fontStyle: z.enum(['normal', 'italic']).optional().default('normal'),
  lineHeight: z.number().min(0.9).max(2.5).optional().default(1.22),
  letterSpacing: z.number().min(-2).max(10).optional().default(0),
  color: z.string().refine(isSafeHexColor, 'Invalid color value').optional().default('#18181b'),
  backgroundColor: z
    .string()
    .refine(isSafeHexColor, 'Invalid background color value')
    .optional()
    .default(''),
  align: z.enum(['left', 'center', 'right']).optional().default('left'),
  borderRadiusMm: z.number().min(0).max(40).optional().default(0),
  zIndex: z.number().optional().default(1),
});

const cardSizeSchema = z.object({
  preset: z.enum(['CR80_LANDSCAPE', 'CR80_PORTRAIT', 'BADGE_90X60', 'CUSTOM']),
  widthMm: z.number().min(30).max(210),
  heightMm: z.number().min(30).max(297),
  safeMarginMm: z.number().min(1).max(10).default(3),
});

const templateSchema = z.object({
  name: z.string().min(2, 'Template name is required').max(100),
  description: z.string().max(300).optional().default(''),
  cardSize: cardSizeSchema,
  theme: z.object({
    primaryColor: z.string().refine(isSafeHexColor, 'Invalid color').default('#091315'),
    accentColor: z.string().refine(isSafeHexColor, 'Invalid color').default('#091315'),
    backgroundColor: z.string().refine(isSafeHexColor, 'Invalid color').default('#FFFFFF'),
    textColor: z.string().refine(isSafeHexColor, 'Invalid color').default('#18181B'),
    fontFamily: z.enum(['Helvetica', 'Times-Roman', 'Courier']).default('Helvetica'),
  }),
  frontElements: z.array(elementSchema),
  backElements: z.array(elementSchema),
  draftFieldSchema: z.array(studentFieldDefinitionSchema).max(60).nullable().optional(),
});

async function serializeElementsWithAssets(elements, schoolId) {
  return Promise.all(
    (elements || []).map(async (raw) => {
      const el = typeof raw.toObject === 'function' ? raw.toObject() : { ...raw };
      if (el.type === 'IMAGE' && el.assetRef) {
        return {
          ...el,
          assetUrl: await resolveAccessibleFileUrl(el.assetRef, schoolId),
        };
      }
      return el;
    })
  );
}

async function serializeTemplate(t, activeTemplateId, validFieldKeys = null) {
  const obj = typeof t.toObject === 'function' ? t.toObject() : { ...t };
  const [
    frontBackgroundUrl,
    backBackgroundUrl,
    frontRefGuideUrl,
    backRefGuideUrl,
    frontElements,
    backElements,
  ] = await Promise.all([
    resolveAccessibleFileUrl(obj.frontBackgroundRef, obj.schoolId),
    resolveAccessibleFileUrl(obj.backBackgroundRef, obj.schoolId),
    resolveAccessibleFileUrl(obj.referenceGuideRefs?.front || null, obj.schoolId),
    resolveAccessibleFileUrl(obj.referenceGuideRefs?.back || null, obj.schoolId),
    serializeElementsWithAssets(obj.frontElements, obj.schoolId),
    serializeElementsWithAssets(obj.backElements, obj.schoolId),
  ]);
  const isActive = Boolean(activeTemplateId && String(obj._id) === String(activeTemplateId));
  const isArchived = !isActive && Boolean(obj.isArchived);
  return {
    ...obj,
    frontBackgroundUrl,
    backBackgroundUrl,
    referenceGuideUrls: {
      front: frontRefGuideUrl,
      back: backRefGuideUrl,
    },
    frontElements,
    backElements,
    isActive,
    isArchived,
    status: isActive ? 'ACTIVE' : isArchived ? 'ARCHIVED' : obj.status || 'DRAFT',
    hasUsableFrontSide: hasUsableSide(obj, 'front'),
    hasUsableBackSide: hasUsableBackSide(obj),
    placeholderIssues: findTemplatePlaceholderElements(obj),
    guideIssues: findTemplateGuideIssues(obj),
    uncleanIssues: findTemplateUncleanIssues(obj),
    bindingIssues: findTemplateBindingIssues(obj, validFieldKeys),
    collisions: {
      front: detectElementCollisions(obj.frontElements || [], obj.cardSize),
      back: detectElementCollisions(obj.backElements || [], obj.cardSize),
    },
  };
}

async function serializeDraft(d) {
  const obj = typeof d.toObject === 'function' ? d.toObject() : { ...d };
  const [frontPreviewUrl, backPreviewUrl, frontCleanUrl, backCleanUrl, detections] =
    await Promise.all([
      resolveAccessibleFileUrl(obj.previewRefs?.front || '', obj.schoolId),
      resolveAccessibleFileUrl(obj.previewRefs?.back || '', obj.schoolId),
      resolveAccessibleFileUrl(obj.cleanBackgroundRefs?.front || '', obj.schoolId),
      resolveAccessibleFileUrl(obj.cleanBackgroundRefs?.back || '', obj.schoolId),
      Promise.all(
        (obj.detections || []).map(async (raw) => {
          const det = typeof raw.toObject === 'function' ? raw.toObject() : { ...raw };
          return {
            ...det,
            extractedAssetUrl: det.extractedAssetRef
              ? await resolveAccessibleFileUrl(det.extractedAssetRef, obj.schoolId)
              : '',
          };
        })
      ),
    ]);
  return {
    ...obj,
    previewUrls: { front: frontPreviewUrl || '', back: backPreviewUrl || '' },
    cleanBackgroundUrls: { front: frontCleanUrl || '', back: backCleanUrl || '' },
    detections,
  };
}

function getFontCapabilities() {
  const cfg = resolveUnicodeFontConfig();
  return {
    devanagariReady: cfg.available,
    fontSource: cfg.source,
    note: cfg.available
      ? `Marathi/Devanagari Unicode PDF font ready (${cfg.source}).`
      : 'Devanagari TTF not configured — set PDF_UNICODE_FONT_PATH to SIL-OFL NotoSansDevanagari-Regular.ttf for Marathi PDF text.',
  };
}

function collectAssetRefs(templateObj) {
  const refs = new Set();
  if (templateObj.frontBackgroundRef) refs.add(templateObj.frontBackgroundRef);
  if (templateObj.backBackgroundRef) refs.add(templateObj.backBackgroundRef);
  if (templateObj.referenceGuideRefs?.front) refs.add(templateObj.referenceGuideRefs.front);
  if (templateObj.referenceGuideRefs?.back) refs.add(templateObj.referenceGuideRefs.back);
  for (const el of [...(templateObj.frontElements || []), ...(templateObj.backElements || [])]) {
    if (el.type === 'IMAGE' && el.assetRef) refs.add(el.assetRef);
  }
  return refs;
}

function collectDraftAssetRefs(draftObj) {
  const refs = new Set();
  if (draftObj.previewRefs?.front) refs.add(draftObj.previewRefs.front);
  if (draftObj.previewRefs?.back) refs.add(draftObj.previewRefs.back);
  if (draftObj.cleanBackgroundRefs?.front) refs.add(draftObj.cleanBackgroundRefs.front);
  if (draftObj.cleanBackgroundRefs?.back) refs.add(draftObj.cleanBackgroundRefs.back);
  for (const f of draftObj.sourceFiles || []) {
    if (f.assetRef) refs.add(f.assetRef);
  }
  for (const det of draftObj.detections || []) {
    if (det.extractedAssetRef) refs.add(det.extractedAssetRef);
  }
  return refs;
}

async function deleteUnusedAssetRef(
  schoolId,
  refToDelete,
  excludeTemplateId = null,
  excludeDraftId = null
) {
  if (!refToDelete) return;
  const tplQuery = {
    schoolId,
    $or: [
      { frontBackgroundRef: refToDelete },
      { backBackgroundRef: refToDelete },
      { 'referenceGuideRefs.front': refToDelete },
      { 'referenceGuideRefs.back': refToDelete },
      { 'frontElements.assetRef': refToDelete },
      { 'backElements.assetRef': refToDelete },
    ],
  };
  if (excludeTemplateId) tplQuery._id = { $ne: excludeTemplateId };
  if ((await CardTemplate.countDocuments(tplQuery)) > 0) return;

  const draftQuery = {
    schoolId,
    status: { $ne: 'DISCARDED' },
    $or: [
      { 'previewRefs.front': refToDelete },
      { 'previewRefs.back': refToDelete },
      { 'cleanBackgroundRefs.front': refToDelete },
      { 'cleanBackgroundRefs.back': refToDelete },
      { 'sourceFiles.assetRef': refToDelete },
      { 'detections.extractedAssetRef': refToDelete },
    ],
  };
  if (excludeDraftId) draftQuery._id = { $ne: excludeDraftId };
  if ((await DesignAnalysisDraft.countDocuments(draftQuery)) > 0) return;

  await getStorageProvider().deleteObject(refToDelete);
}

function assertNoCrossSchoolAssetRefs(schoolId, elements) {
  for (const el of elements || []) {
    if (el.type === 'IMAGE' && el.assetRef) {
      if (el.assetRef.startsWith('r2:') && !el.assetRef.startsWith(`r2:schools/${schoolId}/`)) {
        throw new AppError(403, 'Cross-school asset reference forbidden.', 'FORBIDDEN');
      }
    }
  }
}

const draftDetectionSchema = z.object({
  id: z.string().min(1).max(80),
  side: z.enum(['front', 'back']),
  kind: z.enum([
    'text',
    'image_asset',
    'student_photo',
    'school_logo',
    'signature',
    'stamp',
    'qr_code',
    'barcode',
    'shape',
    'curve',
    'svg_path',
    'icon',
    'header',
    'footer',
    'background',
    'border',
  ]),
  category: z.enum(['static', 'student_field', 'school_info', 'asset', 'uncertain']).optional(),
  rawText: z.string().max(500).optional().default(''),
  color: z.string().refine(isSafeHexColor, 'Invalid color').optional().default('#091315'),
  backgroundColor: z.string().refine(isSafeHexColor, 'Invalid color').optional().default(''),
  strokeColor: z.string().refine(isSafeHexColor, 'Invalid color').optional().default(''),
  strokeWidthMm: z.number().min(0).max(10).optional().default(0),
  borderRadiusMm: z.number().min(0).max(40).optional().default(0),
  rotation: z.number().min(-360).max(360).optional().default(0),
  opacity: z.number().min(0).max(1).optional().default(1),
  pathData: z.string().max(32000).optional().default('').transform((v) => sanitizeSvgPathData(v)),
  pathViewBox: z.string().max(80).optional().default(''),
  controlPoints: z.array(controlPointSchema).max(12).optional(),
  iconName: z.string().max(32).optional().default(''),
  linkedColorGroup: z.string().max(40).optional().default(''),
  zIndex: z.number().optional().default(1),
  align: z.enum(['left', 'center', 'right']).optional().default('left'),
  fontSizePt: z.number().min(3.5).max(40).optional().default(8),
  fontWeight: z.enum(['normal', 'bold']).optional().default('normal'),
  confidence: z.number().min(0).max(1).optional().default(0.5),
  bboxMm: z.object({
    xMm: z.number().min(0).max(210),
    yMm: z.number().min(0).max(297),
    widthMm: z.number().min(0.2).max(210),
    heightMm: z.number().min(0.1).max(297),
  }),
  proposedAction: z.enum([
    'field',
    'school_name',
    'school_address',
    'school_contact',
    'school_email',
    'school_website',
    'academic_year',
    'school_logo',
    'school_signature',
    'school_stamp',
    'student_photo',
    'qr_code',
    'barcode',
    'image_asset',
    'static_text',
    'custom_field',
    'shape',
    'curve',
    'svg_path',
    'icon',
    'ignore',
  ]),
  proposedFieldKey: z.string().max(60).optional().default(''),
  label: z.string().max(80).optional().default(''),
  name: z.string().max(80).optional().default(''),
  isPlaceholder: z.boolean().optional().default(false),
  needsReview: z.boolean().optional().default(false),
  needsManualClean: z.boolean().optional().default(false),
  isUnresolved: z.boolean().optional().default(false),
  extractedAssetRef: z.string().max(300).optional().default(''),
});

const draftUpdateSchema = z.object({
  name: z.string().trim().min(2).max(100).optional(),
  importMode: z.enum(['vector', 'clean_bg']).optional(),
  excludeLanyardHole: z.boolean().optional(),
  pageSideMap: z
    .object({
      page0: z.enum(['front', 'back']),
      page1: z.enum(['front', 'back']),
    })
    .optional(),
  backgroundMode: z
    .object({
      front: z.enum(['clean', 'guide', 'hide']),
      back: z.enum(['clean', 'guide', 'hide']),
    })
    .optional(),
  detections: z.array(draftDetectionSchema).max(250).optional(),
});

// === Read Routes ===

router.get(
  '/active',
  asyncHandler(async (req, res) => {
    const schoolId = resolveSchoolId(req);
    const school = await School.findById(schoolId);
    if (!school) throw new AppError(404, 'School not found', 'SCHOOL_NOT_FOUND');

    const all = await ensureSchoolTemplates(school);
    const schema = resolveSchoolFieldSchema(school);
    const validKeys = new Set(schema.map((f) => f.key));
    const active =
      all.find((t) => school.activeTemplateId && String(t._id) === String(school.activeTemplateId)) ||
      all.find((t) => !t.isArchived) ||
      all[0];

    res.json({
      template: active ? await serializeTemplate(active, school.activeTemplateId, validKeys) : null,
      fontCapabilities: getFontCapabilities(),
    });
  })
);

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const schoolId = resolveSchoolId(req);
    const school = await School.findById(schoolId);
    if (!school) throw new AppError(404, 'School not found', 'SCHOOL_NOT_FOUND');

    const allTemplates = await ensureSchoolTemplates(school);
    const schema = resolveSchoolFieldSchema(school);
    const validKeys = new Set(schema.map((f) => f.key));
    const serialized = await Promise.all(
      allTemplates.map((t) => serializeTemplate(t, school.activeTemplateId, validKeys))
    );
    const activeTemplateId = school.activeTemplateId ? String(school.activeTemplateId) : null;

    if (req.user.role !== 'PRINCIPAL') {
      const activeOnly = serialized.filter((t) => t.isActive);
      const fallback =
        activeOnly.length > 0 ? activeOnly : serialized.filter((t) => !t.isArchived).slice(0, 1);
      res.json({
        templates: fallback,
        archivedTemplates: [],
        activeTemplateId: fallback[0]?._id ? String(fallback[0]._id) : activeTemplateId,
        fontCapabilities: getFontCapabilities(),
      });
      return;
    }

    const templates = serialized.filter((t) => !t.isArchived);
    const archivedTemplates = serialized.filter((t) => t.isArchived);
    const activeDraft = templates.find((t) => !t.isActive && t.status === 'DRAFT') || null;

    res.json({
      templates,
      archivedTemplates,
      activeDraft,
      activeTemplateId,
      fontCapabilities: getFontCapabilities(),
    });
  })
);

// === Principal-Only Smart Import & Analysis Draft Routes (must stay above /:id!) ===

router.get(
  '/drafts',
  requireRoles('PRINCIPAL'),
  asyncHandler(async (req, res) => {
    const schoolId = resolveSchoolId(req);
    const [drafts, workerStatus] = await Promise.all([
      DesignAnalysisDraft.find({
        schoolId,
        status: { $nin: ['DISCARDED', 'CONVERTED'] },
      })
        .sort({ updatedAt: -1 })
        .limit(25),
      Promise.resolve(checkDesignEngineHealth()),
    ]);

    res.json({
      drafts: await Promise.all(drafts.map((d) => serializeDraft(d))),
      workerStatus,
    });
  })
);

async function handleCreateAnalysisDraft(req, schoolId, school) {
  const name = String(req.body?.name || '').trim().slice(0, 100);
  if (name.length < 2) {
    throw new AppError(400, 'Template name (min 2 characters) is required.', 'NAME_REQUIRED');
  }

  let cardSize;
  try {
    cardSize = cardSizeSchema.parse(JSON.parse(req.body?.cardSize || '{}'));
  } catch {
    cardSize = { preset: 'CR80_LANDSCAPE', widthMm: 85.6, heightMm: 54.0, safeMarginMm: 3.0 };
  }

  let pageSideMap = { page0: 'front', page1: 'back' };
  try {
    const parsedMap = JSON.parse(req.body?.pageSideMap || '{}');
    pageSideMap = {
      page0: parsedMap.page0 === 'back' ? 'back' : 'front',
      page1: parsedMap.page1 === 'front' ? 'front' : 'back',
    };
  } catch {
    // Keep defaults
  }

  const frontFile = req.files?.frontFile?.[0] || null;
  const backFile = req.files?.backFile?.[0] || null;
  if (!frontFile && !backFile) {
    throw new AppError(400, 'Upload a PDF, SVG, or front/back card images.', 'FILE_REQUIRED');
  }

  const isPdf = (f) =>
    f && (path.extname(f.originalname || '').toLowerCase() === '.pdf' || f.mimetype === 'application/pdf');
  const isSvg = (f) =>
    f && (path.extname(f.originalname || '').toLowerCase() === '.svg' || f.mimetype === 'image/svg+xml');

  let sourceKind = 'images';
  if (isPdf(frontFile)) {
    if (backFile) {
      throw new AppError(400, 'Upload either a single PDF OR separate front/back files.', 'MIXED_UPLOAD_TYPES');
    }
    if (frontFile.buffer.subarray(0, 5).toString('ascii') !== '%PDF-') {
      throw new AppError(400, 'Invalid PDF file signature.', 'INVALID_PDF_SIGNATURE');
    }
    sourceKind = 'pdf';
  } else if (isSvg(frontFile) || isSvg(backFile)) {
    if ((frontFile && !isSvg(frontFile)) || (backFile && !isSvg(backFile))) {
      throw new AppError(400, 'Upload SVG files for both sides in SVG mode.', 'MIXED_UPLOAD_TYPES');
    }
    sourceKind = 'svg';
  } else if (isPdf(backFile)) {
    throw new AppError(400, 'Upload a PDF in the first file slot.', 'INVALID_PDF_SLOT');
  }

  // Auto-detect orientation immediately so portrait designs are NEVER forced to landscape
  const ori = await detectSourceOrientation({
    buffer: (frontFile || backFile).buffer,
    kind: sourceKind,
  });
  if (
    (ori.orientation === 'portrait' && cardSize.widthMm > cardSize.heightMm) ||
    (ori.orientation === 'landscape' && cardSize.heightMm > cardSize.widthMm)
  ) {
    const tmp = cardSize.widthMm;
    cardSize = {
      ...cardSize,
      preset: ori.orientation === 'portrait' ? 'CR80_PORTRAIT' : 'CR80_LANDSCAPE',
      widthMm: cardSize.heightMm,
      heightMm: tmp,
    };
  }

  const importMode = req.body?.importMode === 'clean_bg' ? 'clean_bg' : 'vector';
  const excludeLanyardHole = String(req.body?.excludeLanyardHole ?? 'true') !== 'false';

  const draft = await DesignAnalysisDraft.create({
    schoolId,
    createdBy: req.user._id,
    name,
    sourceKind,
    importMode,
    excludeLanyardHole,
    cardSize,
    pageSideMap,
    detectedOrientation: ori.orientation,
    status: 'ANALYZING',
    analyzerMode: 'pending',
    backgroundMode: { front: 'hide', back: 'hide' },
  });

  const storage = getStorageProvider();
  const sourceFiles = [];
  const previewRefs = { front: '', back: '' };
  const originalDimensions = {
    front: { width: 0, height: 0 },
    back: { width: 0, height: 0 },
  };

  try {
    if (sourceKind === 'pdf') {
      const key = generateSafeStorageKey(`schools/${schoolId}/drafts/${draft._id}/source`, 'pdf');
      const assetRef = await storage.putObject({
        key,
        buffer: frontFile.buffer,
        contentType: 'application/pdf',
        metadata: { schoolId: String(schoolId), draftId: String(draft._id), assetType: 'DRAFT_SOURCE_PDF' },
      });
      sourceFiles.push({
        assetRef,
        originalFilename: path.basename(frontFile.originalname || 'design.pdf').slice(0, 120),
        mimeType: 'application/pdf',
        side: 'pdf_both',
      });
    } else if (sourceKind === 'svg') {
      for (const [fileObj, side] of [
        [frontFile, pageSideMap.page0],
        [backFile, pageSideMap.page1],
      ]) {
        if (!fileObj) continue;
        const key = generateSafeStorageKey(`schools/${schoolId}/drafts/${draft._id}/source`, 'svg');
        const assetRef = await storage.putObject({
          key,
          buffer: fileObj.buffer,
          contentType: 'image/svg+xml',
          metadata: { schoolId: String(schoolId), draftId: String(draft._id), assetType: 'DRAFT_SOURCE_SVG' },
        });
        sourceFiles.push({
          assetRef,
          originalFilename: path.basename(fileObj.originalname || `${side}.svg`).slice(0, 120),
          mimeType: 'image/svg+xml',
          side,
        });
      }
    } else {
      for (const [fileObj, side] of [
        [frontFile, pageSideMap.page0],
        [backFile, pageSideMap.page1],
      ]) {
        if (!fileObj) continue;
        const normalized = await validateAndNormalizeImage(fileObj.buffer, {
          claimedMimeType: fileObj.mimetype,
          width: 1400,
          height: 1400,
          fit: 'inside',
          withoutEnlargement: true,
          outputFormat: 'png',
        });
        originalDimensions[side] = {
          width: normalized.width || 0,
          height: normalized.height || 0,
        };
        const key = generateSafeStorageKey(`schools/${schoolId}/drafts/${draft._id}/previews/${side}`, 'png');
        const assetRef = await storage.putObject({
          key,
          buffer: normalized.buffer,
          contentType: 'image/png',
          metadata: { schoolId: String(schoolId), draftId: String(draft._id), assetType: 'DRAFT_PREVIEW', side },
        });
        sourceFiles.push({
          assetRef,
          originalFilename: path.basename(fileObj.originalname || `${side}.png`).slice(0, 120),
          mimeType: 'image/png',
          side,
        });
        previewRefs[side] = assetRef;
      }
    }

    draft.sourceFiles = sourceFiles;
    draft.previewRefs = previewRefs;
    draft.originalDimensions = originalDimensions;
    await draft.save();

    // For raster images & PDFs, run the Gemini Smart Design Engine (Mode A vector OR Mode B clean artwork + sharp)
    let analysis;
    const engineHealth = checkDesignEngineHealth();
    if ((sourceKind === 'images' || sourceKind === 'pdf') && engineHealth.available) {
      draft.progressPct = 35;
      draft.progressStage =
        importMode === 'clean_bg'
          ? 'Detecting removable regions and cleaning background...'
          : 'Reconstructing editable vector layout...';
      await draft.save();

      analysis = await analyzeCardWithGemini({
        draft,
        frontFile,
        backFile,
        storage,
        importMode,
        excludeLanyardHole,
      });
      draft.progressPct = 100;
      draft.progressStage = 'Analysis complete.';
      if (analysis.detectedPalette) draft.detectedPalette = analysis.detectedPalette;
      if (analysis.stats) draft.stats = analysis.stats;
      if (analysis.runtimeMetrics) draft.runtimeMetrics = analysis.runtimeMetrics;
      if (analysis.lanyardHoleDetected) draft.lanyardHoleDetected = analysis.lanyardHoleDetected;
    } else {
      analysis = await analyzeUploadedDesign({ draft, frontFile, backFile, storage });
    }

    draft.status = analysis.status;
    draft.analyzerMode = analysis.analyzerMode;
    draft.analyzerMessage = analysis.analyzerMessage;
    draft.detectedOrientation = analysis.detectedOrientation || draft.detectedOrientation;
    draft.cardSize = {
      ...draft.cardSize,
      widthMm: analysis.widthMm || draft.cardSize.widthMm,
      heightMm: analysis.heightMm || draft.cardSize.heightMm,
      preset:
        (analysis.heightMm || draft.cardSize.heightMm) >
        (analysis.widthMm || draft.cardSize.widthMm) * 1.05
          ? 'CR80_PORTRAIT'
          : draft.cardSize.preset,
    };
    draft.detections = analysis.detections;
    draft.warnings = analysis.warnings;
    draft.previewRefs = analysis.previewRefs;
    draft.cleanBackgroundRefs = analysis.cleanBackgroundRefs || { front: '', back: '' };
    draft.needsManualCleanSides = analysis.needsManualCleanSides || { front: false, back: false };
    draft.backgroundMode = {
      front: analysis.cleanBackgroundRefs?.front ? 'clean' : 'hide',
      back: analysis.cleanBackgroundRefs?.back ? 'clean' : 'hide',
    };
    draft.errorMessage = analysis.status === 'FAILED' ? analysis.analyzerMessage : '';
    await draft.save();
  } catch (err) {
    draft.status = 'FAILED';
    draft.errorMessage = err.message || 'Analysis failed.';
    draft.warnings = [...(draft.warnings || []), draft.errorMessage];
    await draft.save();
    throw err;
  }

  await recordAudit({
    schoolId,
    actor: req.user,
    action: 'TEMPLATE_DRAFT_ANALYZE',
    entityType: 'DesignAnalysisDraft',
    entityId: draft._id,
    summary: `Analyzed ${sourceKind} design "${draft.name}" (${draft.analyzerMode}, ${draft.detectedOrientation})`,
  });

  return draft;
}

router.post(
  '/drafts',
  requireRoles('PRINCIPAL'),
  uploadRateLimiter,
  draftUpload.fields([
    { name: 'frontFile', maxCount: 1 },
    { name: 'backFile', maxCount: 1 },
  ]),
  asyncHandler(async (req, res) => {
    const schoolId = resolveSchoolId(req);
    const school = await School.findById(schoolId);
    if (!school) throw new AppError(404, 'School not found', 'SCHOOL_NOT_FOUND');

    const draft = await handleCreateAnalysisDraft(req, schoolId, school);
    const workerStatus = checkDesignEngineHealth();
    res.status(draft.status === 'QUEUED' ? 202 : 201).json({ draft: await serializeDraft(draft), workerStatus });
  })
);

router.get(
  '/drafts/:draftId',
  requireRoles('PRINCIPAL'),
  asyncHandler(async (req, res) => {
    assertValidObjectId(req.params.draftId, 'draft id');
    const schoolId = resolveSchoolId(req);
    const draft = await DesignAnalysisDraft.findOne({ _id: req.params.draftId, schoolId });
    if (!draft) throw new AppError(404, 'Analysis draft not found.', 'DRAFT_NOT_FOUND');
    const workerStatus = checkDesignEngineHealth();
    res.json({ draft: await serializeDraft(draft), workerStatus });
  })
);

router.post(
  '/drafts/:draftId/cancel',
  requireRoles('PRINCIPAL'),
  asyncHandler(async (req, res) => {
    assertValidObjectId(req.params.draftId, 'draft id');
    const schoolId = resolveSchoolId(req);
    const draft = await DesignAnalysisDraft.findOne({ _id: req.params.draftId, schoolId });
    if (!draft) throw new AppError(404, 'Analysis draft not found.', 'DRAFT_NOT_FOUND');
    if (['QUEUED', 'ANALYZING'].includes(draft.status)) {
      draft.status = 'CANCELLED';
      draft.progressStage = 'Cancelled by Principal.';
      await draft.save();
    }
    res.json({ draft: await serializeDraft(draft) });
  })
);

router.post(
  '/drafts/:draftId/clean-bg',
  requireRoles('PRINCIPAL'),
  uploadRateLimiter,
  draftUpload.single('file'),
  asyncHandler(async (req, res) => {
    assertValidObjectId(req.params.draftId, 'draft id');
    const schoolId = resolveSchoolId(req);
    const side = req.body?.side === 'back' ? 'back' : 'front';
    if (!req.file?.buffer) {
      throw new AppError(400, 'Upload a blank background image (PNG, JPG, or WebP).', 'FILE_REQUIRED');
    }
    const draft = await DesignAnalysisDraft.findOne({
      _id: req.params.draftId,
      schoolId,
      status: { $nin: ['DISCARDED', 'CONVERTED'] },
    });
    if (!draft) throw new AppError(404, 'Analysis draft not found.', 'DRAFT_NOT_FOUND');

    const normalized = await validateAndNormalizeImage(req.file.buffer, {
      claimedMimeType: req.file.mimetype,
      width: 1600,
      height: 1600,
      fit: 'inside',
      withoutEnlargement: true,
      outputFormat: 'png',
    });
    const key = generateSafeStorageKey(`schools/${schoolId}/drafts/${draft._id}/clean/${side}`, 'png');
    const assetRef = await getStorageProvider().putObject({
      key,
      buffer: normalized.buffer,
      contentType: 'image/png',
      metadata: { schoolId: String(schoolId), draftId: String(draft._id), assetType: 'DRAFT_CLEAN_BG_MANUAL', side },
    });

    draft.cleanBackgroundRefs = {
      ...(draft.cleanBackgroundRefs || {}),
      [side]: assetRef,
    };
    draft.backgroundMode = {
      ...(draft.backgroundMode || {}),
      [side]: 'clean',
    };
    draft.needsManualCleanSides = {
      ...(draft.needsManualCleanSides || {}),
      [side]: false,
    };
    await draft.save();
    res.json({ draft: await serializeDraft(draft) });
  })
);

router.post(
  '/import-json',
  requireRoles('PRINCIPAL'),
  uploadRateLimiter,
  upload.single('file'),
  asyncHandler(async (req, res) => {
    const schoolId = resolveSchoolId(req);
    const school = await School.findById(schoolId);
    if (!school) throw new AppError(404, 'School not found', 'SCHOOL_NOT_FOUND');

    let jsonBuf = req.file?.buffer || null;
    let fallbackName = path.basename(req.file?.originalname || 'template.json', '.json');
    if (!jsonBuf && req.body && typeof req.body === 'object' && req.body.templateJson) {
      jsonBuf = Buffer.from(
        typeof req.body.templateJson === 'string'
          ? req.body.templateJson
          : JSON.stringify(req.body.templateJson),
        'utf8'
      );
      fallbackName = String(req.body.name || fallbackName);
    }
    if (!jsonBuf) {
      throw new AppError(400, 'Upload a GuruTrack .json template file.', 'FILE_REQUIRED');
    }

    const parsed = parseNativeJsonTemplate(jsonBuf, fallbackName);
    const template = await CardTemplate.create({
      schoolId,
      name: String(req.body?.name || parsed.name).trim().slice(0, 100) || parsed.name,
      description: parsed.description,
      isBuiltIn: false,
      presetKey: 'imported-json',
      status: 'DRAFT',
      isArchived: false,
      archivedAt: null,
      cardSize: parsed.cardSize,
      theme: parsed.theme,
      frontElements: parsed.frontElements,
      backElements: parsed.backElements,
    });

    await recordAudit({
      schoolId,
      actor: req.user,
      action: 'TEMPLATE_IMPORT_JSON',
      entityType: 'CardTemplate',
      entityId: template._id,
      summary: `Imported native JSON template "${template.name}" (${template.frontElements.length} front / ${template.backElements.length} back elements)`,
    });

    const schema = resolveSchoolFieldSchema(school);
    res.status(201).json({
      template: await serializeTemplate(template, school.activeTemplateId, new Set(schema.map((f) => f.key))),
      directTemplate: true,
      analyzerMode: 'json-import',
      warnings: parsed.warnings,
    });
  })
);

router.post(
  '/smart-import',
  requireRoles('PRINCIPAL'),
  uploadRateLimiter,
  draftUpload.fields([
    { name: 'frontFile', maxCount: 1 },
    { name: 'backFile', maxCount: 1 },
  ]),
  asyncHandler(async (req, res) => {
    const schoolId = resolveSchoolId(req);
    const school = await School.findById(schoolId);
    if (!school) throw new AppError(404, 'School not found', 'SCHOOL_NOT_FOUND');

    const frontFile = req.files?.frontFile?.[0] || null;
    const backFile = req.files?.backFile?.[0] || null;
    const ext = path.extname(frontFile?.originalname || '').toLowerCase();
    const schemaKeys = new Set(resolveSchoolFieldSchema(school).map((f) => f.key));

    // 1) Native JSON template import (NO OCR, preserves all editable components directly)
    if (frontFile && (ext === '.json' || frontFile.mimetype === 'application/json')) {
      const parsed = parseNativeJsonTemplate(
        frontFile.buffer,
        String(req.body?.name || path.basename(frontFile.originalname, '.json'))
      );
      const template = await CardTemplate.create({
        schoolId,
        name: String(req.body?.name || parsed.name).trim().slice(0, 100) || parsed.name,
        description: parsed.description,
        isBuiltIn: false,
        presetKey: 'imported-json',
        status: 'DRAFT',
        isArchived: false,
        archivedAt: null,
        cardSize: parsed.cardSize,
        theme: parsed.theme,
        frontElements: parsed.frontElements,
        backElements: parsed.backElements,
      });
      await recordAudit({
        schoolId,
        actor: req.user,
        action: 'TEMPLATE_IMPORT_JSON',
        entityType: 'CardTemplate',
        entityId: template._id,
        summary: `Smart-imported native JSON template "${template.name}"`,
      });
      res.status(201).json({
        template: await serializeTemplate(template, school.activeTemplateId, schemaKeys),
        directTemplate: true,
        analyzerMode: 'json-import',
        warnings: parsed.warnings,
      });
      return;
    }

    // 2) Direct Vector PDF extraction (ONLY for true card-sized editable vector PDFs in vector mode)
    if (
      req.body?.importMode !== 'clean_bg' &&
      frontFile &&
      !backFile &&
      (ext === '.pdf' || frontFile.mimetype === 'application/pdf') &&
      frontFile.buffer.subarray(0, 5).toString('ascii') === '%PDF-'
    ) {
      const latinHead = frontFile.buffer.toString('latin1');
      const mbMatch = latinHead.match(
        /\/MediaBox\s*\[\s*([-+]?[\d.]+)\s+([-+]?[\d.]+)\s+([-+]?[\d.]+)\s+([-+]?[\d.]+)\s*\]/
      );
      const maxPagePt = mbMatch
        ? Math.max(Math.abs(Number(mbMatch[3]) - Number(mbMatch[1])), Math.abs(Number(mbMatch[4]) - Number(mbMatch[2])))
        : 0;
      const looksLikeCardSizedPdf = maxPagePt > 0 && maxPagePt <= 320;
      let pageSideMap = { page0: 'front', page1: 'back' };
      try {
        const pm = JSON.parse(req.body?.pageSideMap || '{}');
        pageSideMap = {
          page0: pm.page0 === 'back' ? 'back' : 'front',
          page1: pm.page1 === 'front' ? 'front' : 'back',
        };
      } catch {
        // Keep defaults
      }
      const extracted = looksLikeCardSizedPdf
        ? extractEditableTemplateFromVectorPdf(frontFile.buffer, pageSideMap)
        : null;
      if (extracted && (extracted.frontElements.length >= 4 || extracted.backElements.length >= 4)) {
        const tplName =
          String(req.body?.name || path.basename(frontFile.originalname, '.pdf')).trim().slice(0, 100) ||
          'Imported PDF Card';
        const template = await CardTemplate.create({
          schoolId,
          name: tplName,
          description: `Vector-extracted editable template (${extracted.detectedOrientation}, ${extracted.cardSize.widthMm}×${extracted.cardSize.heightMm}mm)`,
          isBuiltIn: false,
          presetKey: 'imported-pdf-vector',
          status: 'DRAFT',
          isArchived: false,
          archivedAt: null,
          cardSize: extracted.cardSize,
          theme: extracted.theme,
          frontElements: extracted.frontElements,
          backElements: extracted.backElements,
        });
        await recordAudit({
          schoolId,
          actor: req.user,
          action: 'TEMPLATE_IMPORT_PDF_VECTOR',
          entityType: 'CardTemplate',
          entityId: template._id,
          summary: `Extracted vector PDF template "${template.name}" (${extracted.frontElements.length} front / ${extracted.backElements.length} back components)`,
        });
        res.status(201).json({
          template: await serializeTemplate(template, school.activeTemplateId, schemaKeys),
          directTemplate: true,
          analyzerMode: 'pdf-vector-extractor',
          warnings: extracted.warnings,
        });
        return;
      }
    }

    // 3) Raster image / scanned or composite PDF / SVG -> Gemini Smart Design Engine pipeline
    const draft = await handleCreateAnalysisDraft(req, schoolId, school);
    const workerStatus = checkDesignEngineHealth();
    res.status(201).json({
      draft: await serializeDraft(draft),
      directTemplate: false,
      queued: false,
      workerStatus,
    });
  })
);

router.post(
  '/drafts/:draftId/retry',
  requireRoles('PRINCIPAL'),
  uploadRateLimiter,
  asyncHandler(async (req, res) => {
    assertValidObjectId(req.params.draftId, 'draft id');
    const schoolId = resolveSchoolId(req);
    const draft = await DesignAnalysisDraft.findOne({
      _id: req.params.draftId,
      schoolId,
      status: { $nin: ['DISCARDED', 'CONVERTED'] },
    });
    if (!draft) throw new AppError(404, 'Analysis draft not found.', 'DRAFT_NOT_FOUND');

    const storage = getStorageProvider();
    let frontFile = null;
    let backFile = null;

    if (draft.sourceKind === 'pdf') {
      const pdfMeta = draft.sourceFiles.find((f) => f.side === 'pdf_both') || draft.sourceFiles[0];
      if (!pdfMeta) throw new AppError(400, 'Stored source PDF missing.', 'SOURCE_MISSING');
      const obj = await storage.getObjectBuffer(pdfMeta.assetRef);
      if (!obj?.buffer) throw new AppError(404, 'Stored source PDF unreadable.', 'SOURCE_MISSING');
      frontFile = {
        buffer: obj.buffer,
        mimetype: pdfMeta.mimeType || 'application/pdf',
        originalname: pdfMeta.originalFilename || 'design.pdf',
      };
    } else {
      const fMeta =
        draft.sourceFiles.find((f) => f.side === draft.pageSideMap.page0) || draft.sourceFiles[0];
      const bMeta = draft.sourceFiles.find(
        (f) => f.side === draft.pageSideMap.page1 && f.assetRef !== fMeta?.assetRef
      );
      if (fMeta) {
        const obj = await storage.getObjectBuffer(fMeta.assetRef);
        if (obj?.buffer) {
          frontFile = {
            buffer: obj.buffer,
            mimetype: fMeta.mimeType || 'image/png',
            originalname: fMeta.originalFilename || 'front.png',
          };
        }
      }
      if (bMeta) {
        const obj = await storage.getObjectBuffer(bMeta.assetRef);
        if (obj?.buffer) {
          backFile = {
            buffer: obj.buffer,
            mimetype: bMeta.mimeType || 'image/png',
            originalname: bMeta.originalFilename || 'back.png',
          };
        }
      }
    }

    draft.status = 'ANALYZING';
    await draft.save();

    const nextImportMode =
      req.body?.importMode === 'clean_bg'
        ? 'clean_bg'
        : req.body?.importMode === 'vector'
        ? 'vector'
        : draft.importMode || 'vector';
    draft.importMode = nextImportMode;

    const engineHealth = checkDesignEngineHealth();
    let analysis;
    if ((draft.sourceKind === 'pdf' || draft.sourceKind === 'images') && engineHealth.available) {
      analysis = await analyzeCardWithGemini({
        draft,
        frontFile,
        backFile,
        storage,
        importMode: nextImportMode,
        excludeLanyardHole: draft.excludeLanyardHole !== false,
      });
      if (analysis.detectedPalette) draft.detectedPalette = analysis.detectedPalette;
      if (analysis.stats) draft.stats = analysis.stats;
      if (analysis.runtimeMetrics) draft.runtimeMetrics = analysis.runtimeMetrics;
      if (analysis.lanyardHoleDetected) draft.lanyardHoleDetected = analysis.lanyardHoleDetected;
    } else {
      analysis = await analyzeUploadedDesign({ draft, frontFile, backFile, storage });
    }
    draft.status = analysis.status;
    draft.analyzerMode = analysis.analyzerMode;
    draft.analyzerMessage = analysis.analyzerMessage;
    draft.detections = analysis.detections;
    draft.warnings = analysis.warnings;
    draft.previewRefs = analysis.previewRefs;
    draft.cleanBackgroundRefs = analysis.cleanBackgroundRefs || { front: '', back: '' };
    draft.needsManualCleanSides = analysis.needsManualCleanSides || { front: false, back: false };
    draft.backgroundMode = {
      front: analysis.cleanBackgroundRefs?.front ? 'clean' : 'hide',
      back: analysis.cleanBackgroundRefs?.back ? 'clean' : 'hide',
    };
    draft.errorMessage = analysis.status === 'FAILED' ? analysis.analyzerMessage : '';
    await draft.save();

    const workerStatus = checkDesignEngineHealth();
    res.json({ draft: await serializeDraft(draft), workerStatus });
  })
);

router.patch(
  '/drafts/:draftId',
  requireRoles('PRINCIPAL'),
  asyncHandler(async (req, res) => {
    assertValidObjectId(req.params.draftId, 'draft id');
    const schoolId = resolveSchoolId(req);
    const data = draftUpdateSchema.parse(req.body || {});
    const draft = await DesignAnalysisDraft.findOne({
      _id: req.params.draftId,
      schoolId,
      status: { $nin: ['DISCARDED', 'CONVERTED'] },
    });
    if (!draft) throw new AppError(404, 'Analysis draft not found.', 'DRAFT_NOT_FOUND');

    if (data.name) draft.name = data.name;
    if (data.importMode) draft.importMode = data.importMode;
    if (data.excludeLanyardHole !== undefined) draft.excludeLanyardHole = data.excludeLanyardHole;
    if (data.pageSideMap) draft.pageSideMap = data.pageSideMap;
    if (data.backgroundMode) draft.backgroundMode = data.backgroundMode;
    if (data.detections) {
      for (const det of data.detections) {
        if (
          det.extractedAssetRef &&
          det.extractedAssetRef.startsWith('r2:') &&
          !det.extractedAssetRef.startsWith(`r2:schools/${schoolId}/`)
        ) {
          throw new AppError(403, 'Cross-school asset reference forbidden.', 'FORBIDDEN');
        }
      }
      draft.detections = data.detections;
    }
    await draft.save();
    res.json({ draft: await serializeDraft(draft) });
  })
);

router.post(
  '/drafts/:draftId/convert',
  requireRoles('PRINCIPAL'),
  asyncHandler(async (req, res) => {
    assertValidObjectId(req.params.draftId, 'draft id');
    const schoolId = resolveSchoolId(req);
    const school = await School.findById(schoolId);
    if (!school) throw new AppError(404, 'School not found', 'SCHOOL_NOT_FOUND');

    const draft = await DesignAnalysisDraft.findOne({
      _id: req.params.draftId,
      schoolId,
      status: { $nin: ['DISCARDED', 'CONVERTED'] },
    });
    if (!draft) throw new AppError(404, 'Analysis draft not found.', 'DRAFT_NOT_FOUND');

    const template = await convertDraftToTemplate(draft, school);
    draft.status = 'CONVERTED';
    draft.convertedTemplateId = template._id;
    await draft.save();

    await recordAudit({
      schoolId,
      actor: req.user,
      action: 'TEMPLATE_DRAFT_CONVERT',
      entityType: 'CardTemplate',
      entityId: template._id,
      summary: `Converted draft "${draft.name}" into editable draft template`,
    });

    const schema = resolveSchoolFieldSchema(school);
    res.status(201).json({
      template: await serializeTemplate(template, school.activeTemplateId, new Set(schema.map((f) => f.key))),
      draft: await serializeDraft(draft),
    });
  })
);

router.delete(
  '/drafts/:draftId',
  requireRoles('PRINCIPAL'),
  asyncHandler(async (req, res) => {
    assertValidObjectId(req.params.draftId, 'draft id');
    const schoolId = resolveSchoolId(req);
    const draft = await DesignAnalysisDraft.findOne({ _id: req.params.draftId, schoolId });
    if (!draft) throw new AppError(404, 'Analysis draft not found.', 'DRAFT_NOT_FOUND');

    const refs = collectDraftAssetRefs(draft);
    draft.status = 'DISCARDED';
    await draft.save();
    for (const ref of refs) {
      await deleteUnusedAssetRef(schoolId, ref, null, draft._id);
    }

    await recordAudit({
      schoolId,
      actor: req.user,
      action: 'TEMPLATE_DRAFT_DISCARD',
      entityType: 'DesignAnalysisDraft',
      entityId: draft._id,
      summary: `Discarded design draft "${draft.name}"`,
    });

    res.json({ message: 'Analysis draft discarded.' });
  })
);

// === Create / Direct Import ===

router.post(
  '/',
  requireRoles('PRINCIPAL'),
  asyncHandler(async (req, res) => {
    const schoolId = resolveSchoolId(req);
    const data = templateSchema.parse(req.body);
    const school = await School.findById(schoolId);
    if (!school) throw new AppError(404, 'School not found', 'SCHOOL_NOT_FOUND');

    assertNoCrossSchoolAssetRefs(schoolId, [...data.frontElements, ...data.backElements]);

    const template = await CardTemplate.create({
      schoolId,
      ...data,
      isBuiltIn: false,
      presetKey: 'custom',
      status: 'DRAFT',
      isArchived: false,
      archivedAt: null,
    });

    await recordAudit({
      schoolId,
      actor: req.user,
      action: 'TEMPLATE_CREATE',
      entityType: 'CardTemplate',
      entityId: template._id,
      summary: `Created draft card template "${template.name}"`,
    });

    res.status(201).json({
      template: await serializeTemplate(template, school.activeTemplateId),
    });
  })
);

router.post(
  '/import-design',
  requireRoles('PRINCIPAL'),
  uploadRateLimiter,
  upload.fields([
    { name: 'frontFile', maxCount: 1 },
    { name: 'backFile', maxCount: 1 },
  ]),
  asyncHandler(async (req, res) => {
    const schoolId = resolveSchoolId(req);
    const school = await School.findById(schoolId);
    if (!school) throw new AppError(404, 'School not found', 'SCHOOL_NOT_FOUND');

    const mode = String(req.body?.mode || 'blank');
    if (!['blank', 'raster', 'svg'].includes(mode)) {
      throw new AppError(400, 'Invalid design import mode.', 'INVALID_MODE');
    }

    const name = String(req.body?.name || '').trim().slice(0, 100);
    if (name.length < 2) {
      throw new AppError(400, 'Template name (min 2 chars) is required.', 'NAME_REQUIRED');
    }

    let cardSize;
    try {
      cardSize = cardSizeSchema.parse(JSON.parse(req.body?.cardSize || '{}'));
    } catch {
      cardSize = { preset: 'CR80_LANDSCAPE', widthMm: 85.6, heightMm: 54.0, safeMarginMm: 3.0 };
    }

    const frontFile = req.files?.frontFile?.[0] || null;
    const backFile = req.files?.backFile?.[0] || null;
    const storage = getStorageProvider();

    const frontElements = [];
    const backElements = [];
    const referenceGuideRefs = { front: null, back: null };
    const warnings = [];
    const svgStats = { front: null, back: null };

    const processUploadedSide = async (file, sideName, targetList) => {
      if (!file) return;
      const ext = path.extname(file.originalname || '').toLowerCase();

      if (mode === 'raster') {
        if (ext === '.svg' || file.mimetype === 'image/svg+xml') {
          throw new AppError(400, 'Use Layered SVG mode for .svg files.', 'WRONG_IMPORT_MODE');
        }
        const ori = await detectSourceOrientation({ buffer: file.buffer, kind: 'images' });
        if (
          (ori.orientation === 'portrait' && cardSize.widthMm > cardSize.heightMm) ||
          (ori.orientation === 'landscape' && cardSize.heightMm > cardSize.widthMm)
        ) {
          cardSize = {
            ...cardSize,
            preset: ori.orientation === 'portrait' ? 'CR80_PORTRAIT' : 'CR80_LANDSCAPE',
            widthMm: cardSize.heightMm,
            heightMm: cardSize.widthMm,
          };
        }
        const normalized = await validateAndNormalizeImage(file.buffer, {
          claimedMimeType: file.mimetype,
          width: 1400,
          height: 1400,
          fit: 'inside',
          withoutEnlargement: true,
          outputFormat: 'png',
        });
        const key = generateSafeStorageKey(`schools/${schoolId}/templates/imports/${sideName}`, 'png');
        const assetRef = await storage.putObject({
          key,
          buffer: normalized.buffer,
          contentType: 'image/png',
          metadata: { schoolId: String(schoolId), assetType: 'TEMPLATE_GUIDE_REF', side: sideName },
        });
        // Keep uploaded flat image strictly as NON-PRINTING referenceGuideRefs (never auto-printed!)
        referenceGuideRefs[sideName] = assetRef;
        warnings.push(
          `${sideName.toUpperCase()} raster image saved as a non-printing reference. Build editable fields/logo/photo layers over it or run Smart Import with the local OCR worker to reconstruct layers.`
        );
      } else if (mode === 'svg') {
        if (ext !== '.svg' && file.mimetype !== 'image/svg+xml') {
          throw new AppError(400, 'Upload a valid .svg file.', 'INVALID_SVG_TYPE');
        }
        const parsed = await parseSafeLayeredSvg({
          buffer: file.buffer,
          widthMm: cardSize.widthMm,
          heightMm: cardSize.heightMm,
          schoolId,
          storage,
        });
        cardSize = {
          ...cardSize,
          preset: parsed.detectedOrientation === 'portrait' ? 'CR80_PORTRAIT' : 'CR80_LANDSCAPE',
          widthMm: parsed.widthMm,
          heightMm: parsed.heightMm,
        };
        targetList.push(...parsed.elements);
        svgStats[sideName] = parsed.stats;
        warnings.push(...parsed.warnings.map((w) => `[${sideName.toUpperCase()}] ${w}`));
      }
    };

    if (mode !== 'blank' && !frontFile && !backFile) {
      throw new AppError(400, 'Please upload a front and/or back design file.', 'FILE_REQUIRED');
    }

    await processUploadedSide(frontFile, 'front', frontElements);
    await processUploadedSide(backFile, 'back', backElements);

    const template = await CardTemplate.create({
      schoolId,
      name,
      description: mode === 'blank' ? 'Custom blank card draft' : `Imported ${mode} draft`,
      isBuiltIn: false,
      presetKey: mode === 'blank' ? 'custom' : `imported-${mode}`,
      status: 'DRAFT',
      isArchived: false,
      archivedAt: null,
      referenceGuideRefs,
      cardSize,
      theme: {
        primaryColor: '#091315',
        accentColor: '#091315',
        backgroundColor: '#FFFFFF',
        textColor: '#091315',
        fontFamily: 'Helvetica',
      },
      frontElements,
      backElements,
    });

    await recordAudit({
      schoolId,
      actor: req.user,
      action: 'TEMPLATE_IMPORT_DESIGN',
      entityType: 'CardTemplate',
      entityId: template._id,
      summary: `Created draft "${template.name}" via ${mode} import (${cardSize.widthMm}×${cardSize.heightMm}mm)`,
    });

    res.status(201).json({
      template: await serializeTemplate(template, school.activeTemplateId),
      warnings,
      svgStats,
    });
  })
);

// === Per-Template Draft / Edit / Publish / Repair / Restore ===

router.post(
  '/:id/ensure-draft',
  requireRoles('PRINCIPAL'),
  asyncHandler(async (req, res) => {
    assertValidObjectId(req.params.id, 'template id');
    const schoolId = resolveSchoolId(req);
    const school = await School.findById(schoolId);
    if (!school) throw new AppError(404, 'School not found', 'SCHOOL_NOT_FOUND');

    const source = await CardTemplate.findOne({ _id: req.params.id, schoolId }).lean();
    if (!source) throw new AppError(404, 'Template not found', 'TEMPLATE_NOT_FOUND');

    // If it is already an editable DRAFT, return it as-is
    if (String(school.activeTemplateId) !== String(source._id) && !source.isArchived) {
      res.json({ template: await serializeTemplate(source, school.activeTemplateId) });
      return;
    }

    // Reuse an existing unpublished editing draft linked to this active template
    const existingDraft = await CardTemplate.findOne({
      schoolId,
      parentTemplateId: source._id,
      status: 'DRAFT',
      isArchived: false,
    });
    if (existingDraft) {
      res.json({ template: await serializeTemplate(existingDraft, school.activeTemplateId) });
      return;
    }

    const draftCopy = await CardTemplate.create({
      schoolId,
      name: source.name,
      description: source.description,
      isBuiltIn: false,
      presetKey: source.presetKey,
      status: 'DRAFT',
      isArchived: false,
      archivedAt: null,
      parentTemplateId: source._id,
      version: (source.version || 1) + 1,
      cardSize: source.cardSize,
      frontBackgroundRef: source.frontBackgroundRef,
      backBackgroundRef: source.backBackgroundRef,
      referenceGuideRefs: source.referenceGuideRefs || { front: null, back: null },
      theme: source.theme,
      frontElements: source.frontElements,
      backElements: source.backElements,
    });

    res.status(201).json({
      template: await serializeTemplate(draftCopy, school.activeTemplateId),
    });
  })
);

router.put(
  '/:id',
  requireRoles('PRINCIPAL'),
  asyncHandler(async (req, res) => {
    assertValidObjectId(req.params.id, 'template id');
    const schoolId = resolveSchoolId(req);
    const data = templateSchema.parse(req.body);
    const school = await School.findById(schoolId);
    if (!school) throw new AppError(404, 'School not found', 'SCHOOL_NOT_FOUND');

    const template = await CardTemplate.findOne({ _id: req.params.id, schoolId });
    if (!template) throw new AppError(404, 'Template not found', 'TEMPLATE_NOT_FOUND');

    // Protect published active template from direct mutation during auto-save editing
    if (school.activeTemplateId && String(school.activeTemplateId) === String(template._id)) {
      throw new AppError(
        409,
        'Cannot overwrite the published active template directly. Open a draft via "Edit Design" first.',
        'PUBLISHED_TEMPLATE_IMMUTABLE'
      );
    }

    const oldImageRefs = new Set();
    for (const el of [...(template.frontElements || []), ...(template.backElements || [])]) {
      if (el.type === 'IMAGE' && el.assetRef) oldImageRefs.add(el.assetRef);
    }

    assertNoCrossSchoolAssetRefs(schoolId, [...data.frontElements, ...data.backElements]);
    const newImageRefs = new Set();
    for (const el of [...data.frontElements, ...data.backElements]) {
      if (el.type === 'IMAGE' && el.assetRef) newImageRefs.add(el.assetRef);
    }

    template.name = data.name;
    template.description = data.description;
    template.cardSize = data.cardSize;
    template.theme = data.theme;
    template.frontElements = data.frontElements;
    template.backElements = data.backElements;
    if (data.draftFieldSchema !== undefined) {
      template.draftFieldSchema = data.draftFieldSchema;
      template.markModified('draftFieldSchema');
    }
    template.hasUnresolvedCleanRegions = Boolean(
      [...data.frontElements, ...data.backElements].some(
        (el) => el.visible !== false && el.needsManualClean
      )
    );
    await template.save();

    for (const ref of oldImageRefs) {
      if (!newImageRefs.has(ref)) {
        await deleteUnusedAssetRef(schoolId, ref);
      }
    }

    const schema = resolveSchoolFieldSchema(school);
    res.json({
      template: await serializeTemplate(template, school.activeTemplateId, new Set(schema.map((f) => f.key))),
      savedAt: new Date().toISOString(),
    });
  })
);

function normalizeFieldSchemaForPublish(rawFields, previousFields) {
  const seenKeys = new Set();
  const cleaned = [];
  for (let i = 0; i < rawFields.length; i += 1) {
    const f = rawFields[i];
    const key = String(f.key || '').trim();
    if (RESERVED_KEYS.has(key)) {
      throw new AppError(400, `Field key "${key}" is reserved.`, 'RESERVED_FIELD_KEY');
    }
    if (seenKeys.has(key)) {
      throw new AppError(400, `Duplicate field key "${key}".`, 'DUPLICATE_FIELD_KEY');
    }
    seenKeys.add(key);

    if (f.type === 'select' && key !== 'bloodGroup' && (!f.options || f.options.length === 0)) {
      throw new AppError(400, `Dropdown "${f.label}" requires at least one option.`, 'SELECT_OPTIONS_REQUIRED');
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
  return cleaned;
}

/**
 * Atomic Publish: validates draft template, publishes optional field schema + new version,
 * archives previous active template, invalidates cached renders, and recalculates cardStatus.
 * Uses snapshot-and-restore rollback so it works safely on both standalone & replica-set MongoDB.
 */
router.post(
  '/:id/publish',
  requireRoles('PRINCIPAL'),
  asyncHandler(async (req, res) => {
    assertValidObjectId(req.params.id, 'template id');
    const schoolId = resolveSchoolId(req);
    const school = await School.findById(schoolId);
    if (!school) throw new AppError(404, 'School not found', 'SCHOOL_NOT_FOUND');

    const template = await CardTemplate.findOne({ _id: req.params.id, schoolId });
    if (!template) throw new AppError(404, 'Template not found', 'TEMPLATE_NOT_FOUND');

    // Resolve target field schema (body override > template.draftFieldSchema > current school schema)
    const previousSchema = resolveSchoolFieldSchema(school);
    let nextSchemaToPersist = null;
    const rawDraftFields = req.body?.fieldSchema ?? template.draftFieldSchema;
    if (Array.isArray(rawDraftFields) && rawDraftFields.length > 0) {
      const parsedFields = z.array(studentFieldDefinitionSchema).max(60).parse(rawDraftFields);
      nextSchemaToPersist = normalizeFieldSchemaForPublish(parsedFields, previousSchema);
    }
    const effectiveSchema = nextSchemaToPersist || previousSchema;
    const validFieldKeys = new Set(effectiveSchema.map((f) => f.key));

    // Strict publication gates (prevent broken placeholder / visual-guide / blank cards!)
    const blockers = [];
    if (!hasUsableSide(template, 'front')) {
      blockers.push('Front side has no printable design elements.');
    }
    const guideIssues = findTemplateGuideIssues(template);
    if (guideIssues.length > 0) {
      blockers.push(
        `Remove or hide ${guideIssues.length} visible visual-guide layer(s) before publishing so reference scans never print on student IDs.`
      );
    }
    const uncleanIssues = findTemplateUncleanIssues(template);
    if (uncleanIssues.length > 0) {
      blockers.push(
        `${uncleanIssues.length} background region(s) still require manual cleanup before publishing.`
      );
    }
    const placeholderIssues = findTemplatePlaceholderElements(template);
    if (placeholderIssues.length > 0) {
      blockers.push(
        `${placeholderIssues.length} unresolved placeholder text layer(s) remain (e.g. "${placeholderIssues[0].text}"). Use Repair to bind them.`
      );
    }
    const bindingIssues = findTemplateBindingIssues(template, validFieldKeys);
    if (bindingIssues.length > 0) {
      blockers.push(
        `${bindingIssues.length} student field layer(s) have invalid bindings (${bindingIssues[0].reason}).`
      );
    }

    if (blockers.length > 0) {
      throw new AppError(422, blockers[0], 'PUBLISH_BLOCKED', { blockers });
    }

    // Snapshot for safe rollback if any write fails
    const prevSchoolSnapshot = {
      activeTemplateId: school.activeTemplateId,
      activeTemplateVersion: school.activeTemplateVersion || 1,
      cardRenderVersion: school.cardRenderVersion || 1,
      studentFieldSchema: school.studentFieldSchema,
      studentFieldSchemaVersion: school.studentFieldSchemaVersion || 1,
      studentFieldSchemaPublishedAt: school.studentFieldSchemaPublishedAt,
    };
    const prevActiveDoc = prevSchoolSnapshot.activeTemplateId
      ? await CardTemplate.findById(prevSchoolSnapshot.activeTemplateId).lean()
      : null;

    const now = new Date();
    const nextVersion = (school.activeTemplateVersion || 0) + 1;

    try {
      if (nextSchemaToPersist) {
        school.studentFieldSchema = nextSchemaToPersist;
        school.studentFieldSchemaVersion = (school.studentFieldSchemaVersion || 1) + 1;
        school.studentFieldSchemaPublishedAt = now;
      }

      template.status = 'ACTIVE';
      template.isArchived = false;
      template.archivedAt = null;
      template.version = nextVersion;
      template.publishedAt = now;
      template.parentTemplateId = null;
      template.draftFieldSchema = null;
      template.hasUnresolvedCleanRegions = false;
      await template.save();

      await CardTemplate.updateMany(
        { schoolId, _id: { $ne: template._id } },
        { $set: { status: 'ARCHIVED', isArchived: true, archivedAt: now } }
      );

      school.activeTemplateId = template._id;
      school.activeTemplateVersion = nextVersion;
      school.cardRenderVersion = (school.cardRenderVersion || 1) + 1;
      await school.save();
    } catch (err) {
      // Roll back school + previous active template cleanly
      await School.updateOne({ _id: schoolId }, { $set: prevSchoolSnapshot }).catch(() => {});
      if (prevActiveDoc) {
        await CardTemplate.updateOne(
          { _id: prevActiveDoc._id },
          {
            $set: {
              status: 'ACTIVE',
              isArchived: false,
              archivedAt: null,
            },
          }
        ).catch(() => {});
      }
      throw err;
    }

    // Recalculate student cardStatus against newly published field schema (preserving all values!)
    const students = await Student.find({ schoolId }).select(
      'fullName admissionNumber className division rollNumber dateOfBirth bloodGroup mobileNumber address academicYear customFields originalPhotoRef processedPhotoRef cardStatus isArchived'
    );
    const bulkOps = [];
    let incompleteCount = 0;
    for (const s of students) {
      const nextStatus =
        getMissingRequirementsForSchema(s, effectiveSchema).length === 0 ? 'READY' : 'INCOMPLETE';
      if (nextStatus === 'INCOMPLETE' && !s.isArchived) incompleteCount += 1;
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
      action: 'TEMPLATE_PUBLISH',
      entityType: 'CardTemplate',
      entityId: template._id,
      summary: `Published template "${template.name}" v${nextVersion}${
        nextSchemaToPersist ? ` + field schema v${school.studentFieldSchemaVersion}` : ''
      }; previous templates archived`,
      metadata: { version: nextVersion, recalculatedStudents: bulkOps.length, incompleteCount },
    });

    res.json({
      activeTemplateId: String(template._id),
      version: nextVersion,
      fieldSchemaVersion: school.studentFieldSchemaVersion,
      incompleteStudentCount: incompleteCount,
      template: await serializeTemplate(template, template._id, validFieldKeys),
      warnings: hasUsableBackSide(template)
        ? []
        : ['No back-side design configured — front-only PDF exports are enabled; add a back side to enable combined front/back printing.'],
    });
  })
);

const repairHandler = asyncHandler(async (req, res) => {
  assertValidObjectId(req.params.id, 'template id');
  const schoolId = resolveSchoolId(req);
  const school = await School.findById(schoolId).select('activeTemplateId studentFieldSchema').lean();
  const template = await CardTemplate.findOne({ _id: req.params.id, schoolId });
  if (!template) throw new AppError(404, 'Template not found', 'TEMPLATE_NOT_FOUND');

  const stats = repairTemplateInPlace(template);
  await template.save();

  await recordAudit({
    schoolId,
    actor: req.user,
    action: 'TEMPLATE_REPAIR',
    entityType: 'CardTemplate',
    entityId: template._id,
    summary: `Repaired "${template.name}" (${stats.fixedCount} bound, ${stats.removedCount} removed, ${stats.guideHiddenCount} guides hidden, ${stats.linesSlimmedCount} lines fixed)`,
  });

  const validKeys = new Set(resolveSchoolFieldSchema(school).map((f) => f.key));
  res.json({
    ...stats,
    template: await serializeTemplate(template, school?.activeTemplateId, validKeys),
  });
});

router.post('/:id/repair', requireRoles('PRINCIPAL'), repairHandler);
router.post('/:id/fix-placeholders', requireRoles('PRINCIPAL'), repairHandler);

router.post(
  '/:id/assets',
  requireRoles('PRINCIPAL'),
  uploadRateLimiter,
  upload.single('image'),
  asyncHandler(async (req, res) => {
    assertValidObjectId(req.params.id, 'template id');
    const schoolId = resolveSchoolId(req);
    const side = req.body?.side === 'back' ? 'back' : 'front';
    const replaceElementId =
      typeof req.body?.replaceElementId === 'string' ? req.body.replaceElementId.trim() : '';

    if (!req.file) {
      throw new AppError(400, 'Please select a PNG, JPG, or WebP image file.', 'FILE_REQUIRED');
    }

    const template = await CardTemplate.findOne({ _id: req.params.id, schoolId });
    if (!template) throw new AppError(404, 'Template not found', 'TEMPLATE_NOT_FOUND');

    const normalized = await validateAndNormalizeImage(req.file.buffer, {
      claimedMimeType: req.file.mimetype,
      width: 1400,
      height: 1400,
      fit: 'inside',
      withoutEnlargement: true,
      outputFormat: 'png',
    });

    const storage = getStorageProvider();
    const key = generateSafeStorageKey(`schools/${schoolId}/templates/${template._id}/layers`, 'png');
    const newRef = await storage.putObject({
      key,
      buffer: normalized.buffer,
      contentType: 'image/png',
      metadata: { schoolId: String(schoolId), templateId: String(template._id), assetType: 'TEMPLATE_IMAGE_LAYER' },
    });

    const listKey = side === 'back' ? 'backElements' : 'frontElements';
    let oldRef = null;
    let layerId = '';

    if (replaceElementId) {
      const target = template[listKey].find((el) => el.id === replaceElementId && el.type === 'IMAGE');
      if (!target) {
        await storage.deleteObject(newRef);
        throw new AppError(404, 'IMAGE layer not found on specified side.', 'LAYER_NOT_FOUND');
      }
      oldRef = target.assetRef || null;
      target.assetRef = newRef;
      target.crop = { x: 0, y: 0, width: 1, height: 1 };
      layerId = target.id;
    } else {
      const aspect = (normalized.width || 1) / (normalized.height || 1);
      const maxW = Math.min(template.cardSize.widthMm * 0.5, 30);
      const wMm = Math.max(8, Math.round(maxW * 10) / 10);
      const hMm = Math.max(6, Math.min(template.cardSize.heightMm * 0.8, Math.round((wMm / aspect) * 10) / 10));
      layerId = `img-${crypto.randomUUID().slice(0, 8)}`;
      template[listKey].push({
        id: layerId,
        type: 'IMAGE',
        label: String(req.body?.label || 'Image Layer').trim().slice(0, 60) || 'Image Layer',
        showLabel: false,
        text: '',
        assetRef: newRef,
        visible: true,
        locked: false,
        isGuide: false,
        role: 'asset',
        crop: { x: 0, y: 0, width: 1, height: 1 },
        opacity: 1,
        xMm: 4,
        yMm: 4,
        widthMm: wMm,
        heightMm: hMm,
        borderRadiusMm: 0,
        zIndex: 5,
      });
    }

    await template.save();
    if (oldRef) await deleteUnusedAssetRef(schoolId, oldRef);

    const school = await School.findById(schoolId).select('activeTemplateId').lean();
    res.status(replaceElementId ? 200 : 201).json({
      layerId,
      template: await serializeTemplate(template, school?.activeTemplateId),
    });
  })
);

router.post(
  '/:id/duplicate',
  requireRoles('PRINCIPAL'),
  asyncHandler(async (req, res) => {
    assertValidObjectId(req.params.id, 'template id');
    const schoolId = resolveSchoolId(req);
    const school = await School.findById(schoolId);
    const source = await CardTemplate.findOne({ _id: req.params.id, schoolId }).lean();
    if (!source) throw new AppError(404, 'Template not found', 'TEMPLATE_NOT_FOUND');

    const copy = await CardTemplate.create({
      schoolId,
      name: `${source.name} (Copy)`,
      description: source.description,
      isBuiltIn: false,
      presetKey: 'custom',
      status: 'DRAFT',
      isArchived: false,
      archivedAt: null,
      cardSize: source.cardSize,
      frontBackgroundRef: source.frontBackgroundRef,
      backBackgroundRef: source.backBackgroundRef,
      referenceGuideRefs: source.referenceGuideRefs || { front: null, back: null },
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
    if (!template) throw new AppError(404, 'Template not found', 'TEMPLATE_NOT_FOUND');

    const now = new Date();
    template.status = 'ACTIVE';
    template.isArchived = false;
    template.archivedAt = null;
    template.publishedAt = now;
    await template.save();

    await CardTemplate.updateMany(
      { schoolId, _id: { $ne: template._id } },
      { $set: { status: 'ARCHIVED', isArchived: true, archivedAt: now } }
    );

    await School.findByIdAndUpdate(schoolId, {
      activeTemplateId: template._id,
      $inc: { cardRenderVersion: 1 },
    });

    await recordAudit({
      schoolId,
      actor: req.user,
      action: 'TEMPLATE_ACTIVATE',
      entityType: 'CardTemplate',
      entityId: template._id,
      summary: `Activated ID card template "${template.name}" and archived all other templates`,
    });

    res.json({
      activeTemplateId: String(template._id),
      template: await serializeTemplate(template, template._id),
    });
  })
);

router.post(
  '/:id/restore',
  requireRoles('PRINCIPAL'),
  asyncHandler(async (req, res) => {
    assertValidObjectId(req.params.id, 'template id');
    const schoolId = resolveSchoolId(req);
    const template = await CardTemplate.findOne({ _id: req.params.id, schoolId });
    if (!template) throw new AppError(404, 'Archived template not found', 'TEMPLATE_NOT_FOUND');

    const now = new Date();
    template.status = 'ACTIVE';
    template.isArchived = false;
    template.archivedAt = null;
    await template.save();

    await CardTemplate.updateMany(
      { schoolId, _id: { $ne: template._id } },
      { $set: { status: 'ARCHIVED', isArchived: true, archivedAt: now } }
    );

    await School.findByIdAndUpdate(schoolId, {
      activeTemplateId: template._id,
      $inc: { cardRenderVersion: 1 },
    });

    await recordAudit({
      schoolId,
      actor: req.user,
      action: 'TEMPLATE_RESTORE_ACTIVATE',
      entityType: 'CardTemplate',
      entityId: template._id,
      summary: `Restored archived template "${template.name}" as active`,
    });

    res.json({
      activeTemplateId: String(template._id),
      template: await serializeTemplate(template, template._id),
    });
  })
);

router.post(
  '/:id/background/:side',
  requireRoles('PRINCIPAL'),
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
    if (!template) throw new AppError(404, 'Template not found', 'TEMPLATE_NOT_FOUND');

    const { buffer: optimized } = await validateAndNormalizeImage(req.file.buffer, {
      claimedMimeType: req.file.mimetype,
      width: 1400,
      height: 1400,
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
    const oldRef = template[field];
    template[field] = newRef;
    await template.save();
    if (oldRef) await deleteUnusedAssetRef(schoolId, oldRef);

    const school = await School.findById(schoolId).select('activeTemplateId').lean();
    res.json({ template: await serializeTemplate(template, school?.activeTemplateId) });
  })
);

router.delete(
  '/:id/background/:side',
  requireRoles('PRINCIPAL'),
  asyncHandler(async (req, res) => {
    assertValidObjectId(req.params.id, 'template id');
    const schoolId = resolveSchoolId(req);
    const side = req.params.side;
    if (!['front', 'back'].includes(side)) {
      throw new AppError(400, 'Side must be front or back', 'INVALID_SIDE');
    }
    const template = await CardTemplate.findOne({ _id: req.params.id, schoolId });
    if (!template) throw new AppError(404, 'Template not found', 'TEMPLATE_NOT_FOUND');

    const field = side === 'front' ? 'frontBackgroundRef' : 'backBackgroundRef';
    if (template[field]) {
      const oldRef = template[field];
      template[field] = null;
      await template.save();
      await deleteUnusedAssetRef(schoolId, oldRef);
    }

    const school = await School.findById(schoolId).select('activeTemplateId').lean();
    res.json({ template: await serializeTemplate(template, school?.activeTemplateId) });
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
    if (!template) throw new AppError(404, 'Template not found', 'TEMPLATE_NOT_FOUND');
    if (template.isBuiltIn) {
      throw new AppError(400, 'Built-in templates cannot be deleted', 'BUILTIN_PROTECTED');
    }
    if (String(school.activeTemplateId) === String(template._id)) {
      throw new AppError(400, 'Publish another template before deleting the active template.', 'ACTIVE_TEMPLATE_PROTECTED');
    }

    const refs = collectAssetRefs(template);
    await template.deleteOne();
    for (const ref of refs) {
      await deleteUnusedAssetRef(schoolId, ref);
    }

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
