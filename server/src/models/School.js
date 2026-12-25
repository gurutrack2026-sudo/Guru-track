import mongoose from 'mongoose';
import { FIELD_TYPES } from '../utils/studentFields.js';

const studentFieldSchemaDef = new mongoose.Schema(
  {
    key: { type: String, required: true, trim: true },
    label: { type: String, required: true, trim: true, maxlength: 80 },
    helpText: { type: String, trim: true, default: '', maxlength: 200 },
    type: { type: String, enum: FIELD_TYPES, default: 'text' },
    options: { type: [String], default: [] },
    collected: { type: Boolean, default: true },
    required: { type: Boolean, default: false },
    builtIn: { type: Boolean, default: false },
    systemLocked: { type: Boolean, default: false },
    archived: { type: Boolean, default: false },
    order: { type: Number, default: 50 },
  },
  { _id: false }
);

const schoolSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'School name is required'],
      trim: true,
      maxlength: 160,
    },
    code: {
      type: String,
      required: [true, 'School code is required'],
      trim: true,
      uppercase: true,
      unique: true,
      maxlength: 24,
    },
    address: { type: String, trim: true, default: '' },
    phone: { type: String, trim: true, default: '' },
    email: { type: String, trim: true, lowercase: true, default: '' },
    website: { type: String, trim: true, default: '' },
    principalName: { type: String, trim: true, default: '' },
    currentAcademicYear: {
      type: String,
      trim: true,
      default: '2026-27',
    },
    logoFileRef: { type: String, default: null },
    signatureFileRef: { type: String, default: null },
    stampFileRef: { type: String, default: null },
    status: {
      type: String,
      enum: ['ACTIVE', 'INACTIVE'],
      default: 'ACTIVE',
      index: true,
    },
    activeTemplateId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'CardTemplate',
      default: null,
    },
    activeTemplateVersion: {
      type: Number,
      default: 1,
    },
    cardRenderVersion: {
      type: Number,
      default: 1,
    },
    studentFieldSchema: {
      type: [studentFieldSchemaDef],
      default: [],
    },
    studentFieldSchemaVersion: {
      type: Number,
      default: 1,
    },
    studentFieldSchemaPublishedAt: {
      type: Date,
      default: null,
    },
  },
  { timestamps: true }
);

export const School = mongoose.model('School', schoolSchema);
