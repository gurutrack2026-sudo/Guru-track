import mongoose from 'mongoose';

const detectionSchema = new mongoose.Schema(
  {
    id: { type: String, required: true },
    side: { type: String, enum: ['front', 'back'], required: true },
    kind: {
      type: String,
      enum: [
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
      ],
      default: 'text',
    },
    category: {
      type: String,
      enum: ['static', 'student_field', 'school_info', 'asset', 'uncertain'],
      default: 'uncertain',
    },
    rawText: { type: String, default: '' },
    color: { type: String, default: '#091315' },
    backgroundColor: { type: String, default: '' },
    align: { type: String, enum: ['left', 'center', 'right'], default: 'left' },
    fontSizePt: { type: Number, default: 8 },
    fontWeight: { type: String, enum: ['normal', 'bold'], default: 'normal' },
    confidence: { type: Number, default: 0, min: 0, max: 1 },
    bboxMm: {
      xMm: { type: Number, default: 0 },
      yMm: { type: Number, default: 0 },
      widthMm: { type: Number, default: 10 },
      heightMm: { type: Number, default: 5 },
    },
    proposedAction: {
      type: String,
      enum: [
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
      ],
      default: 'static_text',
    },
    proposedFieldKey: { type: String, default: '' },
    label: { type: String, default: '' },
    name: { type: String, default: '' },
    pathData: { type: String, default: '' },
    pathViewBox: { type: String, default: '' },
    strokeColor: { type: String, default: '' },
    strokeWidthMm: { type: Number, default: 0 },
    borderRadiusMm: { type: Number, default: 0 },
    rotation: { type: Number, default: 0 },
    opacity: { type: Number, default: 1 },
    iconName: { type: String, default: '' },
    linkedColorGroup: { type: String, default: '' },
    controlPoints: {
      type: [{ xMm: Number, yMm: Number }],
      default: undefined,
    },
    zIndex: { type: Number, default: 1 },
    isPlaceholder: { type: Boolean, default: false },
    needsReview: { type: Boolean, default: true },
    needsManualClean: { type: Boolean, default: false },
    isUnresolved: { type: Boolean, default: false },
    extractedAssetRef: { type: String, default: '' },
  },
  { _id: false }
);

const sourceFileSchema = new mongoose.Schema(
  {
    assetRef: { type: String, required: true },
    originalFilename: { type: String, default: '' },
    mimeType: { type: String, default: '' },
    side: { type: String, enum: ['front', 'back', 'pdf_both'], required: true },
  },
  { _id: false }
);

const designAnalysisDraftSchema = new mongoose.Schema(
  {
    schoolId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'School',
      required: true,
      index: true,
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    name: { type: String, required: true, trim: true, maxlength: 100 },
    sourceKind: {
      type: String,
      enum: ['pdf', 'images', 'svg', 'json'],
      required: true,
    },
    cardSize: {
      preset: {
        type: String,
        enum: ['CR80_LANDSCAPE', 'CR80_PORTRAIT', 'BADGE_90X60', 'CUSTOM'],
        default: 'CR80_LANDSCAPE',
      },
      widthMm: { type: Number, default: 85.6 },
      heightMm: { type: Number, default: 54.0 },
      safeMarginMm: { type: Number, default: 3.0 },
    },
    pageSideMap: {
      page0: { type: String, enum: ['front', 'back'], default: 'front' },
      page1: { type: String, enum: ['front', 'back'], default: 'back' },
    },
    sourceFiles: { type: [sourceFileSchema], default: [] },
    previewRefs: {
      front: { type: String, default: '' },
      back: { type: String, default: '' },
    },
    cleanBackgroundRefs: {
      front: { type: String, default: '' },
      back: { type: String, default: '' },
    },
    detectedOrientation: {
      type: String,
      enum: ['landscape', 'portrait', 'unknown'],
      default: 'unknown',
    },
    originalDimensions: {
      front: {
        width: { type: Number, default: 0 },
        height: { type: Number, default: 0 },
      },
      back: {
        width: { type: Number, default: 0 },
        height: { type: Number, default: 0 },
      },
    },
    needsManualCleanSides: {
      front: { type: Boolean, default: false },
      back: { type: Boolean, default: false },
    },
    backgroundMode: {
      front: { type: String, enum: ['clean', 'guide', 'hide'], default: 'hide' },
      back: { type: String, enum: ['clean', 'guide', 'hide'], default: 'hide' },
    },
    status: {
      type: String,
      enum: ['QUEUED', 'UPLOADING', 'ANALYZING', 'NEEDS_REVIEW', 'READY', 'FAILED', 'CANCELLED', 'DISCARDED', 'CONVERTED'],
      default: 'UPLOADING',
      index: true,
    },
    analyzerMode: {
      type: String,
      enum: [
        'gemini-vector',
        'gemini-clean-bg',
        'python-smart-engine',
        'local-worker',
        'pdf-text-extractor',
        'pdf-vector-extractor',
        'svg-parser',
        'json-import',
        'unavailable',
        'pending',
      ],
      default: 'pending',
    },
    importMode: {
      type: String,
      enum: ['vector', 'clean_bg'],
      default: 'vector',
    },
    analyzerMessage: { type: String, default: '' },
    progressPct: { type: Number, default: 0, min: 0, max: 100 },
    progressStage: { type: String, default: '' },
    cardBoundaries: {
      front: { type: mongoose.Schema.Types.Mixed, default: null },
      back: { type: mongoose.Schema.Types.Mixed, default: null },
    },
    lanyardHoleDetected: {
      front: { type: Boolean, default: false },
      back: { type: Boolean, default: false },
    },
    excludeLanyardHole: { type: Boolean, default: true },
    detectedPalette: { type: mongoose.Schema.Types.Mixed, default: null },
    stats: { type: mongoose.Schema.Types.Mixed, default: null },
    runtimeMetrics: { type: mongoose.Schema.Types.Mixed, default: null },
    detections: { type: [detectionSchema], default: [] },
    warnings: { type: [String], default: [] },
    errorMessage: { type: String, default: '' },
    convertedTemplateId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'CardTemplate',
      default: null,
    },
  },
  { timestamps: true }
);

export const DesignAnalysisDraft = mongoose.model(
  'DesignAnalysisDraft',
  designAnalysisDraftSchema
);
