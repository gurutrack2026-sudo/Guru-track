import express from 'express';
import crypto from 'crypto';
import multer from 'multer';
import ExcelJS from 'exceljs';
import AdmZip from 'adm-zip';
import path from 'path';
import {
  Student,
  BLOOD_GROUPS,
} from '../models/Student.js';
import { ClassRoom } from '../models/ClassRoom.js';
import { School } from '../models/School.js';
import {
  authenticate,
  csrfProtect,
  requireRoles,
  resolveSchoolId,
  isTeacherAssignedTo,
} from '../middleware/auth.js';
import { heavyOpRateLimiter } from '../middleware/rateLimit.js';
import { AppError, asyncHandler } from '../middleware/errorHandler.js';
import { getStorageProvider } from '../storage/index.js';
import { recordAudit } from '../utils/audit.js';
import {
  isZipSignature,
  assertValidSpreadsheetSignature,
  detectImageSignature,
  validateAndNormalizeImage,
  generateSafeStorageKey,
} from '../utils/fileValidation.js';
import {
  resolveSchoolFieldSchema,
  BUILT_IN_FIELD_KEYS,
  validateSingleFieldValue,
} from '../utils/studentFields.js';

const router = express.Router();

const importUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 30 * 1024 * 1024, files: 2 },
});

const MAX_ZIP_ENTRIES = 2500;
const MAX_ZIP_ENTRY_BYTES = 8 * 1024 * 1024;
const MAX_ZIP_TOTAL_BYTES = 250 * 1024 * 1024;

router.use(authenticate, requireRoles('PRINCIPAL', 'CLERK', 'TEACHER'), csrfProtect);

const REQUIRED_FIELDS = [
  'fullName',
  'admissionNumber',
  'dateOfBirth',
  'bloodGroup',
  'address',
  'mobileNumber',
  'className',
  'division',
  'rollNumber',
];

const OPTIONAL_FIELDS = ['academicYear'];

const FIELD_ALIASES = {
  fullName: ['fullname', 'full name', 'student name', 'name'],
  admissionNumber: ['admissionnumber', 'admission number', 'admission no', 'adm no', 'admno', 'id'],
  dateOfBirth: ['dateofbirth', 'date of birth', 'dob', 'birth date', 'birthdate'],
  bloodGroup: ['bloodgroup', 'blood group', 'blood'],
  address: ['address', 'residential address', 'home address'],
  mobileNumber: ['mobilenumber', 'mobile number', 'mobile', 'phone', 'contact', 'parent mobile'],
  className: ['classname', 'class', 'standard', 'std', 'grade'],
  division: ['division', 'div', 'section'],
  rollNumber: ['rollnumber', 'roll number', 'roll no', 'roll'],
  academicYear: ['academicyear', 'academic year', 'session', 'year'],
};

function parseCsvLine(line) {
  const result = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        current += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

function normalizeCellValue(val) {
  if (val === null || val === undefined) return '';
  if (val instanceof Date && !Number.isNaN(val.getTime())) {
    const yyyy = val.getUTCFullYear();
    const mm = String(val.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(val.getUTCDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
  }
  if (typeof val === 'object') {
    if (val.text) return String(val.text).trim();
    if (val.result !== undefined) return normalizeCellValue(val.result);
    if (Array.isArray(val.richText)) {
      return val.richText.map((r) => r.text || '').join('').trim();
    }
  }
  return String(val).trim();
}

async function parseSpreadsheet(file) {
  const ext = path.extname(file.originalname || '').toLowerCase();
  if (!['.xlsx', '.csv'].includes(ext)) {
    throw new AppError(
      400,
      'Unsupported data file format. Please upload an .xlsx or .csv file.',
      'UNSUPPORTED_DATA_FILE'
    );
  }
  assertValidSpreadsheetSignature(file.buffer, ext);

  if (ext === '.csv') {
    const text = file.buffer.toString('utf8').replace(/^\uFEFF/, '');
    const lines = text
      .split(/\r?\n/)
      .filter((l) => l.trim().length > 0);
    if (lines.length < 2) {
      throw new AppError(
        400,
        'CSV file must contain a header row and at least one student row.',
        'EMPTY_SPREADSHEET'
      );
    }
    const headers = parseCsvLine(lines[0]).map((h, i) => h || `Column_${i + 1}`);
    const rows = [];
    for (let i = 1; i < lines.length; i += 1) {
      const cells = parseCsvLine(lines[i]);
      const obj = {};
      headers.forEach((h, idx) => {
        obj[h] = cells[idx] ?? '';
      });
      rows.push({ rowNumber: i + 1, data: obj });
    }
    return { headers, rows };
  }

  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(file.buffer);
  const sheet = workbook.worksheets[0];
  if (!sheet || sheet.rowCount < 2) {
    throw new AppError(
      400,
      'Excel workbook must contain a header row and at least one student row.',
      'EMPTY_SPREADSHEET'
    );
  }

  const headerRow = sheet.getRow(1);
  const headers = [];
  headerRow.eachCell({ includeEmpty: false }, (cell, colNumber) => {
    headers[colNumber - 1] = normalizeCellValue(cell.value) || `Column_${colNumber}`;
  });
  const cleanHeaders = headers.filter(Boolean);
  if (cleanHeaders.length === 0) {
    throw new AppError(400, 'No headers detected in the first row.', 'MISSING_HEADERS');
  }

  const rows = [];
  for (let r = 2; r <= sheet.rowCount; r += 1) {
    const row = sheet.getRow(r);
    const obj = {};
    let hasAnyValue = false;
    headers.forEach((h, idx) => {
      if (!h) return;
      const val = normalizeCellValue(row.getCell(idx + 1).value);
      if (val !== '') hasAnyValue = true;
      obj[h] = val;
    });
    if (hasAnyValue) {
      rows.push({ rowNumber: r, data: obj });
    }
  }

  if (rows.length === 0) {
    throw new AppError(400, 'No student data rows found in spreadsheet.', 'EMPTY_SPREADSHEET');
  }
  return { headers: cleanHeaders, rows };
}

function getImportFieldSpecs(fieldSchema) {
  const specs = [];
  const addedKeys = new Set();

  // Essential system identity columns
  specs.push(
    { key: 'fullName', label: 'Full Name', required: true, type: 'text', builtIn: true },
    { key: 'admissionNumber', label: 'Admission Number', required: true, type: 'text', builtIn: true },
    { key: 'className', label: 'Class', required: true, type: 'text', builtIn: true },
    { key: 'division', label: 'Division', required: true, type: 'text', builtIn: true },
    { key: 'rollNumber', label: 'Roll Number', required: true, type: 'text', builtIn: true }
  );
  ['fullName', 'admissionNumber', 'className', 'division', 'rollNumber', 'classDivision'].forEach((k) =>
    addedKeys.add(k)
  );

  for (const f of fieldSchema) {
    if (addedKeys.has(f.key) || f.archived || !f.collected) continue;
    specs.push({
      key: f.key,
      label: f.label,
      helpText: f.helpText || '',
      required: Boolean(f.required),
      type: f.type,
      options: f.options || [],
      builtIn: BUILT_IN_FIELD_KEYS.has(f.key),
    });
    addedKeys.add(f.key);
  }
  return specs;
}

function suggestColumnMapping(headers, fieldSpecs) {
  const mapping = {};
  for (const spec of fieldSpecs) {
    const aliases = [
      ...(FIELD_ALIASES[spec.key] || []),
      spec.key.toLowerCase(),
      spec.label.toLowerCase(),
    ];
    const matched = headers.find((h) => {
      const norm = h.toLowerCase().replace(/[^a-z0-9]/g, '');
      return aliases.some((a) => a.replace(/[^a-z0-9]/g, '') === norm);
    });
    mapping[spec.key] = matched || '';
  }
  return mapping;
}

function extractZipPhotos(zipFile) {
  if (!zipFile) {
    return { photoMap: new Map(), unsupportedFiles: [], duplicatePhotos: [] };
  }
  const ext = path.extname(zipFile.originalname || '').toLowerCase();
  if (ext !== '.zip' || !isZipSignature(zipFile.buffer)) {
    throw new AppError(400, 'Photos archive must be a valid .zip file.', 'INVALID_ZIP');
  }

  let zip;
  try {
    zip = new AdmZip(zipFile.buffer);
  } catch {
    throw new AppError(400, 'Unable to read the uploaded ZIP file.', 'CORRUPT_ZIP');
  }

  const entries = zip.getEntries();
  if (entries.length > MAX_ZIP_ENTRIES) {
    throw new AppError(
      400,
      `ZIP archive exceeds the maximum allowed entry count (${MAX_ZIP_ENTRIES}).`,
      'ZIP_LIMIT_EXCEEDED'
    );
  }

  const photoMap = new Map();
  const unsupportedFiles = [];
  const duplicatePhotos = [];
  const allowedExts = ['.jpg', '.jpeg', '.png'];
  let totalUncompressed = 0;

  for (const entry of entries) {
    if (entry.isDirectory) continue;
    const entryName = String(entry.entryName || '').replace(/\\/g, '/');
    if (entryName.includes('..') || path.isAbsolute(entryName)) {
      unsupportedFiles.push(path.basename(entryName) || 'unsafe-entry');
      continue;
    }
    if (entryName.startsWith('__MACOSX/') || path.basename(entryName).startsWith('._')) {
      continue;
    }
    const base = path.basename(entryName);
    const fileExt = path.extname(base).toLowerCase();
    if (!allowedExts.includes(fileExt)) {
      unsupportedFiles.push(base);
      continue;
    }
    const declaredSize = entry.header?.size || 0;
    if (declaredSize > MAX_ZIP_ENTRY_BYTES) {
      unsupportedFiles.push(`${base} (too large)`);
      continue;
    }
    const data = entry.getData();
    if (data.length > MAX_ZIP_ENTRY_BYTES) {
      unsupportedFiles.push(`${base} (too large)`);
      continue;
    }
    totalUncompressed += data.length;
    if (totalUncompressed > MAX_ZIP_TOTAL_BYTES) {
      throw new AppError(
        400,
        'ZIP archive exceeds maximum allowed uncompressed size.',
        'ZIP_BOMB_BLOCKED'
      );
    }
    const detected = detectImageSignature(data);
    if (!detected || !['jpeg', 'png'].includes(detected)) {
      unsupportedFiles.push(`${base} (invalid image signature)`);
      continue;
    }
    const stem = path.basename(base, fileExt).trim().toUpperCase();
    if (!stem) continue;
    if (photoMap.has(stem)) {
      duplicatePhotos.push(base);
      continue;
    }
    photoMap.set(stem, {
      filename: base,
      ext: fileExt,
      buffer: data,
    });
  }

  return { photoMap, unsupportedFiles, duplicatePhotos };
}

function normalizeDateString(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const dmy = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (dmy) {
    const dd = dmy[1].padStart(2, '0');
    const mm = dmy[2].padStart(2, '0');
    return `${dmy[3]}-${mm}-${dd}`;
  }
  const parsed = new Date(s);
  if (!Number.isNaN(parsed.getTime())) {
    const yyyy = parsed.getUTCFullYear();
    const mm = String(parsed.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(parsed.getUTCDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
  }
  return s;
}

async function runValidation({
  schoolId,
  user,
  spreadsheetFile,
  zipFile,
  mapping,
}) {
  const [{ headers, rows }, school, classes] = await Promise.all([
    parseSpreadsheet(spreadsheetFile),
    School.findById(schoolId).lean(),
    ClassRoom.find({ schoolId, isActive: true }).lean(),
  ]);

  const fieldSchema = resolveSchoolFieldSchema(school);
  const fieldSpecs = getImportFieldSpecs(fieldSchema);

  const { photoMap, unsupportedFiles, duplicatePhotos } = extractZipPhotos(zipFile);

  const classByName = new Map();
  for (const c of classes) {
    classByName.set(c.name.trim().toLowerCase(), c);
  }

  const existingStudents = await Student.find({ schoolId })
    .select('admissionNumber')
    .lean();
  const existingAdmSet = new Set(
    existingStudents.map((s) => s.admissionNumber.trim().toUpperCase())
  );

  const seenAdmInFile = new Map();
  const matchedPhotoKeys = new Set();
  const previewRows = [];
  const errorReport = [];

  for (const { rowNumber, data } of rows) {
    const mapped = {};
    const customFields = {};
    for (const spec of fieldSpecs) {
      const sourceCol = mapping[spec.key];
      const rawVal = sourceCol ? String(data[sourceCol] ?? '').trim() : '';
      mapped[spec.key] = rawVal;
    }

    mapped.admissionNumber = (mapped.admissionNumber || '').toUpperCase();
    if (mapped.bloodGroup !== undefined) {
      mapped.bloodGroup = mapped.bloodGroup.toUpperCase();
    }
    mapped.division = (mapped.division || '').toUpperCase();
    if (mapped.dateOfBirth) {
      mapped.dateOfBirth = normalizeDateString(mapped.dateOfBirth);
    }
    mapped.academicYear = mapped.academicYear || school?.currentAcademicYear || '2026-27';

    const rowErrors = [];

    // Validate essential identity fields + school-configured built-in & custom fields
    for (const spec of fieldSpecs) {
      if (['fullName', 'admissionNumber', 'className', 'division', 'rollNumber'].includes(spec.key)) {
        if (!mapped[spec.key]) {
          rowErrors.push(`Missing required field: ${spec.label}`);
        }
        continue;
      }

      if (spec.key === 'dateOfBirth' && mapped.dateOfBirth) {
        mapped.dateOfBirth = normalizeDateString(mapped.dateOfBirth);
      } else if (spec.type === 'date' && mapped[spec.key]) {
        mapped[spec.key] = normalizeDateString(mapped[spec.key]);
      }

      const check = validateSingleFieldValue(
        { ...spec, collected: true, archived: false },
        mapped[spec.key]
      );
      if (check.error) {
        rowErrors.push(check.error);
      } else if (!spec.builtIn) {
        customFields[spec.key] = check.value;
      } else {
        mapped[spec.key] = check.value;
      }
    }

    const cls = mapped.className
      ? classByName.get(mapped.className.toLowerCase())
      : null;
    if (mapped.className && !cls) {
      rowErrors.push(`Class "${mapped.className}" does not exist in school`);
    } else if (cls && mapped.division) {
      if (!cls.divisions.includes(mapped.division)) {
        rowErrors.push(`Division "${mapped.division}" is not configured for ${cls.name}`);
      } else if (!isTeacherAssignedTo(user, cls._id, cls.name, mapped.division)) {
        rowErrors.push(
          `You are not authorized to import students into ${cls.name} (${mapped.division})`
        );
      }
    }

    let isDuplicateInFile = false;
    let isDuplicateInDb = false;
    if (mapped.admissionNumber) {
      if (seenAdmInFile.has(mapped.admissionNumber)) {
        isDuplicateInFile = true;
        rowErrors.push(
          `Duplicate admission number "${mapped.admissionNumber}" (first seen on row ${seenAdmInFile.get(
            mapped.admissionNumber
          )})`
        );
      } else {
        seenAdmInFile.set(mapped.admissionNumber, rowNumber);
      }

      if (existingAdmSet.has(mapped.admissionNumber)) {
        isDuplicateInDb = true;
        rowErrors.push(
          `Admission number "${mapped.admissionNumber}" already exists in the school database`
        );
      }
    }

    const matchedPhoto = mapped.admissionNumber
      ? photoMap.get(mapped.admissionNumber) || null
      : null;
    if (matchedPhoto) {
      matchedPhotoKeys.add(mapped.admissionNumber);
    } else {
      rowErrors.push(
        `Missing matching photo in ZIP (expected ${mapped.admissionNumber || '<AdmissionNo>'}.jpg/png)`
      );
    }

    for (const msg of rowErrors) {
      errorReport.push({
        rowNumber,
        admissionNumber: mapped.admissionNumber || '',
        fullName: mapped.fullName || '',
        error: msg,
      });
    }

    previewRows.push({
      rowNumber,
      mapped,
      customFields,
      classId: cls ? String(cls._id) : null,
      photoMatched: Boolean(matchedPhoto),
      photoFilename: matchedPhoto?.filename || null,
      isDuplicateInFile,
      isDuplicateInDb,
      valid: rowErrors.length === 0,
      errors: rowErrors,
    });
  }

  const extraUnmatchedPhotos = [];
  for (const [stem, info] of photoMap.entries()) {
    if (!matchedPhotoKeys.has(stem)) {
      extraUnmatchedPhotos.push(info.filename);
    }
  }

  const validCount = previewRows.filter((r) => r.valid).length;
  const invalidCount = previewRows.length - validCount;
  const missingPhotoCount = previewRows.filter((r) => !r.photoMatched).length;
  const duplicateCount = previewRows.filter(
    (r) => r.isDuplicateInFile || r.isDuplicateInDb
  ).length;

  const canCommit =
    previewRows.length > 0 &&
    invalidCount === 0 &&
    missingPhotoCount === 0 &&
    duplicateCount === 0 &&
    unsupportedFiles.length === 0;

  return {
    headers,
    summary: {
      totalRows: previewRows.length,
      validRows: validCount,
      invalidRows: invalidCount,
      duplicateCount,
      missingPhotoCount,
      matchedPhotoCount: matchedPhotoKeys.size,
      extraUnmatchedPhotosCount: extraUnmatchedPhotos.length,
      unsupportedZipFilesCount: unsupportedFiles.length,
      duplicateZipPhotosCount: duplicatePhotos.length,
      canCommit,
    },
    extraUnmatchedPhotos,
    unsupportedFiles,
    duplicatePhotos,
    previewRows,
    errorReport,
    photoMap,
    fieldSchema,
    fieldSpecs,
  };
}

router.get(
  '/sample-template',
  asyncHandler(async (req, res) => {
    const schoolId = resolveSchoolId(req);
    const school = await School.findById(schoolId).lean();
    const year = school?.currentAcademicYear || '2026-27';
    const fieldSchema = resolveSchoolFieldSchema(school);
    const fieldSpecs = getImportFieldSpecs(fieldSchema);

    const sampleValueByKey = {
      fullName: ['Aarav Rajesh Sharma', 'Ananya Vikram Patil', 'Rohan Deepak Deshmukh'],
      admissionNumber: ['HF-2001', 'HF-2002', 'HF-2003'],
      dateOfBirth: ['2017-05-14', '2016-09-22', '2015-01-30'],
      bloodGroup: ['O+', 'A+', 'B+'],
      address: ['12 Shanti Nagar, Bharadi', '45 Main Road, Bharadi', '78 Vidya Colony, Bharadi'],
      mobileNumber: ['9876543210', '9876543211', '9876543212'],
      className: ['Standard 3', 'Standard 4', 'Standard 5'],
      division: ['A', 'A', 'A'],
      rollNumber: ['01', '02', '03'],
      academicYear: [year, year, year],
    };

    const headers = fieldSpecs.map((s) => s.label);
    const sampleRows = [0, 1, 2].map((rowIdx) =>
      fieldSpecs.map((spec) => {
        if (sampleValueByKey[spec.key]) return sampleValueByKey[spec.key][rowIdx];
        if (spec.type === 'select' && spec.options?.length) return spec.options[0];
        if (spec.type === 'date') return '2016-01-15';
        if (spec.type === 'number') return String(rowIdx + 1);
        if (spec.type === 'phone') return '9876500001';
        return spec.required ? `Sample ${spec.label}` : '';
      })
    );

    if (req.query.format === 'csv') {
      const csvLines = [
        headers.join(','),
        ...sampleRows.map((row) =>
          row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(',')
        ),
      ].join('\n');
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        'attachment; filename="identicard-student-import-template.csv"'
      );
      return res.send(csvLines);
    }

    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Students');
    ws.addRow(headers);
    ws.getRow(1).font = { bold: true };
    for (const r of sampleRows) ws.addRow(r);
    ws.columns.forEach((col) => {
      col.width = 22;
    });

    const buffer = await wb.xlsx.writeBuffer();
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader(
      'Content-Disposition',
      'attachment; filename="identicard-student-import-template.xlsx"'
    );
    res.send(Buffer.from(buffer));
  })
);

router.post(
  '/inspect',
  heavyOpRateLimiter,
  importUpload.fields([
    { name: 'spreadsheet', maxCount: 1 },
    { name: 'photosZip', maxCount: 1 },
  ]),
  asyncHandler(async (req, res) => {
    const spreadsheetFile = req.files?.spreadsheet?.[0];
    const zipFile = req.files?.photosZip?.[0];
    if (!spreadsheetFile) {
      throw new AppError(400, 'Please upload a .xlsx or .csv student data file.', 'FILE_REQUIRED');
    }

    const schoolId = resolveSchoolId(req);
    const [parsed, school] = await Promise.all([
      parseSpreadsheet(spreadsheetFile),
      School.findById(schoolId).select('studentFieldSchema').lean(),
    ]);
    const { headers, rows } = parsed;
    const fieldSchema = resolveSchoolFieldSchema(school);
    const fieldSpecs = getImportFieldSpecs(fieldSchema);
    const suggestedMapping = suggestColumnMapping(headers, fieldSpecs);
    const zipInfo = extractZipPhotos(zipFile);

    res.json({
      filename: spreadsheetFile.originalname,
      totalRows: rows.length,
      headers,
      sampleRows: rows.slice(0, 5),
      suggestedMapping,
      fieldDefinitions: fieldSpecs,
      requiredFields: fieldSpecs.filter((s) => s.required).map((s) => s.key),
      optionalFields: fieldSpecs.filter((s) => !s.required).map((s) => s.key),
      zipSummary: {
        uploaded: Boolean(zipFile),
        validPhotoCount: zipInfo.photoMap.size,
        photoKeys: [...zipInfo.photoMap.keys()].slice(0, 50),
        unsupportedFiles: zipInfo.unsupportedFiles,
        duplicatePhotos: zipInfo.duplicatePhotos,
      },
    });
  })
);

router.post(
  '/validate',
  heavyOpRateLimiter,
  importUpload.fields([
    { name: 'spreadsheet', maxCount: 1 },
    { name: 'photosZip', maxCount: 1 },
  ]),
  asyncHandler(async (req, res) => {
    const schoolId = resolveSchoolId(req);
    const spreadsheetFile = req.files?.spreadsheet?.[0];
    const zipFile = req.files?.photosZip?.[0];
    if (!spreadsheetFile) {
      throw new AppError(400, 'Spreadsheet file is required.', 'FILE_REQUIRED');
    }

    let mapping = {};
    try {
      mapping = JSON.parse(req.body.mapping || '{}');
    } catch {
      throw new AppError(400, 'Invalid column mapping payload.', 'INVALID_MAPPING');
    }

    const result = await runValidation({
      schoolId,
      user: req.user,
      spreadsheetFile,
      zipFile,
      mapping,
    });

    const batchHash = crypto
      .createHash('sha256')
      .update(spreadsheetFile.buffer)
      .update(zipFile?.buffer || Buffer.alloc(0))
      .update(JSON.stringify(mapping))
      .digest('hex')
      .slice(0, 20);

    res.json({
      importBatchId: `imp_${batchHash}`,
      summary: result.summary,
      extraUnmatchedPhotos: result.extraUnmatchedPhotos,
      unsupportedFiles: result.unsupportedFiles,
      duplicatePhotos: result.duplicatePhotos,
      previewRows: result.previewRows,
      errorReport: result.errorReport,
    });
  })
);

router.post(
  '/commit',
  heavyOpRateLimiter,
  importUpload.fields([
    { name: 'spreadsheet', maxCount: 1 },
    { name: 'photosZip', maxCount: 1 },
  ]),
  asyncHandler(async (req, res) => {
    const schoolId = resolveSchoolId(req);
    const spreadsheetFile = req.files?.spreadsheet?.[0];
    const zipFile = req.files?.photosZip?.[0];
    if (!spreadsheetFile || !zipFile) {
      throw new AppError(
        400,
        'Both student spreadsheet and student photos ZIP are required for import.',
        'FILES_REQUIRED'
      );
    }

    let mapping = {};
    try {
      mapping = JSON.parse(req.body.mapping || '{}');
    } catch {
      throw new AppError(400, 'Invalid column mapping payload.', 'INVALID_MAPPING');
    }

    const batchHash = crypto
      .createHash('sha256')
      .update(spreadsheetFile.buffer)
      .update(zipFile.buffer)
      .update(JSON.stringify(mapping))
      .digest('hex')
      .slice(0, 20);
    const importBatchId = `imp_${batchHash}`;

    const existingBatch = await Student.countDocuments({ schoolId, importBatchId });
    if (existingBatch > 0) {
      throw new AppError(
        409,
        'This exact import batch has already been committed. Duplicate import blocked.',
        'DUPLICATE_IMPORT_BATCH'
      );
    }

    const result = await runValidation({
      schoolId,
      user: req.user,
      spreadsheetFile,
      zipFile,
      mapping,
    });

    if (!result.summary.canCommit) {
      throw new AppError(
        422,
        `Import blocked: ${result.summary.invalidRows} row(s) have validation or photo errors. Fix all errors and re-validate before importing.`,
        'IMPORT_VALIDATION_FAILED',
        {
          summary: result.summary,
          errorReport: result.errorReport.slice(0, 50),
        }
      );
    }

    const storage = getStorageProvider();
    const createdStudents = [];

    for (const row of result.previewRows) {
      const m = row.mapped;
      const photo = result.photoMap.get(m.admissionNumber);

      const { buffer: normalizedPhoto } = await validateAndNormalizeImage(photo.buffer, {
        width: 700,
        height: 900,
        fit: 'cover',
        outputFormat: 'jpeg',
        quality: 92,
      });

      const key = generateSafeStorageKey(`schools/${schoolId}/imports`, 'jpg');
      const photoRef = await storage.putObject({
        key,
        buffer: normalizedPhoto,
        contentType: 'image/jpeg',
        metadata: {
          schoolId: String(schoolId),
          admissionNumber: m.admissionNumber,
          kind: 'original',
        },
      });

      const student = new Student({
        schoolId,
        fullName: m.fullName,
        admissionNumber: m.admissionNumber,
        dateOfBirth: m.dateOfBirth || '',
        bloodGroup: m.bloodGroup || '',
        address: m.address || '',
        mobileNumber: m.mobileNumber || '',
        classId: row.classId,
        className: m.className,
        division: m.division,
        rollNumber: m.rollNumber,
        academicYear: m.academicYear,
        customFields: row.customFields || {},
        originalPhotoRef: photoRef,
        processedPhotoRef: null,
        photoStatus: 'UPLOADED',
        photoMeta: {
          mimeType: 'image/jpeg',
          width: 700,
          height: 900,
          updatedAt: new Date(),
        },
        importBatchId,
      });
      student.$locals = { fieldSchema: result.fieldSchema };
      await student.save();
      createdStudents.push(student);
    }

    await recordAudit({
      schoolId,
      actor: req.user,
      action: 'BULK_IMPORT_COMMIT',
      entityType: 'Student',
      entityId: importBatchId,
      summary: `Bulk imported ${createdStudents.length} students with matched photos`,
      metadata: {
        importBatchId,
        count: createdStudents.length,
        extraUnmatchedPhotos: result.extraUnmatchedPhotos.length,
      },
    });

    res.status(201).json({
      importBatchId,
      importedCount: createdStudents.length,
      extraUnmatchedPhotos: result.extraUnmatchedPhotos,
      message: `Successfully imported ${createdStudents.length} students with matched photos.`,
    });
  })
);

export default router;
