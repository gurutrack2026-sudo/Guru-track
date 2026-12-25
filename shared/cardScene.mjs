/**
 * Canonical single-source-of-truth WYSIWYG ID Card Scene & SVG Renderer.
 * Pure ES module with zero Node-only or browser-only dependencies.
 * Imported identically by:
 *   - Backend PDF generator (`server/src/utils/pdfGenerator.js` via `layoutEngine.js`)
 *   - Backend SVG preview endpoint (`GET /api/pdf/preview/:studentId/:side.svg`)
 *   - Browser preview & editor canvas (`client/src/components/CardPreviewCanvas.jsx` via `layoutEngine.js`)
 *
 * Supports all GuruTrack Smart Design Engine component types:
 *   TEXT, STATIC_TEXT, CUSTOM_TEXT, STUDENT_FIELD, FIELD, SCHOOL_FIELD,
 *   SCHOOL_NAME, SCHOOL_ADDRESS, SCHOOL_CONTACT, SCHOOL_EMAIL, SCHOOL_WEBSITE,
 *   ACADEMIC_YEAR, HEADER, FOOTER, HEADER_TEXT, FOOTER_TEXT, BADGE,
 *   RECTANGLE, ROUNDED_RECTANGLE, CIRCLE, ELLIPSE, LINE, POLYGON,
 *   SVG_PATH, CURVE, GRADIENT, BORDER, BACKGROUND,
 *   IMAGE, STUDENT_PHOTO, SCHOOL_LOGO, SIGNATURE, SCHOOL_SIGNATURE,
 *   STAMP, SCHOOL_STAMP, QR_CODE, BARCODE, ICON, GROUP.
 */

import {
  sanitizeSvgPathData,
  sanitizePolygonPoints,
  parseViewBox,
  buildCurvePathFromControlPoints,
  VECTOR_ICONS,
  encodeCode128B,
  buildQrDisplayMatrix,
  buildSafeCodePayload,
} from './vectorCodes.mjs';

export const MM_TO_PT = 72 / 25.4;
export const PT_TO_MM = 25.4 / 72;
export const DEVANAGARI_RE = /[\u0900-\u097F]/;

export const TEXT_PAD_PT = 1.0;
export const TEXT_PAD_MM = TEXT_PAD_PT * PT_TO_MM;
export const LINE_HEIGHT_RATIO = 1.22;
export const BASELINE_ASCENT_RATIO = 0.80;

export function mmToPt(mm) {
  return Number(mm) * MM_TO_PT;
}

export function ptToMm(pt) {
  return Number(pt) * PT_TO_MM;
}

export function hasDevanagari(text) {
  return DEVANAGARI_RE.test(String(text || ''));
}

export function resolvePreviewFontCss(fontFamily, text = '') {
  if (hasDevanagari(text)) {
    return '"Nirmala UI", "Noto Sans Devanagari", sans-serif';
  }
  if (fontFamily === 'Times-Roman' || fontFamily === 'serif') {
    return '"Times New Roman", "Liberation Serif", Times, serif';
  }
  if (fontFamily === 'Courier' || fontFamily === 'monospace') {
    return '"Courier New", "Liberation Mono", Courier, monospace';
  }
  return 'Arial, "Liberation Sans", Helvetica, sans-serif';
}

function readCustomFieldsPlain(student) {
  const cf = student?.customFields;
  if (!cf) return {};
  if (cf instanceof Map) return Object.fromEntries(cf.entries());
  if (typeof cf === 'object') return cf;
  return {};
}

const ROMAN_NUMERALS = [
  [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'],
  [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I'],
];

function toRoman(num) {
  const n = Math.floor(Number(num));
  if (!Number.isFinite(n) || n <= 0 || n > 100) return String(num || '');
  let rem = n;
  let out = '';
  for (const [val, sym] of ROMAN_NUMERALS) {
    while (rem >= val) {
      out += sym;
      rem -= val;
    }
  }
  return out;
}

function toOrdinal(num) {
  const n = Math.floor(Number(num));
  if (!Number.isFinite(n) || n <= 0) return String(num || '');
  const mod100 = n % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${n}th`;
  switch (n % 10) {
    case 1: return `${n}st`;
    case 2: return `${n}nd`;
    case 3: return `${n}rd`;
    default: return `${n}th`;
  }
}

export function formatClassDivisionValue(className, division, valueFormat = 'full') {
  const rawClass = String(className || '').trim();
  const rawDiv = String(division || '').trim();
  if (!rawClass && !rawDiv) return '';

  const fmt = String(valueFormat || 'full').trim();
  if (fmt === 'full' || !fmt) {
    return `${rawClass}${rawDiv ? ` - ${rawDiv}` : ''}`;
  }

  // Extract leading standard/grade number if present (e.g. "Standard 5", "Std. 10", "Class 3", "5th")
  const numMatch = rawClass.match(/(?:standard|std\.?|class|grade)?\s*(\d{1,2})\s*(?:st|nd|rd|th)?\b/i);
  const num = numMatch ? Number(numMatch[1]) : null;
  const shortText = rawClass
    .replace(/^(?:standard|std\.?|class|grade)\s+/i, '')
    .trim();

  if (fmt === 'short_dash') {
    const c = num ? toOrdinal(num) : shortText;
    return `${c}${rawDiv ? ` - ${rawDiv}` : ''}`;
  }
  if (fmt === 'numeric_dash') {
    const c = num ? String(num) : shortText;
    return `${c}${rawDiv ? ` - ${rawDiv}` : ''}`;
  }
  if (fmt === 'short_only') {
    return num ? toOrdinal(num) : shortText;
  }
  if (fmt === 'numeric_only') {
    return num ? String(num) : shortText;
  }
  if (fmt === 'roman_dash') {
    const c = num ? toRoman(num) : shortText;
    return `${c}${rawDiv ? ` - ${rawDiv}` : ''}`;
  }
  if (fmt === 'roman_only') {
    return num ? toRoman(num) : shortText;
  }
  return `${rawClass}${rawDiv ? ` - ${rawDiv}` : ''}`;
}

export function getStudentFieldValue(student, fieldKey, valueFormat = 'full') {
  if (!student || !fieldKey) return '';
  switch (fieldKey) {
    case 'fullName':
    case 'name':
      return student.fullName || '';
    case 'admissionNumber':
    case 'studentId':
      return student.admissionNumber || '';
    case 'className':
    case 'class':
      return valueFormat && valueFormat !== 'full'
        ? formatClassDivisionValue(student.className, '', valueFormat)
        : student.className || '';
    case 'division':
    case 'section':
      return student.division || '';
    case 'classDivision':
      return formatClassDivisionValue(student.className, student.division, valueFormat);
    case 'rollNumber':
      return student.rollNumber || '';
    case 'dateOfBirth':
      return student.dateOfBirth || '';
    case 'bloodGroup':
      return student.bloodGroup || '';
    case 'mobileNumber':
    case 'mobile':
      return student.mobileNumber || '';
    case 'address':
      return student.address || '';
    case 'academicYear':
      return student.academicYear || '';
    default: {
      const cf = readCustomFieldsPlain(student);
      const val = cf[fieldKey];
      return val === undefined || val === null ? '' : String(val);
    }
  }
}

export function resolveElementText(
  el,
  student,
  school,
  { isPreview = false, isPlaceholderHelperText = null } = {}
) {
  if (!el) return '';
  switch (el.type) {
    case 'SCHOOL_NAME':
      return school?.name || (isPreview ? 'School Name' : '');
    case 'SCHOOL_ADDRESS':
      return school?.address || (isPreview ? 'School Address' : '');
    case 'SCHOOL_CONTACT':
      return school?.phone || (isPreview ? 'School Phone' : '');
    case 'SCHOOL_EMAIL':
      return school?.email || (isPreview ? 'school@example.edu' : '');
    case 'SCHOOL_WEBSITE':
      return school?.website || (isPreview ? 'school.example.edu' : '');
    case 'ACADEMIC_YEAR':
      return student?.academicYear || school?.currentAcademicYear || '';
    case 'SCHOOL_FIELD': {
      const k = String(el.fieldKey || '');
      if (k === 'name' || k === 'schoolName') return school?.name || '';
      if (k === 'address' || k === 'schoolAddress') return school?.address || '';
      if (k === 'phone' || k === 'contact' || k === 'schoolContact') return school?.phone || '';
      if (k === 'email' || k === 'schoolEmail') return school?.email || '';
      if (k === 'website' || k === 'schoolWebsite') return school?.website || '';
      if (k === 'academicYear' || k === 'currentAcademicYear') {
        return student?.academicYear || school?.currentAcademicYear || '';
      }
      return '';
    }
    case 'FIELD':
    case 'STUDENT_FIELD': {
      const val = getStudentFieldValue(student, el.fieldKey, el.valueFormat || 'full');
      if (!val) return '';
      return el.showLabel && el.label ? `${el.label}: ${val}` : val;
    }
    case 'QR_CODE':
    case 'BARCODE':
      return buildSafeCodePayload(student, school, el.qrPayloadMode || 'admissionNumber') || (isPreview ? 'ID-0001' : '');
    case 'TEXT':
    case 'STATIC_TEXT':
      return el.text || '';
    case 'CUSTOM_TEXT':
      if (
        !isPreview &&
        el.role !== 'static' &&
        typeof isPlaceholderHelperText === 'function' &&
        isPlaceholderHelperText(el.text)
      ) {
        return '';
      }
      return el.text || '';
    case 'HEADER_TEXT':
    case 'FOOTER_TEXT':
    case 'HEADER':
    case 'FOOTER':
    case 'BADGE':
    case 'RECTANGLE':
    case 'ROUNDED_RECTANGLE':
    case 'CIRCLE':
    case 'ELLIPSE':
    case 'LINE':
    case 'POLYGON':
    case 'BORDER':
    case 'BACKGROUND':
    case 'GRADIENT':
      return el.text || '';
    default:
      return '';
  }
}

export function wrapTextWithMeasurer(text, maxWidthPt, fontSizePt, measureWidthPt) {
  const safeMaxW = Math.max(4, maxWidthPt);
  const paragraphs = String(text || '').replace(/\r\n/g, '\n').split('\n');
  const lines = [];

  for (const para of paragraphs) {
    const trimmed = para.trim();
    if (!trimmed) {
      lines.push('');
      continue;
    }
    const words = trimmed.split(/\s+/);
    let current = '';

    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (measureWidthPt(candidate, fontSizePt) <= safeMaxW) {
        current = candidate;
      } else {
        if (current) {
          lines.push(current);
          current = '';
        }
        if (measureWidthPt(word, fontSizePt) > safeMaxW) {
          let chunk = '';
          for (const ch of word) {
            const nextChunk = chunk + ch;
            if (chunk && measureWidthPt(nextChunk, fontSizePt) > safeMaxW) {
              lines.push(chunk);
              chunk = ch;
            } else {
              chunk = nextChunk;
            }
          }
          current = chunk;
        } else {
          current = word;
        }
      }
    }
    if (current) lines.push(current);
  }

  return lines.length > 0 ? lines : [''];
}

export function computeEffectiveBoxHeightMm(el, allVisibleElements = []) {
  let effectiveH = Number(el?.heightMm || 0);
  const isSchoolName =
    el?.type === 'SCHOOL_NAME' ||
    (el?.type === 'SCHOOL_FIELD' && ['name', 'schoolName'].includes(String(el.fieldKey || '')));
  if (!isSchoolName || !Array.isArray(allVisibleElements)) return effectiveH;

  const elLeft = Number(el.xMm || 0);
  const elRight = elLeft + Number(el.widthMm || 0);
  const elTop = Number(el.yMm || 0);
  const elBottom = elTop + effectiveH;

  for (const other of allVisibleElements) {
    if (!other || other.id === el.id || other.visible === false || other.isGuide) continue;
    const isSchoolAddr =
      other.type === 'SCHOOL_ADDRESS' ||
      (other.type === 'SCHOOL_FIELD' &&
        ['address', 'schoolAddress'].includes(String(other.fieldKey || '')));
    if (!isSchoolAddr) continue;

    const oLeft = Number(other.xMm || 0);
    const oRight = oLeft + Number(other.widthMm || 0);
    const oTop = Number(other.yMm || 0);
    const overlapW = Math.min(elRight, oRight) - Math.max(elLeft, oLeft);

    if (overlapW > 2 && oTop > elTop + 2 && oTop < elBottom) {
      const clampedH = oTop - 0.6 - elTop;
      if (clampedH >= 2.5) {
        effectiveH = Math.min(effectiveH, clampedH);
      }
    }
  }
  return effectiveH;
}

export function fitTextToBox({
  text,
  widthMm,
  heightMm,
  fontSizePt = 8,
  minFontSizePt = 5,
  lineHeightRatio = LINE_HEIGHT_RATIO,
  allowWrap = true,
  measureWidthPt,
}) {
  const content = String(text || '');
  const lhRatio = Math.max(0.9, Math.min(2.5, Number(lineHeightRatio || LINE_HEIGHT_RATIO)));
  if (!content) {
    return {
      fits: true,
      fittedFontSizePt: Number(fontSizePt || 8),
      lines: [],
      lineHeightPt: Number(fontSizePt || 8) * lhRatio,
      overflowReason: '',
    };
  }

  const maxWidthPt = Math.max(4, mmToPt(widthMm) - TEXT_PAD_PT * 2);
  const maxHeightPt = Math.max(4, mmToPt(heightMm));
  const startPt = Math.max(3.5, Math.min(40, Number(fontSizePt || 8)));
  const minPt = Math.max(3.5, Math.min(startPt, Number(minFontSizePt || 5)));

  const evaluateAt = (pt) => {
    const lineHeightPt = pt * lhRatio;
    const lines = allowWrap
      ? wrapTextWithMeasurer(content, maxWidthPt, pt, measureWidthPt)
      : [content.replace(/\s+/g, ' ').trim()];
    const totalHeightPt = lines.length * lineHeightPt;
    const widestPt = lines.reduce(
      (maxW, line) => Math.max(maxW, measureWidthPt(line, pt)),
      0
    );
    const fits = widestPt <= maxWidthPt + 0.5 && totalHeightPt <= maxHeightPt + 0.8;
    return { lines, lineHeightPt, fits };
  };

  for (let pt = startPt; pt >= minPt - 0.001; pt = Math.round((pt - 0.5) * 10) / 10) {
    const clampedPt = Math.max(minPt, pt);
    const res = evaluateAt(clampedPt);
    if (res.fits) {
      return {
        fits: true,
        fittedFontSizePt: clampedPt,
        lines: res.lines,
        lineHeightPt: res.lineHeightPt,
        overflowReason: '',
      };
    }
    if (clampedPt === minPt) break;
  }

  const fallback = evaluateAt(minPt);
  return {
    fits: false,
    fittedFontSizePt: minPt,
    lines: fallback.lines,
    lineHeightPt: fallback.lineHeightPt,
    overflowReason: `Text does not fit inside box even at ${minPt}pt readable minimum (${fallback.lines.length} line(s)). Enlarge box or shorten label.`,
  };
}

const DECORATIVE_TYPES = new Set([
  'BADGE',
  'RECTANGLE',
  'ROUNDED_RECTANGLE',
  'CIRCLE',
  'ELLIPSE',
  'LINE',
  'POLYGON',
  'SVG_PATH',
  'CURVE',
  'GRADIENT',
  'BORDER',
  'BACKGROUND',
  'GROUP',
  'IMAGE',
  'ICON',
  'SCHOOL_STAMP',
  'STAMP',
]);

export function detectElementCollisions(elements) {
  const candidates = (elements || []).filter(
    (el) =>
      el.visible !== false &&
      el.printable !== false &&
      !el.isGuide &&
      !DECORATIVE_TYPES.has(el.type) &&
      !['HEADER_TEXT', 'FOOTER_TEXT', 'HEADER', 'FOOTER'].includes(el.type)
  );

  const collisions = [];
  for (let i = 0; i < candidates.length; i += 1) {
    for (let j = i + 1; j < candidates.length; j += 1) {
      const a = candidates[i];
      const b = candidates[j];
      const ox = Math.max(0, Math.min(a.xMm + a.widthMm, b.xMm + b.widthMm) - Math.max(a.xMm, b.xMm));
      const oy = Math.max(0, Math.min(a.yMm + a.heightMm, b.yMm + b.heightMm) - Math.max(a.yMm, b.yMm));
      const overlapArea = ox * oy;
      if (overlapArea > 1.5) {
        collisions.push({
          aId: a.id,
          bId: b.id,
          aLabel: a.label || a.name || a.fieldKey || a.type,
          bLabel: b.label || b.name || b.fieldKey || b.type,
          overlapAreaMm2: Math.round(overlapArea * 10) / 10,
        });
      }
    }
  }
  return collisions;
}

const IMAGE_ASSET_TYPES = new Set([
  'SCHOOL_LOGO',
  'SCHOOL_SIGNATURE',
  'SIGNATURE',
  'SCHOOL_STAMP',
  'STAMP',
  'STUDENT_PHOTO',
  'IMAGE',
]);

const SHAPE_TYPES = new Set([
  'RECTANGLE',
  'ROUNDED_RECTANGLE',
  'CIRCLE',
  'ELLIPSE',
  'LINE',
  'POLYGON',
  'BORDER',
  'BACKGROUND',
  'GRADIENT',
]);

const FIT_CHECK_TYPES = new Set([
  'FIELD',
  'STUDENT_FIELD',
  'SCHOOL_NAME',
  'SCHOOL_ADDRESS',
  'SCHOOL_CONTACT',
  'SCHOOL_EMAIL',
  'SCHOOL_WEBSITE',
  'SCHOOL_FIELD',
]);

export function computeInsetFrame(xMm, yMm, widthMm, heightMm, borderRadiusMm = 0, strokeWidthMm = 0) {
  const bw = Math.max(0, Number(strokeWidthMm || 0));
  const half = bw / 2;
  const r = Math.max(0, Number(borderRadiusMm || 0));
  return {
    outer: { xMm, yMm, widthMm, heightMm, radiusMm: r },
    inner: {
      xMm: xMm + bw,
      yMm: yMm + bw,
      widthMm: Math.max(0.1, widthMm - bw * 2),
      heightMm: Math.max(0.1, heightMm - bw * 2),
      radiusMm: Math.max(0, r - bw),
    },
    stroke: {
      xMm: xMm + half,
      yMm: yMm + half,
      widthMm: Math.max(0.1, widthMm - bw),
      heightMm: Math.max(0.1, heightMm - bw),
      radiusMm: Math.max(0, r - half),
      widthMmStroke: bw,
    },
  };
}

export function buildCardScene({
  template,
  side = 'front',
  student,
  school,
  assets = {},
  qrMatrices = null,
  measureWidthPt,
  interactivePreview = false,
  includeGuides = false,
  isPlaceholderHelperText = null,
}) {
  const widthMm = Number(template?.cardSize?.widthMm || 85.6);
  const heightMm = Number(template?.cardSize?.heightMm || 54.0);
  const safeMarginMm = Number(template?.cardSize?.safeMarginMm ?? 3.0);
  const backgroundColor = template?.theme?.backgroundColor || '#FFFFFF';
  const themeFontFamily = template?.theme?.fontFamily || 'Helvetica';
  const themeTextColor = template?.theme?.textColor || '#18181B';

  const rawElements = (side === 'front' ? template?.frontElements : template?.backElements) || [];
  const visibleElements = [...rawElements]
    .filter(
      (el) =>
        el &&
        el.visible !== false &&
        (includeGuides || (!el.isGuide && el.printable !== false))
    )
    .sort((a, b) => (a.zIndex || 1) - (b.zIndex || 1));

  const bgAsset = side === 'front' ? assets.frontBg || null : assets.backBg || null;
  const nodes = [];
  const overflowErrors = [];
  const textFitById = new Map();

  for (const el of visibleElements) {
    const xMm = Number(el.xMm || 0);
    const yMm = Number(el.yMm || 0);
    const wMm = Number(el.widthMm || 0);
    const hMm = Number(el.heightMm || 0);
    const borderRadiusMm = Math.max(0, Number(el.borderRadiusMm || 0));
    const opacity = typeof el.opacity === 'number' ? Math.max(0, Math.min(1, el.opacity)) : 1;
    const rotation = Number(el.rotation || 0);

    if (el.type === 'GROUP') continue;

    // 1. Editable SVG Paths & Bezier Curves (navy wave header, yellow curved divider, light blue waves, curved footer)
    if (el.type === 'SVG_PATH' || el.type === 'CURVE') {
      const rawPath =
        el.pathData ||
        (el.type === 'CURVE' && Array.isArray(el.controlPoints)
          ? buildCurvePathFromControlPoints(el.controlPoints, wMm, hMm)
          : '');
      const pathData = sanitizeSvgPathData(rawPath);
      if (pathData) {
        const vb = parseViewBox(el.pathViewBox) || { x: 0, y: 0, w: wMm || 1, h: hMm || 1 };
        nodes.push({
          id: el.id,
          type: el.type,
          kind: 'svg_path',
          xMm,
          yMm,
          widthMm: wMm,
          heightMm: hMm,
          rotation,
          pathData,
          viewBox: vb,
          fill:
            el.backgroundColor ||
            (el.type === 'SVG_PATH' && !el.strokeColor ? el.color || '' : ''),
          strokeColor: el.strokeColor || (el.type === 'CURVE' ? el.color || '' : ''),
          strokeWidthMm: Number(el.strokeWidthMm ?? (el.type === 'CURVE' ? 0.6 : 0)),
          opacity,
          controlPoints: Array.isArray(el.controlPoints) ? el.controlPoints : null,
        });
      }
      continue;
    }

    // 2. Crisp Vector Icons (globe, phone, mail, location pin, etc.)
    if (el.type === 'ICON') {
      const iconDef = VECTOR_ICONS[el.iconName] || VECTOR_ICONS.info;
      nodes.push({
        id: el.id,
        type: el.type,
        kind: 'icon',
        iconName: el.iconName || 'info',
        iconDef,
        xMm,
        yMm,
        widthMm: wMm,
        heightMm: hMm,
        rotation,
        color: el.color || el.strokeColor || '#FFFFFF',
        opacity,
      });
      continue;
    }

    // 3. Gradient Rectangle
    if (el.type === 'GRADIENT' && el.fillGradient) {
      nodes.push({
        id: el.id,
        type: el.type,
        kind: 'gradient',
        xMm,
        yMm,
        widthMm: wMm,
        heightMm: hMm,
        borderRadiusMm,
        rotation,
        gradient: {
          angle: Number(el.fillGradient.angle ?? 180),
          from: el.fillGradient.from || el.backgroundColor || '#0F2B4E',
          to: el.fillGradient.to || '#193B5C',
        },
        opacity,
      });
      continue;
    }

    // 4. Card Background
    if (el.type === 'BACKGROUND') {
      if (el.backgroundColor) {
        nodes.push({
          id: el.id,
          type: el.type,
          kind: 'shape',
          shape: 'rect',
          xMm,
          yMm,
          widthMm: wMm,
          heightMm: hMm,
          borderRadiusMm: 0,
          rotation: 0,
          fill: el.backgroundColor,
          strokeColor: '',
          strokeWidthMm: 0,
          opacity,
          isGuide: Boolean(el.isGuide),
        });
      }
      continue;
    }

    // 5. Generic Image Layer
    if (el.type === 'IMAGE') {
      const layerSrc =
        assets.layerImages instanceof Map
          ? assets.layerImages.get(el.id) || (el.assetRef ? assets.layerImages.get(el.assetRef) : null) || null
          : el.assetUrl && assets.resolveUrl
          ? assets.resolveUrl(el.assetUrl)
          : null;
      const crop = el.crop || { x: 0, y: 0, width: 1, height: 1 };
      nodes.push({
        id: el.id,
        type: el.type,
        kind: 'image',
        role: 'layer_image',
        src: layerSrc,
        fitMode: 'contain',
        crop,
        frame: computeInsetFrame(xMm, yMm, wMm, hMm, borderRadiusMm, 0),
        xMm,
        yMm,
        widthMm: wMm,
        heightMm: hMm,
        borderRadiusMm,
        rotation,
        opacity,
        isGuide: Boolean(el.isGuide),
        label: el.label || el.name || 'Image',
      });
      continue;
    }

    // 6. School Logo (single replaceable image asset — never vectorized internally)
    if (el.type === 'SCHOOL_LOGO') {
      if (assets.logo) {
        nodes.push({
          id: el.id,
          type: el.type,
          kind: 'image',
          role: 'logo',
          src: assets.logo,
          fitMode: 'contain',
          frame: computeInsetFrame(xMm, yMm, wMm, hMm, borderRadiusMm, 0),
          xMm,
          yMm,
          widthMm: wMm,
          heightMm: hMm,
          borderRadiusMm,
          rotation,
          opacity,
          label: 'School Logo',
        });
      } else {
        nodes.push({
          id: el.id,
          type: el.type,
          kind: 'logo_fallback',
          xMm,
          yMm,
          widthMm: wMm,
          heightMm: hMm,
          borderRadiusMm: Math.max(0.5, borderRadiusMm),
          rotation,
          opacity,
          text: (school?.code || 'GT').slice(0, 3),
        });
      }
      continue;
    }

    // 7. Signature & Stamp (never auto-reused from reference cards)
    if (el.type === 'SCHOOL_SIGNATURE' || el.type === 'SIGNATURE') {
      if (assets.signature) {
        nodes.push({
          id: el.id,
          type: el.type,
          kind: 'image',
          role: 'signature',
          src: assets.signature,
          fitMode: 'contain',
          frame: computeInsetFrame(xMm, yMm, wMm, hMm, 0, 0),
          xMm,
          yMm,
          widthMm: wMm,
          heightMm: hMm,
          borderRadiusMm: 0,
          rotation,
          opacity,
          label: 'Principal Signature',
        });
      } else if (interactivePreview) {
        nodes.push({
          id: el.id,
          type: el.type,
          kind: 'placeholder_box',
          xMm,
          yMm,
          widthMm: wMm,
          heightMm: hMm,
          borderRadiusMm: 0,
          text: 'Signature',
          rounded: false,
        });
      }
      continue;
    }

    if (el.type === 'SCHOOL_STAMP' || el.type === 'STAMP') {
      if (assets.stamp) {
        nodes.push({
          id: el.id,
          type: el.type,
          kind: 'image',
          role: 'stamp',
          src: assets.stamp,
          fitMode: 'contain',
          frame: computeInsetFrame(xMm, yMm, wMm, hMm, 0, 0),
          xMm,
          yMm,
          widthMm: wMm,
          heightMm: hMm,
          borderRadiusMm: 0,
          rotation,
          opacity,
          label: 'School Stamp',
        });
      } else if (interactivePreview) {
        nodes.push({
          id: el.id,
          type: el.type,
          kind: 'placeholder_box',
          xMm,
          yMm,
          widthMm: wMm,
          heightMm: hMm,
          borderRadiusMm: Math.min(wMm, hMm) / 2,
          text: 'Stamp',
          rounded: true,
        });
      }
      continue;
    }

    // 8. Dynamic Student Photo & Configurable Frame (rect / rounded / circle)
    if (el.type === 'STUDENT_PHOTO') {
      const borderColor = el.strokeColor || '#52525B';
      const borderWidthMm = el.strokeWidthMm !== undefined && el.strokeWidthMm !== null ? Number(el.strokeWidthMm) : 0.25;
      const effectiveRadius =
        el.photoShape === 'circle'
          ? Math.min(wMm, hMm) / 2
          : el.photoShape === 'rect'
          ? 0
          : borderRadiusMm;
      const frame = computeInsetFrame(xMm, yMm, wMm, hMm, effectiveRadius, borderWidthMm);
      nodes.push({
        id: el.id,
        type: el.type,
        kind: 'image',
        role: 'photo',
        src: assets.photo || null,
        fitMode: el.photoFit === 'contain' ? 'contain' : 'cover',
        photoZoom: Math.max(1, Math.min(3, Number(el.photoZoom || 1))),
        photoOffsetX: Math.max(-0.5, Math.min(0.5, Number(el.photoOffsetX || 0))),
        photoOffsetY: Math.max(-0.5, Math.min(0.5, Number(el.photoOffsetY || 0))),
        frame,
        borderColor,
        borderWidthMm,
        backgroundColor: el.backgroundColor || '#FFFFFF',
        xMm,
        yMm,
        widthMm: wMm,
        heightMm: hMm,
        borderRadiusMm: effectiveRadius,
        rotation,
        opacity,
        label: student?.fullName || 'Student Photo',
      });
      continue;
    }

    const textContent = resolveElementText(el, student, school, {
      isPreview: interactivePreview,
      isPlaceholderHelperText,
    });

    // 9. Vector QR Code (safe student identifier only — never Aadhaar/DOB/phone/address!)
    if (el.type === 'QR_CODE') {
      const payload = textContent || '';
      const preMatrix =
        qrMatrices instanceof Map ? qrMatrices.get(payload) || null : null;
      const matrix = buildQrDisplayMatrix(payload || 'GURUTRACK', preMatrix);
      nodes.push({
        id: el.id,
        type: el.type,
        kind: 'qr_code',
        xMm,
        yMm,
        widthMm: wMm,
        heightMm: hMm,
        rotation,
        opacity,
        color: el.color || '#091315',
        backgroundColor: el.backgroundColor || '#FFFFFF',
        matrix,
        payload,
      });
      continue;
    }

    // 10. Real Code 128B Barcode (scannable vector bars!)
    if (el.type === 'BARCODE') {
      const payload = textContent || '';
      const encoded = encodeCode128B(payload || 'ID');
      nodes.push({
        id: el.id,
        type: el.type,
        kind: 'barcode',
        xMm,
        yMm,
        widthMm: wMm,
        heightMm: hMm,
        rotation,
        opacity,
        color: el.color || '#091315',
        backgroundColor: el.backgroundColor || '#FFFFFF',
        encoded,
        showText: el.showLabel !== false,
      });
      continue;
    }

    // 11. Geometric Shapes & Borders
    if (SHAPE_TYPES.has(el.type) || (el.type === 'BADGE' && el.svgShape)) {
      const shape =
        el.type === 'CIRCLE' || el.type === 'ELLIPSE' || el.svgShape === 'circle'
          ? 'circle'
          : el.type === 'LINE' || el.svgShape === 'line'
          ? 'line'
          : el.type === 'POLYGON'
          ? 'polygon'
          : 'rect';
      const strokeWidthMm = Math.max(0, Number(el.strokeWidthMm || 0));
      const effectiveRadius =
        el.type === 'ROUNDED_RECTANGLE' ? Math.max(0.8, borderRadiusMm) : borderRadiusMm;
      nodes.push({
        id: el.id,
        type: el.type,
        kind: 'shape',
        shape,
        xMm,
        yMm,
        widthMm: wMm,
        heightMm: hMm,
        borderRadiusMm: effectiveRadius,
        rotation,
        points: shape === 'polygon' ? sanitizePolygonPoints(el.points) : '',
        fill: el.backgroundColor || '',
        strokeColor: shape === 'line' ? el.strokeColor || el.color || '#091315' : el.strokeColor || '',
        strokeWidthMm:
          shape === 'line' ? Math.max(0.15, strokeWidthMm || Math.min(wMm, hMm) || 0.26) : strokeWidthMm,
        frame: computeInsetFrame(xMm, yMm, wMm, hMm, effectiveRadius, strokeWidthMm),
        opacity,
      });
      if (!textContent) continue;
    } else if (el.backgroundColor) {
      nodes.push({
        id: `${el.id}__bg`,
        type: el.type,
        kind: 'shape',
        shape: 'rect',
        xMm,
        yMm,
        widthMm: wMm,
        heightMm: hMm,
        borderRadiusMm,
        rotation,
        fill: el.backgroundColor,
        strokeColor: '',
        strokeWidthMm: 0,
        opacity,
      });
    }

    if (IMAGE_ASSET_TYPES.has(el.type)) continue;
    if (['BADGE', 'HEADER', 'FOOTER'].includes(el.type) && !textContent) continue;
    if (!textContent) continue;

    // 12. Editable Text / Static Text / Dynamic Field
    const elFontFamily = el.fontFamily || themeFontFamily;
    const fontWeight = el.fontWeight === 'bold' ? 'bold' : 'normal';
    const fontStyle = el.fontStyle === 'italic' ? 'italic' : 'normal';
    const lhRatio = Math.max(0.9, Math.min(2.5, Number(el.lineHeight || LINE_HEIGHT_RATIO)));
    const effectiveHeightMm = computeEffectiveBoxHeightMm(el, visibleElements);
    const shouldAutoFit = el.autoFit !== false;

    const measurer = (str, pt) =>
      measureWidthPt(str, pt, {
        fontFamily: elFontFamily,
        fontWeight,
        fontStyle,
        text: str,
      });

    const fit = shouldAutoFit
      ? fitTextToBox({
          text: textContent,
          widthMm: wMm,
          heightMm: effectiveHeightMm,
          fontSizePt: el.fontSizePt || 8,
          minFontSizePt: el.minFontSizePt ?? 5,
          lineHeightRatio: lhRatio,
          allowWrap: el.allowWrap !== false,
          measureWidthPt: measurer,
        })
      : {
          fits: true,
          fittedFontSizePt: Number(el.fontSizePt || 8),
          lines: String(textContent).replace(/\r\n/g, '\n').split('\n'),
          lineHeightPt: Number(el.fontSizePt || 8) * lhRatio,
          overflowReason: '',
        };

    textFitById.set(el.id, fit);
    if (!fit.fits && FIT_CHECK_TYPES.has(el.type)) {
      overflowErrors.push({
        elementId: el.id,
        side,
        label: el.label || el.name || el.fieldKey || el.type,
        reason: fit.overflowReason,
      });
    }

    const lineHeightMm = ptToMm(fit.lineHeightPt);
    const fontSizeMm = ptToMm(fit.fittedFontSizePt);
    const totalTextHMm = fit.lines.length * lineHeightMm;
    const isBar = ['HEADER_TEXT', 'FOOTER_TEXT', 'HEADER', 'FOOTER', 'BADGE'].includes(el.type);
    const startYMm = isBar ? yMm + Math.max(0.15, (hMm - totalTextHMm) / 2) : yMm;

    const align = el.align === 'center' || el.align === 'right' ? el.align : 'left';
    const anchorXMm =
      align === 'center'
        ? xMm + wMm / 2
        : align === 'right'
        ? xMm + wMm - TEXT_PAD_MM
        : xMm + TEXT_PAD_MM;

    const lines = fit.lines.map((line, idx) => {
      const topYMm = startYMm + idx * lineHeightMm;
      return {
        text: line,
        topYMm,
        baselineYMm: topYMm + lineHeightMm * BASELINE_ASCENT_RATIO,
        anchorXMm,
      };
    });

    nodes.push({
      id: el.id,
      type: el.type,
      kind: 'text',
      xMm,
      yMm,
      widthMm: wMm,
      heightMm: hMm,
      rotation,
      textLeftMm: xMm + TEXT_PAD_MM,
      textWidthMm: Math.max(1, wMm - TEXT_PAD_MM * 2),
      align,
      color: el.color || themeTextColor,
      fontFamily: elFontFamily,
      fontWeight,
      fontStyle,
      letterSpacing: Number(el.letterSpacing || 0),
      fontSizePt: fit.fittedFontSizePt,
      fontSizeMm,
      lineHeightPt: fit.lineHeightPt,
      lineHeightMm,
      opacity,
      fits: fit.fits,
      overflowReason: fit.overflowReason,
      lines,
    });
  }

  return {
    side,
    cardSize: { widthMm, heightMm, safeMarginMm },
    backgroundColor,
    backgroundAsset: bgAsset,
    nodes,
    overflowErrors,
    textFitById,
    collisions: detectElementCollisions(visibleElements),
  };
}

function escapeXml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function roundedRectPathD(x, y, w, h, r) {
  const cr = Math.max(0, Math.min(r, w / 2, h / 2));
  if (cr <= 0.001) {
    return `M${x},${y} h${w} v${h} h${-w} Z`;
  }
  return [
    `M${x + cr},${y}`,
    `h${w - cr * 2}`,
    `a${cr},${cr} 0 0 1 ${cr},${cr}`,
    `v${h - cr * 2}`,
    `a${cr},${cr} 0 0 1 ${-cr},${cr}`,
    `h${-(w - cr * 2)}`,
    `a${cr},${cr} 0 0 1 ${-cr},${-cr}`,
    `v${-(h - cr * 2)}`,
    `a${cr},${cr} 0 0 1 ${cr},${-cr}`,
    'Z',
  ].join(' ');
}

function wrapRotation(node, innerSvg) {
  if (!node.rotation || Math.abs(node.rotation) < 0.01) return innerSvg;
  const cx = node.xMm + node.widthMm / 2;
  const cy = node.yMm + node.heightMm / 2;
  return `<g transform="rotate(${node.rotation} ${cx} ${cy})">${innerSvg}</g>`;
}

export function renderSceneToSvg(
  scene,
  { includeXmlDecl = false, widthPx = null, heightPx = null, showOuterBorder = true } = {}
) {
  const { widthMm, heightMm } = scene.cardSize;
  const defs = [];
  const body = [];

  const cardClipId = `card-clip-${scene.side}`;
  defs.push(
    `<clipPath id="${cardClipId}"><rect x="0" y="0" width="${widthMm}" height="${heightMm}"/></clipPath>`
  );

  body.push(`<rect x="0" y="0" width="${widthMm}" height="${heightMm}" fill="${escapeXml(scene.backgroundColor)}"/>`);

  if (scene.backgroundAsset && typeof scene.backgroundAsset === 'string') {
    body.push(
      `<image href="${escapeXml(scene.backgroundAsset)}" x="0" y="0" width="${widthMm}" height="${heightMm}" preserveAspectRatio="none"/>`
    );
  }

  let clipCounter = 0;
  for (const node of scene.nodes) {
    const opAttr = node.opacity < 0.999 ? ` opacity="${node.opacity.toFixed(3)}"` : '';

    if (node.kind === 'svg_path') {
      const vb = node.viewBox;
      const sx = node.widthMm / vb.w;
      const sy = node.heightMm / vb.h;
      const tx = node.xMm - vb.x * sx;
      const ty = node.yMm - vb.y * sy;
      const fill = node.fill ? `fill="${escapeXml(node.fill)}"` : 'fill="none"';
      const stroke =
        node.strokeColor && node.strokeWidthMm > 0
          ? ` stroke="${escapeXml(node.strokeColor)}" stroke-width="${(node.strokeWidthMm / Math.max(0.01, (sx + sy) / 2)).toFixed(3)}" stroke-linecap="round" stroke-linejoin="round"`
          : '';
      body.push(
        wrapRotation(
          node,
          `<g transform="translate(${tx.toFixed(3)} ${ty.toFixed(3)}) scale(${sx.toFixed(5)} ${sy.toFixed(5)})"${opAttr}><path d="${escapeXml(node.pathData)}" ${fill}${stroke}/></g>`
        )
      );
      continue;
    }

    if (node.kind === 'icon') {
      const def = node.iconDef;
      const sx = node.widthMm / def.viewBox;
      const sy = node.heightMm / def.viewBox;
      const color = escapeXml(node.color);
      const inner = def.paths
        .map((d) =>
          def.mode === 'fill'
            ? `<path d="${d}" fill="${color}"/>`
            : `<path d="${d}" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`
        )
        .join('');
      body.push(
        wrapRotation(
          node,
          `<g transform="translate(${node.xMm.toFixed(3)} ${node.yMm.toFixed(3)}) scale(${sx.toFixed(5)} ${sy.toFixed(5)})"${opAttr}>${inner}</g>`
        )
      );
      continue;
    }

    if (node.kind === 'gradient') {
      const gradId = `grad-${scene.side}-${clipCounter++}`;
      const rad = (node.gradient.angle * Math.PI) / 180;
      const x1 = (50 - Math.sin(rad) * 50).toFixed(1);
      const y1 = (50 - Math.cos(rad) * 50).toFixed(1);
      const x2 = (50 + Math.sin(rad) * 50).toFixed(1);
      const y2 = (50 + Math.cos(rad) * 50).toFixed(1);
      defs.push(
        `<linearGradient id="${gradId}" x1="${x1}%" y1="${y1}%" x2="${x2}%" y2="${y2}%"><stop offset="0%" stop-color="${escapeXml(node.gradient.from)}"/><stop offset="100%" stop-color="${escapeXml(node.gradient.to)}"/></linearGradient>`
      );
      body.push(
        wrapRotation(
          node,
          `<rect x="${node.xMm}" y="${node.yMm}" width="${node.widthMm}" height="${node.heightMm}" rx="${node.borderRadiusMm || 0}" ry="${node.borderRadiusMm || 0}" fill="url(#${gradId})"${opAttr}/>`
        )
      );
      continue;
    }

    if (node.kind === 'shape') {
      let chunk = '';
      if (node.shape === 'circle') {
        const cx = node.xMm + node.widthMm / 2;
        const cy = node.yMm + node.heightMm / 2;
        const sw = node.strokeWidthMm || 0;
        const rx = Math.max(0.05, (node.widthMm - sw) / 2);
        const ry = Math.max(0.05, (node.heightMm - sw) / 2);
        const fill = node.fill ? `fill="${escapeXml(node.fill)}"` : 'fill="none"';
        const stroke =
          node.strokeColor && sw > 0
            ? ` stroke="${escapeXml(node.strokeColor)}" stroke-width="${sw}"`
            : '';
        chunk = `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" ${fill}${stroke}${opAttr}/>`;
      } else if (node.shape === 'polygon' && node.points) {
        const fill = node.fill ? `fill="${escapeXml(node.fill)}"` : 'fill="none"';
        const sw = node.strokeWidthMm || 0;
        const stroke =
          node.strokeColor && sw > 0
            ? ` stroke="${escapeXml(node.strokeColor)}" stroke-width="${sw}"`
            : '';
        chunk = `<polygon points="${escapeXml(node.points)}" ${fill}${stroke}${opAttr}/>`;
      } else if (node.shape === 'line') {
        const sw = Math.max(0.15, node.strokeWidthMm || 0.26);
        const color = escapeXml(node.strokeColor || '#091315');
        if (node.widthMm >= node.heightMm) {
          const ly = node.yMm + node.heightMm / 2;
          chunk = `<line x1="${node.xMm}" y1="${ly}" x2="${node.xMm + node.widthMm}" y2="${ly}" stroke="${color}" stroke-width="${sw}"${opAttr}/>`;
        } else {
          const lx = node.xMm + node.widthMm / 2;
          chunk = `<line x1="${lx}" y1="${node.yMm}" x2="${lx}" y2="${node.yMm + node.heightMm}" stroke="${color}" stroke-width="${sw}"${opAttr}/>`;
        }
      } else {
        const sw = node.strokeWidthMm || 0;
        const parts = [];
        if (node.fill) {
          parts.push(
            `<rect x="${node.xMm}" y="${node.yMm}" width="${node.widthMm}" height="${node.heightMm}" rx="${node.borderRadiusMm || 0}" ry="${node.borderRadiusMm || 0}" fill="${escapeXml(node.fill)}"${opAttr}/>`
          );
        }
        if (node.strokeColor && sw > 0) {
          const s = node.frame.stroke;
          parts.push(
            `<rect x="${s.xMm}" y="${s.yMm}" width="${s.widthMm}" height="${s.heightMm}" rx="${s.radiusMm}" ry="${s.radiusMm}" fill="none" stroke="${escapeXml(node.strokeColor)}" stroke-width="${sw}"${opAttr}/>`
          );
        }
        chunk = parts.join('');
      }
      if (chunk) body.push(wrapRotation(node, chunk));
      continue;
    }

    if (node.kind === 'image') {
      const f = node.frame;
      const inner = f.inner;
      const clipId = `clip-${scene.side}-${clipCounter++}`;
      defs.push(
        `<clipPath id="${clipId}"><path d="${roundedRectPathD(inner.xMm, inner.yMm, inner.widthMm, inner.heightMm, inner.radiusMm)}"/></clipPath>`
      );
      const parts = [];
      if (node.src && typeof node.src === 'string') {
        const zoom = node.photoZoom || 1;
        const dw = inner.widthMm * zoom;
        const dh = inner.heightMm * zoom;
        const dx = inner.xMm - (dw - inner.widthMm) / 2 + (node.photoOffsetX || 0) * inner.widthMm;
        const dy = inner.yMm - (dh - inner.heightMm) / 2 + (node.photoOffsetY || 0) * inner.heightMm;
        const par = node.fitMode === 'cover' ? 'xMidYMid slice' : 'xMidYMid meet';
        parts.push(
          `<image href="${escapeXml(node.src)}" x="${dx}" y="${dy}" width="${dw}" height="${dh}" preserveAspectRatio="${par}" clip-path="url(#${clipId})"${opAttr}/>`
        );
      } else if (node.role === 'photo' && node.backgroundColor) {
        parts.push(
          `<rect x="${inner.xMm}" y="${inner.yMm}" width="${inner.widthMm}" height="${inner.heightMm}" rx="${inner.radiusMm}" ry="${inner.radiusMm}" fill="${escapeXml(node.backgroundColor)}"${opAttr}/>`
        );
      }
      if (node.role === 'photo' && node.borderWidthMm > 0) {
        const s = f.stroke;
        parts.push(
          `<rect x="${s.xMm}" y="${s.yMm}" width="${s.widthMm}" height="${s.heightMm}" rx="${s.radiusMm}" ry="${s.radiusMm}" fill="none" stroke="${escapeXml(node.borderColor)}" stroke-width="${node.borderWidthMm}"${opAttr}/>`
        );
      }
      body.push(wrapRotation(node, parts.join('')));
      continue;
    }

    if (node.kind === 'qr_code') {
      const m = node.matrix;
      const dim = m.length;
      const pad = Math.min(node.widthMm, node.heightMm) * 0.04;
      const cell = (Math.min(node.widthMm, node.heightMm) - pad * 2) / dim;
      const ox = node.xMm + (node.widthMm - cell * dim) / 2;
      const oy = node.yMm + (node.heightMm - cell * dim) / 2;
      const rects = [
        `<rect x="${node.xMm}" y="${node.yMm}" width="${node.widthMm}" height="${node.heightMm}" fill="${escapeXml(node.backgroundColor)}"${opAttr}/>`,
      ];
      for (let r = 0; r < dim; r += 1) {
        for (let c = 0; c < dim; c += 1) {
          if (m[r][c]) {
            rects.push(
              `<rect x="${(ox + c * cell).toFixed(3)}" y="${(oy + r * cell).toFixed(3)}" width="${(cell + 0.02).toFixed(3)}" height="${(cell + 0.02).toFixed(3)}" fill="${escapeXml(node.color)}"${opAttr}/>`
            );
          }
        }
      }
      body.push(wrapRotation(node, rects.join('')));
      continue;
    }

    if (node.kind === 'barcode') {
      const enc = node.encoded;
      const labelH = node.showText ? Math.min(2.6, node.heightMm * 0.28) : 0;
      const barH = Math.max(2, node.heightMm - labelH - 0.5);
      const quietX = node.widthMm * 0.04;
      const usableW = Math.max(4, node.widthMm - quietX * 2);
      const modW = usableW / Math.max(1, enc.totalModules);
      const parts = [
        `<rect x="${node.xMm}" y="${node.yMm}" width="${node.widthMm}" height="${node.heightMm}" fill="${escapeXml(node.backgroundColor)}"${opAttr}/>`,
      ];
      for (const [start, width] of enc.bars) {
        parts.push(
          `<rect x="${(node.xMm + quietX + start * modW).toFixed(3)}" y="${(node.yMm + 0.2).toFixed(3)}" width="${(width * modW + 0.01).toFixed(3)}" height="${barH.toFixed(3)}" fill="${escapeXml(node.color)}"${opAttr}/>`
        );
      }
      if (node.showText) {
        const fs = Math.max(1.4, labelH * 0.72);
        parts.push(
          `<text x="${(node.xMm + node.widthMm / 2).toFixed(3)}" y="${(node.yMm + node.heightMm - 0.35).toFixed(3)}" text-anchor="middle" font-family="Arial, sans-serif" font-weight="700" font-size="${fs.toFixed(2)}" fill="${escapeXml(node.color)}"${opAttr}>${escapeXml(enc.text)}</text>`
        );
      }
      body.push(wrapRotation(node, parts.join('')));
      continue;
    }

    if (node.kind === 'logo_fallback') {
      const sw = 0.21;
      const fs = Math.max(1.5, Math.min(node.widthMm, node.heightMm) * 0.34);
      body.push(
        `<rect x="${node.xMm + sw / 2}" y="${node.yMm + sw / 2}" width="${node.widthMm - sw}" height="${node.heightMm - sw}" rx="${node.borderRadiusMm}" fill="#EAE4D4" stroke="#091315" stroke-width="${sw}"${opAttr}/>`
      );
      body.push(
        `<text x="${node.xMm + node.widthMm / 2}" y="${node.yMm + node.heightMm / 2 + fs * 0.34}" text-anchor="middle" font-family="Arial, sans-serif" font-weight="700" font-size="${fs}" fill="#091315"${opAttr}>${escapeXml(node.text)}</text>`
      );
      continue;
    }

    if (node.kind === 'text') {
      const anchor =
        node.align === 'center' ? 'middle' : node.align === 'right' ? 'end' : 'start';
      const weight = node.fontWeight === 'bold' ? '700' : '400';
      const styleAttr = node.fontStyle === 'italic' ? ' font-style="italic"' : '';
      const lsAttr = node.letterSpacing ? ` letter-spacing="${(node.letterSpacing * PT_TO_MM).toFixed(3)}"` : '';
      const fill = escapeXml(node.color);
      const tLines = [];
      for (const line of node.lines) {
        if (!line.text) continue;
        const fontCss = escapeXml(resolvePreviewFontCss(node.fontFamily, line.text));
        tLines.push(
          `<text x="${line.anchorXMm.toFixed(3)}" y="${line.baselineYMm.toFixed(3)}" text-anchor="${anchor}" dominant-baseline="alphabetic" font-family="${fontCss}" font-weight="${weight}"${styleAttr}${lsAttr} font-size="${node.fontSizeMm.toFixed(3)}" fill="${fill}"${opAttr}>${escapeXml(line.text)}</text>`
        );
      }
      if (tLines.length > 0) body.push(wrapRotation(node, tLines.join('')));
    }
  }

  if (showOuterBorder) {
    body.push(
      `<rect x="0.08" y="0.08" width="${widthMm - 0.16}" height="${heightMm - 0.16}" fill="none" stroke="#D4D4D8" stroke-width="0.16"/>`
    );
  }

  const wAttr = widthPx ? `${widthPx}` : `${widthMm}mm`;
  const hAttr = heightPx ? `${heightPx}` : `${heightMm}mm`;
  const xmlDecl = includeXmlDecl ? '<?xml version="1.0" encoding="UTF-8"?>\n' : '';
  return `${xmlDecl}<svg xmlns="http://www.w3.org/2000/svg" width="${wAttr}" height="${hAttr}" viewBox="0 0 ${widthMm} ${heightMm}">\n  <defs>${defs.join('')}</defs>\n  <g clip-path="url(#${cardClipId})">\n    ${body.join('\n    ')}\n  </g>\n</svg>`;
}
