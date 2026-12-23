import mongoose from 'mongoose';

const exportMetadataSchema = new mongoose.Schema(
  {
    schoolId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'School',
      required: true,
      index: true,
    },
    exportedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    academicYear: { type: String, default: '' },
    filename: { type: String, required: true },
    storageProvider: { type: String, default: 'gridfs' },
    recordCounts: {
      classes: { type: Number, default: 0 },
      students: { type: Number, default: 0 },
      archivedStudents: { type: Number, default: 0 },
      templates: { type: Number, default: 0 },
      photosIncluded: { type: Number, default: 0 },
    },
    fileSizeBytes: { type: Number, default: 0 },
  },
  { timestamps: true }
);

export const ExportMetadata = mongoose.model('ExportMetadata', exportMetadataSchema);
