import mongoose from 'mongoose';

export const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];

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
    dateOfBirth: {
      type: String,
      required: [true, 'Date of birth is required'],
      trim: true,
    },
    bloodGroup: {
      type: String,
      required: [true, 'Blood group is required'],
      enum: BLOOD_GROUPS,
    },
    address: {
      type: String,
      required: [true, 'Address is required'],
      trim: true,
      maxlength: 300,
    },
    mobileNumber: {
      type: String,
      required: [true, 'Mobile number is required'],
      trim: true,
      maxlength: 20,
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

export function getStudentMissingRequirements(student) {
  const missing = [];
  if (!student.fullName?.trim()) missing.push('Full name');
  if (!student.admissionNumber?.trim()) missing.push('Admission number');
  if (!student.dateOfBirth?.trim()) missing.push('Date of birth');
  if (!student.bloodGroup || !BLOOD_GROUPS.includes(student.bloodGroup)) {
    missing.push('Blood group');
  }
  if (!student.address?.trim()) missing.push('Address');
  if (!student.mobileNumber?.trim()) missing.push('Mobile number');
  if (!student.className?.trim()) missing.push('Class');
  if (!student.division?.trim()) missing.push('Division');
  if (!student.rollNumber?.trim()) missing.push('Roll number');
  if (!student.processedPhotoRef && !student.originalPhotoRef) {
    missing.push('Student photo');
  }
  return missing;
}

studentSchema.pre('validate', function updateCardStatus(next) {
  const missing = getStudentMissingRequirements(this);
  this.cardStatus = missing.length === 0 ? 'READY' : 'INCOMPLETE';
  next();
});

export const Student = mongoose.model('Student', studentSchema);
