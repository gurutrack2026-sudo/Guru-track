import mongoose from 'mongoose';

const cropSchema = new mongoose.Schema(
  {
    x: { type: Number, default: 0, min: 0, max: 0.99 },
    y: { type: Number, default: 0, min: 0, max: 0.99 },
    width: { type: Number, default: 1, min: 0.01, max: 1 },
    height: { type: Number, default: 1, min: 0.01, max: 1 },
  },
  { _id: false }
);

export const ELEMENT_TYPES = [
  'SCHOOL_LOGO',
  'SCHOOL_NAME',
  'SCHOOL_ADDRESS',
  'SCHOOL_CONTACT',
  'SCHOOL_EMAIL',
  'SCHOOL_WEBSITE',
  'ACADEMIC_YEAR',
  'SCHOOL_SIGNATURE',
  'SCHOOL_STAMP',
  'HEADER_TEXT',
  'FOOTER_TEXT',
  'STUDENT_PHOTO',
  'FIELD',
  'CUSTOM_TEXT',
  'BADGE',
  'IMAGE',
  'QR_CODE',
  // Extended Smart Design Engine component types
  'HEADER',
  'FOOTER',
  'TEXT',
  'STATIC_TEXT',
  'STUDENT_FIELD',
  'SCHOOL_FIELD',
  'SIGNATURE',
  'STAMP',
  'RECTANGLE',
  'ROUNDED_RECTANGLE',
  'CIRCLE',
  'ELLIPSE',
  'LINE',
  'POLYGON',
  'SVG_PATH',
  'CURVE',
  'GRADIENT',
  'BORDER',
  'BACKGROUND',
  'BARCODE',
  'ICON',
  'GROUP',
];

const controlPointSchema = new mongoose.Schema(
  {
    xMm: { type: Number, required: true },
    yMm: { type: Number, required: true },
  },
  { _id: false }
);

const fillGradientSchema = new mongoose.Schema(
  {
    angle: { type: Number, default: 180 },
    from: { type: String, default: '#0F2B4E' },
    to: { type: String, default: '#193B5C' },
  },
  { _id: false }
);

const templateElementSchema = new mongoose.Schema(
  {
    id: { type: String, required: true },
    type: {
      type: String,
      enum: ELEMENT_TYPES,
      required: true,
    },
    name: { type: String, default: '' },
    fieldKey: { type: String, default: '' },
    groupId: { type: String, default: '' },
    label: { type: String, default: '' },
    showLabel: { type: Boolean, default: true },
    valueFormat: {
      type: String,
      enum: ['', 'full', 'short_dash', 'numeric_dash', 'short_only', 'numeric_only', 'roman_dash', 'roman_only'],
      default: 'full',
    },
    text: { type: String, default: '' },
    assetRef: { type: String, default: '' },
    visible: { type: Boolean, default: true },
    locked: { type: Boolean, default: false },
    printable: { type: Boolean, default: true },
    isGuide: { type: Boolean, default: false },
    needsManualClean: { type: Boolean, default: false },
    needsReview: { type: Boolean, default: false },
    isUnresolved: { type: Boolean, default: false },
    confidence: { type: Number, min: 0, max: 1, default: undefined },
    role: {
      type: String,
      enum: ['', 'static', 'student_field', 'school_info', 'asset', 'guide', 'uncertain'],
      default: '',
    },
    autoFit: { type: Boolean, default: true },
    allowWrap: { type: Boolean, default: true },
    minFontSizePt: { type: Number, default: 5, min: 3.5, max: 24 },
    crop: { type: cropSchema, default: undefined },
    opacity: { type: Number, default: 1, min: 0, max: 1 },
    rotation: { type: Number, default: 0, min: -360, max: 360 },
    svgShape: { type: String, enum: ['', 'rect', 'circle', 'line'], default: '' },
    pathData: { type: String, default: '', maxlength: 32000 },
    pathViewBox: { type: String, default: '', maxlength: 80 },
    points: { type: String, default: '', maxlength: 4000 },
    controlPoints: { type: [controlPointSchema], default: undefined },
    fillGradient: { type: fillGradientSchema, default: undefined },
    iconName: { type: String, default: '', maxlength: 32 },
    barcodeFormat: { type: String, enum: ['', 'CODE128', 'CODE39'], default: 'CODE128' },
    qrPayloadMode: { type: String, enum: ['', 'admissionNumber', 'verificationUrl'], default: 'admissionNumber' },
    photoShape: { type: String, enum: ['', 'rect', 'rounded', 'circle'], default: '' },
    photoFit: { type: String, enum: ['', 'cover', 'contain'], default: 'cover' },
    photoZoom: { type: Number, min: 1, max: 3, default: 1 },
    photoOffsetX: { type: Number, min: -0.5, max: 0.5, default: 0 },
    photoOffsetY: { type: Number, min: -0.5, max: 0.5, default: 0 },
    linkedColorGroup: { type: String, default: '', maxlength: 40 },
    strokeColor: { type: String, default: '' },
    strokeWidthMm: { type: Number, default: 0, min: 0, max: 10 },
    xMm: { type: Number, required: true },
    yMm: { type: Number, required: true },
    widthMm: { type: Number, required: true },
    heightMm: { type: Number, required: true },
    fontFamily: { type: String, default: '', maxlength: 40 },
    fontSizePt: { type: Number, default: 8 },
    fontWeight: { type: String, enum: ['normal', 'bold'], default: 'normal' },
    fontStyle: { type: String, enum: ['normal', 'italic'], default: 'normal' },
    lineHeight: { type: Number, min: 0.9, max: 2.5, default: 1.22 },
    letterSpacing: { type: Number, min: -2, max: 10, default: 0 },
    color: { type: String, default: '#18181b' },
    backgroundColor: { type: String, default: '' },
    align: { type: String, enum: ['left', 'center', 'right'], default: 'left' },
    borderRadiusMm: { type: Number, default: 0 },
    zIndex: { type: Number, default: 1 },
  },
  { _id: false }
);

const cardTemplateSchema = new mongoose.Schema(
  {
    schoolId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'School',
      required: true,
      index: true,
    },
    name: {
      type: String,
      required: [true, 'Template name is required'],
      trim: true,
      maxlength: 100,
    },
    description: { type: String, trim: true, default: '' },
    isBuiltIn: { type: Boolean, default: false },
    presetKey: { type: String, default: 'custom' },
    cardSize: {
      preset: {
        type: String,
        enum: ['CR80_LANDSCAPE', 'CR80_PORTRAIT', 'BADGE_90X60', 'CUSTOM'],
        default: 'CR80_LANDSCAPE',
      },
      widthMm: { type: Number, default: 85.6, min: 30, max: 210 },
      heightMm: { type: Number, default: 54.0, min: 30, max: 297 },
      safeMarginMm: { type: Number, default: 3.0, min: 1, max: 10 },
    },
    frontBackgroundRef: { type: String, default: null },
    backBackgroundRef: { type: String, default: null },
    referenceGuideRefs: {
      front: { type: String, default: null },
      back: { type: String, default: null },
    },
    theme: {
      primaryColor: { type: String, default: '#059669' },
      accentColor: { type: String, default: '#D97706' },
      backgroundColor: { type: String, default: '#FFFFFF' },
      textColor: { type: String, default: '#18181B' },
      fontFamily: {
        type: String,
        enum: ['Helvetica', 'Times-Roman', 'Courier'],
        default: 'Helvetica',
      },
    },
    frontElements: { type: [templateElementSchema], default: [] },
    backElements: { type: [templateElementSchema], default: [] },
    version: {
      type: Number,
      default: 1,
    },
    publishedAt: {
      type: Date,
      default: null,
    },
    parentTemplateId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'CardTemplate',
      default: null,
    },
    draftFieldSchema: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
    detectedPalette: {
      primary: { type: String, default: '' },
      secondary: { type: String, default: '' },
      accent: { type: String, default: '' },
      headerBg: { type: String, default: '' },
      footerBg: { type: String, default: '' },
      background: { type: String, default: '#FFFFFF' },
      colors: { type: [String], default: [] },
    },
    hasUnresolvedCleanRegions: {
      type: Boolean,
      default: false,
    },
    status: {
      type: String,
      enum: ['DRAFT', 'ACTIVE', 'ARCHIVED'],
      default: 'DRAFT',
      index: true,
    },
    isArchived: {
      type: Boolean,
      default: false,
      index: true,
    },
    archivedAt: {
      type: Date,
      default: null,
    },
  },
  { timestamps: true }
);

export const CardTemplate = mongoose.model('CardTemplate', cardTemplateSchema);
