import mongoose from 'mongoose';

const failedItemSchema = new mongoose.Schema(
  {
    studentId: { type: String, required: true },
    admissionNumber: { type: String, default: '' },
    fullName: { type: String, default: '' },
    classDivision: { type: String, default: '' },
    reason: { type: String, default: '' },
    missing: { type: [String], default: [] },
    retryable: { type: Boolean, default: true },
  },
  { _id: false }
);

const exportJobSchema = new mongoose.Schema(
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
    createdByRole: {
      type: String,
      enum: ['PRINCIPAL', 'CLERK', 'TEACHER'],
      required: true,
    },
    format: {
      type: String,
      enum: ['grid_pdf', 'zip_individual_pdfs'],
      required: true,
    },
    includeSide: {
      type: String,
      enum: ['front', 'back', 'both'],
      default: 'both',
    },
    quality: {
      type: String,
      enum: ['vector', 'raster300', 'raster600'],
      default: 'vector',
    },
    scope: {
      allSchool: { type: Boolean, default: false },
      classId: { type: String, default: '' },
      division: { type: String, default: '' },
      academicYear: { type: String, default: '' },
      studentIds: { type: [String], default: [] },
    },
    templateId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'CardTemplate',
      required: true,
    },
    templateVersion: {
      type: Number,
      default: 1,
    },
    templateName: {
      type: String,
      default: '',
    },
    status: {
      type: String,
      enum: ['QUEUED', 'RUNNING', 'COMPLETED', 'COMPLETED_WITH_ERRORS', 'FAILED'],
      default: 'QUEUED',
      index: true,
    },
    total: { type: Number, default: 0 },
    succeeded: { type: Number, default: 0 },
    pending: { type: Number, default: 0 },
    failed: { type: Number, default: 0 },
    missingInfoCount: { type: Number, default: 0 },
    targetStudentIds: { type: [String], default: [] },
    succeededIds: { type: [String], default: [] },
    failedItems: { type: [failedItemSchema], default: [] },
    outputFileRef: { type: String, default: null },
    outputFilename: { type: String, default: '' },
    outputMimeType: { type: String, default: '' },
    outputSizeBytes: { type: Number, default: 0 },
    errorMessage: { type: String, default: '' },
    startedAt: { type: Date, default: null },
    completedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

exportJobSchema.index({ schoolId: 1, createdAt: -1 });

export const ExportJob = mongoose.model('ExportJob', exportJobSchema);
