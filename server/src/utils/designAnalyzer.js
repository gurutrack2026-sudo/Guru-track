import crypto from 'crypto';
import zlib from 'zlib';
import sharp from 'sharp';
import { z } from 'zod';
import { env } from '../config/env.js';
import { CardTemplate } from '../models/CardTemplate.js';
import {
  validateAndNormalizeImage,
  generateSafeStorageKey,
  isSafeHexColor,
} from './fileValidation.js';
import {
  matchPlaceholderBinding,
  isPlaceholderHelperText,
  mapLabelToFieldKey,
  isSchoolNameText,
  isSchoolEmailText,
  isSchoolAddressHint,
  isSignatureOrStampLabel,
  isAllCapsLabelHeading,
} from './placeholderRules.js';
import { parseSafeLayeredSvg } from './svgImport.js';
import {
  checkDesignEngineHealth,
  analyzeCardWithGemini,
} from './geminiDesignEngine.js';
import {
  sanitizeSvgPathData,
  sanitizePolygonPoints,
} from '../../../shared/vectorCodes.mjs';

export { checkDesignEngineHealth, analyzeCardWithGemini };

const WORKER_HEALTH_TIMEOUT_MS = 1500;
const WORKER_ANALYZE_TIMEOUT_MS = 35000;
const MAX_BASE64_IMAGE_BYTES = 6 * 1024 * 1024;
const MAX_INFLATE_BYTES = 8 * 1024 * 1024;

const bboxSchema = z.object({
  xMm: z.number().finite(),
  yMm: z.number().finite(),
  widthMm: z.number().finite(),
  heightMm: z.number().finite(),
});

const workerDetectionSchema = z.object({
  kind: z
    .enum([
      'text',
      'image_asset',
      'student_photo',
      'school_logo',
      'signature',
      'stamp',
      'qr_code',
      'shape',
    ])
    .default('text'),
  rawText: z.string().max(500).optional().default(''),
  color: z.string().refine(isSafeHexColor, 'Invalid color').optional().default('#091315'),
  backgroundColor: z.string().refine(isSafeHexColor, 'Invalid color').optional().default(''),
  confidence: z.number().min(0).max(1).optional().default(0.5),
  bboxMm: bboxSchema,
  cropBase64Png: z.string().max(8_000_000).optional().default(''),
});

const workerPageSchema = z.object({
  side: z.enum(['front', 'back']),
  orientation: z.enum(['landscape', 'portrait']).optional(),
  sourceWidth: z.number().optional().default(0),
  sourceHeight: z.number().optional().default(0),
  sourceMode: z.string().max(60).optional().default('ocr'),
  previewBase64Png: z.string().max(10_000_000).optional().default(''),
  cleanBackgroundBase64Png: z.string().max(10_000_000).optional().default(''),
  needsManualClean: z.boolean().optional().default(false),
  detections: z.array(workerDetectionSchema).max(200).default([]),
  warnings: z.array(z.string().max(500)).max(30).default([]),
});

const workerResponseSchema = z.object({
  engine: z.string().max(100).optional().default('local-worker'),
  pages: z.array(workerPageSchema).min(1).max(2),
});

function round1(val) {
  return Math.round(Number(val) * 10) / 10;
}

function clampBbox(bbox, widthMm, heightMm) {
  const xMm = round1(Math.max(0, Math.min(widthMm - 1, bbox?.xMm ?? 0)));
  const yMm = round1(Math.max(0, Math.min(heightMm - 1, bbox?.yMm ?? 0)));
  const wMm = round1(Math.max(1, Math.min(widthMm - xMm, bbox?.widthMm ?? 10)));
  const hMm = round1(Math.max(0.5, Math.min(heightMm - yMm, bbox?.heightMm ?? 5)));
  return { xMm, yMm, widthMm: wMm, heightMm: hMm };
}

function buildWorkerHeaders() {
  const headers = {};
  if (env.localAiWorkerToken) {
    headers['X-Worker-Token'] = env.localAiWorkerToken;
  }
  return headers;
}

/**
 * Checks image/PDF/SVG natural orientation and returns adjusted CR80 dimensions
 * so a portrait design is NEVER squashed into landscape dimensions.
 */
export async function detectSourceOrientation({ buffer, kind }) {
  try {
    if (kind === 'images' && buffer) {
      const meta = await sharp(buffer).metadata();
      const w = meta.width || 0;
      const h = meta.height || 0;
      if (w > 0 && h > 0) {
        return {
          orientation: h > w * 1.05 ? 'portrait' : 'landscape',
          width: w,
          height: h,
        };
      }
    }
    if (kind === 'pdf' && buffer) {
      const rawLatin = buffer.toString('latin1');
      const mbMatch = rawLatin.match(
        /\/MediaBox\s*\[\s*([-+]?[\d.]+)\s+([-+]?[\d.]+)\s+([-+]?[\d.]+)\s+([-+]?[\d.]+)\s*\]/
      );
      if (mbMatch) {
        const w = Math.abs(Number(mbMatch[3]) - Number(mbMatch[1]));
        const h = Math.abs(Number(mbMatch[4]) - Number(mbMatch[2]));
        if (w > 10 && h > 10) {
          return {
            orientation: h > w * 1.05 ? 'portrait' : 'landscape',
            width: Math.round(w),
            height: Math.round(h),
          };
        }
      }
    }
    if (kind === 'svg' && buffer) {
      const text = buffer.toString('utf8', 0, Math.min(buffer.length, 4096));
      const vbMatch = text.match(/viewBox\s*=\s*["']([^"']+)["']/i);
      if (vbMatch) {
        const nums = vbMatch[1].trim().split(/[\s,]+/).map(Number);
        if (nums.length === 4 && nums[2] > 0 && nums[3] > 0) {
          return {
            orientation: nums[3] > nums[2] * 1.05 ? 'portrait' : 'landscape',
            width: nums[2],
            height: nums[3],
          };
        }
      }
    }
  } catch {
    // Unknown orientation; keep caller preset
  }
  return { orientation: 'unknown', width: 0, height: 0 };
}

export async function checkLocalWorkerHealth() {
  if (!env.localAiWorkerUrl) {
    return {
      online: false,
      ocrReady: false,
      engine: 'none',
      message: 'LOCAL_AI_WORKER_URL is not configured.',
    };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), WORKER_HEALTH_TIMEOUT_MS);
  try {
    const res = await fetch(`${env.localAiWorkerUrl}/health`, {
      method: 'GET',
      headers: buildWorkerHeaders(),
      signal: controller.signal,
    });
    if (!res.ok) {
      return {
        online: false,
        ocrReady: false,
        engine: 'local-worker',
        message: `Local AI worker responded HTTP ${res.status}.`,
      };
    }
    const data = await res.json().catch(() => ({}));
    return {
      online: true,
      ocrReady: Boolean(data.ocrReady),
      engine: String(data.engine || 'local-worker'),
      message: data.ocrReady
        ? 'Local OCR & background reconstruction worker online.'
        : 'Local worker online (vector PDF ready; OCR weights not loaded).',
    };
  } catch {
    return {
      online: false,
      ocrReady: false,
      engine: 'none',
      message:
        'Local OCR worker offline. Layered SVG and selectable PDFs parse locally; raster OCR/inpainting requires running ai-worker/.',
    };
  } finally {
    clearTimeout(timer);
  }
}

async function storeValidatedBase64Png(base64Str, { schoolId, draftId, folder, storage, assetType }) {
  if (!base64Str || typeof base64Str !== 'string') return '';
  const cleaned = base64Str.replace(/^data:image\/png;base64,/i, '').trim();
  if (!cleaned) return '';
  const buf = Buffer.from(cleaned, 'base64');
  if (buf.length === 0 || buf.length > MAX_BASE64_IMAGE_BYTES) return '';

  const normalized = await validateAndNormalizeImage(buf, {
    claimedMimeType: 'image/png',
    allowedMimes: ['image/png'],
    width: 1400,
    height: 1400,
    fit: 'inside',
    withoutEnlargement: true,
    outputFormat: 'png',
  });
  const key = generateSafeStorageKey(`schools/${schoolId}/drafts/${draftId}/${folder}`, 'png');
  return storage.putObject({
    key,
    buffer: normalized.buffer,
    contentType: 'image/png',
    metadata: { schoolId: String(schoolId), draftId: String(draftId), assetType },
  });
}

function classifyRawDetection(rawDet, side, widthMm, heightMm, extractedAssetRef = '') {
  const rawText = String(rawDet.rawText || '').trim();
  const confidence = Math.max(0, Math.min(1, Number(rawDet.confidence ?? 0.5)));
  const bboxMm = clampBbox(rawDet.bboxMm, widthMm, heightMm);
  const color = isSafeHexColor(rawDet.color) && rawDet.color ? rawDet.color : '#091315';
  const backgroundColor = isSafeHexColor(rawDet.backgroundColor) ? rawDet.backgroundColor || '' : '';
  const fontSizePt = Math.max(5.5, Math.min(18, round1(bboxMm.heightMm * 1.45)));
  const id = `det-${side}-${crypto.randomUUID().slice(0, 8)}`;

  if (rawDet.kind === 'student_photo') {
    return {
      id,
      side,
      kind: 'student_photo',
      category: 'asset',
      rawText: '',
      color,
      backgroundColor: '',
      fontSizePt,
      confidence,
      bboxMm,
      proposedAction: 'student_photo',
      proposedFieldKey: '',
      label: 'Student Photo',
      isPlaceholder: false,
      needsReview: confidence < 0.8,
      extractedAssetRef: '',
    };
  }
  if (rawDet.kind === 'qr_code') {
    return {
      id,
      side,
      kind: 'qr_code',
      category: 'asset',
      rawText: '',
      color,
      backgroundColor: '',
      fontSizePt,
      confidence,
      bboxMm,
      proposedAction: 'qr_code',
      proposedFieldKey: '',
      label: 'ID Code / QR Region',
      isPlaceholder: false,
      needsReview: false,
      extractedAssetRef: '',
    };
  }
  if (rawDet.kind === 'school_logo') {
    return {
      id,
      side,
      kind: 'school_logo',
      category: 'school_info',
      rawText: '',
      color,
      backgroundColor: '',
      fontSizePt,
      confidence,
      bboxMm,
      proposedAction: 'school_logo',
      proposedFieldKey: '',
      label: 'School Logo',
      isPlaceholder: false,
      needsReview: true,
      extractedAssetRef,
    };
  }
  if (rawDet.kind === 'signature') {
    return {
      id,
      side,
      kind: 'signature',
      category: 'asset',
      rawText: '',
      color,
      backgroundColor: '',
      fontSizePt,
      confidence,
      bboxMm,
      proposedAction: 'school_signature',
      proposedFieldKey: '',
      label: 'Principal Signature (Upload yours)',
      isPlaceholder: false,
      needsReview: true,
      extractedAssetRef: '', // NEVER reuse another school's signature automatically!
    };
  }
  if (rawDet.kind === 'stamp') {
    return {
      id,
      side,
      kind: 'stamp',
      category: 'asset',
      rawText: '',
      color,
      backgroundColor: '',
      fontSizePt,
      confidence,
      bboxMm,
      proposedAction: 'school_stamp',
      proposedFieldKey: '',
      label: 'School Stamp (Upload yours)',
      isPlaceholder: false,
      needsReview: true,
      extractedAssetRef: '', // NEVER reuse another school's stamp automatically!
    };
  }
  if (rawDet.kind === 'image_asset') {
    return {
      id,
      side,
      kind: 'image_asset',
      category: 'asset',
      rawText: '',
      color,
      backgroundColor: '',
      fontSizePt,
      confidence,
      bboxMm,
      proposedAction: 'image_asset',
      proposedFieldKey: '',
      label: 'Decorative Graphic',
      isPlaceholder: false,
      needsReview: true,
      extractedAssetRef,
    };
  }

  const placeholderBinding = matchPlaceholderBinding(rawText);
  if (placeholderBinding === '__STUDENT_PHOTO__') {
    return {
      id, side, kind: 'student_photo', category: 'asset', rawText, color, backgroundColor: '',
      fontSizePt, confidence, bboxMm, proposedAction: 'student_photo', proposedFieldKey: '',
      label: 'Student Photo', isPlaceholder: true, needsReview: true, extractedAssetRef: '',
    };
  }
  if (placeholderBinding === '__SCHOOL_LOGO__') {
    return {
      id, side, kind: 'school_logo', category: 'school_info', rawText, color, backgroundColor: '',
      fontSizePt, confidence, bboxMm, proposedAction: 'school_logo', proposedFieldKey: '',
      label: 'School Logo', isPlaceholder: true, needsReview: true, extractedAssetRef: '',
    };
  }
  if (placeholderBinding === '__IGNORE_PLACEHOLDER__') {
    return {
      id, side, kind: 'text', category: 'uncertain', rawText, color, backgroundColor: '',
      fontSizePt, confidence, bboxMm, proposedAction: 'ignore', proposedFieldKey: '',
      label: 'Placeholder (ignored)', isPlaceholder: true, needsReview: true, extractedAssetRef: '',
    };
  }
  if (placeholderBinding) {
    return {
      id, side, kind: 'text', category: 'student_field', rawText, color, backgroundColor: '',
      fontSizePt, confidence, bboxMm, proposedAction: 'field', proposedFieldKey: placeholderBinding,
      label: rawText.slice(0, 40), isPlaceholder: true, needsReview: confidence < 0.85, extractedAssetRef: '',
    };
  }

  if (isSchoolNameText(rawText)) {
    return {
      id, side, kind: 'text', category: 'school_info', rawText, color, backgroundColor: '',
      fontSizePt, confidence, bboxMm, proposedAction: 'school_name', proposedFieldKey: '',
      label: 'School Name (Dynamic)', isPlaceholder: false, needsReview: confidence < 0.9, extractedAssetRef: '',
    };
  }
  if (isSchoolEmailText(rawText)) {
    return {
      id, side, kind: 'text', category: 'school_info', rawText, color, backgroundColor: '',
      fontSizePt, confidence, bboxMm, proposedAction: 'school_email', proposedFieldKey: '',
      label: 'School Email (Dynamic)', isPlaceholder: false, needsReview: true, extractedAssetRef: '',
    };
  }
  if (isSchoolAddressHint(rawText)) {
    return {
      id, side, kind: 'text', category: 'school_info', rawText, color, backgroundColor: '',
      fontSizePt, confidence, bboxMm, proposedAction: 'school_address', proposedFieldKey: '',
      label: 'School Address (Dynamic)', isPlaceholder: false, needsReview: true, extractedAssetRef: '',
    };
  }

  const sigKind = isSignatureOrStampLabel(rawText);
  if (sigKind) {
    return {
      id, side, kind: sigKind, category: 'asset', rawText, color, backgroundColor: '',
      fontSizePt, confidence, bboxMm,
      proposedAction: sigKind === 'signature' ? 'school_signature' : 'school_stamp',
      proposedFieldKey: '',
      label: sigKind === 'signature' ? 'Principal Signature' : 'School Stamp',
      isPlaceholder: false, needsReview: true, extractedAssetRef: '',
    };
  }

  const mappedLabelKey = mapLabelToFieldKey(rawText);
  if (mappedLabelKey && isAllCapsLabelHeading(rawText)) {
    return {
      id, side, kind: 'text', category: 'static', rawText, color, backgroundColor: '',
      fontSizePt, confidence, bboxMm, proposedAction: 'static_text', proposedFieldKey: mappedLabelKey,
      label: rawText.slice(0, 40), isPlaceholder: false, needsReview: confidence < 0.85, extractedAssetRef: '',
    };
  }

  return {
    id, side, kind: 'text', category: 'uncertain', rawText, color, backgroundColor: '',
    fontSizePt, confidence, bboxMm, proposedAction: 'static_text', proposedFieldKey: mappedLabelKey || '',
    label: rawText.slice(0, 40) || 'Text', isPlaceholder: false, needsReview: true, extractedAssetRef: '',
  };
}

function decodePdfLiteralString(raw) {
  let out = '';
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    if (ch === '\\' && i + 1 < raw.length) {
      i += 1;
      const next = raw[i];
      if (next === 'n') out += '\n';
      else if (next === 'r') out += '\r';
      else if (next === 't') out += '\t';
      else if (/[0-7]/.test(next)) {
        let oct = next;
        for (let k = 0; k < 2 && i + 1 < raw.length && /[0-7]/.test(raw[i + 1]); k += 1) {
          i += 1;
          oct += raw[i];
        }
        out += String.fromCharCode(parseInt(oct, 8));
      } else out += next;
    } else out += ch;
  }
  return out;
}

function decodePdfHexString(hex) {
  const cleaned = hex.replace(/\s+/g, '');
  const padded = cleaned.length % 2 === 1 ? `${cleaned}0` : cleaned;
  const bytes = Buffer.from(padded, 'hex');
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    let out = '';
    for (let i = 2; i + 1 < bytes.length; i += 2) {
      out += String.fromCharCode((bytes[i] << 8) | bytes[i + 1]);
    }
    return out;
  }
  return bytes.toString('latin1');
}

function extractTextFromPdfContentStream(contentStr, pageWidthPt, pageHeightPt, targetW, targetH) {
  const detections = [];
  const btRegex = /BT\b([\s\S]*?)ET\b/g;
  let btMatch;
  while ((btMatch = btRegex.exec(contentStr)) !== null && detections.length < 120) {
    const block = btMatch[1];
    let curX = 10;
    let curY = pageHeightPt - 18;
    let fontSizePt = 9;
    const ops =
      block.match(
        /\/F\d+\s+[\d.]+\s+Tf|[-+]?[\d.]+\s+[-+]?[\d.]+\s+[-+]?[\d.]+\s+[-+]?[\d.]+\s+[-+]?[\d.]+\s+[-+]?[\d.]+\s+Tm|[-+]?[\d.]+\s+[-+]?[\d.]+\s+T[dD]|\((?:\\.|[^\\()])*\)\s*Tj|\[(?:[^\]])*\]\s*TJ|<[0-9A-Fa-f\s]*>\s*Tj/g
      ) || [];
    for (const op of ops) {
      if (op.endsWith('Tf')) {
        const m = op.match(/([\d.]+)\s+Tf$/);
        if (m) fontSizePt = Math.max(4, Math.min(48, Number(m[1])));
      } else if (op.endsWith('Tm')) {
        const nums = op.match(/[-+]?[\d.]+/g);
        if (nums && nums.length >= 6) {
          curX = Number(nums[4]);
          curY = Number(nums[5]);
        }
      } else if (op.endsWith('Td') || op.endsWith('TD')) {
        const nums = op.match(/[-+]?[\d.]+/g);
        if (nums && nums.length >= 2) {
          curX += Number(nums[0]);
          curY += Number(nums[1]);
        }
      } else {
        let text = '';
        if (op.endsWith('TJ')) {
          const litRegex = /\((?:\\.|[^\\()])*\)|<[0-9A-Fa-f\s]*>/g;
          let part;
          while ((part = litRegex.exec(op)) !== null) {
            text += part[0].startsWith('(')
              ? decodePdfLiteralString(part[0].slice(1, -1))
              : decodePdfHexString(part[0].slice(1, -1));
          }
        } else if (op.startsWith('(')) {
          text = decodePdfLiteralString(op.slice(1, op.lastIndexOf(')')));
        } else if (op.startsWith('<')) {
          text = decodePdfHexString(op.slice(1, op.lastIndexOf('>')));
        }
        const trimmed = text.replace(/[\x00-\x1f]/g, ' ').replace(/\s+/g, ' ').trim();
        if (!trimmed) continue;
        const scale = Math.min(targetW / Math.max(1, pageWidthPt), targetH / Math.max(1, pageHeightPt));
        const ox = (targetW - pageWidthPt * scale) / 2;
        const oy = (targetH - pageHeightPt * scale) / 2;
        const estW = Math.max(6, Math.min(targetW, trimmed.length * fontSizePt * 0.352778 * 0.55 + 2));
        const estH = Math.max(3.5, Math.min(targetH, fontSizePt * 0.352778 * 1.4));
        detections.push({
          kind: 'text',
          rawText: trimmed.slice(0, 200),
          color: '#091315',
          backgroundColor: '',
          confidence: 0.78,
          bboxMm: clampBbox(
            { xMm: ox + curX * scale, yMm: oy + (pageHeightPt - curY) * scale - estH * 0.8, widthMm: estW, heightMm: estH },
            targetW,
            targetH
          ),
        });
      }
    }
  }
  return detections;
}

export function extractSelectablePdfText(pdfBuffer, pageSideMap, widthMm, heightMm) {
  const rawLatin = pdfBuffer.toString('latin1');
  const mediaBoxes = [];
  const mbRegex = /\/MediaBox\s*\[\s*([-+]?[\d.]+)\s+([-+]?[\d.]+)\s+([-+]?[\d.]+)\s+([-+]?[\d.]+)\s*\]/g;
  let mb;
  while ((mb = mbRegex.exec(rawLatin)) !== null && mediaBoxes.length < 4) {
    const w = Math.abs(Number(mb[3]) - Number(mb[1]));
    const h = Math.abs(Number(mb[4]) - Number(mb[2]));
    if (w > 10 && h > 10) mediaBoxes.push({ w, h });
  }

  const contentStreams = [];
  let searchPos = 0;
  while (contentStreams.length < 16) {
    const streamMarker = rawLatin.indexOf('stream', searchPos);
    if (streamMarker < 0) break;
    const dictSlice = rawLatin.slice(Math.max(0, streamMarker - 300), streamMarker);
    const dataStart =
      rawLatin[streamMarker + 6] === '\r' && rawLatin[streamMarker + 7] === '\n'
        ? streamMarker + 8
        : rawLatin[streamMarker + 6] === '\n'
        ? streamMarker + 7
        : -1;
    if (dataStart < 0) {
      searchPos = streamMarker + 6;
      continue;
    }
    const endIdx = rawLatin.indexOf('endstream', dataStart);
    if (endIdx < 0) break;
    searchPos = endIdx + 9;
    let rawEnd = endIdx;
    if (rawLatin[rawEnd - 1] === '\n') rawEnd -= 1;
    if (rawLatin[rawEnd - 1] === '\r') rawEnd -= 1;
    if (/\/Subtype\s*\/Image/i.test(dictSlice) || /\/Length1\b/i.test(dictSlice)) continue;

    let textCandidate = '';
    const sliceBuf = pdfBuffer.subarray(dataStart, rawEnd);
    try {
      textCandidate = /\/FlateDecode\b/i.test(dictSlice)
        ? zlib.inflateSync(sliceBuf, { maxOutputLength: MAX_INFLATE_BYTES }).toString('latin1')
        : sliceBuf.toString('latin1');
    } catch {
      continue;
    }
    if (/\bBT\b[\s\S]*\bET\b/.test(textCandidate)) contentStreams.push(textCandidate);
  }

  if (contentStreams.length === 0) {
    return {
      foundText: false,
      pages: [],
      warnings: [
        'No selectable text found in this PDF (likely scanned/flattened). Start the local Python OCR worker (ai-worker/) to extract text and reconstruct a clean background.',
      ],
    };
  }

  const pageCount = Math.min(2, contentStreams.length);
  const pages = [];
  for (let i = 0; i < pageCount; i += 1) {
    const side = i === 0 ? pageSideMap?.page0 || 'front' : pageSideMap?.page1 || 'back';
    const box = mediaBoxes[i] || mediaBoxes[0] || { w: widthMm * (72 / 25.4), h: heightMm * (72 / 25.4) };
    const rawDets = extractTextFromPdfContentStream(contentStreams[i], box.w, box.h, widthMm, heightMm);
    pages.push({
      side,
      detections: rawDets.map((d) => classifyRawDetection(d, side, widthMm, heightMm)),
      warnings: [],
    });
  }

  return {
    foundText: pages.some((p) => p.detections.length > 0),
    pages,
    warnings: [
      'Extracted selectable PDF text locally (OCR worker offline). Review detected fields and confirm card layout before publishing.',
    ],
  };
}

export async function analyzeUploadedDesign({ draft, frontFile, backFile, storage }) {
  let widthMm = draft.cardSize?.widthMm || 85.6;
  let heightMm = draft.cardSize?.heightMm || 54.0;
  const schoolId = draft.schoolId;
  const draftId = draft._id;
  const pageSideMap = {
    '0': draft.pageSideMap?.page0 || 'front',
    '1': draft.pageSideMap?.page1 || 'back',
  };

  // Auto-detect orientation & preserve natural aspect ratio before analysis
  const primaryBuf = frontFile?.buffer || backFile?.buffer || null;
  const ori = await detectSourceOrientation({ buffer: primaryBuf, kind: draft.sourceKind });
  if (
    (ori.orientation === 'portrait' && widthMm > heightMm) ||
    (ori.orientation === 'landscape' && heightMm > widthMm)
  ) {
    const swapped = widthMm;
    widthMm = heightMm;
    heightMm = swapped;
  }

  // 1) Layered SVG -> direct vector parsing preserving exact aspect ratio & layers
  if (draft.sourceKind === 'svg') {
    const detections = [];
    const warnings = [];
    let resolvedOrientation = ori.orientation;
    const processSvg = async (fileObj, side) => {
      if (!fileObj) return;
      const parsed = await parseSafeLayeredSvg({
        buffer: fileObj.buffer,
        widthMm,
        heightMm,
        schoolId,
        storage,
      });
      widthMm = parsed.widthMm;
      heightMm = parsed.heightMm;
      resolvedOrientation = parsed.detectedOrientation || resolvedOrientation;
      warnings.push(...parsed.warnings.map((w) => `[${side.toUpperCase()}] ${w}`));
      for (const el of parsed.elements) {
        if (el.type === 'FIELD') {
          detections.push({
            id: el.id,
            side,
            kind: 'text',
            category: 'student_field',
            rawText: el.label || el.fieldKey,
            color: el.color || '#091315',
            fontSizePt: el.fontSizePt || 8,
            fontWeight: el.fontWeight || 'normal',
            align: el.align || 'left',
            confidence: 0.96,
            bboxMm: clampBbox(el, widthMm, heightMm),
            proposedAction: 'field',
            proposedFieldKey: el.fieldKey,
            label: el.label || el.fieldKey,
            isPlaceholder: true,
            needsReview: false,
            extractedAssetRef: '',
          });
        } else if (el.type === 'STUDENT_PHOTO') {
          detections.push({
            id: el.id, side, kind: 'student_photo', category: 'asset', rawText: '',
            confidence: 0.96, bboxMm: clampBbox(el, widthMm, heightMm),
            proposedAction: 'student_photo', proposedFieldKey: '', label: 'Student Photo',
            isPlaceholder: false, needsReview: false, extractedAssetRef: '',
          });
        } else if (el.type === 'SCHOOL_LOGO') {
          detections.push({
            id: el.id, side, kind: 'school_logo', category: 'school_info', rawText: '',
            confidence: 0.96, bboxMm: clampBbox(el, widthMm, heightMm),
            proposedAction: 'school_logo', proposedFieldKey: '', label: 'School Logo',
            isPlaceholder: false, needsReview: false, extractedAssetRef: '',
          });
        } else if (el.type === 'SCHOOL_SIGNATURE' || el.type === 'SCHOOL_STAMP') {
          detections.push({
            id: el.id,
            side,
            kind: el.type === 'SCHOOL_SIGNATURE' ? 'signature' : 'stamp',
            category: 'asset',
            rawText: '',
            confidence: 0.92,
            bboxMm: clampBbox(el, widthMm, heightMm),
            proposedAction: el.type === 'SCHOOL_SIGNATURE' ? 'school_signature' : 'school_stamp',
            proposedFieldKey: '',
            label: el.label,
            isPlaceholder: false,
            needsReview: true,
            extractedAssetRef: '',
          });
        } else if (['SCHOOL_ADDRESS', 'SCHOOL_EMAIL', 'SCHOOL_NAME'].includes(el.type)) {
          detections.push({
            id: el.id,
            side,
            kind: 'text',
            category: 'school_info',
            rawText: '',
            color: el.color || '#091315',
            fontSizePt: el.fontSizePt || 8,
            fontWeight: el.fontWeight || 'normal',
            align: el.align || 'left',
            confidence: 0.95,
            bboxMm: clampBbox(el, widthMm, heightMm),
            proposedAction: el.type.toLowerCase(),
            proposedFieldKey: '',
            label: el.label || el.type,
            isPlaceholder: false,
            needsReview: false,
            extractedAssetRef: '',
          });
        } else if (el.type === 'IMAGE') {
          detections.push({
            id: el.id, side, kind: 'image_asset', category: 'asset', rawText: '',
            confidence: 0.9, bboxMm: clampBbox(el, widthMm, heightMm),
            proposedAction: 'image_asset', proposedFieldKey: '', label: el.label || 'Embedded SVG Image',
            isPlaceholder: false, needsReview: true, extractedAssetRef: el.assetRef || '',
          });
        } else if (el.type === 'BADGE') {
          detections.push({
            id: el.id,
            side,
            kind: 'shape',
            category: 'static',
            rawText: el.text || '',
            color: el.strokeColor || el.color || '#091315',
            backgroundColor: el.backgroundColor || '',
            confidence: 0.95,
            bboxMm: clampBbox(el, widthMm, heightMm),
            proposedAction: 'static_text',
            proposedFieldKey: '',
            label: el.label || 'Shape',
            isPlaceholder: false,
            needsReview: false,
            extractedAssetRef: '',
          });
        } else if (el.type === 'CUSTOM_TEXT') {
          const det = classifyRawDetection(
            { kind: 'text', rawText: el.text, color: el.color, confidence: 0.95, bboxMm: el },
            side,
            widthMm,
            heightMm
          );
          det.fontSizePt = el.fontSizePt || det.fontSizePt;
          det.fontWeight = el.fontWeight || 'bold';
          det.align = el.align || 'left';
          detections.push(det);
        }
      }
    };
    await processSvg(frontFile, draft.pageSideMap?.page0 || 'front');
    await processSvg(backFile, draft.pageSideMap?.page1 || 'back');
    return {
      status: detections.some((d) => d.needsReview) ? 'NEEDS_REVIEW' : 'READY',
      analyzerMode: 'svg-parser',
      analyzerMessage: 'Layered SVG parsed locally preserving original orientation & aspect ratio.',
      detectedOrientation: resolvedOrientation,
      widthMm,
      heightMm,
      detections,
      warnings,
      previewRefs: draft.previewRefs || { front: '', back: '' },
      cleanBackgroundRefs: { front: '', back: '' },
      needsManualCleanSides: { front: false, back: false },
    };
  }

  // 2) Try private self-hosted Python worker (OCR + inpainting)
  const health = await checkLocalWorkerHealth();
  if (health.online) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), WORKER_ANALYZE_TIMEOUT_MS);
    try {
      const fd = new FormData();
      if (frontFile) {
        fd.append(
          'frontFile',
          new Blob([frontFile.buffer], { type: frontFile.mimetype || 'application/octet-stream' }),
          frontFile.originalname || 'front'
        );
      }
      if (backFile) {
        fd.append(
          'backFile',
          new Blob([backFile.buffer], { type: backFile.mimetype || 'application/octet-stream' }),
          backFile.originalname || 'back'
        );
      }
      fd.append('pageSideMap', JSON.stringify(pageSideMap));
      fd.append('widthMm', String(widthMm));
      fd.append('heightMm', String(heightMm));

      const res = await fetch(`${env.localAiWorkerUrl}/analyze`, {
        method: 'POST',
        headers: buildWorkerHeaders(),
        body: fd,
        signal: controller.signal,
      });

      if (res.ok) {
        const json = await res.json();
        const validated = workerResponseSchema.parse(json);
        const detections = [];
        const warnings = [];
        const previewRefs = { front: draft.previewRefs?.front || '', back: draft.previewRefs?.back || '' };
        const cleanBackgroundRefs = { front: '', back: '' };
        const needsManualCleanSides = { front: false, back: false };
        let resolvedOrientation = ori.orientation;

        for (const page of validated.pages) {
          if (page.orientation) resolvedOrientation = page.orientation;
          if (page.previewBase64Png) {
            const pRef = await storeValidatedBase64Png(page.previewBase64Png, {
              schoolId, draftId, folder: `previews/${page.side}`, storage, assetType: 'DRAFT_PREVIEW',
            });
            if (pRef) previewRefs[page.side] = pRef;
          }
          if (page.cleanBackgroundBase64Png) {
            const cRef = await storeValidatedBase64Png(page.cleanBackgroundBase64Png, {
              schoolId, draftId, folder: `clean/${page.side}`, storage, assetType: 'DRAFT_CLEAN_BG',
            });
            if (cRef) cleanBackgroundRefs[page.side] = cRef;
          }
          if (page.needsManualClean) needsManualCleanSides[page.side] = true;
          for (const w of page.warnings || []) warnings.push(`[${page.side.toUpperCase()}] ${w}`);
          for (const rawDet of page.detections || []) {
            let extractedAssetRef = '';
            if (rawDet.cropBase64Png) {
              extractedAssetRef = await storeValidatedBase64Png(rawDet.cropBase64Png, {
                schoolId, draftId, folder: `crops/${page.side}`, storage, assetType: 'DRAFT_CROP',
              });
            }
            detections.push(classifyRawDetection(rawDet, page.side, widthMm, heightMm, extractedAssetRef));
          }
        }

        const hasUncertain =
          detections.some((d) => d.needsReview || d.confidence < 0.85) ||
          needsManualCleanSides.front ||
          needsManualCleanSides.back;
        return {
          status: hasUncertain || detections.length === 0 ? 'NEEDS_REVIEW' : 'READY',
          analyzerMode: 'local-worker',
          analyzerMessage: `Analyzed locally via ${validated.engine}. Review before publishing.`,
          detectedOrientation: resolvedOrientation,
          widthMm,
          heightMm,
          detections,
          warnings,
          previewRefs,
          cleanBackgroundRefs,
          needsManualCleanSides,
        };
      }
      return {
        status: 'FAILED',
        analyzerMode: 'local-worker',
        analyzerMessage: `Local AI worker returned HTTP ${res.status}.`,
        detectedOrientation: ori.orientation,
        widthMm,
        heightMm,
        detections: [],
        warnings: ['Worker analysis error. Retry or edit manually over the non-printing reference.'],
        previewRefs: draft.previewRefs || { front: '', back: '' },
        cleanBackgroundRefs: { front: '', back: '' },
        needsManualCleanSides: { front: false, back: false },
      };
    } catch (err) {
      return {
        status: 'FAILED',
        analyzerMode: 'local-worker',
        analyzerMessage: 'Local AI worker request failed or timed out.',
        detectedOrientation: ori.orientation,
        widthMm,
        heightMm,
        detections: [],
        warnings: [`Local worker error (${err.name || 'Error'}). Retry or build layers over the reference.`],
        previewRefs: draft.previewRefs || { front: '', back: '' },
        cleanBackgroundRefs: { front: '', back: '' },
        needsManualCleanSides: { front: false, back: false },
      };
    } finally {
      clearTimeout(timer);
    }
  }

  // 3) Offline fallback for PDF: pure-Node selectable text extractor
  if (draft.sourceKind === 'pdf' && frontFile?.buffer) {
    const pdfRes = extractSelectablePdfText(frontFile.buffer, draft.pageSideMap, widthMm, heightMm);
    return {
      status: 'NEEDS_REVIEW',
      analyzerMode: pdfRes.foundText ? 'pdf-text-extractor' : 'unavailable',
      analyzerMessage: pdfRes.foundText
        ? 'Extracted selectable PDF text locally (OCR worker offline).'
        : health.message,
      detectedOrientation: ori.orientation,
      widthMm,
      heightMm,
      detections: pdfRes.foundText ? pdfRes.pages.flatMap((p) => p.detections) : [],
      warnings: pdfRes.warnings,
      previewRefs: draft.previewRefs || { front: '', back: '' },
      cleanBackgroundRefs: { front: '', back: '' },
      needsManualCleanSides: { front: false, back: false },
    };
  }

  // 4) Fallback when GEMINI_API_KEY is not configured or local worker is offline
  return {
    status: 'NEEDS_REVIEW',
    analyzerMode: 'unavailable',
    analyzerMessage:
      'Add GEMINI_API_KEY in server/.env to enable automatic card reconstruction, or import a layered SVG / vector PDF / GuruTrack JSON.',
    detectedOrientation: ori.orientation,
    widthMm,
    heightMm,
    detections: [],
    warnings: [
      'Automatic card reconstruction requires GEMINI_API_KEY in server/.env (free tier available on Google AI Studio). Your uploaded image is stored as a non-printing reference only.',
    ],
    previewRefs: draft.previewRefs || { front: '', back: '' },
    cleanBackgroundRefs: { front: '', back: '' },
    needsManualCleanSides: { front: true, back: Boolean(draft.previewRefs?.back) },
  };
}

/**
 * Converts an analyzed DesignAnalysisDraft into an editable DRAFT CardTemplate.
 * - Never auto-activates/publishes.
 * - Original image is saved as non-printing referenceGuideRefs (NOT a printable background unless clean).
 * - Preserves detected orientation (portrait vs landscape).
 */
export async function convertDraftToTemplate(draft, school) {
  const widthMm = draft.cardSize?.widthMm || 85.6;
  const heightMm = draft.cardSize?.heightMm || 54.0;
  const preset =
    heightMm > widthMm * 1.05
      ? 'CR80_PORTRAIT'
      : draft.cardSize?.preset || 'CR80_LANDSCAPE';

  const frontElements = [];
  const backElements = [];
  let zFront = 1;
  let zBack = 1;

  const frontBgRef =
    draft.backgroundMode?.front === 'clean' && draft.cleanBackgroundRefs?.front
      ? draft.cleanBackgroundRefs.front
      : null;
  const backBgRef =
    draft.backgroundMode?.back === 'clean' && draft.cleanBackgroundRefs?.back
      ? draft.cleanBackgroundRefs.back
      : null;

  const safeFieldKeyRegex = /^[a-zA-Z][a-zA-Z0-9_]{1,39}$/;

  for (const det of draft.detections || []) {
    if (det.proposedAction === 'ignore') continue;
    const isBack = det.side === 'back';
    const targetList = isBack ? backElements : frontElements;
    const zIndex = Number.isFinite(det.zIndex) && det.zIndex > 0 ? det.zIndex : (isBack ? zBack++ : zFront++);
    const bbox = clampBbox(det.bboxMm, widthMm, heightMm);
    const id = `el-${crypto.randomUUID().slice(0, 8)}`;
    const color = isSafeHexColor(det.color) && det.color ? det.color : '#091315';
    const bgHex = isSafeHexColor(det.backgroundColor) ? det.backgroundColor : '';
    const strokeHex = isSafeHexColor(det.strokeColor) ? det.strokeColor : '';
    const opacity = typeof det.opacity === 'number' ? Math.max(0, Math.min(1, det.opacity)) : 1;
    const commonMeta = {
      name: det.name || det.label || '',
      rotation: Number(det.rotation || 0),
      printable: true,
      confidence: typeof det.confidence === 'number' ? det.confidence : undefined,
      needsReview: Boolean(det.needsReview),
      isUnresolved: Boolean(det.isUnresolved),
      linkedColorGroup: det.linkedColorGroup || '',
    };

    if (det.proposedAction === 'svg_path' || det.kind === 'svg_path') {
      const cleanPath = sanitizeSvgPathData(det.pathData);
      if (!cleanPath) continue;
      targetList.push({
        id, ...commonMeta, type: 'SVG_PATH', label: det.label || 'Vector Shape', showLabel: false,
        text: '', visible: true, locked: false, isGuide: false, role: 'static',
        pathData: cleanPath, pathViewBox: det.pathViewBox || `0 0 ${bbox.widthMm} ${bbox.heightMm}`,
        color, backgroundColor: bgHex, strokeColor: strokeHex,
        strokeWidthMm: Number(det.strokeWidthMm || 0),
        xMm: bbox.xMm, yMm: bbox.yMm, widthMm: bbox.widthMm, heightMm: bbox.heightMm,
        borderRadiusMm: 0, opacity, zIndex,
      });
    } else if (det.proposedAction === 'curve' || det.kind === 'curve') {
      const cleanPath = sanitizeSvgPathData(det.pathData);
      if (!cleanPath && !(Array.isArray(det.controlPoints) && det.controlPoints.length >= 3)) continue;
      targetList.push({
        id, ...commonMeta, type: 'CURVE', label: det.label || 'Decorative Curve', showLabel: false,
        text: '', visible: true, locked: false, isGuide: false, role: 'static',
        pathData: cleanPath, pathViewBox: det.pathViewBox || `0 0 ${bbox.widthMm} ${bbox.heightMm}`,
        controlPoints: Array.isArray(det.controlPoints) ? det.controlPoints : undefined,
        color: strokeHex || color, backgroundColor: '', strokeColor: strokeHex || color,
        strokeWidthMm: Math.max(0.25, Number(det.strokeWidthMm || 0.6)),
        xMm: bbox.xMm, yMm: bbox.yMm, widthMm: bbox.widthMm, heightMm: bbox.heightMm,
        borderRadiusMm: 0, opacity, zIndex,
      });
    } else if (det.proposedAction === 'icon' || det.kind === 'icon') {
      targetList.push({
        id, ...commonMeta, type: 'ICON', label: det.label || 'Icon', showLabel: false,
        text: '', visible: true, locked: false, isGuide: false, role: 'static',
        iconName: det.iconName || 'info', color, backgroundColor: '',
        xMm: bbox.xMm, yMm: bbox.yMm, widthMm: Math.max(2, bbox.widthMm), heightMm: Math.max(2, bbox.heightMm),
        opacity, zIndex,
      });
    } else if (det.proposedAction === 'barcode' || det.kind === 'barcode') {
      targetList.push({
        id, ...commonMeta, type: 'BARCODE', fieldKey: det.proposedFieldKey || 'admissionNumber',
        label: det.label || 'Student Barcode', showLabel: true, text: '',
        visible: true, locked: false, isGuide: false, role: 'student_field',
        barcodeFormat: 'CODE128', qrPayloadMode: 'admissionNumber',
        color, backgroundColor: '#FFFFFF',
        xMm: bbox.xMm, yMm: bbox.yMm, widthMm: Math.max(14, bbox.widthMm), heightMm: Math.max(5, bbox.heightMm),
        opacity, zIndex,
      });
    } else if (det.proposedAction === 'shape') {
      const isLine = bbox.heightMm <= 1.2 && bbox.widthMm > 5;
      const isPill = Number(det.borderRadiusMm || 0) > 0.3;
      targetList.push({
        id, ...commonMeta,
        type: isLine ? 'LINE' : isPill ? 'ROUNDED_RECTANGLE' : 'RECTANGLE',
        label: det.label || (isLine ? 'Line' : 'Shape'), showLabel: false,
        text: det.rawText || '', visible: true, locked: false, isGuide: false, role: 'static',
        xMm: bbox.xMm, yMm: bbox.yMm, widthMm: bbox.widthMm, heightMm: bbox.heightMm,
        color, backgroundColor: isLine ? '' : bgHex,
        strokeColor: strokeHex || (isLine ? color : ''),
        strokeWidthMm: Number(det.strokeWidthMm || (isLine ? 0.3 : 0)),
        borderRadiusMm: Number(det.borderRadiusMm || 0), opacity, zIndex,
      });
    } else if (det.proposedAction === 'field' || det.proposedAction === 'custom_field') {
      const fKey = String(det.proposedFieldKey || '').trim();
      if (!safeFieldKeyRegex.test(fKey)) continue;
      targetList.push({
        id, ...commonMeta,
        type: 'STUDENT_FIELD',
        fieldKey: fKey,
        label: det.label || fKey,
        showLabel: false,
        text: '',
        visible: true,
        locked: false,
        isGuide: false,
        role: 'student_field',
        autoFit: true,
        allowWrap: fKey === 'address',
        minFontSizePt: 4.5,
        xMm: bbox.xMm,
        yMm: bbox.yMm,
        widthMm: bbox.widthMm,
        heightMm: fKey === 'address' ? Math.max(8, bbox.heightMm) : Math.max(2.6, bbox.heightMm),
        fontSizePt: det.fontSizePt || Math.max(5.5, Math.min(16, round1(bbox.heightMm * 1.4))),
        fontWeight: fKey === 'fullName' ? 'bold' : det.fontWeight || 'normal',
        color,
        backgroundColor: '',
        align: det.align || 'left',
        borderRadiusMm: 0,
        opacity: 1,
        zIndex,
      });
    } else if (
      ['school_name', 'school_address', 'school_contact', 'school_email', 'school_website', 'academic_year'].includes(
        det.proposedAction
      )
    ) {
      targetList.push({
        id, ...commonMeta,
        type: det.proposedAction.toUpperCase(),
        label: det.label || det.proposedAction,
        showLabel: false,
        text: '',
        visible: true,
        locked: false,
        isGuide: false,
        role: 'school_info',
        autoFit: true,
        allowWrap: det.proposedAction === 'school_address' || det.proposedAction === 'school_name',
        minFontSizePt: 4.2,
        xMm: bbox.xMm,
        yMm: bbox.yMm,
        widthMm: bbox.widthMm,
        heightMm: bbox.heightMm,
        fontSizePt: det.fontSizePt || Math.max(6.0, Math.min(16, round1(bbox.heightMm * 1.45))),
        fontWeight: det.proposedAction === 'school_name' ? 'bold' : det.fontWeight || 'normal',
        color,
        backgroundColor: '',
        align: det.align || (det.proposedAction === 'school_name' ? 'center' : 'left'),
        borderRadiusMm: 0,
        opacity: 1,
        zIndex,
      });
    } else if (det.proposedAction === 'school_logo') {
      targetList.push({
        id, ...commonMeta, type: 'SCHOOL_LOGO', label: 'School Logo', showLabel: false, text: '',
        visible: true, locked: false, isGuide: false, role: 'asset',
        xMm: bbox.xMm, yMm: bbox.yMm, widthMm: bbox.widthMm, heightMm: bbox.heightMm,
        borderRadiusMm: Number(det.borderRadiusMm || 0), opacity: 1, zIndex,
      });
    } else if (det.proposedAction === 'school_signature') {
      targetList.push({
        id, ...commonMeta, type: 'SCHOOL_SIGNATURE', label: 'Principal Signature', showLabel: false, text: '',
        visible: true, locked: false, isGuide: false, role: 'asset',
        xMm: bbox.xMm, yMm: bbox.yMm, widthMm: Math.max(12, bbox.widthMm), heightMm: Math.max(5, bbox.heightMm),
        borderRadiusMm: 0, opacity: 1, zIndex,
      });
    } else if (det.proposedAction === 'school_stamp') {
      targetList.push({
        id, ...commonMeta, type: 'SCHOOL_STAMP', label: 'School Stamp', showLabel: false, text: '',
        visible: true, locked: false, isGuide: false, role: 'asset',
        xMm: bbox.xMm, yMm: bbox.yMm, widthMm: Math.max(10, bbox.widthMm), heightMm: Math.max(10, bbox.heightMm),
        borderRadiusMm: 0, opacity: 0.9, zIndex,
      });
    } else if (det.proposedAction === 'student_photo') {
      targetList.push({
        id, ...commonMeta, type: 'STUDENT_PHOTO', label: 'Student Photo', showLabel: false, text: '',
        visible: true, locked: false, isGuide: false, role: 'asset',
        photoShape: 'rounded', photoFit: 'cover',
        strokeColor: isBack ? (backBgRef ? '' : strokeHex || '#52525B') : (frontBgRef ? '' : strokeHex || '#52525B'),
        strokeWidthMm: (isBack ? backBgRef : frontBgRef) ? 0 : Number(det.strokeWidthMm || 0.4),
        backgroundColor: '#FFFFFF',
        xMm: bbox.xMm, yMm: bbox.yMm, widthMm: bbox.widthMm, heightMm: bbox.heightMm,
        borderRadiusMm: Number(det.borderRadiusMm || 1.8), opacity: 1, zIndex,
      });
    } else if (det.proposedAction === 'qr_code') {
      targetList.push({
        id, ...commonMeta, type: 'QR_CODE', fieldKey: det.proposedFieldKey || 'admissionNumber',
        label: det.label || 'Student QR Code', showLabel: false, text: '',
        qrPayloadMode: 'admissionNumber',
        visible: true, locked: false, isGuide: false, role: 'student_field',
        color, backgroundColor: '#FFFFFF',
        xMm: bbox.xMm, yMm: bbox.yMm, widthMm: bbox.widthMm, heightMm: bbox.heightMm,
        borderRadiusMm: 0, opacity: 1, zIndex,
      });
    } else if (det.proposedAction === 'image_asset' && det.extractedAssetRef) {
      targetList.push({
        id, ...commonMeta, type: 'IMAGE', label: det.label || 'Graphic', showLabel: false, text: '',
        assetRef: det.extractedAssetRef, visible: true, locked: false, isGuide: false, role: 'asset',
        crop: { x: 0, y: 0, width: 1, height: 1 }, opacity: 1,
        xMm: bbox.xMm, yMm: bbox.yMm, widthMm: bbox.widthMm, heightMm: bbox.heightMm,
        borderRadiusMm: 0, zIndex,
      });
    } else if (det.proposedAction === 'static_text') {
      if (det.kind === 'shape') {
        targetList.push({
          id, ...commonMeta, type: 'BADGE', svgShape: 'rect', label: det.label || 'Shape', showLabel: false,
          text: det.rawText || '', visible: true, locked: false, isGuide: false, role: 'static',
          xMm: bbox.xMm, yMm: bbox.yMm, widthMm: bbox.widthMm, heightMm: bbox.heightMm,
          color, backgroundColor: bgHex, borderRadiusMm: Number(det.borderRadiusMm || 0), opacity, zIndex: 0,
        });
      } else {
        const txt = String(det.rawText || '').trim();
        if (!txt || isPlaceholderHelperText(txt)) continue;
        targetList.push({
          id, ...commonMeta, type: 'STATIC_TEXT', label: txt.slice(0, 24), showLabel: false,
          text: txt.slice(0, 200), visible: true, locked: false, isGuide: false, role: 'static',
          autoFit: true, allowWrap: true, minFontSizePt: 4.2,
          xMm: bbox.xMm, yMm: bbox.yMm, widthMm: bbox.widthMm, heightMm: Math.max(2.4, bbox.heightMm),
          fontSizePt: det.fontSizePt || Math.max(5.0, Math.min(16, round1(bbox.heightMm * 1.4))),
          fontWeight: det.fontWeight || 'bold', color, backgroundColor: '',
          align: det.align || 'left', borderRadiusMm: 0, opacity: 1, zIndex,
        });
      }
    }
  }

  frontElements.sort((a, b) => (a.zIndex || 1) - (b.zIndex || 1));
  backElements.sort((a, b) => (a.zIndex || 1) - (b.zIndex || 1));

  const pal = draft.detectedPalette || {};
  const template = await CardTemplate.create({
    schoolId: school._id,
    name: draft.name.slice(0, 100),
    description: `Draft converted via ${draft.analyzerMode} (${draft.sourceKind})`,
    isBuiltIn: false,
    presetKey: `analyzed-${draft.sourceKind}`,
    status: 'DRAFT',
    isArchived: false,
    archivedAt: null,
    // NEVER persist flattened full-card images as printable backgrounds when components are reconstructed!
    frontBackgroundRef: frontBgRef,
    backBackgroundRef: backBgRef,
    referenceGuideRefs: {
      front: draft.previewRefs?.front || null,
      back: draft.previewRefs?.back || null,
    },
    detectedPalette: pal.primary
      ? {
          primary: pal.primary || '',
          secondary: pal.secondary || '',
          accent: pal.accent || '',
          headerBg: pal.headerBg || '',
          footerBg: pal.footerBg || '',
          background: pal.background || '#FFFFFF',
          colors: Array.isArray(pal.colors) ? pal.colors : [],
        }
      : undefined,
    hasUnresolvedCleanRegions:
      !frontBgRef &&
      Boolean(draft.needsManualCleanSides?.front) &&
      frontElements.filter((e) => !e.isGuide).length === 0,
    cardSize: {
      preset,
      widthMm,
      heightMm,
      safeMarginMm: draft.cardSize?.safeMarginMm ?? 2.5,
    },
    theme: {
      primaryColor: isSafeHexColor(pal.primary) && pal.primary ? pal.primary : '#091315',
      accentColor: isSafeHexColor(pal.accent) && pal.accent ? pal.accent : '#091315',
      backgroundColor: isSafeHexColor(pal.background) && pal.background ? pal.background : '#FFFFFF',
      textColor: '#091315',
      fontFamily: 'Helvetica',
    },
    frontElements,
    backElements,
  });

  return template;
}

/**
 * Repairs legacy broken templates (e.g. static placeholders, duplicate school names,
 * crushed 2mm divider lines, and non-printing guide flags).
 */
export function repairTemplateInPlace(template) {
  let fixedCount = 0;
  let removedCount = 0;
  let guideHiddenCount = 0;
  let linesSlimmedCount = 0;

  const repairList = (elements) => {
    const out = [];
    const hasSchoolName = (elements || []).some((e) => e.type === 'SCHOOL_NAME' && e.visible !== false);
    for (const raw of elements || []) {
      const el = typeof raw.toObject === 'function' ? raw.toObject() : { ...raw };
      if (el.isGuide && el.visible !== false) {
        el.visible = false;
        guideHiddenCount += 1;
      }
      if (el.type === 'BADGE' && el.svgShape === 'line' && el.widthMm > 10 && el.heightMm >= 1.8) {
        el.heightMm = 0.3;
        linesSlimmedCount += 1;
      }
      if (el.type === 'CUSTOM_TEXT') {
        const binding = matchPlaceholderBinding(el.text);
        if (binding === '__IGNORE_PLACEHOLDER__') {
          removedCount += 1;
          continue;
        }
        if (binding === '__STUDENT_PHOTO__') {
          out.push({
            ...el, type: 'STUDENT_PHOTO', label: 'Student Photo', text: '', showLabel: false,
            role: 'asset', widthMm: Math.max(16, el.widthMm || 21), heightMm: Math.max(20, el.heightMm || 26),
          });
          fixedCount += 1;
          continue;
        }
        if (binding === '__SCHOOL_LOGO__') {
          out.push({
            ...el, type: 'SCHOOL_LOGO', label: 'School Logo', text: '', showLabel: false,
            role: 'asset', widthMm: Math.max(8, el.widthMm || 10), heightMm: Math.max(8, el.heightMm || 10),
          });
          fixedCount += 1;
          continue;
        }
        if (binding) {
          out.push({
            ...el, type: 'FIELD', fieldKey: binding, label: el.label || el.text || binding,
            showLabel: false, text: '', role: 'student_field', autoFit: true,
            allowWrap: binding === 'address',
          });
          fixedCount += 1;
          continue;
        }
        if (isSchoolNameText(el.text)) {
          if (hasSchoolName) {
            removedCount += 1;
            continue;
          }
          out.push({
            ...el, type: 'SCHOOL_NAME', label: 'School Name', showLabel: false, text: '', role: 'school_info',
          });
          fixedCount += 1;
          continue;
        }
        if (isSchoolEmailText(el.text)) {
          out.push({
            ...el, type: 'SCHOOL_EMAIL', label: 'School Email', showLabel: false, text: '', role: 'school_info',
          });
          fixedCount += 1;
          continue;
        }
        if (isSchoolAddressHint(el.text)) {
          out.push({
            ...el, type: 'SCHOOL_ADDRESS', label: 'School Address', showLabel: false, text: '', role: 'school_info',
          });
          fixedCount += 1;
          continue;
        }
      }
      out.push(el);
    }
    return out;
  };

  template.frontElements = repairList(template.frontElements);
  template.backElements = repairList(template.backElements);
  return { fixedCount, removedCount, guideHiddenCount, linesSlimmedCount };
}
