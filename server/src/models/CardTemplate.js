import mongoose from 'mongoose';

const templateElementSchema = new mongoose.Schema(
  {
    id: { type: String, required: true },
    type: {
      type: String,
      enum: [
        'SCHOOL_LOGO',
        'SCHOOL_NAME',
        'HEADER_TEXT',
        'FOOTER_TEXT',
        'STUDENT_PHOTO',
        'FIELD',
        'CUSTOM_TEXT',
        'BADGE',
      ],
      required: true,
    },
    fieldKey: { type: String, default: '' },
    label: { type: String, default: '' },
    showLabel: { type: Boolean, default: true },
    text: { type: String, default: '' },
    visible: { type: Boolean, default: true },
    xMm: { type: Number, required: true },
    yMm: { type: Number, required: true },
    widthMm: { type: Number, required: true },
    heightMm: { type: Number, required: true },
    fontSizePt: { type: Number, default: 8 },
    fontWeight: { type: String, enum: ['normal', 'bold'], default: 'normal' },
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
  },
  { timestamps: true }
);

export const CardTemplate = mongoose.model('CardTemplate', cardTemplateSchema);
