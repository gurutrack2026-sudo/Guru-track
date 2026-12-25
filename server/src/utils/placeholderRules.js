/**
 * Canonical placeholder/helper-text rules and label -> student fieldKey mapping
 * shared across SVG import, local AI/PDF analysis, editor validation, and PDF generation.
 */

/**
 * Value-box placeholder/helper phrases that should be auto-bound during import
 * instead of persisted as static text. Bare field labels (e.g. "Student ID",
 * "Date of Birth", "Blood Group", "Home Address") and colon-terminated labels
 * (e.g. "Student ID:") are intentionally excluded so valid card labels are
 * never stripped from rendered PDFs.
 */
const EXACT_PLACEHOLDER_MAP = new Map([
  ['student full name', 'fullName'],
  ['student name', 'fullName'],
  ['full name here', 'fullName'],
  ['enter student name', 'fullName'],
  ['sample student', 'fullName'],
  ['class / division', 'classDivision'],
  ['class/division', 'classDivision'],
  ['class & division', 'classDivision'],
  ['class - div', 'classDivision'],
  ['std / div', 'classDivision'],
  ['roll number', 'rollNumber'],
  ['roll no here', 'rollNumber'],
  ['dd / mm / yyyy', 'dateOfBirth'],
  ['dd/mm/yyyy', 'dateOfBirth'],
  ['yyyy-mm-dd', 'dateOfBirth'],
  ['student mobile number', 'mobileNumber'],
  ['parent mobile number', 'mobileNumber'],
  ['student address', 'address'],
  ['address line 1', 'address'],
  ['address line 2', '__IGNORE_PLACEHOLDER__'],
  ['address line 3', '__IGNORE_PLACEHOLDER__'],
  ['student address line 2', '__IGNORE_PLACEHOLDER__'],
  ['session year', 'academicYear'],
  ['student photo', '__STUDENT_PHOTO__'],
  ['paste photo here', '__STUDENT_PHOTO__'],
  ['photo here', '__STUDENT_PHOTO__'],
  ['passport photo', '__STUDENT_PHOTO__'],
  ['school logo', '__SCHOOL_LOGO__'],
  ['logo here', '__SCHOOL_LOGO__'],
  ['qr / student id', '__IGNORE_PLACEHOLDER__'],
]);

const LABEL_TO_FIELD_MAP = new Map([
  ['full name', 'fullName'],
  ['fullname', 'fullName'],
  ['name', 'fullName'],
  ['student name', 'fullName'],
  ['class / division', 'classDivision'],
  ['class/division', 'classDivision'],
  ['class & division', 'classDivision'],
  ['class / div', 'classDivision'],
  ['class/div', 'classDivision'],
  ['class / sec', 'classDivision'],
  ['class/sec', 'classDivision'],
  ['class & sec', 'classDivision'],
  ['class - sec', 'classDivision'],
  ['std / div', 'classDivision'],
  ['std/div', 'classDivision'],
  ['std / sec', 'classDivision'],
  ['std', 'className'],
  ['standard', 'className'],
  ['class', 'className'],
  ['div', 'division'],
  ['division', 'division'],
  ['section', 'division'],
  ['sec', 'division'],
  ['roll no.', 'rollNumber'],
  ['roll no', 'rollNumber'],
  ['roll number', 'rollNumber'],
  ['roll', 'rollNumber'],
  ['student id', 'admissionNumber'],
  ['student id no', 'admissionNumber'],
  ['student id no.', 'admissionNumber'],
  ['adm. no', 'admissionNumber'],
  ['adm no', 'admissionNumber'],
  ['adm no.', 'admissionNumber'],
  ['admission no', 'admissionNumber'],
  ['admission number', 'admissionNumber'],
  ['gr no', 'admissionNumber'],
  ['gr no.', 'admissionNumber'],
  ['date of birth', 'dateOfBirth'],
  ['birth date', 'dateOfBirth'],
  ['dob', 'dateOfBirth'],
  ['d.o.b', 'dateOfBirth'],
  ['d.o.b.', 'dateOfBirth'],
  ['blood group', 'bloodGroup'],
  ['blood', 'bloodGroup'],
  ['blood grp', 'bloodGroup'],
  ['mobile number', 'mobileNumber'],
  ['mobile no', 'mobileNumber'],
  ['mobile no.', 'mobileNumber'],
  ['mobile', 'mobileNumber'],
  ['phone', 'mobileNumber'],
  ['phone no', 'mobileNumber'],
  ['phone no.', 'mobileNumber'],
  ['phone number', 'mobileNumber'],
  ['emergency tel', 'mobileNumber'],
  ['emergency tel.', 'mobileNumber'],
  ['tel', 'mobileNumber'],
  ['tel.', 'mobileNumber'],
  ['parent mobile', 'mobileNumber'],
  ['contact', 'mobileNumber'],
  ['contact no', 'mobileNumber'],
  ['address', 'address'],
  ['residential address', 'address'],
  ['home address', 'address'],
  ['academic year', 'academicYear'],
  ['session', 'academicYear'],
  // Extended suggested custom fields
  ["father's name", 'fatherName'],
  ['fathers name', 'fatherName'],
  ['father name', 'fatherName'],
  ['father', 'fatherName'],
  ["mother's name", 'motherName'],
  ['mother name', 'motherName'],
  ['mothers name', 'motherName'],
  ['guardian name', 'guardianName'],
  ['guardian', 'guardianName'],
  ['emergency contact', 'emergencyContact'],
  ['emergency no', 'emergencyContact'],
  ['emergency mobile', 'emergencyContact'],
  ['bus route', 'busRoute'],
  ['route no', 'busRoute'],
  ['transport route', 'busRoute'],
  ['transport number', 'transportNumber'],
  ['house', 'house'],
  ['school house', 'house'],
  ['department', 'department'],
  ['course', 'course'],
  ['semester', 'semester'],
  ['prn', 'prn'],
  ['hostel number', 'hostelNumber'],
  ['hostel no', 'hostelNumber'],
  ['valid until', 'validUntil'],
  ['valid up to', 'validUntil'],
  ['valid upto', 'validUntil'],
  ['expiry date', 'validUntil'],
  ['validity date', 'validUntil'],
  ['date of issue', 'dateOfIssue'],
  ['issue date', 'dateOfIssue'],
  ['aadhaar no', 'aadhaarNumber'],
  ['aadhaar no.', 'aadhaarNumber'],
  ['aadhaar number', 'aadhaarNumber'],
  ['aadhar no', 'aadhaarNumber'],
  ['aadhar number', 'aadhaarNumber'],
  ['aadhaar', 'aadhaarNumber'],
]);

export const SUGGESTED_CUSTOM_FIELDS = [
  { key: 'fatherName', label: "Father's Name", type: 'text' },
  { key: 'motherName', label: "Mother's Name", type: 'text' },
  { key: 'guardianName', label: 'Guardian Name', type: 'text' },
  { key: 'emergencyContact', label: 'Emergency Contact', type: 'phone' },
  { key: 'busRoute', label: 'Bus Route', type: 'text' },
  { key: 'transportNumber', label: 'Transport Number', type: 'text' },
  { key: 'house', label: 'House', type: 'text' },
  { key: 'department', label: 'Department', type: 'text' },
  { key: 'course', label: 'Course', type: 'text' },
  { key: 'semester', label: 'Semester', type: 'text' },
  { key: 'prn', label: 'PRN', type: 'text' },
  { key: 'hostelNumber', label: 'Hostel Number', type: 'text' },
  { key: 'validUntil', label: 'Valid Until', type: 'date' },
  { key: 'dateOfIssue', label: 'Date of Issue', type: 'date' },
];

function normalizeText(raw) {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/[:*]+$/g, '')
    .trim();
}

export function isAllCapsLabelHeading(raw) {
  const s = String(raw || '').trim();
  if (!s) return false;
  const letters = s.replace(/[^a-zA-Z]/g, '');
  if (letters.length < 2) return false;
  return letters === letters.toUpperCase();
}

/**
 * Returns the bound student fieldKey (or special marker '__STUDENT_PHOTO__' /
 * '__SCHOOL_LOGO__' / '__IGNORE_PLACEHOLDER__') if text is a known sample/helper placeholder.
 * Distinguishes uppercase static labels (e.g. "FULL NAME") from mixed-case value placeholders
 * (e.g. "Student full name"), except explicit photo/logo/date format placeholders.
 */
export function matchPlaceholderBinding(raw) {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return null;
  const norm = normalizeText(trimmed);

  // Always catch explicit photo / logo / date-format / address-line-2 placeholders regardless of case
  if (
    [
      'student photo',
      'paste photo here',
      'photo here',
      'passport photo',
      'school logo',
      'logo here',
      'dd / mm / yyyy',
      'dd/mm/yyyy',
      'yyyy-mm-dd',
      'address line 2',
      'address line 3',
      'student address line 2',
      'qr / student id',
    ].includes(norm)
  ) {
    return EXACT_PLACEHOLDER_MAP.get(norm) || '__IGNORE_PLACEHOLDER__';
  }

  // Colon-terminated strings (e.g. "Student ID:", "Date of Birth:", "Blood Group:")
  // are genuine form/card labels, never removable sample value placeholders.
  if (/:$/.test(trimmed)) {
    return null;
  }

  // Uppercase headings like "FULL NAME", "BLOOD GROUP", "ROLL NO." are genuine static labels
  if (isAllCapsLabelHeading(trimmed)) {
    return null;
  }

  // Mixed-case or lowercase strings matching placeholder phrases -> bind to field
  if (EXACT_PLACEHOLDER_MAP.has(norm)) {
    return EXACT_PLACEHOLDER_MAP.get(norm);
  }

  // Bracketed placeholder like "[Student Name]" or "<Admission No>"
  if (/^\[.+\]$/.test(trimmed) || /^<.+>$/.test(trimmed)) {
    const inner = normalizeText(trimmed.slice(1, -1));
    if (LABEL_TO_FIELD_MAP.has(inner)) return LABEL_TO_FIELD_MAP.get(inner);
    if (EXACT_PLACEHOLDER_MAP.has(inner)) return EXACT_PLACEHOLDER_MAP.get(inner);
    return '__IGNORE_PLACEHOLDER__';
  }

  return null;
}

export function isPlaceholderHelperText(raw) {
  return Boolean(matchPlaceholderBinding(raw));
}

export function mapLabelToFieldKey(raw) {
  const norm = normalizeText(raw);
  if (LABEL_TO_FIELD_MAP.has(norm)) {
    return LABEL_TO_FIELD_MAP.get(norm);
  }
  return '';
}

export function isSchoolNameText(raw) {
  const norm = normalizeText(raw);
  return (
    norm.includes('international school') ||
    norm.includes('primary school') ||
    norm.includes('pri sch') ||
    norm.includes('high school') ||
    norm.includes('public school') ||
    norm.includes('vidyalaya') ||
    norm.includes('academy')
  );
}

export function isSchoolEmailText(raw) {
  return /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i.test(String(raw || ''));
}

export function isSchoolAddressHint(raw) {
  const norm = normalizeText(raw);
  return (
    norm.includes('dist.') ||
    norm.includes('tal.') ||
    norm.includes('ta.') ||
    norm.includes('pin -') ||
    norm.includes('pincode') ||
    (norm.includes('school address') && norm.length < 40)
  );
}

export function isSignatureOrStampLabel(raw) {
  const norm = normalizeText(raw);
  if (norm.includes('signature') || norm.includes('signatory')) return 'signature';
  if (norm.includes('stamp') || norm.includes('seal')) return 'stamp';
  return '';
}

export function hasUsableSide(template, side) {
  if (!template) return false;
  if (side === 'back' && (template.backBackgroundRef || template.backBackgroundUrl)) return true;
  if (side === 'front' && (template.frontBackgroundRef || template.frontBackgroundUrl)) return true;
  const els = Array.isArray(side === 'back' ? template.backElements : template.frontElements)
    ? side === 'back'
      ? template.backElements
      : template.frontElements
    : [];
  return els.some((el) => {
    if (el.visible === false) return false;
    if (el.isGuide) return false;
    if (el.type === 'CUSTOM_TEXT' && el.role !== 'static' && isPlaceholderHelperText(el.text)) return false;
    return true;
  });
}

/**
 * Checks whether a CardTemplate has a usable back side (background image OR at least one
 * visible non-guide element). Prevents silently generating blank page-2 PDFs.
 */
export function hasUsableBackSide(template) {
  return hasUsableSide(template, 'back');
}

export function findTemplateGuideIssues(template) {
  const issues = [];
  for (const side of ['front', 'back']) {
    const els = (side === 'front' ? template?.frontElements : template?.backElements) || [];
    for (const el of els) {
      if (el.visible !== false && el.isGuide) {
        issues.push({
          side,
          elementId: el.id,
          label: el.label || `${side} visual guide`,
        });
      }
    }
  }
  return issues;
}

export function findTemplateUncleanIssues(template) {
  const issues = [];
  for (const side of ['front', 'back']) {
    const els = (side === 'front' ? template?.frontElements : template?.backElements) || [];
    for (const el of els) {
      if (el.visible !== false && el.needsManualClean) {
        issues.push({
          side,
          elementId: el.id,
          label: el.label || `${side} background region needs manual cleanup`,
        });
      }
    }
  }
  return issues;
}

export function findTemplateBindingIssues(template, validFieldKeys = null) {
  const issues = [];
  const keyRegex = /^[a-zA-Z][a-zA-Z0-9_]{1,39}$/;
  for (const side of ['front', 'back']) {
    const els = (side === 'front' ? template?.frontElements : template?.backElements) || [];
    for (const el of els) {
      if (el.visible === false) continue;
      if (el.type === 'FIELD') {
        const key = String(el.fieldKey || '').trim();
        if (!key || !keyRegex.test(key)) {
          issues.push({
            side,
            elementId: el.id,
            label: el.label || 'Student field',
            reason: 'Missing or invalid student field binding.',
          });
        } else if (validFieldKeys && !validFieldKeys.has(key)) {
          issues.push({
            side,
            elementId: el.id,
            label: el.label || key,
            reason: `Bound field "${key}" is not in the school's field list.`,
          });
        }
      }
    }
  }
  return issues;
}

/**
 * Detects whether a template contains any static CUSTOM_TEXT layers holding helper placeholders
 * (such as "Student full name", "Class / division", "Roll number", "Address line 2").
 */
export function findTemplatePlaceholderElements(template) {
  const issues = [];
  for (const side of ['front', 'back']) {
    const els = (side === 'front' ? template?.frontElements : template?.backElements) || [];
    for (const el of els) {
      if (el.visible === false) continue;
      if (el.type === 'CUSTOM_TEXT' && el.role !== 'static') {
        const binding = matchPlaceholderBinding(el.text);
        if (binding) {
          issues.push({
            side,
            elementId: el.id,
            text: el.text,
            suggestedBinding: binding,
          });
        }
      }
    }
  }
  return issues;
}
