import crypto from 'crypto';
import { AppError } from '../middleware/errorHandler.js';
import { ELEMENT_TYPES } from '../models/CardTemplate.js';
import { isSafeHexColor } from './fileValidation.js';

const MAX_JSON_BYTES = 2 * 1024 * 1024;
const TYPE_SET = new Set(ELEMENT_TYPES);

const TYPE_ALIAS = {
  header: 'HEADER',
  header_text: 'HEADER_TEXT',
  footer: 'FOOTER',
  footer_text: 'FOOTER_TEXT',
  text: 'TEXT',
  custom_text: 'CUSTOM_TEXT',
  student_field: 'STUDENT_FIELD',
  field: 'FIELD',
  school_field: 'SCHOOL_FIELD',
  school_name: 'SCHOOL_NAME',
  school_address: 'SCHOOL_ADDRESS',
  school_contact: 'SCHOOL_CONTACT',
  school_email: 'SCHOOL_EMAIL',
  school_website: 'SCHOOL_WEBSITE',
  academic_year: 'ACADEMIC_YEAR',
  student_photo: 'STUDENT_PHOTO',
  photo: 'STUDENT_PHOTO',
  school_logo: 'SCHOOL_LOGO',
  logo: 'SCHOOL_LOGO',
  signature: 'SIGNATURE',
  school_signature: 'SCHOOL_SIGNATURE',
  stamp: 'STAMP',
  school_stamp: 'SCHOOL_STAMP',
  image: 'IMAGE',
  rectangle: 'RECTANGLE',
  rect: 'RECTANGLE',
  circle: 'CIRCLE',
  ellipse: 'CIRCLE',
  line: 'LINE',
  border: 'BORDER',
  background: 'BACKGROUND',
  badge: 'BADGE',
  qr_code: 'QR_CODE',
  qr: 'QR_CODE',
  group: 'GROUP',
};

function num(val, fallback = 0) {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

function safeColor(raw, fallback = '') {
  if (!raw || typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (trimmed === 'transparent' || trimmed === 'none') return '';
  return isSafeHexColor(trimmed) ? trimmed : fallback;
}

function normalizeElement(raw, index, cardW, cardH) {
  if (!raw || typeof raw !== 'object') return null;
  const rawType = String(raw.type || raw.kind || 'TEXT').trim().toLowerCase();
  const mappedType = TYPE_ALIAS[rawType] || (TYPE_SET.has(rawType.toUpperCase()) ? rawType.toUpperCase() : 'TEXT');

  const id = String(raw.id || `json-${crypto.randomUUID().slice(0, 8)}`).slice(0, 80);
  const xMm = Math.max(0, Math.min(cardW, num(raw.xMm ?? raw.x, 0)));
  const yMm = Math.max(0, Math.min(cardH, num(raw.yMm ?? raw.y, 0)));
  const widthMm = Math.max(0.2, Math.min(cardW, num(raw.widthMm ?? raw.width ?? raw.w, 20)));
  const heightMm = Math.max(0.2, Math.min(cardH, num(raw.heightMm ?? raw.height ?? raw.h, 6)));

  const fieldKey = String(raw.fieldKey ?? raw.binding ?? raw.field ?? '').trim().slice(0, 60);
  // Reject cross-school or external URL asset refs in JSON imports
  let assetRef = '';
  if (typeof raw.assetRef === 'string' && !/^https?:/i.test(raw.assetRef) && !raw.assetRef.includes('..')) {
    assetRef = raw.assetRef.trim();
  }

  return {
    id,
    type: mappedType,
    fieldKey: /^[a-zA-Z][a-zA-Z0-9_]{1,39}$/.test(fieldKey) ? fieldKey : '',
    groupId: String(raw.groupId || '').slice(0, 60),
    label: String(raw.label || raw.name || mappedType).slice(0, 80),
    showLabel: raw.showLabel === undefined ? false : Boolean(raw.showLabel),
    text: String(raw.text ?? raw.content ?? '').slice(0, 300),
    assetRef,
    visible: raw.visible === false ? false : true,
    locked: Boolean(raw.locked),
    isGuide: false,
    needsManualClean: false,
    role: '',
    autoFit: raw.autoFit === false ? false : true,
    allowWrap: raw.allowWrap === false ? false : true,
    minFontSizePt: Math.max(3.5, Math.min(24, num(raw.minFontSizePt, 4.5))),
    opacity: Math.max(0, Math.min(1, num(raw.opacity, 1))),
    svgShape:
      mappedType === 'CIRCLE'
        ? 'circle'
        : mappedType === 'LINE'
        ? 'line'
        : mappedType === 'RECTANGLE'
        ? 'rect'
        : String(raw.svgShape || ''),
    strokeColor: safeColor(raw.strokeColor ?? raw.borderColor, ''),
    strokeWidthMm: Math.max(0, Math.min(10, num(raw.strokeWidthMm ?? raw.borderWidthMm, 0))),
    xMm: Math.round(xMm * 10) / 10,
    yMm: Math.round(yMm * 10) / 10,
    widthMm: Math.round(widthMm * 10) / 10,
    heightMm: Math.round(heightMm * 10) / 10,
    fontSizePt: Math.max(3.5, Math.min(40, num(raw.fontSizePt ?? raw.fontSize, 8))),
    fontWeight: String(raw.fontWeight || '').toLowerCase() === 'bold' || Number(raw.fontWeight) >= 600 ? 'bold' : 'normal',
    color: safeColor(raw.color ?? raw.textColor, '#091315') || '#091315',
    backgroundColor: safeColor(raw.backgroundColor ?? raw.fill, ''),
    align: ['left', 'center', 'right'].includes(String(raw.align || '').toLowerCase())
      ? String(raw.align).toLowerCase()
      : 'left',
    borderRadiusMm: Math.max(0, Math.min(20, num(raw.borderRadiusMm ?? raw.radiusMm ?? raw.rx, 0))),
    zIndex: Math.round(num(raw.zIndex, index + 1)),
  };
}

/**
 * Direct native GuruTrack JSON template importer (NO OCR).
 * Supports both GuruTrack's native schema ({ name, cardSize, frontElements, backElements })
 * and common side-keyed layered JSON templates ({ widthMm/width_mm, front: { elements }, back: { elements } }).
 */
export function parseNativeJsonTemplate(buffer, fallbackName = 'Imported JSON Template') {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new AppError(400, 'JSON file is empty.', 'EMPTY_FILE');
  }
  if (buffer.length > MAX_JSON_BYTES) {
    throw new AppError(400, 'JSON template exceeds 2 MB limit.', 'FILE_TOO_LARGE');
  }

  let parsed;
  try {
    parsed = JSON.parse(buffer.toString('utf8').replace(/^\uFEFF/, ''));
  } catch {
    throw new AppError(400, 'Invalid JSON syntax in template file.', 'INVALID_JSON');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new AppError(400, 'Template JSON must be a JSON object.', 'INVALID_JSON');
  }

  const cs = parsed.cardSize || parsed.dimensions || parsed.size || {};
  const rawW = num(cs.widthMm ?? cs.width_mm ?? parsed.widthMm ?? parsed.width_mm, 85.6);
  const rawH = num(cs.heightMm ?? cs.height_mm ?? parsed.heightMm ?? parsed.height_mm, 54.0);
  const widthMm = Math.max(30, Math.min(210, Math.round(rawW * 10) / 10));
  const heightMm = Math.max(30, Math.min(297, Math.round(rawH * 10) / 10));
  const isPortrait = heightMm > widthMm * 1.05;
  const preset =
    Math.abs(widthMm - 54) < 1 && Math.abs(heightMm - 85.6) < 1
      ? 'CR80_PORTRAIT'
      : Math.abs(widthMm - 85.6) < 1 && Math.abs(heightMm - 54) < 1
      ? 'CR80_LANDSCAPE'
      : isPortrait
      ? 'CR80_PORTRAIT'
      : 'CUSTOM';

  const rawFront =
    parsed.frontElements ||
    parsed.front?.elements ||
    parsed.front?.layers ||
    parsed.pages?.[0]?.elements ||
    [];
  const rawBack =
    parsed.backElements ||
    parsed.back?.elements ||
    parsed.back?.layers ||
    parsed.pages?.[1]?.elements ||
    [];

  const frontElements = (Array.isArray(rawFront) ? rawFront : [])
    .slice(0, 200)
    .map((el, i) => normalizeElement(el, i, widthMm, heightMm))
    .filter(Boolean);
  const backElements = (Array.isArray(rawBack) ? rawBack : [])
    .slice(0, 200)
    .map((el, i) => normalizeElement(el, i, widthMm, heightMm))
    .filter(Boolean);

  if (frontElements.length === 0 && backElements.length === 0) {
    throw new AppError(
      400,
      'JSON template contains no editable elements in frontElements/backElements.',
      'EMPTY_TEMPLATE_JSON'
    );
  }

  const rawTheme = parsed.theme || {};
  return {
    name: String(parsed.name || parsed.title || fallbackName).trim().slice(0, 100) || fallbackName,
    description: String(parsed.description || 'Imported from native JSON template').slice(0, 300),
    cardSize: {
      preset,
      widthMm,
      heightMm,
      safeMarginMm: Math.max(1, Math.min(10, num(cs.safeMarginMm ?? cs.safe_margin_mm, 3))),
    },
    theme: {
      primaryColor: safeColor(rawTheme.primaryColor, '#091315') || '#091315',
      accentColor: safeColor(rawTheme.accentColor, '#091315') || '#091315',
      backgroundColor: safeColor(rawTheme.backgroundColor || parsed.front?.backgroundColor, '#FFFFFF') || '#FFFFFF',
      textColor: safeColor(rawTheme.textColor, '#091315') || '#091315',
      fontFamily: ['Helvetica', 'Times-Roman', 'Courier'].includes(rawTheme.fontFamily)
        ? rawTheme.fontFamily
        : 'Helvetica',
    },
    frontElements,
    backElements,
    warnings: [],
  };
}
