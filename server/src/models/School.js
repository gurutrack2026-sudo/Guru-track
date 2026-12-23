import mongoose from 'mongoose';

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
  },
  { timestamps: true }
);

export const School = mongoose.model('School', schoolSchema);
