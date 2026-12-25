/**
 * GuruTrack Design Engine powered by @google/genai Interactions API + pure-Node PDF/sharp pipeline.
 *
 * Key guarantees:
 *  - Works identically on Windows, Linux, and Docker (ZERO Python, ZERO Poppler).
 *  - Handles JPG, JPEG, PNG, WEBP, single-card PDFs, and multi-card composite PDF sheets.
 *    (Composite PDFs are rasterized locally via pdfjs-dist + @napi-rs/canvas, cover pages skipped,
 *     and individual front/back cards cropped cleanly before parallel per-side analysis.)
 *  - Mode A (`vector` — Default): MANDATORY JSON schema for header, footer, accent curves,
 *    rounded heading pill bars, and decorative waves/arcs — mathematically guarantees colored
 *    headers, curves, footers, and pills NEVER go missing!
 *  - Mode B (`clean_bg` — Exact Artwork + Editable Fields): crops the actual card image (even
 *    from a composite PDF!), runs pure-Node `sharp` border-ring cluster cleaning (~80ms, $0 extra
 *    API cost), and places editable dynamic GuruTrack layers on top. Never strips vector layers
 *    unless a real clean background image was saved.
 *  - Security: `GEMINI_API_KEY` stays strictly server-side, `store: false` on every call,
 *    all SVG paths, colors, field keys, and coordinates sanitized before DB storage.
 */

import sharp from 'sharp';
import { env } from '../config/env.js';
import { AppError } from '../middleware/errorHandler.js';
import {
  generateSafeStorageKey,
  isSafeHexColor,
  validateAndNormalizeImage,
} from './fileValidation.js';
import {
  cropNormalizedRegion,
  renderPdfGraphicPages,
} from './pdfCardRasterizer.js';
import { cleanCardBackgroundWithCV } from './pixelCardCleaner.js';
import {
  buildCurvePathFromControlPoints,
  sanitizeSvgPathData,
  VECTOR_ICONS,
} from '../../../shared/vectorCodes.mjs';

const VALID_ICONS = new Set(Object.keys(VECTOR_ICONS));

const ALLOWED_STUDENT_FIELDS = new Set([
  'fullName',
  'classDivision',
  'className',
  'division',
  'rollNumber',
  'admissionNumber',
  'dateOfBirth',
  'mobileNumber',
  'bloodGroup',
  'address',
  'fatherName',
  'motherName',
  'guardianName',
  'emergencyContact',
  'dateOfIssue',
  'validUntil',
  'busRoute',
  'transportNumber',
  'house',
  'department',
  'course',
  'semester',
  'prn',
  'hostelNumber',
  'aadhaarNumber',
  'academicYear',
]);

const SENSITIVE_FIELD_KEYS = new Set(['aadhaarNumber']);

const CUSTOM_FIELD_KEYS = new Set([
  'fatherName',
  'motherName',
  'guardianName',
  'emergencyContact',
  'dateOfIssue',
  'validUntil',
  'busRoute',
  'transportNumber',
  'house',
  'department',
  'course',
  'semester',
  'prn',
  'hostelNumber',
  'aadhaarNumber',
]);

const VALID_ACTIONS = new Set([
  'field',
  'custom_field',
  'school_name',
  'school_address',
  'school_contact',
  'school_email',
  'school_website',
  'academic_year',
  'school_logo',
  'school_signature',
  'school_stamp',
  'student_photo',
  'qr_code',
  'barcode',
  'svg_path',
  'curve',
  'shape',
  'icon',
  'static_text',
  'ignore',
]);

const VALID_KINDS = new Set([
  'text',
  'student_photo',
  'school_logo',
  'signature',
  'stamp',
  'qr_code',
  'barcode',
  'shape',
  'curve',
  'svg_path',
  'icon',
]);

function round2(n) {
  return Math.round(Number(n) * 100) / 100;
}

function clamp(n, min, max) {
  return Math.max(min, Math.min(max, Number(n) || 0));
}

function safeHex(val, fallback = '#091315') {
  const s = String(val || '').trim();
  if (isSafeHexColor(s) && s) return s;
  return fallback;
}

function hexFromRgb(r, g, b) {
  const toH = (v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0');
  return `#${toH(r)}${toH(g)}${toH(b)}`;
}

function median(arr) {
  if (!arr.length) return 255;
  const s = [...arr].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 === 0 ? (s[m - 1] + s[m]) / 2 : s[m];
}

function parseJsonLoose(rawText) {
  const trimmed = String(rawText || '').trim();
  if (!trimmed) throw new Error('Gemini returned an empty response.');
  try {
    return JSON.parse(trimmed);
  } catch {
    const start = trimmed.indexOf('{');
    const end = trimmed.lastIndexOf('}');
    if (start < 0 || end <= start) {
      throw new Error('Gemini returned malformed JSON. Please retry analysis.');
    }
    return JSON.parse(trimmed.slice(start, end + 1));
  }
}

export function getGeminiApiKey() {
  return (env.geminiApiKey || process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '').trim();
}

export function checkDesignEngineHealth() {
  const apiKey = getGeminiApiKey();
  const model = env.geminiModel || 'gemini-3.5-flash-lite';
  if (!apiKey) {
    return {
      available: false,
      engine: 'gurutrack-gemini-engine',
      model,
      mode: 'unavailable',
      message:
        'GEMINI_API_KEY is not configured in server/.env yet. Add a free key from Google AI Studio to enable smart card reconstruction (SVG, vector PDF, and JSON imports still work directly).',
    };
  }
  return {
    available: true,
    engine: 'gurutrack-gemini-engine',
    model,
    mode: 'gemini',
    message: `Smart Design Engine ready (${model}).`,
  };
}

const BOX_SCHEMA = {
  type: 'object',
  description: 'Bounding box in 0..1000 normalized coordinates (x1=left, y1=top, x2=right, y2=bottom).',
  properties: {
    x1: { type: 'number' },
    y1: { type: 'number' },
    x2: { type: 'number' },
    y2: { type: 'number' },
  },
  required: ['x1', 'y1', 'x2', 'y2'],
};

function boxToArr(box) {
  if (Array.isArray(box) && box.length >= 4) return box.map(Number);
  if (box && typeof box === 'object' && 'x1' in box && 'y1' in box && 'x2' in box && 'y2' in box) {
    return [Number(box.x1), Number(box.y1), Number(box.x2), Number(box.y2)];
  }
  return null;
}

// === Stage 1 Schema: Fast exact card boundary locator for PDF sheets ===
const SHEET_CARDS_SCHEMA = {
  type: 'object',
  properties: {
    cards: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          side: { type: 'string', enum: ['front', 'back'] },
          orientation: { type: 'string', enum: ['portrait', 'landscape'] },
          box: BOX_SCHEMA,
        },
        required: ['side', 'orientation', 'box'],
      },
    },
  },
  required: ['cards'],
};

// === Stage 2 Schema: Per-side MANDATORY layout + editable elements ===
const BAND_SCHEMA = {
  type: 'object',
  properties: {
    present: { type: 'boolean' },
    style: { type: 'string', enum: ['curved', 'flat'] },
    box: BOX_SCHEMA,
    backgroundColor: { type: 'string' },
    pathData: {
      type: 'string',
      description: 'Closed SVG path `d` in 0..1000 global card coordinates describing this exact band shape.',
    },
    accentColor: { type: 'string' },
    accentThicknessMm: { type: 'number' },
    accentControlPoints: {
      type: 'array',
      items: { type: 'array', items: { type: 'number' } },
      description: '4 [x, y] cubic Bezier points in 0..1000 card coordinates tracing the colored accent ribbon along the band edge.',
    },
  },
  required: ['present', 'style', 'box', 'backgroundColor'],
};

const SIDE_ANALYSIS_SCHEMA = {
  type: 'object',
  properties: {
    orientation: { type: 'string', enum: ['portrait', 'landscape'] },
    lanyardHoleDetected: { type: 'boolean' },
    lanyardHoleBox: BOX_SCHEMA,
    palette: {
      type: 'object',
      properties: {
        primary: { type: 'string' },
        secondary: { type: 'string' },
        accent: { type: 'string' },
        headerBg: { type: 'string' },
        footerBg: { type: 'string' },
        background: { type: 'string' },
        colors: { type: 'array', items: { type: 'string' } },
      },
      required: ['primary', 'background'],
    },
    layout: {
      type: 'object',
      properties: {
        header: BAND_SCHEMA,
        footer: BAND_SCHEMA,
        topAccentCurve: {
          type: 'object',
          properties: {
            present: { type: 'boolean' },
            color: { type: 'string' },
            thicknessMm: { type: 'number' },
            controlPoints: { type: 'array', items: { type: 'array', items: { type: 'number' } } },
          },
        },
        pillBars: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              box: BOX_SCHEMA,
              backgroundColor: { type: 'string' },
              strokeColor: { type: 'string' },
              borderRadiusMm: { type: 'number' },
            },
            required: ['box', 'backgroundColor'],
          },
        },
        decorativeGraphics: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              name: { type: 'string' },
              box: BOX_SCHEMA,
              pathData: { type: 'string' },
              fillColor: { type: 'string' },
              strokeColor: { type: 'string' },
              strokeWidthMm: { type: 'number' },
              opacity: { type: 'number' },
            },
            required: ['box', 'pathData'],
          },
        },
      },
      required: ['header', 'footer', 'pillBars'],
    },
    elements: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          name: { type: 'string' },
          kind: {
            type: 'string',
            enum: ['shape', 'icon', 'text', 'student_photo', 'school_logo', 'signature', 'stamp', 'qr_code', 'barcode'],
          },
          action: {
            type: 'string',
            enum: [
              'shape',
              'icon',
              'static_text',
              'field',
              'custom_field',
              'school_name',
              'school_address',
              'school_contact',
              'school_email',
              'school_website',
              'academic_year',
              'school_logo',
              'school_signature',
              'school_stamp',
              'student_photo',
              'qr_code',
              'barcode',
              'ignore',
            ],
          },
          fieldKey: { type: 'string' },
          label: { type: 'string' },
          text: { type: 'string' },
          box: BOX_SCHEMA,
          color: { type: 'string' },
          backgroundColor: { type: 'string' },
          strokeColor: { type: 'string' },
          strokeWidthMm: { type: 'number' },
          borderRadiusMm: { type: 'number' },
          fontSizePt: { type: 'number' },
          fontWeight: { type: 'string', enum: ['normal', 'bold'] },
          align: { type: 'string', enum: ['left', 'center', 'right'] },
          iconName: {
            type: 'string',
            enum: ['globe', 'phone', 'mail', 'location', 'info', 'calendar', 'shield', 'user', 'check', ''],
          },
          zIndex: { type: 'number' },
          needsReview: { type: 'boolean' },
          removeInCleanBg: { type: 'boolean' },
        },
        required: ['kind', 'action', 'box'],
      },
    },
    warnings: { type: 'array', items: { type: 'string' } },
  },
  required: ['orientation', 'palette', 'layout', 'elements'],
};

function buildSidePrompt({ side, importMode, cardWidthMm, cardHeightMm, excludeLanyardHole }) {
  return `You are GuruTrack's precision ID Card Layout & Vector Reconstruction Engine.
Analyze this SINGLE ${side.toUpperCase()} side of a school/college ID card image (${cardWidthMm || 'auto'} x ${cardHeightMm || 'auto'} mm).
Every coordinate "box": [x1, y1, x2, y2], every "pathData", and every "controlPoints" uses normalized 0..1000 coordinates (top-left=[0,0], bottom-right=[1000,1000]).

STEP 1 — MANDATORY "layout" OBJECT (NEVER OMIT!):
- layout.header: Report present=true if there is ANY colored/dark/curved top banner! Give exact box, backgroundColor hex, style ("curved"|"flat"), closed SVG pathData tracing the exact bottom curve/wave in 0..1000 coords, PLUS accentColor / accentThicknessMm (0.6-1.4) / 4 cubic Bezier accentControlPoints [[x0,y0],[x1,y1],[x2,y2],[x3,y3]] if there is a contrasting stripe/wave along the header edge.
- layout.topAccentCurve: If a separate secondary colored stripe runs near the top edge (e.g. diagonal corner accent), report it here.
- layout.footer: Report present=true if there is ANY colored/dark/curved bottom banner! Give exact box, backgroundColor hex, style, closed SVG pathData, PLUS accentColor / accentThicknessMm / 4 accentControlPoints if a contrasting stripe runs along the footer top edge.
- layout.pillBars: Report EVERY solid rounded rectangle / pill banner bar behind headings (for example behind "STUDENT IDENTITY CARD" or "INSTRUCTIONS / TERMS:") with exact box, backgroundColor, strokeColor (if any), and borderRadiusMm (half height in mm).
- layout.decorativeGraphics: ${importMode === 'clean_bg' ? 'Return empty array [] (original artwork is preserved).' : 'Reconstruct subtle pastel waves, diagonal soft ribbons, and hollow concentric circular arc patterns (use strokeColor with fillColor="" for hollow arcs, fillColor with strokeColor="" for soft waves, opacity 0.25-0.75).'}

STEP 2 — "elements" ARRAY (exact positions, clean English spacing, ZERO sample PII!):
1. Split every "LABEL: VALUE" row into TWO elements:
   - Static label: kind="text", action="static_text", text="NAME:" (proper English spaces, exact color).
   - Dynamic student value: kind="text", action="field" (or "custom_field"), text="", fieldKey from:
     fullName, classDivision, className, division, rollNumber, admissionNumber, dateOfBirth,
     mobileNumber, bloodGroup, address, fatherName, motherName, guardianName,
     emergencyContact, dateOfIssue, validUntil, busRoute, transportNumber, house,
     department, course, semester, prn, hostelNumber, academicYear.
   - Multi-line address: label on top, tall value box covering all address lines.
2. NEVER put real/sample student names, numbers, dates, addresses, Aadhaar digits, or barcode digits (like "HF-1124") in any "text" field!
3. Sensitive national IDs (Aadhaar): set action="ignore", fieldKey="aadhaarNumber", text="", needsReview=true, removeInCleanBg=true on BOTH the Aadhaar label and the Aadhaar value.
4. School branding MUST use empty live bindings (text=""):
   - action="school_name" (combine multi-line school name stack into ONE element!),
   - action="school_address" (ALWAYS emit SEPARATELY right below school_name if an address/location line appears in the header OR in the footer!),
   - action="school_contact", "school_email", "school_website", "academic_year".
   - action="school_logo" (do NOT trace logo internals).
   - action="student_photo" (include exact border strokeColor, strokeWidthMm, borderRadiusMm; do NOT keep sample photo).
   - action="school_signature" ABOVE the "PRINCIPAL" label & underline (never copy original ink!).
   - action="shape" for thin divider/signature underlines (~0.3-0.5mm tall).
   - action="qr_code" / "barcode" with fieldKey="admissionNumber".
5. Add crisp small vector icons (kind="icon", action="icon", iconName in globe|phone|mail|location|info|calendar|shield|user|check) next to URL, phone, email, or footer address lines.
6. Keep consistent crisp fontSizePt (typically 5.0-7.2pt for body labels/values, 7.5-9.5pt for school name, 4.5-6.0pt for instructions/footer) and exact aligned row y-coordinates.
7. Detect top lanyard punch hole if present (lanyardHoleDetected=true, lanyardHoleBox=[x1,y1,x2,y2], exclude=${excludeLanyardHole}).
8. Set removeInCleanBg=true on every text element, logo, photo, signature, stamp, QR code, and barcode.

Return ONLY valid JSON matching the schema.`;
}

function normalizedBoxToMm(box, cardW, cardH, minW = 0.2, minH = 0.1) {
  const arr = boxToArr(box) || [0, 0, 100, 50];
  const x1 = clamp(arr[0], 0, 999);
  const y1 = clamp(arr[1], 0, 999);
  const x2 = clamp(arr[2], x1 + 1, 1000);
  const y2 = clamp(arr[3], y1 + 1, 1000);
  const xMm = round2((x1 / 1000) * cardW);
  const yMm = round2((y1 / 1000) * cardH);
  const widthMm = round2(Math.max(minW, Math.min(cardW - xMm, ((x2 - x1) / 1000) * cardW)));
  const heightMm = round2(Math.max(minH, Math.min(cardH - yMm, ((y2 - y1) / 1000) * cardH)));
  return { x1, y1, x2, y2, bboxMm: { xMm, yMm, widthMm, heightMm } };
}

/**
 * Pure-Node `sharp` pixel-selective background cleaner for Mode B (zero paid image-edit API!).
 *
 * - For `text` & `icon` boxes: finds the dominant background color bucket INSIDE the box
 *   itself (so dark navy pills stay dark navy and never bleed white from outside!), then
 *   erases ONLY contrasting ink pixels (+2px dilation), leaving rounded pill shapes, golden
 *   curves, signature underlines, and pastel waves 100% untouched!
 * - For `student_photo`: fills inner area white (overlay sets strokeWidthMm=0 so NO double frame!).
 * - For `logo` / `qr_code` / `barcode` / `signature` / `lanyard`: fills cleanly with the
 *   dominant cluster of its inner perimeter pixels.
 */
export async function cleanCardBackgroundWithSharp(sourceBuffer, removalBoxes, { maxSide = 1200, excludeLanyard = true } = {}) {
  const norm = await validateAndNormalizeImage(sourceBuffer, {
    width: maxSide,
    height: maxSide,
    fit: 'inside',
    withoutEnlargement: true,
    outputFormat: 'png',
  });

  const { data, info } = await sharp(norm.buffer)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const W = info.width;
  const H = info.height;
  const ch = info.channels;
  const out = Buffer.from(data);

  const colorDist = (r1, g1, b1, r2, g2, b2) =>
    Math.abs(r1 - r2) + Math.abs(g1 - g2) + Math.abs(b1 - b2);

  // Fast quantized dominant-color bucket finder (returns exact median RGB of largest cluster)
  const dominantBgRgb = (xs, ys) => {
    const buckets = new Map();
    for (let i = 0; i < xs.length; i += 1) {
      const cx = clamp(xs[i], 0, W - 1);
      const cy = clamp(ys[i], 0, H - 1);
      const idx = (cy * W + cx) * ch;
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];
      const key = `${r >> 4},${g >> 4},${b >> 4}`;
      let entry = buckets.get(key);
      if (!entry) {
        entry = { count: 0, rs: [], gs: [], bs: [] };
        buckets.set(key, entry);
      }
      entry.count += 1;
      if (entry.rs.length < 256) {
        entry.rs.push(r);
        entry.gs.push(g);
        entry.bs.push(b);
      }
    }
    let best = null;
    for (const entry of buckets.values()) {
      if (!best || entry.count > best.count) best = entry;
    }
    if (!best) return [255, 255, 255];
    return [
      Math.round(median(best.rs)),
      Math.round(median(best.gs)),
      Math.round(median(best.bs)),
    ];
  };

  for (const item of removalBoxes || []) {
    if (!item || !Array.isArray(item.box) || item.box.length < 4) continue;
    if (!excludeLanyard && item.isLanyard) continue;

    const kind = item.kind || 'text';
    const isSelective = kind === 'text' || kind === 'icon' || kind === 'signature';
    const pad =
      item.padPx !== undefined
        ? item.padPx
        : kind === 'student_photo'
        ? -2 // stay strictly inside card's existing colored photo border!
        : kind === 'text' || kind === 'icon'
        ? 0
        : isSelective
        ? 2
        : 3;

    const x1 = clamp(Math.floor((item.box[0] / 1000) * W) - pad, 0, W - 2);
    const y1 = clamp(Math.floor((item.box[1] / 1000) * H) - pad, 0, H - 2);
    const x2 = clamp(Math.ceil((item.box[2] / 1000) * W) + pad, x1 + 2, W);
    const y2 = clamp(Math.ceil((item.box[3] / 1000) * H) + pad, y1 + 2, H);
    const bw = x2 - x1;
    const bh = y2 - y1;

    if (kind === 'student_photo') {
      // Fill interior white only; overlay photo renders with strokeWidthMm=0 so ZERO double border!
      for (let y = y1; y < y2; y += 1) {
        for (let x = x1; x < x2; x += 1) {
          const idx = (y * W + x) * ch;
          out[idx] = 255;
          out[idx + 1] = 255;
          out[idx + 2] = 255;
          out[idx + 3] = 255;
        }
      }
      continue;
    }

    // Sample INSIDE box (and thin inner edge) to detect true surface color without escaping onto neighbors!
    const sXs = [];
    const sYs = [];
    const stepX = Math.max(1, Math.floor(bw / 28));
    const stepY = Math.max(1, Math.floor(bh / 20));
    for (let y = y1; y < y2; y += stepY) {
      for (let x = x1; x < x2; x += stepX) {
        sXs.push(x);
        sYs.push(y);
      }
    }
    const [br, bg, bb] = dominantBgRgb(sXs, sYs);

    if (isSelective) {
      // Mark ONLY contrasting ink pixels (preserves dark pill shapes, curves, yellow stripes, underline!)
      const mask = new Uint8Array(bw * bh);
      const threshold = 24;
      for (let dy = 0; dy < bh; dy += 1) {
        const y = y1 + dy;
        for (let dx = 0; dx < bw; dx += 1) {
          const x = x1 + dx;
          const idx = (y * W + x) * ch;
          if (colorDist(data[idx], data[idx + 1], data[idx + 2], br, bg, bb) > threshold) {
            mask[dy * bw + dx] = 1;
          }
        }
      }
      // 3px dilation to remove anti-aliased letter halos completely
      for (let dy = 0; dy < bh; dy += 1) {
        const yLo = Math.max(0, dy - 3);
        const yHi = Math.min(bh - 1, dy + 3);
        for (let dx = 0; dx < bw; dx += 1) {
          let hit = 0;
          const xLo = Math.max(0, dx - 3);
          const xHi = Math.min(bw - 1, dx + 3);
          for (let ny = yLo; ny <= yHi && !hit; ny += 1) {
            const row = ny * bw;
            for (let nx = xLo; nx <= xHi; nx += 1) {
              if (mask[row + nx]) {
                hit = 1;
                break;
              }
            }
          }
          if (hit) {
            const idx = ((y1 + dy) * W + (x1 + dx)) * ch;
            // Don't erase saturated yellow/gold borders or horizontal dark lines inside signature box!
            const pr = data[idx];
            const pg = data[idx + 1];
            const pb = data[idx + 2];
            if (kind === 'signature' && dy >= bh - 4 && pr < 90 && pg < 90 && pb < 90) {
              continue;
            }
            out[idx] = br;
            out[idx + 1] = bg;
            out[idx + 2] = bb;
            out[idx + 3] = 255;
          }
        }
      }
    } else {
      // Solid fill strictly inside box for logo / QR / barcode / lanyard hole
      for (let y = y1; y < y2; y += 1) {
        for (let x = x1; x < x2; x += 1) {
          const idx = (y * W + x) * ch;
          out[idx] = br;
          out[idx + 1] = bg;
          out[idx + 2] = bb;
          out[idx + 3] = 255;
        }
      }
    }
  }

  const cleaned = await sharp(out, { raw: { width: W, height: H, channels: ch } })
    .png()
    .toBuffer();

  return { buffer: cleaned, width: W, height: H };
}

function synthesizeBandElement({ band, kind, side, cardW, cardH, defaultColor, zIndex, linkedGroup }) {
  const bArr = boxToArr(band?.box);
  if (!band?.present || !bArr) return [];
  const { x1, y1, x2, y2, bboxMm } = normalizedBoxToMm(bArr, cardW, cardH, 2, 1);
  const bgColor = safeHex(band.backgroundColor, defaultColor);
  const out = [];

  const cleanPath = sanitizeSvgPathData(String(band.pathData || ''));
  let pathData = cleanPath;
  let pathViewBox = `${round2(x1)} ${round2(y1)} ${Math.max(1, round2(x2 - x1))} ${Math.max(1, round2(y2 - y1))}`;

  if (!pathData) {
    // Guaranteed fallback SVG band shape synthesized directly from required box + curve
    if (band.style === 'curved' && Array.isArray(band.accentControlPoints) && band.accentControlPoints.length >= 4) {
      const [p0, p1, p2, p3] = band.accentControlPoints;
      if (kind === 'header') {
        pathData = `M 0 0 L 1000 0 L 1000 ${round2(p3[1])} C ${round2(p2[0])} ${round2(p2[1])}, ${round2(p1[0])} ${round2(p1[1])}, 0 ${round2(p0[1])} Z`;
      } else {
        pathData = `M 0 ${round2(p0[1])} C ${round2(p1[0])} ${round2(p1[1])}, ${round2(p2[0])} ${round2(p2[1])}, 1000 ${round2(p3[1])} L 1000 1000 L 0 1000 Z`;
      }
      pathViewBox = `${round2(x1)} ${round2(y1)} ${Math.max(1, round2(x2 - x1))} ${Math.max(1, round2(y2 - y1))}`;
    } else {
      pathData = `M ${round2(x1)} ${round2(y1)} L ${round2(x2)} ${round2(y1)} L ${round2(x2)} ${round2(y2)} L ${round2(x1)} ${round2(y2)} Z`;
    }
  }

  out.push({
    id: `${side[0]}-${kind}-band`,
    side,
    kind: 'svg_path',
    category: 'static',
    rawText: '',
    color: bgColor,
    backgroundColor: bgColor,
    strokeColor: '',
    strokeWidthMm: 0,
    borderRadiusMm: 0,
    rotation: 0,
    opacity: 1,
    pathData,
    pathViewBox,
    iconName: '',
    linkedColorGroup: linkedGroup,
    zIndex,
    align: 'left',
    fontSizePt: 8,
    fontWeight: 'normal',
    confidence: 0.94,
    bboxMm,
    proposedAction: 'svg_path',
    proposedFieldKey: '',
    label: kind === 'header' ? 'Header Background' : 'Footer Background',
    name: kind === 'header' ? 'Header Background' : 'Footer Background',
    isPlaceholder: false,
    needsReview: false,
    needsManualClean: false,
    isUnresolved: false,
    extractedAssetRef: '',
  });

  // Contrasting accent curve along header bottom or footer top
  if (band.accentColor && Array.isArray(band.accentControlPoints) && band.accentControlPoints.length >= 3) {
    const accHex = safeHex(band.accentColor, '');
    if (accHex) {
      const pts = band.accentControlPoints.slice(0, 4);
      const xs = pts.map((p) => Number(p[0]));
      const ys = pts.map((p) => Number(p[1]));
      const swMm = round2(clamp(band.accentThicknessMm || 0.75, 0.35, 3.0));
      const padNorm = Math.ceil((swMm / Math.max(1, cardH)) * 1000) + 6;
      const cx1 = clamp(Math.min(...xs), 0, 998);
      const cy1 = clamp(Math.min(...ys) - padNorm, 0, 998);
      const cx2 = clamp(Math.max(...xs), cx1 + 2, 1000);
      const cy2 = clamp(Math.max(...ys) + padNorm, cy1 + 2, 1000);
      const cBox = normalizedBoxToMm([cx1, cy1, cx2, cy2], cardW, cardH, 2, 1.5);
      const ctrlMm = pts.map((pt) => ({
        xMm: round2(((Number(pt[0]) - cBox.x1) / 1000) * cardW),
        yMm: round2(((Number(pt[1]) - cBox.y1) / 1000) * cardH),
      }));
      const curvePath = sanitizeSvgPathData(
        buildCurvePathFromControlPoints(ctrlMm, cBox.bboxMm.widthMm, cBox.bboxMm.heightMm)
      );
      if (curvePath) {
        out.push({
          id: `${side[0]}-${kind}-accent-curve`,
          side,
          kind: 'curve',
          category: 'static',
          rawText: '',
          color: accHex,
          backgroundColor: '',
          strokeColor: accHex,
          strokeWidthMm: swMm,
          borderRadiusMm: 0,
          rotation: 0,
          opacity: 1,
          pathData: curvePath,
          pathViewBox: `0 0 ${cBox.bboxMm.widthMm} ${cBox.bboxMm.heightMm}`,
          controlPoints: ctrlMm,
          iconName: '',
          linkedColorGroup: 'accent',
          zIndex: zIndex + 1,
          align: 'left',
          fontSizePt: 8,
          fontWeight: 'normal',
          confidence: 0.92,
          bboxMm: cBox.bboxMm,
          proposedAction: 'curve',
          proposedFieldKey: '',
          label: kind === 'header' ? 'Header Accent Curve' : 'Footer Accent Curve',
          name: kind === 'header' ? 'Header Accent Curve' : 'Footer Accent Curve',
          isPlaceholder: false,
          needsReview: false,
          needsManualClean: false,
          isUnresolved: false,
          extractedAssetRef: '',
        });
      }
    }
  }

  return out;
}

function buildDetectionsAndRemovals({ parsed, side, cardW, cardH, emitVectors, excludeLanyardHole }) {
  const detections = [];
  const removalBoxes = [];
  const warnings = Array.isArray(parsed.warnings)
    ? parsed.warnings.map((w) => `[${side.toUpperCase()}] ${String(w).slice(0, 260)}`)
    : [];
  const usedIds = new Set();

  const lanyardArr = boxToArr(parsed.lanyardHoleBox);
  if (parsed.lanyardHoleDetected && lanyardArr && excludeLanyardHole) {
    removalBoxes.push({ box: lanyardArr, kind: 'shape', isLanyard: true, padPx: 4 });
  }

  // 1) Mandatory structural layout layers (header, footer, top corner accent, pill bars, decorative arcs/waves)
  if (emitVectors && parsed.layout) {
    const pal = parsed.palette || {};
    detections.push(
      ...synthesizeBandElement({
        band: parsed.layout.header,
        kind: 'header',
        side,
        cardW,
        cardH,
        defaultColor: safeHex(pal.headerBg || pal.primary, '#0f2b4e'),
        zIndex: 2,
        linkedGroup: 'headerBg',
      })
    );
    detections.push(
      ...synthesizeBandElement({
        band: parsed.layout.footer,
        kind: 'footer',
        side,
        cardW,
        cardH,
        defaultColor: safeHex(pal.footerBg || pal.primary, '#0f2b4e'),
        zIndex: 2,
        linkedGroup: 'footerBg',
      })
    );
    const topAcc = parsed.layout.topAccentCurve;
    if (topAcc?.present && Array.isArray(topAcc.controlPoints) && topAcc.controlPoints.length >= 3 && topAcc.color) {
      const pts = topAcc.controlPoints.slice(0, 4);
      const swMm = round2(clamp(topAcc.thicknessMm || 0.75, 0.35, 3.0));
      const padNorm = Math.ceil((swMm / Math.max(1, cardH)) * 1000) + 6;
      const cx1 = clamp(Math.min(...pts.map((p) => Number(p[0]))), 0, 998);
      const cy1 = clamp(Math.min(...pts.map((p) => Number(p[1]))) - padNorm, 0, 998);
      const cx2 = clamp(Math.max(...pts.map((p) => Number(p[0]))), cx1 + 2, 1000);
      const cy2 = clamp(Math.max(...pts.map((p) => Number(p[1]))) + padNorm, cy1 + 2, 1000);
      const cBox = normalizedBoxToMm([cx1, cy1, cx2, cy2], cardW, cardH, 2, 1.5);
      const ctrlMm = pts.map((pt) => ({
        xMm: round2(((Number(pt[0]) - cBox.x1) / 1000) * cardW),
        yMm: round2(((Number(pt[1]) - cBox.y1) / 1000) * cardH),
      }));
      const pathData = sanitizeSvgPathData(
        buildCurvePathFromControlPoints(ctrlMm, cBox.bboxMm.widthMm, cBox.bboxMm.heightMm)
      );
      if (pathData) {
        const hex = safeHex(topAcc.color, '#eab308');
        detections.push({
          id: `${side[0]}-top-accent-curve`,
          side,
          kind: 'curve',
          category: 'static',
          rawText: '',
          color: hex,
          backgroundColor: '',
          strokeColor: hex,
          strokeWidthMm: swMm,
          borderRadiusMm: 0,
          rotation: 0,
          opacity: 1,
          pathData,
          pathViewBox: `0 0 ${cBox.bboxMm.widthMm} ${cBox.bboxMm.heightMm}`,
          controlPoints: ctrlMm,
          iconName: '',
          linkedColorGroup: 'accent',
          zIndex: 3,
          align: 'left',
          fontSizePt: 8,
          fontWeight: 'normal',
          confidence: 0.9,
          bboxMm: cBox.bboxMm,
          proposedAction: 'curve',
          proposedFieldKey: '',
          label: 'Top Accent Curve',
          name: 'Top Accent Curve',
          isPlaceholder: false,
          needsReview: false,
          needsManualClean: false,
          isUnresolved: false,
          extractedAssetRef: '',
        });
      }
    }
    (parsed.layout.pillBars || []).forEach((pill, idx) => {
      const pArr = boxToArr(pill.box);
      if (!pArr) return;
      const { bboxMm } = normalizedBoxToMm(pArr, cardW, cardH, 4, 1.8);
      const bg = safeHex(pill.backgroundColor, safeHex(pal.headerBg || pal.primary, '#0f2b4e'));
      detections.push({
        id: `${side[0]}-pill-bar-${idx + 1}`,
        side,
        kind: 'shape',
        category: 'static',
        rawText: '',
        color: bg,
        backgroundColor: bg,
        strokeColor: pill.strokeColor ? safeHex(pill.strokeColor, '') : '',
        strokeWidthMm: pill.strokeColor ? 0.35 : 0,
        borderRadiusMm: round2(pill.borderRadiusMm || bboxMm.heightMm / 2),
        rotation: 0,
        opacity: 1,
        pathData: '',
        pathViewBox: '',
        iconName: '',
        linkedColorGroup: 'headerBg',
        zIndex: 4,
        align: 'left',
        fontSizePt: 8,
        fontWeight: 'normal',
        confidence: 0.93,
        bboxMm,
        proposedAction: 'shape',
        proposedFieldKey: '',
        label: `Heading Pill ${idx + 1}`,
        name: `Heading Pill ${idx + 1}`,
        isPlaceholder: false,
        needsReview: false,
        needsManualClean: false,
        isUnresolved: false,
        extractedAssetRef: '',
      });
    });
    (parsed.layout.decorativeGraphics || []).forEach((g, idx) => {
      const cleanPath = sanitizeSvgPathData(String(g.pathData || ''));
      const gArr = boxToArr(g.box);
      if (!cleanPath || !gArr) return;
      const { x1, y1, x2, y2, bboxMm } = normalizedBoxToMm(gArr, cardW, cardH, 2, 2);
      const stroke = g.strokeColor ? safeHex(g.strokeColor, '') : '';
      const fill = g.fillColor ? safeHex(g.fillColor, '') : stroke ? '' : safeHex(pal.secondary, '#dcebfa');
      detections.push({
        id: `${side[0]}-decor-${idx + 1}`,
        side,
        kind: 'svg_path',
        category: 'static',
        rawText: '',
        color: fill || stroke,
        backgroundColor: fill,
        strokeColor: stroke,
        strokeWidthMm: stroke ? round2(clamp(g.strokeWidthMm || 0.25, 0.15, 2.0)) : 0,
        borderRadiusMm: 0,
        rotation: 0,
        opacity: round2(clamp(g.opacity ?? 0.55, 0.12, 1)),
        pathData: cleanPath,
        pathViewBox: `${round2(x1)} ${round2(y1)} ${Math.max(1, round2(x2 - x1))} ${Math.max(1, round2(y2 - y1))}`,
        iconName: '',
        linkedColorGroup: 'secondary',
        zIndex: 1,
        align: 'left',
        fontSizePt: 8,
        fontWeight: 'normal',
        confidence: 0.85,
        bboxMm,
        proposedAction: 'svg_path',
        proposedFieldKey: '',
        label: String(g.name || `Decorative Wave ${idx + 1}`).slice(0, 60),
        name: String(g.name || `Decorative Wave ${idx + 1}`).slice(0, 60),
        isPlaceholder: false,
        needsReview: false,
        needsManualClean: false,
        isUnresolved: false,
        extractedAssetRef: '',
      });
    });
  }

  for (const d of detections) usedIds.add(d.id);

  // 2) Elements (text, dynamic fields, school info, photo frame, logo, signature, QR, barcode, icons, lines)
  let seq = 0;
  for (const el of parsed.elements || []) {
    const eArr = boxToArr(el?.box);
    if (!el || !eArr) continue;
    seq += 1;
    let id = String(el.id || `${side[0]}-${el.kind}-${seq}`).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 60) || `${side[0]}-el-${seq}`;
    if (usedIds.has(id)) id = `${id}-${seq}`;
    usedIds.add(id);

    const rawKind = VALID_KINDS.has(el.kind) ? el.kind : 'text';
    let action = VALID_ACTIONS.has(el.action) ? el.action : 'static_text';
    const minH = action === 'shape' ? 0.2 : 0.6;
    const { x1, y1, x2, y2, bboxMm } = normalizedBoxToMm(eArr, cardW, cardH, 0.4, minH);

    // Track removal boxes for Mode B clean background (skip lines/shapes when clean_bg keeps them)
    if (action !== 'shape' && (el.removeInCleanBg !== false)) {
      removalBoxes.push({
        box: [x1, y1, x2, y2],
        kind: rawKind,
      });
    }
    if (!emitVectors && action === 'shape') continue;

    let fieldKey = String(el.fieldKey || '').trim();
    let needsReview = Boolean(el.needsReview);
    let category = 'static';
    let rawText = '';

    if (action === 'field' || action === 'custom_field') {
      if (!ALLOWED_STUDENT_FIELDS.has(fieldKey)) {
        const cleanKey = fieldKey.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 32);
        fieldKey = cleanKey || `custom_${seq}`;
        action = 'custom_field';
        needsReview = true;
      } else if (SENSITIVE_FIELD_KEYS.has(fieldKey)) {
        action = 'ignore';
        needsReview = true;
        category = 'uncertain';
        warnings.push(
          `[${side.toUpperCase()}] Detected sensitive field "${el.label || fieldKey}" — disabled by default for student privacy.`
        );
      } else if (CUSTOM_FIELD_KEYS.has(fieldKey)) {
        action = 'custom_field';
        needsReview = true;
      }
      if (action !== 'ignore') category = 'student_field';
      rawText = '';
    } else if (
      ['school_name', 'school_address', 'school_contact', 'school_email', 'school_website', 'academic_year', 'school_logo', 'school_signature', 'school_stamp'].includes(action)
    ) {
      category = 'school_info';
      rawText = '';
    } else if (action === 'student_photo') {
      category = 'asset';
      rawText = '';
    } else if (action === 'qr_code' || action === 'barcode') {
      category = 'student_field';
      fieldKey = 'admissionNumber';
      rawText = '';
    } else if (action === 'static_text') {
      const txt = String(el.text || el.label || '').trim().slice(0, 400);
      if (/^aadha?a?r\b/i.test(txt)) {
        action = 'ignore';
        category = 'uncertain';
        rawText = '';
        needsReview = true;
      } else {
        category = 'static';
        rawText = txt;
        if (!rawText) continue;
      }
    } else if (action === 'ignore') {
      category = 'uncertain';
      rawText = fieldKey === 'aadhaarNumber' ? '' : String(el.label || '').trim().slice(0, 80);
    }

    const iconName = VALID_ICONS.has(el.iconName) ? el.iconName : '';
    const defaultZ = action === 'shape' ? 6 : action === 'student_photo' ? 5 : 9;

    // Ensure icons in dark footer/header bands stay high-contrast white instead of black #091315
    let resolvedColor = safeHex(el.color, '#091315');
    if (action === 'icon' && resolvedColor.toLowerCase() === '#091315' && (y1 >= 880 || y2 <= 220)) {
      resolvedColor = '#FFFFFF';
    }
    // In Mode B (clean_bg), keep student_photo borderless so original baked yellow/colored border isn't doubled!
    const resolvedStrokeWidth =
      action === 'student_photo' && !emitVectors
        ? 0
        : round2(clamp(el.strokeWidthMm ?? (action === 'student_photo' ? 0.5 : 0), 0, 10));

    detections.push({
      id,
      side,
      kind: rawKind,
      category,
      rawText,
      color: resolvedColor,
      backgroundColor: el.backgroundColor ? safeHex(el.backgroundColor, '') : '',
      strokeColor: action === 'student_photo' && !emitVectors ? '' : (el.strokeColor ? safeHex(el.strokeColor, '') : ''),
      strokeWidthMm: resolvedStrokeWidth,
      borderRadiusMm: round2(clamp(el.borderRadiusMm ?? (action === 'student_photo' ? 2.0 : 0), 0, 35)),
      rotation: 0,
      opacity: 1,
      pathData: '',
      pathViewBox: '',
      iconName: action === 'icon' ? iconName || 'info' : '',
      linkedColorGroup: '',
      zIndex: Number.isFinite(el.zIndex) ? clamp(el.zIndex, 0, 30) : defaultZ,
      align: ['left', 'center', 'right'].includes(el.align) ? el.align : 'left',
      fontSizePt: round2(clamp(el.fontSizePt ?? 6.2, 3.5, 36)),
      fontWeight: el.fontWeight === 'bold' ? 'bold' : 'normal',
      confidence: 0.92,
      bboxMm,
      proposedAction: action,
      proposedFieldKey: fieldKey,
      label: String(el.label || el.name || rawText || rawKind).slice(0, 80),
      name: String(el.name || el.label || rawText || rawKind).slice(0, 80),
      isPlaceholder: false,
      needsReview,
      needsManualClean: false,
      isUnresolved: false,
      extractedAssetRef: '',
    });
  }

  return { detections, removalBoxes, warnings };
}

function computeStats(detections) {
  return {
    totalComponents: detections.length,
    textComponents: detections.filter((d) => d.kind === 'text').length,
    dynamicStudentFields: detections.filter((d) => ['field', 'custom_field'].includes(d.proposedAction)).length,
    schoolFields: detections.filter(
      (d) => String(d.proposedAction || '').startsWith('school_') || d.proposedAction === 'academic_year'
    ).length,
    shapesAndCurves: detections.filter((d) => ['svg_path', 'curve', 'shape'].includes(d.proposedAction)).length,
    icons: detections.filter((d) => d.proposedAction === 'icon').length,
    imagesAndFrames: detections.filter((d) =>
      ['student_photo', 'school_logo', 'school_signature', 'school_stamp'].includes(d.proposedAction)
    ).length,
    codesDetected: detections.filter((d) => ['qr_code', 'barcode'].includes(d.proposedAction)).length,
    needsReviewCount: detections.filter((d) => d.needsReview).length,
    unmappedOrIgnoredCount: detections.filter((d) => d.proposedAction === 'ignore').length,
  };
}

function extractInteractionOutputText(data) {
  if (!data) return '';
  if (typeof data.output_text === 'string' && data.output_text.trim()) {
    return data.output_text;
  }
  const steps = Array.isArray(data.steps) ? data.steps : [];
  for (let i = steps.length - 1; i >= 0; i -= 1) {
    const step = steps[i];
    if (step?.type !== 'model_output' || !Array.isArray(step.content)) continue;
    const parts = step.content
      .filter((item) => item?.type === 'text' && typeof item.text === 'string')
      .map((item) => item.text);
    if (parts.length > 0) return parts.join('');
  }
  const outputs = Array.isArray(data.outputs) ? data.outputs : [];
  const outParts = outputs
    .filter((item) => item?.type === 'text' && typeof item.text === 'string')
    .map((item) => item.text);
  return outParts.join('');
}

async function createInteractionWithFallback(_aiUnused, payload, preferredModels) {
  const apiKey = getGeminiApiKey();
  const models = [...new Set(preferredModels.filter(Boolean))];
  let lastErr = null;
  for (let i = 0; i < models.length; i += 1) {
    const model = models[i];
    const bodyJson = JSON.stringify({
      ...payload,
      model,
      store: false,
    });
    // Use direct REST fetch + AbortSignal.timeout(35000) to bypass Node 22 @google/genai
    // `TypeError: unusable` and SDK retry hangs that previously blocked imports for 190+ seconds.
    const url = 'https://generativelanguage.googleapis.com/v1/interactions';
    try {
      const resp = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        body: bodyJson,
        signal: AbortSignal.timeout(35000),
      });
      const textBody = await resp.text();
      if (!resp.ok) {
        let parsedMsg = textBody.slice(0, 220);
        try {
          const j = JSON.parse(textBody);
          parsedMsg = j?.error?.message || parsedMsg;
        } catch {
          // Keep raw snippet
        }
        const err = new Error(parsedMsg);
        err.status = resp.status;
        lastErr = err;
        console.warn(`[GeminiDesignEngine] ${model} HTTP ${resp.status}: ${parsedMsg.slice(0, 140)}`);
        const retryable =
          resp.status === 503 ||
          resp.status === 429 ||
          resp.status === 500 ||
          resp.status === 504 ||
          resp.status === 404 ||
          /high demand|unavailable|overloaded|not found|timeout/i.test(parsedMsg);
        if (!retryable) throw err;
        if (i < models.length - 1) {
          await new Promise((r) => setTimeout(r, 700));
        }
        continue;
      }
      const data = JSON.parse(textBody);
      return {
        modelUsed: model,
        interaction: {
          ...data,
          output_text: extractInteractionOutputText(data),
        },
      };
    } catch (err) {
      lastErr = err;
      const status = Number(err?.status || err?.code || 0);
      const msg = String(err?.message || '');
      console.warn(`[GeminiDesignEngine] ${model} error (${status || err?.name}): ${msg.slice(0, 140)}`);
      const retryable =
        status === 503 ||
        status === 429 ||
        status === 500 ||
        status === 504 ||
        status === 404 ||
        /high demand|unavailable|timeout|abort|unusable|connection|fetch failed|ECONNRESET|socket/i.test(msg);
      if (!retryable) throw err;
      if (i < models.length - 1) {
        await new Promise((r) => setTimeout(r, 700));
      }
    }
  }
  const detail = lastErr?.status ? `HTTP ${lastErr.status}` : lastErr?.name || 'timeout';
  throw new AppError(
    503,
    `AI design analysis is temporarily busy (${detail}). Please wait a few seconds and click Analyze again.`,
    'AI_SERVICE_BUSY'
  );
}

async function detectCardsOnSheetLocally(sheetPngBuffer) {
  try {
    const { data, info } = await sharp(sheetPngBuffer)
      .resize(400, 400, { fit: 'inside', withoutEnlargement: true })
      .removeAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    const W = info.width;
    const H = info.height;
    const ch = info.channels;

    // Sample sheet background color from the 4 corners (handles white, cream, or soft gray sheets)
    const cornerSamples = [];
    for (const [cx, cy] of [[2, 2], [W - 3, 2], [2, H - 3], [W - 3, H - 3]]) {
      const idx = (cy * W + cx) * ch;
      cornerSamples.push([data[idx], data[idx + 1], data[idx + 2]]);
    }
    const bgR = Math.round(median(cornerSamples.map((c) => c[0])));
    const bgG = Math.round(median(cornerSamples.map((c) => c[1])));
    const bgB = Math.round(median(cornerSamples.map((c) => c[2])));

    // Mark foreground (non-sheet-background) pixels
    const colHits = new Int32Array(W);
    for (let y = Math.floor(H * 0.08); y < Math.floor(H * 0.96); y += 1) {
      for (let x = 0; x < W; x += 1) {
        const idx = (y * W + x) * ch;
        const dist = Math.abs(data[idx] - bgR) + Math.abs(data[idx + 1] - bgG) + Math.abs(data[idx + 2] - bgB);
        if (dist > 30) colHits[x] += 1;
      }
    }

    // Group contiguous column spans that have substantial ink (card body >= 12% height)
    const minColInk = Math.max(8, Math.floor(H * 0.12));
    const spans = [];
    let inSpan = false;
    let startX = 0;
    for (let x = 0; x < W; x += 1) {
      if (!inSpan && colHits[x] >= minColInk) {
        inSpan = true;
        startX = x;
      } else if (inSpan && colHits[x] < minColInk) {
        if (x - startX >= W * 0.12) spans.push([startX, x - 1]);
        inSpan = false;
      }
    }
    if (inSpan && W - startX >= W * 0.12) spans.push([startX, W - 1]);

    const cards = [];
    for (const [sx, ex] of spans.slice(0, 2)) {
      let minY = H;
      let maxY = 0;
      const minRowInk = Math.max(6, Math.floor((ex - sx) * 0.28));
      for (let y = Math.floor(H * 0.08); y < Math.floor(H * 0.98); y += 1) {
        let rowInk = 0;
        for (let x = sx; x <= ex; x += 1) {
          const idx = (y * W + x) * ch;
          const dist = Math.abs(data[idx] - bgR) + Math.abs(data[idx + 1] - bgG) + Math.abs(data[idx + 2] - bgB);
          if (dist > 30) rowInk += 1;
        }
        if (rowInk >= minRowInk) {
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
      if (maxY > minY + H * 0.22) {
        const bw = ex - sx;
        const bh = maxY - minY;
        cards.push({
          side: cards.length === 0 ? 'front' : 'back',
          orientation: bh > bw * 1.05 ? 'portrait' : 'landscape',
          box: [
            Math.max(0, Math.round((sx / W) * 1000)),
            Math.max(0, Math.round((minY / H) * 1000)),
            Math.min(1000, Math.round((ex / W) * 1000)),
            Math.min(1000, Math.round((maxY / H) * 1000)),
          ],
        });
      }
    }
    return cards;
  } catch {
    return [];
  }
}

async function detectCardCropsOnSheet(ai, sheetPngBuffer) {
  // Compress to small ~60KB JPEG so upload completes in <1s instead of timing out on raw 1.7MB PNG
  const thumb = await sharp(sheetPngBuffer)
    .resize(900, 900, { fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 76 })
    .toBuffer();

  try {
    const { interaction } = await createInteractionWithFallback(
      ai,
      {
        store: false,
        generation_config: { thinking_level: 'low' },
        input: [
          {
            type: 'text',
            text: 'Locate every physical ID card on this sheet. Return its side ("front" or "back"), orientation ("portrait" or "landscape"), and TIGHT outer rounded boundary box [x1, y1, x2, y2] in 0..1000 sheet coordinates. EXCLUDE floating "FRONT"/"BACK" label pills, drop shadows, and outer sheet ribbons.',
          },
          { type: 'image', data: thumb.toString('base64'), mime_type: 'image/jpeg' },
        ],
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: SHEET_CARDS_SCHEMA,
        },
      },
      [env.geminiFastModel || 'gemini-3.1-flash-lite', env.geminiModel || 'gemini-3.5-flash-lite']
    );
    const parsed = parseJsonLoose(interaction.output_text);
    const found = Array.isArray(parsed.cards) ? parsed.cards.slice(0, 2) : [];
    if (found.length > 0) return found;
  } catch (err) {
    console.warn(`[GeminiDesignEngine] Sheet crop AI failed, using local CV cropper: ${err?.message}`);
  }
  return detectCardsOnSheetLocally(sheetPngBuffer);
}

async function analyzeSingleSideBuffer({ ai, buffer, side, importMode, cardWidthMm, cardHeightMm, excludeLanyardHole, model }) {
  const norm = await validateAndNormalizeImage(buffer, {
    width: 960,
    height: 960,
    fit: 'inside',
    withoutEnlargement: true,
    outputFormat: 'jpeg',
    quality: 80,
  });

  const isPortrait = norm.height > norm.width * 1.05;
  const wMm = cardWidthMm >= 35 ? cardWidthMm : isPortrait ? 54.0 : 85.6;
  const hMm = cardHeightMm >= 35 ? cardHeightMm : isPortrait ? 85.6 : 54.0;
  // Always default to 'low' thinking level: 'medium' triggered HTTP 503/timeouts on flash-lite models,
  // while 'low' returns crisp structured JSON detections in ~6-14 seconds.
  const thinkingLevel = env.geminiThinkingLevel || 'low';

  const fastModel = env.geminiFastModel || 'gemini-3.1-flash-lite';
  const order = [model, fastModel, 'gemini-3.5-flash-lite', 'gemini-3.1-flash-lite'];

  const { interaction, modelUsed } = await createInteractionWithFallback(
    ai,
    {
      store: false,
      generation_config: {
        thinking_level: thinkingLevel,
      },
      input: [
        {
          type: 'text',
          text: buildSidePrompt({ side, importMode, cardWidthMm: wMm, cardHeightMm: hMm, excludeLanyardHole }),
        },
        {
          type: 'image',
          data: norm.buffer.toString('base64'),
          mime_type: 'image/jpeg',
        },
      ],
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: SIDE_ANALYSIS_SCHEMA,
      },
    },
    order
  );

  return { parsed: parseJsonLoose(interaction.output_text), modelUsed, isPortrait, wMm, hMm, side };
}

/**
 * Main entrypoint: analyzes JPG/PNG/WEBP/PDF (including composite A4 sheets!)
 * in parallel per-side calls with guaranteed header/footer/pill reconstruction.
 */
export async function analyzeCardWithGemini({
  draft,
  frontFile,
  backFile,
  storage,
  importMode = 'vector',
  excludeLanyardHole = true,
}) {
  const apiKey = getGeminiApiKey();
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is not set in server/.env. Get a free key from Google AI Studio and add it to server/.env.'
    );
  }

  const mode = importMode === 'clean_bg' ? 'clean_bg' : 'vector';
  const model = env.geminiModel || 'gemini-3.5-flash-lite';
  const t0 = Date.now();
  const ai = null;
  const isPdf = draft.sourceKind === 'pdf';

  const previewRefs = {
    front: draft.previewRefs?.front || '',
    back: draft.previewRefs?.back || '',
  };
  const cleanBackgroundRefs = {
    front: draft.cleanBackgroundRefs?.front || '',
    back: draft.cleanBackgroundRefs?.back || '',
  };
  const needsManualCleanSides = { front: false, back: false };
  const lanyardHoleDetected = { front: false, back: false };

  // === Step 1: Prepare individual raster card buffers (even for composite PDFs!) ===
  const cards = []; // [{ side, buffer }]

  if (isPdf && frontFile?.buffer) {
    const pages = await renderPdfGraphicPages(frontFile.buffer, { maxPages: 4, targetLongSidePx: 1800 });
    if (pages.length === 1) {
      const sheetBuf = pages[0].buffer;
      const found = await detectCardCropsOnSheet(ai, sheetBuf);
      if (found.length >= 1) {
        for (let i = 0; i < found.length; i += 1) {
          const c = found[i];
          const side = found.length === 1
            ? (draft.pageSideMap?.page0 || 'front')
            : c.side === 'back' ? 'back' : 'front';
          const cBoxArr = boxToArr(c.box);
          if (!cBoxArr) continue;
          const cropped = await cropNormalizedRegion(sheetBuf, cBoxArr, { maxSide: 1400 });
          cards.push({ side, buffer: cropped.buffer });
        }
        // Guarantee unique sides if Gemini returned two fronts
        if (cards.length === 2 && cards[0].side === cards[1].side) {
          cards[0].side = 'front';
          cards[1].side = 'back';
        }
      } else {
        cards.push({ side: draft.pageSideMap?.page0 || 'front', buffer: sheetBuf });
      }
    } else {
      for (let i = 0; i < Math.min(2, pages.length); i += 1) {
        const side = i === 0 ? (draft.pageSideMap?.page0 || 'front') : (draft.pageSideMap?.page1 || 'back');
        cards.push({ side, buffer: pages[i].buffer });
      }
    }

    // Store cropped original reference previews so the Review screen displays BOTH cards cleanly!
    for (const c of cards) {
      const key = generateSafeStorageKey(`schools/${draft.schoolId}/drafts/${draft._id}/previews/${c.side}`, 'png');
      previewRefs[c.side] = await storage.putObject({
        key,
        buffer: c.buffer,
        contentType: 'image/png',
        metadata: { schoolId: String(draft.schoolId), draftId: String(draft._id), assetType: 'DRAFT_PREVIEW', side: c.side },
      });
    }
  } else {
    if (frontFile?.buffer) {
      cards.push({ side: draft.pageSideMap?.page0 || 'front', buffer: frontFile.buffer });
    }
    if (backFile?.buffer) {
      cards.push({ side: draft.pageSideMap?.page1 || 'back', buffer: backFile.buffer });
    }
  }

  if (cards.length === 0) {
    throw new Error('No card image or PDF page found to analyze.');
  }

  // === Step 2: Analyze Front & Back in parallel (stateless REST fetch, zero shared SDK sockets) ===
  const sideResults = await Promise.all(
    cards.map(async (c) => {
      const res = await analyzeSingleSideBuffer({
        ai,
        buffer: c.buffer,
        side: c.side,
        importMode: mode,
        cardWidthMm: 0,
        cardHeightMm: 0,
        excludeLanyardHole,
        model,
      });
      return { ...res, sourceBuffer: c.buffer };
    })
  );

  // Use consistent orientation/size across both sides (derived from front or first card)
  const primary = sideResults.find((r) => r.side === 'front') || sideResults[0];
  const orientation = primary.parsed?.orientation === 'landscape' || !primary.isPortrait ? 'landscape' : 'portrait';
  const widthMm = orientation === 'portrait' ? 54.0 : 85.6;
  const heightMm = orientation === 'portrait' ? 85.6 : 54.0;

  const allDetections = [];
  const allWarnings = [];
  const primaryPal = primary.parsed?.palette || {};

  for (const res of sideResults) {
    if (res.parsed?.lanyardHoleDetected) lanyardHoleDetected[res.side] = true;

    // Mode B: pure-Node CV cleaner (connected-component header/footer envelopes, intact pill bars,
    // center-outward photo border finder, spotless body ink removal — zero reliance on ±3% LLM box error!)
    let hasCleanBg = false;
    let cvMeta = null;
    if (mode === 'clean_bg') {
      const photoItems = (res.parsed?.elements || [])
        .filter((e) => e && (e.action === 'student_photo' || e.kind === 'student_photo'))
        .map((e, i) => ({ id: e.id || `photo_${i}`, box: boxToArr(e.box) }))
        .filter((e) => Boolean(e.box));

      cvMeta = await cleanCardBackgroundWithCV(res.sourceBuffer, {
        maxSide: 1200,
        excludeLanyard: excludeLanyardHole,
        photoItems,
      });
      const cleanKey = generateSafeStorageKey(
        `schools/${draft.schoolId}/drafts/${draft._id}/clean/${res.side}`,
        'png'
      );
      cleanBackgroundRefs[res.side] = await storage.putObject({
        key: cleanKey,
        buffer: cvMeta.buffer,
        contentType: 'image/png',
        metadata: {
          schoolId: String(draft.schoolId),
          draftId: String(draft._id),
          assetType: 'DRAFT_CLEAN_BG',
          side: res.side,
        },
      });
      hasCleanBg = Boolean(cleanBackgroundRefs[res.side]);
    }

    // NEVER omit vector header/footer/pills unless a real clean background image was saved!
    const emitVectors = mode !== 'clean_bg' || !hasCleanBg;
    const { detections, warnings } = buildDetectionsAndRemovals({
      parsed: res.parsed,
      side: res.side,
      cardW: widthMm,
      cardH: heightMm,
      emitVectors,
      excludeLanyardHole,
    });

    // Snap Mode B overlays directly to exact pixel-detected photo frames, dark pill bars, and ink rows!
    if (hasCleanBg && cvMeta) {
      const minSideMm = Math.min(widthMm, heightMm);
      const pillList = cvMeta.pillsNorm || [];
      const rowList = cvMeta.textRowsNorm || [];
      const photoSnap = (cvMeta.snappedPhotosNorm || [])[0] || null;
      const claimedPills = new Set();

      // Remove duplicate admissionNumber text right underneath a barcode (BARCODE already draws showLabel: true!)
      const barcodeDets = detections.filter((d) => d.proposedAction === 'barcode');
      for (let idx = detections.length - 1; idx >= 0; idx -= 1) {
        const d = detections[idx];
        if (d.kind !== 'text' || d.proposedAction === 'barcode') continue;
        const dupOf = barcodeDets.find((bc) => {
          const ovX = Math.min(d.bboxMm.xMm + d.bboxMm.widthMm, bc.bboxMm.xMm + bc.bboxMm.widthMm) - Math.max(d.bboxMm.xMm, bc.bboxMm.xMm);
          const dy = d.bboxMm.yMm - (bc.bboxMm.yMm + bc.bboxMm.heightMm);
          return ovX > Math.min(d.bboxMm.widthMm, bc.bboxMm.widthMm) * 0.4 && dy >= -1.5 && dy <= 4.5 && (d.proposedFieldKey === 'admissionNumber' || /^[A-Z0-9-]{3,16}$/i.test(d.rawText || ''));
        });
        if (dupOf) detections.splice(idx, 1);
      }

      // First pass: claim at most ONE best-matching heading element per detected dark pill bar
      const pillToDet = new Map();
      const hexLuma = (hex) => {
        const clean = String(hex || '').replace('#', '');
        if (clean.length !== 6) return 0;
        const r = parseInt(clean.slice(0, 2), 16) || 0;
        const g = parseInt(clean.slice(2, 4), 16) || 0;
        const b = parseInt(clean.slice(4, 6), 16) || 0;
        return 0.299 * r + 0.587 * g + 0.114 * b;
      };
      for (let pi = 0; pi < pillList.length; pi += 1) {
        const p = pillList[pi];
        let bestD = null;
        let bestScore = Infinity;
        for (const d of detections) {
          if (d.kind !== 'text' || d.proposedAction === 'field' || d.proposedAction === 'custom_field') continue;
          const cy = ((d.bboxMm.yMm + d.bboxMm.heightMm / 2) / heightMm) * 1000;
          const cx = ((d.bboxMm.xMm + d.bboxMm.widthMm / 2) / widthMm) * 1000;
          const isLightText = hexLuma(d.color) >= 165;
          const distY = Math.abs(cy - p.centerY);
          const insideX = cx >= p.x1 - 30 && cx <= p.x2 + 30;
          const withinTol = isLightText ? distY <= 38 : (cy >= p.y1 - 4 && cy <= p.y2 + 4);
          if (insideX && withinTol) {
            const score = distY - (isLightText ? 15 : 0);
            if (score < bestScore) {
              bestScore = score;
              bestD = d;
            }
          }
        }
        if (bestD) {
          pillToDet.set(bestD.id, p);
          claimedPills.add(pi);
        }
      }

      // Snap each single-line body text gently (±1.8% max!) so rows NEVER collapse together!
      const originalYs = new Map(detections.map((d) => [d.id, d.bboxMm.yMm]));

      for (const d of detections) {
        // 1) Student photo snaps strictly inside the real colored frame ring (ZERO double border!)
        if (d.proposedAction === 'student_photo' && photoSnap?.box) {
          const snapped = normalizedBoxToMm(photoSnap.box, widthMm, heightMm, 6, 6);
          d.bboxMm = snapped.bboxMm;
          if (photoSnap.hasFrame) {
            d.strokeWidthMm = 0;
            d.strokeColor = '';
            d.borderRadiusMm = round2(Math.max(0.5, (photoSnap.borderRadiusRatio || 0.04) * minSideMm));
          }
          continue;
        }

        // 2) Claimed pill heading snaps dead-center onto its real dark pill bar with crisp white text!
        if (pillToDet.has(d.id)) {
          const p = pillToDet.get(d.id);
          const pHm = ((p.y2 - p.y1) / 1000) * heightMm;
          const pYm = (p.y1 / 1000) * heightMm;
          const pXm = (p.x1 / 1000) * widthMm;
          const pWm = ((p.x2 - p.x1) / 1000) * widthMm;
          const hUse = round2(Math.max(2.0, pHm * 0.72));
          d.bboxMm = {
            xMm: round2(pXm + 1.2),
            yMm: round2(pYm + (pHm - hUse) / 2),
            widthMm: round2(Math.max(8, pWm - 2.4)),
            heightMm: hUse,
          };
          d.color = '#FFFFFF';
          d.align = p.x1 < 120 && p.x2 > 820 ? 'center' : 'left';
          continue;
        }

        const centerYNorm = (((originalYs.get(d.id) ?? d.bboxMm.yMm) + d.bboxMm.heightMm / 2) / heightMm) * 1000;

        // 3) Single-line body labels/fields snap ONLY when within ±1.6% of an ink row (prevents collapsing adjacent rows!)
        if (
          d.kind === 'text' &&
          d.proposedFieldKey !== 'address' &&
          d.bboxMm.heightMm <= 3.6 &&
          rowList.length > 0 &&
          centerYNorm > 220 &&
          centerYNorm < 920
        ) {
          // Never snap a text element into a pill bar's vertical range
          const overlapsPill = pillList.some((p) => centerYNorm >= p.y1 - 8 && centerYNorm <= p.y2 + 8);
          if (overlapsPill) continue;

          let bestRow = null;
          let bestDist = 16; // strict ±1.6% card height tolerance
          for (const r of rowList) {
            const dist = Math.abs(centerYNorm - r.centerY);
            if (dist < bestDist) {
              bestDist = dist;
              bestRow = r;
            }
          }
          if (bestRow) {
            const targetCenterMm = (bestRow.centerY / 1000) * heightMm;
            d.bboxMm.yMm = round2(clamp(targetCenterMm - d.bboxMm.heightMm / 2, 0, heightMm - d.bboxMm.heightMm));
          }
        }
      }
      void claimedPills;
    }

    allDetections.push(...detections);
    allWarnings.push(...warnings);
  }

  const palette = {
    primary: safeHex(primaryPal.primary, '#0f2b4e'),
    secondary: safeHex(primaryPal.secondary || primaryPal.primary, '#dcebfa'),
    accent: safeHex(primaryPal.accent || primaryPal.primary, '#eab308'),
    headerBg: safeHex(primaryPal.headerBg || primaryPal.primary, '#0f2b4e'),
    footerBg: safeHex(primaryPal.footerBg || primaryPal.primary, '#0f2b4e'),
    background: safeHex(primaryPal.background, '#FFFFFF'),
    colors: Array.isArray(primaryPal.colors)
      ? primaryPal.colors.map((c) => safeHex(c, '')).filter(Boolean).slice(0, 8)
      : [],
  };

  if (mode === 'clean_bg') {
    allWarnings.push(
      'Exact artwork mode preserved your original card background (auto-cropped & cleaned locally) and placed live editable fields on top. Use "Upload Blank Bg" if any patterned area shows a seam.'
    );
  }

  const elapsedMs = Date.now() - t0;
  const modelsUsed = [...new Set(sideResults.map((r) => r.modelUsed).filter(Boolean))].join(', ') || model;

  return {
    status: 'NEEDS_REVIEW',
    analyzerMode: mode === 'clean_bg' ? 'gemini-clean-bg' : 'gemini-vector',
    analyzerMessage:
      mode === 'clean_bg'
        ? `Preserved original card artwork with editable overlays via ${modelsUsed} (${(elapsedMs / 1000).toFixed(1)}s).`
        : `Reconstructed ${allDetections.length} editable components via ${modelsUsed} (${(elapsedMs / 1000).toFixed(1)}s).`,
    detectedOrientation: orientation,
    widthMm,
    heightMm,
    detections: allDetections,
    warnings: [...new Set(allWarnings)],
    previewRefs,
    cleanBackgroundRefs,
    needsManualCleanSides,
    lanyardHoleDetected,
    detectedPalette: palette,
    stats: computeStats(allDetections),
    runtimeMetrics: {
      elapsedMs,
      model: modelsUsed,
      peakRssMb: Math.round((process.memoryUsage().rss / (1024 * 1024)) * 10) / 10,
    },
  };
}
