import mongoose from 'mongoose';

const classRoomSchema = new mongoose.Schema(
  {
    schoolId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'School',
      required: true,
      index: true,
    },
    name: {
      type: String,
      required: [true, 'Class name is required'],
      trim: true,
      maxlength: 60,
    },
    numericOrder: {
      type: Number,
      default: 99,
    },
    divisions: {
      type: [
        {
          type: String,
          trim: true,
          uppercase: true,
        },
      ],
      validate: {
        validator: (arr) => Array.isArray(arr) && arr.length > 0,
        message: 'At least one division is required',
      },
      default: ['A'],
    },
    academicYear: {
      type: String,
      required: true,
      trim: true,
      default: '2026-27',
    },
    isActive: {
      type: Boolean,
      default: true,
    },
  },
  { timestamps: true }
);

classRoomSchema.index({ schoolId: 1, name: 1, academicYear: 1 }, { unique: true });

export const ClassRoom = mongoose.model('ClassRoom', classRoomSchema, 'classes');
