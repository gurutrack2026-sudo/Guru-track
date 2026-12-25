import { z } from 'zod';

export const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];

export const FIELD_TYPES = ['text', 'multiline', 'number', 'date', 'phone', 'select'];

export const RESERVED_KEYS = new Set([
  '__proto__',
  'constructor',
  'prototype',
  'classId',
  'className',
  'division',
  'schoolId',
  '_id',
  'id',
  'originalPhotoRef',
  'processedPhotoRef',
  'photoStatus',
  'cardStatus',
  'isArchived',
  'customFields',
  'importBatchId',
]);

/**
 * Default school-scoped student field schema.
 * Essential identity keys (fullName, admissionNumber, classDivision, rollNumber)
 * are system-locked as collected & required for valid records.
 * Card placement/visibility is configured independently on each CardTemplate.
 */
export function getDefaultStudentFieldSchema() {
  return [
    {
      key: 'fullName',
      label: 'Full Name',
      helpText: 'Student legal full name as in school register',
      type: 'text',
      options: [],
      collected: true,
      required: true,
      builtIn: true,
      systemLocked: true,
      archived: false,
      order: 1,
    },
    {
      key: 'admissionNumber',
      label: 'Admission Number',
      helpText: 'Unique student admission or GR number',
      type: 'text',
      options: [],
      collected: true,
      required: true,
      builtIn: true,
      systemLocked: true,
      archived: false,
      order: 2,
    },
    {
      key: 'classDivision',
      label: 'Class & Division',
      helpText: 'Assigned school standard/class and division',
      type: 'text',
      options: [],
      collected: true,
      required: true,
      builtIn: true,
      systemLocked: true,
      archived: false,
      order: 3,
    },
    {
      key: 'rollNumber',
      label: 'Roll Number',
      helpText: 'Class roll number',
      type: 'text',
      options: [],
      collected: true,
      required: true,
      builtIn: true,
      systemLocked: true,
      archived: false,
      order: 4,
    },
    {
      key: 'dateOfBirth',
      label: 'Date of Birth',
      helpText: 'Format: YYYY-MM-DD',
      type: 'date',
      options: [],
      collected: true,
      required: true,
      builtIn: true,
      systemLocked: false,
      archived: false,
      order: 5,
    },
    {
      key: 'bloodGroup',
      label: 'Blood Group',
      helpText: 'Select student blood group',
      type: 'select',
      options: [...BLOOD_GROUPS],
      collected: true,
      required: true,
      builtIn: true,
      systemLocked: false,
      archived: false,
      order: 6,
    },
    {
      key: 'mobileNumber',
      label: 'Mobile Number',
      helpText: '10–15 digit parent or emergency contact number',
      type: 'phone',
      options: [],
      collected: true,
      required: true,
      builtIn: true,
      systemLocked: false,
      archived: false,
      order: 7,
    },
    {
      key: 'address',
      label: 'Residential Address',
      helpText: 'Current home address',
      type: 'multiline',
      options: [],
      collected: true,
      required: true,
      builtIn: true,
      systemLocked: false,
      archived: false,
      order: 8,
    },
    {
      key: 'academicYear',
      label: 'Academic Year',
      helpText: 'Defaults to selected class session if left blank',
      type: 'text',
      options: [],
      collected: true,
      required: false,
      builtIn: true,
      systemLocked: false,
      archived: false,
      order: 9,
    },
  ];
}

export const BUILT_IN_FIELD_KEYS = new Set(
  getDefaultStudentFieldSchema().map((f) => f.key)
);

/**
 * Returns the effective normalized student field schema for a School document.
 * Backward-compatible: schools without a persisted schema automatically use defaults.
 */
export function resolveSchoolFieldSchema(school) {
  const defaults = getDefaultStudentFieldSchema();
  const saved = Array.isArray(school?.studentFieldSchema)
    ? school.studentFieldSchema
    : [];
  if (saved.length === 0) {
    return defaults;
  }

  const savedMap = new Map(saved.map((f) => [f.key, typeof f.toObject === 'function' ? f.toObject() : f]));
  const result = [];

  // Always preserve all built-in fields (merging Principal customizations safely)
  for (const def of defaults) {
    const override = savedMap.get(def.key);
    if (!override) {
      result.push({ ...def });
    } else if (def.systemLocked) {
      result.push({
        ...def,
        label: String(override.label || def.label).trim().slice(0, 80) || def.label,
        helpText: String(override.helpText ?? def.helpText).trim().slice(0, 200),
        collected: true,
        required: true,
        archived: false,
        order: Number.isFinite(override.order) ? override.order : def.order,
      });
    } else {
      const collected = override.archived ? false : Boolean(override.collected);
      result.push({
        ...def,
        label: String(override.label || def.label).trim().slice(0, 80) || def.label,
        helpText: String(override.helpText ?? def.helpText).trim().slice(0, 200),
        options:
          def.key === 'bloodGroup'
            ? [...BLOOD_GROUPS]
            : Array.isArray(override.options)
            ? override.options.map((o) => String(o).trim()).filter(Boolean)
            : def.options,
        collected,
        required: collected ? Boolean(override.required) : false,
        archived: Boolean(override.archived),
        order: Number.isFinite(override.order) ? override.order : def.order,
      });
    }
    savedMap.delete(def.key);
  }

  // Append custom fields
  for (const custom of savedMap.values()) {
    if (!custom?.key || RESERVED_KEYS.has(custom.key)) continue;
    const collected = custom.archived ? false : Boolean(custom.collected);
    result.push({
      key: String(custom.key),
      label: String(custom.label || custom.key).trim().slice(0, 80),
      helpText: String(custom.helpText || '').trim().slice(0, 200),
      type: FIELD_TYPES.includes(custom.type) ? custom.type : 'text',
      options: Array.isArray(custom.options)
        ? custom.options.map((o) => String(o).trim()).filter(Boolean)
        : [],
      collected,
      required: collected ? Boolean(custom.required) : false,
      builtIn: false,
      systemLocked: false,
      archived: Boolean(custom.archived),
      order: Number.isFinite(custom.order) ? custom.order : 100,
    });
  }

  result.sort((a, b) => (a.order ?? 99) - (b.order ?? 99));
  return result;
}

export const studentFieldDefinitionSchema = z.object({
  key: z
    .string()
    .trim()
    .regex(/^[a-zA-Z][a-zA-Z0-9_]{1,39}$/, 'Field key must start with a letter and contain only letters, numbers, or underscores (2–40 chars).'),
  label: z.string().trim().min(1, 'Field label is required').max(80),
  helpText: z.string().trim().max(200).optional().default(''),
  type: z.enum(FIELD_TYPES),
  options: z.array(z.string().trim().min(1).max(80)).max(50).optional().default([]),
  collected: z.boolean(),
  required: z.boolean(),
  builtIn: z.boolean().optional().default(false),
  systemLocked: z.boolean().optional().default(false),
  archived: z.boolean().optional().default(false),
  order: z.number().int().min(0).max(999).optional().default(50),
});

export function readStudentCustomFieldsPlain(student) {
  const cf = student?.customFields;
  if (!cf) return {};
  if (cf instanceof Map) {
    return Object.fromEntries(cf.entries());
  }
  if (typeof cf === 'object') {
    return { ...cf };
  }
  return {};
}

export function getStudentFieldValue(student, fieldKey) {
  if (!student || !fieldKey) return '';
  switch (fieldKey) {
    case 'fullName':
      return student.fullName || '';
    case 'admissionNumber':
      return student.admissionNumber || '';
    case 'classDivision':
      return `${student.className || ''}${student.division ? ` - ${student.division}` : ''}`;
    case 'rollNumber':
      return student.rollNumber || '';
    case 'dateOfBirth':
      return student.dateOfBirth || '';
    case 'bloodGroup':
      return student.bloodGroup || '';
    case 'mobileNumber':
      return student.mobileNumber || '';
    case 'address':
      return student.address || '';
    case 'academicYear':
      return student.academicYear || '';
    default: {
      const cf = readStudentCustomFieldsPlain(student);
      const val = cf[fieldKey];
      return val === undefined || val === null ? '' : String(val);
    }
  }
}

export function validateSingleFieldValue(fieldDef, rawValue) {
  const val = rawValue === undefined || rawValue === null ? '' : String(rawValue).trim();

  if (fieldDef.collected && fieldDef.required && !fieldDef.archived && !val) {
    return { error: `${fieldDef.label} is required.` };
  }
  if (!val) {
    return { value: '' };
  }

  switch (fieldDef.type) {
    case 'date': {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(val)) {
        return { error: `${fieldDef.label} must use YYYY-MM-DD format.` };
      }
      const d = new Date(`${val}T00:00:00Z`);
      if (Number.isNaN(d.getTime())) {
        return { error: `${fieldDef.label} is not a valid date.` };
      }
      return { value: val };
    }
    case 'phone': {
      if (!/^[0-9+\-\s()]{7,20}$/.test(val)) {
        return { error: `Enter a valid phone number for ${fieldDef.label}.` };
      }
      return { value: val };
    }
    case 'number': {
      if (!/^-?\d+(\.\d+)?$/.test(val)) {
        return { error: `${fieldDef.label} must be a valid number.` };
      }
      return { value: val };
    }
    case 'select': {
      const allowed = Array.isArray(fieldDef.options) ? fieldDef.options : [];
      if (allowed.length > 0 && !allowed.includes(val)) {
        return {
          error: `${fieldDef.label} must be one of: ${allowed.join(', ')}.`,
        };
      }
      return { value: val };
    }
    case 'multiline':
      if (val.length > 500) {
        return { error: `${fieldDef.label} must be 500 characters or fewer.` };
      }
      return { value: val };
    default:
      if (val.length > 200) {
        return { error: `${fieldDef.label} must be 200 characters or fewer.` };
      }
      return { value: val };
  }
}

/**
 * Computes missing card-readiness requirements against the school's active field schema.
 * Essential identity fields & student photo are always required for a print-ready card.
 * Card template element visibility does NOT erase or override required form collection.
 */
export function getMissingRequirementsForSchema(student, fieldSchema) {
  const schema = Array.isArray(fieldSchema) && fieldSchema.length > 0
    ? fieldSchema
    : getDefaultStudentFieldSchema();

  const missing = [];

  if (!student.fullName?.trim()) missing.push('Full Name');
  if (!student.admissionNumber?.trim()) missing.push('Admission Number');
  if (!student.className?.trim()) missing.push('Class');
  if (!student.division?.trim()) missing.push('Division');
  if (!student.rollNumber?.trim()) missing.push('Roll Number');

  const cf = readStudentCustomFieldsPlain(student);
  for (const field of schema) {
    if (field.systemLocked || field.archived || !field.collected || !field.required) {
      continue;
    }
    if (field.key === 'academicYear') {
      if (!student.academicYear?.trim()) missing.push(field.label);
      continue;
    }
    if (BUILT_IN_FIELD_KEYS.has(field.key)) {
      const val = getStudentFieldValue(student, field.key);
      if (!String(val || '').trim()) {
        missing.push(field.label);
      } else if (field.key === 'bloodGroup' && !BLOOD_GROUPS.includes(String(val))) {
        missing.push(field.label);
      }
    } else {
      const val = cf[field.key];
      if (val === undefined || val === null || !String(val).trim()) {
        missing.push(field.label);
      }
    }
  }

  if (!student.processedPhotoRef && !student.originalPhotoRef) {
    missing.push('Student photo');
  }

  return [...new Set(missing)];
}
