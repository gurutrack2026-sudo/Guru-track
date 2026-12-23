import mongoose from 'mongoose';

const invitationSchema = new mongoose.Schema(
  {
    schoolId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'School',
      required: true,
      index: true,
    },
    email: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
      index: true,
    },
    fullName: {
      type: String,
      required: true,
      trim: true,
      maxlength: 120,
    },
    role: {
      type: String,
      enum: ['PRINCIPAL', 'CLERK', 'TEACHER'],
      required: true,
    },
    assignedClasses: {
      type: [
        {
          classId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'ClassRoom',
            required: true,
          },
          className: { type: String, required: true, trim: true },
          division: { type: String, trim: true, uppercase: true, default: '' },
        },
      ],
      default: [],
    },
    tokenHash: {
      type: String,
      required: true,
      unique: true,
      select: false,
    },
    status: {
      type: String,
      enum: ['PENDING', 'ACCEPTED', 'REVOKED'],
      default: 'PENDING',
      index: true,
    },
    expiresAt: {
      type: Date,
      required: true,
    },
    invitedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    acceptedAt: {
      type: Date,
      default: null,
    },
  },
  { timestamps: true }
);

invitationSchema.index({ schoolId: 1, email: 1, status: 1 });

export const Invitation = mongoose.model('Invitation', invitationSchema);
