import crypto from 'crypto';
import { AppError } from '../middleware/errorHandler.js';
import {
  validateAndNormalizeImage,
  generateSafeStorageKey,
  isSafeHexColor,
} from './fileValidation.js';
import {
  matchPlaceholderBinding,
  isSignatureOrStampLabel,
  isSchoolEmailText,
  isSchoolAddressHint,
} from './placeholderRules.js';

const MAX_SVG_BYTES = 2 * 1024 * 1024;
const MAX_SVG_ELEMENTS = 150;

function decodeXmlEntities(str) {
  return String(str || '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_m, dec) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&amp;/g, '&');
}

function parseAttributes(attrString) {
  const attrs = {};
  const attrRegex = /([a-zA-Z_:][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let match;
  while ((match = attrRegex.exec(attrString)) !== null) {
    attrs[match[1].toLowerCase()] = decodeXmlEntities(match[2] ?? match[3] ?? '');
  }
  return attrs;
}

function parseStyleString(styleStr) {
  const out = {};
  if (!styleStr) return out;
  for (const part of String(styleStr).split(';')) {
    const idx = part.indexOf(':');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim().toLowerCase();
    const val = part.slice(idx + 1).trim();
    if (key && val) out[key] = val;
  }
  return out;
}

function normalizeColor(raw, fallback = '') {
  if (!raw) return fallback;
  const trimmed = String(raw).trim().toLowerCase();
  if (trimmed === 'none' || trimmed === 'transparent') return '';
  if (isSafeHexColor(trimmed)) return trimmed;
  const named = {
    black: '#000000',
    white: '#FFFFFF',
    red: '#DC2626',
    blue: '#2563EB',
    green: '#059669',
    gray: '#71717A',
    grey: '#71717A',
    yellow: '#EAB308',
    orange: '#EA580C',
  };
  if (named[trimmed]) return named[trimmed];
  const rgbMatch = trimmed.match(/^rgb\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*\)$/);
  if (rgbMatch) {
    const toHex = (n) => Math.max(0, Math.min(255, Number(n))).toString(16).padStart(2, '0');
    return `#${toHex(rgbMatch[1])}${toHex(rgbMatch[2])}${toHex(rgbMatch[3])}`;
  }
  return fallback;
}

function parseNum(raw, fallback = 0) {
  if (raw === undefined || raw === null || raw === '') return fallback;
  const n = parseFloat(String(raw));
  return Number.isFinite(n) ? n : fallback;
}

function round1(val) {
  return Math.round(val * 10) / 10;
}

/**
 * Validates and parses a layered SVG upload into independent GuruTrack template layers.
 * Strictly rejects active content (scripts, event handlers, foreignObject, external URLs).
 * Honestly reports flattening or unsupported SVG features so the Principal can decide
 * whether to rebuild overlays manually over a locked visual guide.
 */
export async function parseSafeLayeredSvg({
  buffer,
  widthMm,
  heightMm,
  schoolId,
  storage,
}) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new AppError(400, 'SVG file is empty.', 'EMPTY_FILE');
  }
  if (buffer.length > MAX_SVG_BYTES) {
    throw new AppError(400, 'SVG file exceeds the 2 MB size limit.', 'FILE_TOO_LARGE');
  }
  if (buffer.includes(0x00)) {
    throw new AppError(400, 'Invalid SVG content (binary data detected).', 'INVALID_SVG');
  }

  const raw = buffer.toString('utf8').replace(/^\uFEFF/, '');
  const lower = raw.toLowerCase();

  // Confirm root is an SVG element
  if (!/<svg[\s>]/i.test(raw)) {
    throw new AppError(400, 'Uploaded file does not contain a valid <svg> root.', 'INVALID_SVG');
  }

  // Strictly reject dangerous active/external SVG constructs
  const forbiddenChecks = [
    [/<!doctype/i, 'DOCTYPE declarations are not allowed in SVG imports.'],
    [/<!entity/i, 'XML entity declarations are not allowed in SVG imports.'],
    [/<script[\s>]/i, 'Scripts are forbidden in SVG imports.'],
    [/<foreignobject[\s>]/i, 'foreignObject elements are forbidden in SVG imports.'],
    [/<iframe[\s>]/i, 'iframe elements are forbidden in SVG imports.'],
    [/<object[\s>]/i, 'object elements are forbidden in SVG imports.'],
    [/<embed[\s>]/i, 'embed elements are forbidden in SVG imports.'],
    [/<animate/i, 'Animation elements are not permitted in SVG imports.'],
    [/<set[\s>]/i, 'SVG <set> elements are not permitted.'],
    [/\bon[a-z]{2,}\s*=/i, 'Inline event handlers (e.g. onload/onclick) are forbidden in SVG imports.'],
    [/javascript\s*:/i, 'javascript: URIs are forbidden in SVG imports.'],
    [/vbscript\s*:/i, 'vbscript: URIs are forbidden in SVG imports.'],
  ];
  for (const [pattern, msg] of forbiddenChecks) {
    if (pattern.test(raw)) {
      throw new AppError(400, `Unsafe SVG rejected: ${msg}`, 'UNSAFE_SVG');
    }
  }

  // Reject external references in href/xlink:href/url()
  const hrefRegex = /(?:xlink:)?href\s*=\s*(?:"([^"]*)"|'([^']*)')/gi;
  let hrefMatch;
  while ((hrefMatch = hrefRegex.exec(raw)) !== null) {
    const val = (hrefMatch[1] ?? hrefMatch[2] ?? '').trim();
    if (!val || val.startsWith('#')) continue;
    if (/^data:image\/(png|jpeg|jpg|webp);base64,/i.test(val)) continue;
    throw new AppError(
      400,
      'Unsafe SVG rejected: external href references (http/https/file/non-image data URIs) are forbidden.',
      'UNSAFE_SVG_EXTERNAL_REF'
    );
  }
  if (/url\(\s*['"]?\s*(?:https?:|\/\/|file:|data:)/i.test(raw)) {
    throw new AppError(
      400,
      'Unsafe SVG rejected: external url() references are not permitted.',
      'UNSAFE_SVG_EXTERNAL_REF'
    );
  }

  // Extract SVG viewBox or width/height
  const svgTagMatch = raw.match(/<svg([^>]*)>/i);
  const svgAttrs = svgTagMatch ? parseAttributes(svgTagMatch[1]) : {};
  let vbX = 0;
  let vbY = 0;
  let vbW = parseNum(svgAttrs.width, widthMm);
  let vbH = parseNum(svgAttrs.height, heightMm);
  if (svgAttrs.viewbox) {
    const nums = svgAttrs.viewbox.trim().split(/[\s,]+/).map(Number);
    if (nums.length === 4 && nums.every(Number.isFinite) && nums[2] > 0 && nums[3] > 0) {
      [vbX, vbY, vbW, vbH] = nums;
    }
  }
  if (vbW <= 0) vbW = widthMm;
  if (vbH <= 0) vbH = heightMm;

  // Detect natural orientation from SVG viewBox so portrait cards are NEVER squashed into landscape!
  const detectedOrientation = vbH > vbW * 1.05 ? 'portrait' : 'landscape';
  let targetW = widthMm;
  let targetH = heightMm;
  if (
    (detectedOrientation === 'portrait' && targetW > targetH) ||
    (detectedOrientation === 'landscape' && targetH > targetW)
  ) {
    targetW = heightMm;
    targetH = widthMm;
  }

  // Uniform scaling preserves original aspect ratio (circles stay round, photos never stretch!)
  const uniformScale = Math.min(targetW / vbW, targetH / vbH);
  const offsetX = (targetW - vbW * uniformScale) / 2;
  const offsetY = (targetH - vbH * uniformScale) / 2;
  const scaleX = uniformScale;
  const scaleY = uniformScale;
  const avgScale = uniformScale;
  widthMm = targetW;
  heightMm = targetH;

  const warnings = [];
  const unsupportedCounts = {};
  const bumpUnsupported = (tag) => {
    unsupportedCounts[tag] = (unsupportedCounts[tag] || 0) + 1;
  };

  for (const tag of ['path', 'polygon', 'polyline', 'filter', 'mask', 'clippath', 'lineargradient', 'radialgradient', 'pattern', 'style', 'use']) {
    const matches = lower.match(new RegExp(`<${tag}[\\s>/]`, 'g'));
    if (matches?.length) bumpUnsupported(tag);
  }

  const elements = [];
  let textCount = 0;
  let imageCount = 0;
  let shapeCount = 0;
  let zCounter = 1;

  // Strip comments
  const cleaned = raw.replace(/<!--[\s\S]*?-->/g, '');

  // Parse supported independent elements in document order
  const tokenRegex = /<(text|rect|circle|ellipse|line|image)\b([^>]*?)(?:\/>|>([\s\S]*?)<\/\1>)/gi;
  let m;
  while ((m = tokenRegex.exec(cleaned)) !== null) {
    if (elements.length >= MAX_SVG_ELEMENTS) {
      warnings.push(`Reached maximum layer limit (${MAX_SVG_ELEMENTS}); remaining elements were skipped.`);
      break;
    }
    const tag = m[1].toLowerCase();
    const attrs = parseAttributes(m[2]);
    const style = parseStyleString(attrs.style);
    const id = `svg-${crypto.randomUUID().slice(0, 8)}`;

    if (tag === 'text') {
      const innerRaw = String(m[3] || '')
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ');
      const text = decodeXmlEntities(innerRaw).trim();
      if (!text) continue;

      const xRaw = parseNum(attrs.x, vbX);
      const yRaw = parseNum(attrs.y, vbY);
      const fontSizeUser = parseNum(style['font-size'] ?? attrs['font-size'], 12);
      const fontSizePt = Math.max(4, Math.min(36, round1(fontSizeUser * avgScale * (72 / 25.4))));
      const estW = Math.max(6, Math.min(widthMm, round1(text.length * fontSizePt * 0.352778 * 0.58 + 3)));
      const estH = Math.max(3.5, Math.min(heightMm, round1(fontSizePt * 0.352778 * 1.45)));

      const anchor = (style['text-anchor'] || attrs['text-anchor'] || 'start').toLowerCase();
      let xMm = offsetX + (xRaw - vbX) * scaleX;
      let align = 'left';
      if (anchor === 'middle') {
        xMm -= estW / 2;
        align = 'center';
      } else if (anchor === 'end') {
        xMm -= estW;
        align = 'right';
      }
      const yMm = offsetY + (yRaw - vbY) * scaleY - estH * 0.78;
      const weightVal = String(style['font-weight'] ?? attrs['font-weight'] ?? '').toLowerCase();
      const fontWeight = weightVal === 'bold' || Number(weightVal) >= 600 ? 'bold' : 'normal';
      const color = normalizeColor(style.fill ?? attrs.fill, '#091315') || '#091315';

      // Auto-bind known value placeholders (e.g. "Student full name", "Class / division",
      // "Roll number", "DD / MM / YYYY", "STUDENT PHOTO") instead of saving static text!
      const placeholderBinding = matchPlaceholderBinding(text);
      if (placeholderBinding === '__IGNORE_PLACEHOLDER__') {
        warnings.push(`Skipped instructional placeholder text "${text}" so it never prints on cards.`);
        continue;
      }
      if (placeholderBinding === '__STUDENT_PHOTO__') {
        elements.push({
          id,
          type: 'STUDENT_PHOTO',
          label: 'Student Photo',
          showLabel: false,
          text: '',
          visible: true,
          locked: false,
          isGuide: false,
          xMm: round1(Math.max(0, Math.min(widthMm - 18, xMm - 4))),
          yMm: round1(Math.max(0, Math.min(heightMm - 22, yMm - 8))),
          widthMm: 21,
          heightMm: 27,
          borderRadiusMm: 1.5,
          opacity: 1,
          zIndex: zCounter++,
        });
        warnings.push('Mapped "STUDENT PHOTO" placeholder to an editable STUDENT_PHOTO frame — verify position and size.');
        continue;
      }
      if (placeholderBinding === '__SCHOOL_LOGO__') {
        elements.push({
          id,
          type: 'SCHOOL_LOGO',
          label: 'School Logo',
          showLabel: false,
          text: '',
          visible: true,
          locked: false,
          isGuide: false,
          xMm: round1(Math.max(0, Math.min(widthMm - 10, xMm))),
          yMm: round1(Math.max(0, Math.min(heightMm - 10, yMm))),
          widthMm: 10,
          heightMm: 10,
          borderRadiusMm: 1,
          opacity: 1,
          zIndex: zCounter++,
        });
        warnings.push('Mapped "School Logo" placeholder to a live SCHOOL_LOGO layer.');
        continue;
      }
      if (placeholderBinding) {
        elements.push({
          id,
          type: 'FIELD',
          fieldKey: placeholderBinding,
          label: text.slice(0, 24),
          showLabel: false,
          text: '',
          visible: true,
          locked: false,
          isGuide: false,
          xMm: round1(Math.max(0, Math.min(widthMm - 2, xMm))),
          yMm: round1(Math.max(0, Math.min(heightMm - 2, yMm))),
          widthMm: round1(Math.min(widthMm - Math.max(0, xMm), Math.max(estW, placeholderBinding === 'address' ? 42 : 24))),
          heightMm: round1(Math.min(heightMm, placeholderBinding === 'address' ? Math.max(estH, 10) : estH)),
          fontSizePt,
          fontWeight,
          color,
          backgroundColor: '',
          align,
          borderRadiusMm: 0,
          opacity: Math.max(0, Math.min(1, parseNum(style.opacity ?? attrs.opacity, 1))),
          zIndex: zCounter++,
        });
        warnings.push(`Bound placeholder "${text}" → live student field "${placeholderBinding}".`);
        continue;
      }

      const sigKind = isSignatureOrStampLabel(text);
      if (sigKind === 'signature') {
        elements.push({
          id,
          type: 'CUSTOM_TEXT',
          label: 'Signature Label',
          showLabel: false,
          text: text.slice(0, 80),
          visible: true,
          locked: false,
          isGuide: false,
          role: 'static',
          xMm: round1(Math.max(0, Math.min(widthMm - 2, xMm))),
          yMm: round1(Math.max(0, Math.min(heightMm - 2, yMm))),
          widthMm: round1(Math.min(widthMm, estW)),
          heightMm: round1(Math.min(heightMm, estH)),
          fontSizePt,
          fontWeight,
          color,
          backgroundColor: '',
          align,
          borderRadiusMm: 0,
          opacity: 1,
          zIndex: zCounter++,
        });
        elements.push({
          id: `sig-${crypto.randomUUID().slice(0, 8)}`,
          type: 'SCHOOL_SIGNATURE',
          label: 'Principal Signature',
          showLabel: false,
          text: '',
          visible: true,
          locked: false,
          isGuide: false,
          role: 'asset',
          xMm: round1(Math.max(0, Math.min(widthMm - 18, xMm))),
          yMm: round1(Math.max(0, yMm - 8)),
          widthMm: 18,
          heightMm: 7,
          borderRadiusMm: 0,
          opacity: 1,
          zIndex: zCounter++,
        });
        warnings.push('Added an independent SCHOOL_SIGNATURE layer above the signature label — upload your school signature PNG in Settings or the Card Designer.');
        continue;
      }
      if (sigKind === 'stamp') {
        elements.push({
          id: `stp-${crypto.randomUUID().slice(0, 8)}`,
          type: 'SCHOOL_STAMP',
          label: 'School Stamp',
          showLabel: false,
          text: '',
          visible: true,
          locked: false,
          isGuide: false,
          role: 'asset',
          xMm: round1(Math.max(0, Math.min(widthMm - 12, xMm))),
          yMm: round1(Math.max(0, Math.min(heightMm - 12, yMm - 6))),
          widthMm: 12,
          heightMm: 12,
          borderRadiusMm: 0,
          opacity: 0.9,
          zIndex: zCounter++,
        });
        warnings.push('Detected stamp region — upload your school stamp PNG independently (never reuses another school’s stamp).');
        continue;
      }

      if (isSchoolEmailText(text)) {
        elements.push({
          id,
          type: 'SCHOOL_EMAIL',
          label: 'School Email',
          showLabel: false,
          text: '',
          visible: true,
          locked: false,
          isGuide: false,
          role: 'school_info',
          xMm: round1(Math.max(0, Math.min(widthMm - 2, xMm))),
          yMm: round1(Math.max(0, Math.min(heightMm - 2, yMm))),
          widthMm: round1(Math.min(widthMm, Math.max(estW, 25))),
          heightMm: round1(Math.min(heightMm, estH)),
          fontSizePt,
          fontWeight,
          color,
          align,
          zIndex: zCounter++,
        });
        continue;
      }

      if (isSchoolAddressHint(text)) {
        elements.push({
          id,
          type: 'SCHOOL_ADDRESS',
          label: 'School Address',
          showLabel: false,
          text: '',
          visible: true,
          locked: false,
          isGuide: false,
          role: 'school_info',
          xMm: round1(Math.max(0, Math.min(widthMm - 2, xMm))),
          yMm: round1(Math.max(0, Math.min(heightMm - 2, yMm))),
          widthMm: round1(Math.min(widthMm, Math.max(estW, 32))),
          heightMm: round1(Math.min(heightMm, Math.max(estH, 5))),
          fontSizePt,
          fontWeight,
          color,
          align,
          zIndex: zCounter++,
        });
        warnings.push('Mapped detected school address to dynamic SCHOOL_ADDRESS so your saved school address prints.');
        continue;
      }

      elements.push({
        id,
        type: 'CUSTOM_TEXT',
        label: text.slice(0, 24),
        showLabel: false,
        text: text.slice(0, 200),
        visible: true,
        locked: false,
        isGuide: false,
        xMm: round1(Math.max(0, Math.min(widthMm - 2, xMm))),
        yMm: round1(Math.max(0, Math.min(heightMm - 2, yMm))),
        widthMm: round1(Math.min(widthMm, estW)),
        heightMm: round1(Math.min(heightMm, estH)),
        fontSizePt,
        fontWeight,
        color,
        backgroundColor: '',
        align,
        borderRadiusMm: 0,
        opacity: Math.max(0, Math.min(1, parseNum(style.opacity ?? attrs.opacity, 1))),
        zIndex: zCounter++,
      });
      textCount += 1;
    } else if (tag === 'rect') {
      const w = parseNum(attrs.width, 0) * scaleX;
      const h = parseNum(attrs.height, 0) * scaleY;
      if (w < 0.5 || h < 0.5) continue;
      const x = offsetX + (parseNum(attrs.x, vbX) - vbX) * scaleX;
      const y = offsetY + (parseNum(attrs.y, vbY) - vbY) * scaleY;
      const rx = parseNum(attrs.rx, 0) * avgScale;
      const bg = normalizeColor(style.fill ?? attrs.fill, '');
      const stroke = normalizeColor(style.stroke ?? attrs.stroke, '');
      const strokeW = parseNum(style['stroke-width'] ?? attrs['stroke-width'], 0) * avgScale;

      elements.push({
        id,
        type: 'BADGE',
        svgShape: 'rect',
        label: 'Shape (Rect)',
        showLabel: false,
        text: '',
        visible: true,
        locked: false,
        isGuide: false,
        role: 'static',
        xMm: round1(Math.max(0, x)),
        yMm: round1(Math.max(0, y)),
        widthMm: round1(Math.max(0.5, Math.min(widthMm, w))),
        heightMm: round1(Math.max(0.5, Math.min(heightMm, h))),
        color: '#091315',
        backgroundColor: bg,
        strokeColor: stroke,
        strokeWidthMm: round1(Math.max(0, Math.min(5, strokeW))),
        borderRadiusMm: round1(Math.max(0, Math.min(20, rx))),
        opacity: Math.max(0, Math.min(1, parseNum(style.opacity ?? attrs.opacity, 1))),
        zIndex: zCounter++,
      });
      shapeCount += 1;
    } else if (tag === 'circle' || tag === 'ellipse') {
      const cx = offsetX + (parseNum(attrs.cx, 0) - vbX) * scaleX;
      const cy = offsetY + (parseNum(attrs.cy, 0) - vbY) * scaleY;
      const rx = parseNum(tag === 'circle' ? attrs.r : attrs.rx, 0) * scaleX;
      const ry = parseNum(tag === 'circle' ? attrs.r : attrs.ry, 0) * scaleY;
      if (rx < 0.5 || ry < 0.5) continue;
      const bg = normalizeColor(style.fill ?? attrs.fill, '');
      const stroke = normalizeColor(style.stroke ?? attrs.stroke, '');
      const strokeW = parseNum(style['stroke-width'] ?? attrs['stroke-width'], 0) * avgScale;

      elements.push({
        id,
        type: 'BADGE',
        svgShape: 'circle',
        label: tag === 'circle' ? 'Shape (Circle)' : 'Shape (Ellipse)',
        showLabel: false,
        text: '',
        visible: true,
        locked: false,
        isGuide: false,
        xMm: round1(Math.max(0, cx - rx)),
        yMm: round1(Math.max(0, cy - ry)),
        widthMm: round1(Math.max(2, rx * 2)),
        heightMm: round1(Math.max(2, ry * 2)),
        color: '#091315',
        backgroundColor: bg,
        strokeColor: stroke,
        strokeWidthMm: round1(Math.max(0, Math.min(5, strokeW))),
        borderRadiusMm: round1(Math.min(20, Math.max(rx, ry))),
        opacity: Math.max(0, Math.min(1, parseNum(style.opacity ?? attrs.opacity, 1))),
        zIndex: zCounter++,
      });
      shapeCount += 1;
    } else if (tag === 'line') {
      const x1 = offsetX + (parseNum(attrs.x1, 0) - vbX) * scaleX;
      const y1 = offsetY + (parseNum(attrs.y1, 0) - vbY) * scaleY;
      const x2 = offsetX + (parseNum(attrs.x2, 0) - vbX) * scaleX;
      const y2 = offsetY + (parseNum(attrs.y2, 0) - vbY) * scaleY;
      const stroke = normalizeColor(style.stroke ?? attrs.stroke, '#091315') || '#091315';
      const strokeW = Math.max(0.2, parseNum(style['stroke-width'] ?? attrs['stroke-width'], 0.35) * avgScale);
      const isHorizontal = Math.abs(x2 - x1) >= Math.abs(y2 - y1);

      elements.push({
        id,
        type: 'BADGE',
        svgShape: 'line',
        label: 'Line',
        showLabel: false,
        text: '',
        visible: true,
        locked: false,
        isGuide: false,
        role: 'static',
        xMm: round1(Math.max(0, Math.min(x1, x2))),
        yMm: round1(Math.max(0, Math.min(y1, y2))),
        widthMm: round1(isHorizontal ? Math.max(1, Math.abs(x2 - x1)) : Math.max(0.25, strokeW)),
        heightMm: round1(isHorizontal ? Math.max(0.25, strokeW) : Math.max(1, Math.abs(y2 - y1))),
        color: stroke,
        backgroundColor: '',
        strokeColor: stroke,
        strokeWidthMm: round1(Math.min(5, strokeW)),
        borderRadiusMm: 0,
        opacity: Math.max(0, Math.min(1, parseNum(style.opacity ?? attrs.opacity, 1))),
        zIndex: zCounter++,
      });
      shapeCount += 1;
    } else if (tag === 'image') {
      const dataUri = attrs.href || attrs['xlink:href'] || '';
      const dataMatch = dataUri.match(/^data:(image\/(?:png|jpeg|jpg|webp));base64,([A-Za-z0-9+/=\s]+)$/i);
      if (!dataMatch) {
        bumpUnsupported('image (non-embedded)');
        continue;
      }
      const rawImgBuf = Buffer.from(dataMatch[2].replace(/\s+/g, ''), 'base64');
      const normalized = await validateAndNormalizeImage(rawImgBuf, {
        claimedMimeType: dataMatch[1],
        width: 1200,
        height: 1200,
        fit: 'inside',
        withoutEnlargement: true,
        outputFormat: 'png',
      });
      const key = generateSafeStorageKey(`schools/${schoolId}/templates/svg-assets`, 'png');
      const assetRef = await storage.putObject({
        key,
        buffer: normalized.buffer,
        contentType: 'image/png',
        metadata: { schoolId: String(schoolId), assetType: 'TEMPLATE_IMAGE_LAYER' },
      });

      const x = (parseNum(attrs.x, vbX) - vbX) * scaleX;
      const y = (parseNum(attrs.y, vbY) - vbY) * scaleY;
      const w = parseNum(attrs.width, vbW) * scaleX;
      const h = parseNum(attrs.height, vbH) * scaleY;

      elements.push({
        id,
        type: 'IMAGE',
        label: `Embedded Image ${imageCount + 1}`,
        showLabel: false,
        text: '',
        assetRef,
        visible: true,
        locked: false,
        isGuide: false,
        crop: { x: 0, y: 0, width: 1, height: 1 },
        xMm: round1(Math.max(0, x)),
        yMm: round1(Math.max(0, y)),
        widthMm: round1(Math.max(2, Math.min(widthMm, w))),
        heightMm: round1(Math.max(2, Math.min(heightMm, h))),
        borderRadiusMm: 0,
        opacity: Math.max(0, Math.min(1, parseNum(style.opacity ?? attrs.opacity, 1))),
        zIndex: zCounter++,
      });
      imageCount += 1;
    }
  }

  const unsupportedKeys = Object.keys(unsupportedCounts);
  if (unsupportedKeys.length > 0) {
    warnings.push(
      `Unsupported SVG features skipped: ${unsupportedKeys
        .map((k) => `${k} (${unsupportedCounts[k]})`)
        .join(', ')}. Use a locked visual guide if complex paths or outlined text must be matched exactly.`
    );
  }

  const isFlattened =
    elements.length === 0 ||
    (imageCount > 0 && textCount === 0 && shapeCount === 0) ||
    (unsupportedCounts.path > 0 && textCount === 0);

  if (isFlattened) {
    warnings.push(
      'This SVG appears flattened or contains outlined paths/raster artwork with no separate editable text layers. Review layers carefully or rebuild text/logo/data fields over a locked guide.'
    );
  }

  return {
    elements,
    detectedOrientation,
    widthMm,
    heightMm,
    stats: { textCount, imageCount, shapeCount, totalLayers: elements.length },
    warnings,
    isFlattened,
  };
}
