import mongoose from 'mongoose';
import {
  BLOOD_GROUPS,
  getMissingRequirementsForSchema,
} from '../utils/studentFields.js';

export { BLOOD_GROUPS };

const studentSchema = new mongoose.Schema(
  {
    schoolId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'School',
      required: true,
      index: true,
    },
    fullName: {
      type: String,
      required: [true, 'Full name is required'],
      trim: true,
      maxlength: 140,
    },
    admissionNumber: {
      type: String,
      required: [true, 'Admission number is required'],
      trim: true,
      uppercase: true,
      maxlength: 40,
    },
    // Built-in configurable fields allow blank values when the Principal makes them optional
    // or stops collecting them; active school field schema enforces required/type rules on write.
    dateOfBirth: {
      type: String,
      trim: true,
      default: '',
    },
    bloodGroup: {
      type: String,
      trim: true,
      default: '',
      validate: {
        validator: (v) => !v || BLOOD_GROUPS.includes(v),
        message: 'Invalid blood group',
      },
    },
    address: {
      type: String,
      trim: true,
      maxlength: 500,
      default: '',
    },
    mobileNumber: {
      type: String,
      trim: true,
      maxlength: 20,
      default: '',
    },
    classId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'ClassRoom',
      required: true,
      index: true,
    },
    className: {
      type: String,
      required: true,
      trim: true,
    },
    division: {
      type: String,
      required: [true, 'Division is required'],
      trim: true,
      uppercase: true,
      maxlength: 10,
    },
    rollNumber: {
      type: String,
      required: [true, 'Roll number is required'],
      trim: true,
      maxlength: 20,
    },
    academicYear: {
      type: String,
      required: true,
      trim: true,
      default: '2026-27',
    },
    customFields: {
      type: Map,
      of: String,
      default: {},
    },
    originalPhotoRef: { type: String, default: null },
    processedPhotoRef: { type: String, default: null },
    photoStatus: {
      type: String,
      enum: ['MISSING', 'UPLOADED', 'PROCESSED', 'FAILED'],
      default: 'MISSING',
    },
    photoProcessingError: { type: String, default: null },
    photoMeta: {
      mimeType: { type: String, default: null },
      width: { type: Number, default: null },
      height: { type: Number, default: null },
      updatedAt: { type: Date, default: null },
    },
    cardStatus: {
      type: String,
      enum: ['READY', 'INCOMPLETE'],
      default: 'INCOMPLETE',
      index: true,
    },
    isArchived: {
      type: Boolean,
      default: false,
      index: true,
    },
    archivedAt: { type: Date, default: null },
    importBatchId: { type: String, default: null },
  },
  { timestamps: true }
);

studentSchema.index({ schoolId: 1, admissionNumber: 1 }, { unique: true });
studentSchema.index({ schoolId: 1, classId: 1, division: 1, academicYear: 1, isArchived: 1 });
studentSchema.index({ schoolId: 1, fullName: 'text', admissionNumber: 'text' });

export function getStudentMissingRequirements(student, fieldSchema) {
  return getMissingRequirementsForSchema(student, fieldSchema);
}

studentSchema.pre('validate', function updateCardStatus(next) {
  if (!this.$locals?.skipDefaultCardStatus) {
    const missing = getStudentMissingRequirements(this, this.$locals?.fieldSchema);
    this.cardStatus = missing.length === 0 ? 'READY' : 'INCOMPLETE';
  }
  next();
});

export const Student = mongoose.model('Student', studentSchema);
