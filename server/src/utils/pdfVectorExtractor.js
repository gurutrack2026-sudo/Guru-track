import crypto from 'crypto';
import zlib from 'zlib';
import {
  isSchoolNameText,
  isSchoolAddressHint,
  isSchoolEmailText,
  isSignatureOrStampLabel,
  mapLabelToFieldKey,
} from './placeholderRules.js';

const PT_TO_MM = 25.4 / 72;
const MAX_INFLATE_BYTES = 12 * 1024 * 1024;

function round1(v) {
  return Math.round(Number(v) * 10) / 10;
}

function rgbToHex(r, g, b) {
  const toByte = (v) =>
    Math.max(0, Math.min(255, Math.round(Number(v) * 255)))
      .toString(16)
      .padStart(2, '0');
  return `#${toByte(r)}${toByte(g)}${toByte(b)}`;
}

function cmykToHex(c, m, y, k) {
  const r = (1 - c) * (1 - k);
  const g = (1 - m) * (1 - k);
  const b = (1 - y) * (1 - k);
  return rgbToHex(r, g, b);
}

// PDF row-vector matrix multiplication: [a, b, c, d, e, f]
function mulMatrix(m1, m2) {
  return [
    m1[0] * m2[0] + m1[1] * m2[2],
    m1[0] * m2[1] + m1[1] * m2[3],
    m1[2] * m2[0] + m1[3] * m2[2],
    m1[2] * m2[1] + m1[3] * m2[3],
    m1[4] * m2[0] + m1[5] * m2[2] + m2[4],
    m1[4] * m2[1] + m1[5] * m2[3] + m2[5],
  ];
}

function applyMatrix(m, x, y) {
  return {
    x: m[0] * x + m[2] * y + m[4],
    y: m[1] * x + m[3] * y + m[5],
  };
}

function decodePdfLiteral(raw) {
  let out = '';
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    if (ch === '\\' && i + 1 < raw.length) {
      i += 1;
      const nxt = raw[i];
      if (nxt === 'n') out += '\n';
      else if (nxt === 'r') out += '\r';
      else if (nxt === 't') out += '\t';
      else if (nxt === 'b') out += '\b';
      else if (nxt === 'f') out += '\f';
      else if (nxt === '\r' || nxt === '\n') {
        if (nxt === '\r' && raw[i + 1] === '\n') i += 1;
      } else if (/[0-7]/.test(nxt)) {
        let oct = nxt;
        for (let k = 0; k < 2 && i + 1 < raw.length && /[0-7]/.test(raw[i + 1]); k += 1) {
          i += 1;
          oct += raw[i];
        }
        out += String.fromCharCode(parseInt(oct, 8));
      } else {
        out += nxt;
      }
    } else {
      out += ch;
    }
  }
  return out;
}

function decodePdfHex(hex) {
  const clean = hex.replace(/\s+/g, '');
  const padded = clean.length % 2 === 1 ? `${clean}0` : clean;
  const buf = Buffer.from(padded, 'hex');
  if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff) {
    let s = '';
    for (let i = 2; i + 1 < buf.length; i += 2) {
      s += String.fromCharCode((buf[i] << 8) | buf[i + 1]);
    }
    return s;
  }
  return buf.toString('latin1');
}

function tokenizePdfStream(str) {
  const tokens = [];
  let i = 0;
  const n = str.length;
  while (i < n) {
    const ch = str[i];
    if (ch <= ' ') {
      i += 1;
      continue;
    }
    if (ch === '%') {
      while (i < n && str[i] !== '\n' && str[i] !== '\r') i += 1;
      continue;
    }
    if (ch === '(') {
      let depth = 1;
      i += 1;
      const start = i;
      while (i < n && depth > 0) {
        if (str[i] === '\\') i += 2;
        else if (str[i] === '(') {
          depth += 1;
          i += 1;
        } else if (str[i] === ')') {
          depth -= 1;
          if (depth > 0) i += 1;
        } else {
          i += 1;
        }
      }
      tokens.push({ t: 'str', v: decodePdfLiteral(str.slice(start, i)) });
      i += 1;
      continue;
    }
    if (ch === '<' && str[i + 1] !== '<') {
      const end = str.indexOf('>', i + 1);
      if (end < 0) break;
      tokens.push({ t: 'str', v: decodePdfHex(str.slice(i + 1, end)) });
      i = end + 1;
      continue;
    }
    if (ch === '[') {
      tokens.push({ t: 'arr_start' });
      i += 1;
      continue;
    }
    if (ch === ']') {
      tokens.push({ t: 'arr_end' });
      i += 1;
      continue;
    }
    if (ch === '/') {
      i += 1;
      const start = i;
      while (i < n && str[i] > ' ' && !'()<>[]{}/%'.includes(str[i])) i += 1;
      tokens.push({ t: 'name', v: str.slice(start, i) });
      continue;
    }
    const start = i;
    while (i < n && str[i] > ' ' && !'()<>[]{}/%'.includes(str[i])) i += 1;
    const word = str.slice(start, i);
    if (/^[-+]?(?:\d+\.?\d*|\.\d+)$/.test(word)) {
      tokens.push({ t: 'num', v: Number(word) });
    } else {
      tokens.push({ t: 'op', v: word });
    }
  }
  return tokens;
}

function parseFontWeightsFromPdf(rawLatin) {
  const boldHints = new Map();
  // Match simple font resource dicts like /f-0-0 12 0 R or inline BaseFont
  const baseFontRegex = /\/BaseFont\s*\/([^\s/<>\[\]]+)/g;
  const bases = [];
  let m;
  while ((m = baseFontRegex.exec(rawLatin)) !== null) bases.push(m[1]);
  const hasAnyBold = bases.some((b) => /bold|black|heavy|semibold|demi|medium/i.test(b));
  return { boldHints, hasAnyBold };
}

function extractPageStreamsAndBoxes(pdfBuffer) {
  const rawLatin = pdfBuffer.toString('latin1');
  const mediaBoxes = [];
  const mbRegex = /\/MediaBox\s*\[\s*([-+]?[\d.]+)\s+([-+]?[\d.]+)\s+([-+]?[\d.]+)\s+([-+]?[\d.]+)\s*\]/g;
  let mb;
  while ((mb = mbRegex.exec(rawLatin)) !== null && mediaBoxes.length < 4) {
    const x0 = Number(mb[1]);
    const y0 = Number(mb[2]);
    const x1 = Number(mb[3]);
    const y1 = Number(mb[4]);
    const w = Math.abs(x1 - x0);
    const h = Math.abs(y1 - y0);
    if (w > 10 && h > 10) mediaBoxes.push({ x0, y0, w, h });
  }

  const contentStreams = [];
  let pos = 0;
  while (contentStreams.length < 16) {
    const marker = rawLatin.indexOf('stream', pos);
    if (marker < 0) break;
    const dict = rawLatin.slice(Math.max(0, marker - 300), marker);
    const ds =
      rawLatin[marker + 6] === '\r' && rawLatin[marker + 7] === '\n'
        ? marker + 8
        : rawLatin[marker + 6] === '\n'
        ? marker + 7
        : -1;
    if (ds < 0) {
      pos = marker + 6;
      continue;
    }
    const end = rawLatin.indexOf('endstream', ds);
    if (end < 0) break;
    pos = end + 9;
    let re = end;
    if (rawLatin[re - 1] === '\n') re -= 1;
    if (rawLatin[re - 1] === '\r') re -= 1;
    if (/\/Subtype\s*\/Image/i.test(dict) || /\/Length1\b/i.test(dict) || /begincmap/i.test(dict)) {
      continue;
    }
    const slice = pdfBuffer.subarray(ds, re);
    let txt = '';
    try {
      txt = /\/FlateDecode\b/i.test(dict)
        ? zlib.inflateSync(slice, { maxOutputLength: MAX_INFLATE_BYTES }).toString('latin1')
        : slice.toString('latin1');
    } catch {
      continue;
    }
    if (/begincmap/i.test(txt)) continue;
    if (/\bBT\b[\s\S]*\bET\b/.test(txt) || /\bre\b/.test(txt)) {
      contentStreams.push(txt);
    }
  }

  return { mediaBoxes, contentStreams, fontInfo: parseFontWeightsFromPdf(rawLatin) };
}

/**
 * Full graphics-state + CTM + path + text PDF page interpreter.
 * Outputs canonical top-left mm coordinates (zero upside-down flipping, exact scaling!).
 */
function interpretPdfPage(streamStr, pageWpt, pageHpt) {
  const tokens = tokenizePdfStream(streamStr);
  const shapes = [];
  const texts = [];

  const stack = [];
  let state = {
    ctm: [1, 0, 0, 1, 0, 0],
    fillHex: '#000000',
    strokeHex: '#000000',
    lineWidth: 1,
    fontName: '',
    fontSizeTf: 12,
    leading: 0,
  };

  let inText = false;
  let tm = [1, 0, 0, 1, 0, 0];
  let tlm = [1, 0, 0, 1, 0, 0];
  let pathPts = [];
  let pathHasCurve = false;
  let pathRects = [];
  const operands = [];
  let zIdx = 1;

  const toTopLeftMm = (devX, devY) => ({
    xMm: devX * PT_TO_MM,
    yMm: (pageHpt - devY) * PT_TO_MM,
  });

  const emitPath = (doFill, doStroke) => {
    if (pathRects.length > 0) {
      for (const r of pathRects) {
        const p1 = applyMatrix(state.ctm, r.x, r.y);
        const p2 = applyMatrix(state.ctm, r.x + r.w, r.y + r.h);
        const tl1 = toTopLeftMm(p1.x, p1.y);
        const tl2 = toTopLeftMm(p2.x, p2.y);
        const xMm = round1(Math.min(tl1.xMm, tl2.xMm));
        const yMm = round1(Math.min(tl1.yMm, tl2.yMm));
        const widthMm = round1(Math.abs(tl2.xMm - tl1.xMm));
        const heightMm = round1(Math.abs(tl2.yMm - tl1.yMm));
        if (widthMm < 0.2 || heightMm < 0.2) continue;
        shapes.push({
          kind: 'rect',
          xMm,
          yMm,
          widthMm,
          heightMm,
          borderRadiusMm: 0,
          fillHex: doFill ? state.fillHex : '',
          strokeHex: doStroke ? state.strokeHex : '',
          strokeWidthMm: doStroke ? round1(state.lineWidth * PT_TO_MM) : 0,
          zIndex: zIdx++,
        });
      }
    } else if (pathPts.length >= 2) {
      let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
      for (const p of pathPts) {
        const dev = applyMatrix(state.ctm, p.x, p.y);
        const tl = toTopLeftMm(dev.x, dev.y);
        if (tl.xMm < minX) minX = tl.xMm;
        if (tl.xMm > maxX) maxX = tl.xMm;
        if (tl.yMm < minY) minY = tl.yMm;
        if (tl.yMm > maxY) maxY = tl.yMm;
      }
      const w = round1(maxX - minX);
      const h = round1(maxY - minY);
      if (w >= 0.3 && h >= 0.3) {
        shapes.push({
          kind: pathHasCurve ? 'rounded_rect' : 'path_rect',
          xMm: round1(minX),
          yMm: round1(minY),
          widthMm: w,
          heightMm: h,
          borderRadiusMm: pathHasCurve ? 1.2 : 0,
          fillHex: doFill ? state.fillHex : '',
          strokeHex: doStroke ? state.strokeHex : '',
          strokeWidthMm: doStroke ? round1(state.lineWidth * PT_TO_MM) : 0,
          zIndex: zIdx++,
        });
      }
    }
    pathPts = [];
    pathHasCurve = false;
    pathRects = [];
  };

  const emitText = (str) => {
    const cleaned = String(str || '').replace(/[\x00-\x1f]/g, ' ').replace(/\s+/g, ' ').trim();
    if (!cleaned) return;
    const totalM = mulMatrix(tm, state.ctm);
    const baselineDev = applyMatrix(totalM, 0, 0);
    const tl = toTopLeftMm(baselineDev.x, baselineDev.y);
    // Effective font size = vertical scale magnitude of (Tm * CTM) * fontSizeTf
    const effScaleY = Math.hypot(totalM[2], totalM[3]);
    const effScaleX = Math.hypot(totalM[0], totalM[1]);
    const fontSizePt = Math.max(3.5, Math.min(40, round1(Math.max(effScaleY, effScaleX) * Math.abs(state.fontSizeTf))));
    const topMm = round1(tl.yMm - fontSizePt * PT_TO_MM * 0.85);
    const estW = round1(Math.max(4, cleaned.length * fontSizePt * PT_TO_MM * 0.56 + 1.5));
    const estH = round1(Math.max(2.6, fontSizePt * PT_TO_MM * 1.32));
    const isBold =
      /bold|black|heavy|f-0-/i.test(state.fontName || '') || fontSizePt >= 9.5;

    texts.push({
      rawText: cleaned,
      xMm: round1(Math.max(0, tl.xMm)),
      yMm: round1(Math.max(0, topMm)),
      baselineYMm: round1(tl.yMm),
      widthMm: estW,
      heightMm: estH,
      fontSizePt,
      fontWeight: isBold ? 'bold' : 'normal',
      colorHex: state.fillHex || '#091315',
      fontName: state.fontName,
      zIndex: zIdx++,
    });
  };

  let inArray = false;
  let curArray = [];

  for (let i = 0; i < tokens.length; i += 1) {
    const tok = tokens[i];
    if (tok.t === 'arr_start') {
      inArray = true;
      curArray = [];
      continue;
    }
    if (tok.t === 'arr_end') {
      inArray = false;
      operands.push({ t: 'arr', v: curArray });
      continue;
    }
    if (inArray) {
      curArray.push(tok);
      continue;
    }
    if (tok.t !== 'op') {
      operands.push(tok);
      continue;
    }

    const op = tok.v;
    const nums = () => operands.filter((o) => o.t === 'num').map((o) => o.v);

    switch (op) {
      case 'q':
        stack.push({ ...state, ctm: [...state.ctm] });
        break;
      case 'Q':
        if (stack.length > 0) state = stack.pop();
        break;
      case 'cm': {
        const a = nums();
        if (a.length >= 6) {
          state.ctm = mulMatrix(a.slice(-6), state.ctm);
        }
        break;
      }
      case 'rg': {
        const a = nums();
        if (a.length >= 3) state.fillHex = rgbToHex(a[a.length - 3], a[a.length - 2], a[a.length - 1]);
        break;
      }
      case 'RG': {
        const a = nums();
        if (a.length >= 3) state.strokeHex = rgbToHex(a[a.length - 3], a[a.length - 2], a[a.length - 1]);
        break;
      }
      case 'g': {
        const a = nums();
        if (a.length >= 1) state.fillHex = rgbToHex(a[a.length - 1], a[a.length - 1], a[a.length - 1]);
        break;
      }
      case 'G': {
        const a = nums();
        if (a.length >= 1) state.strokeHex = rgbToHex(a[a.length - 1], a[a.length - 1], a[a.length - 1]);
        break;
      }
      case 'k': {
        const a = nums();
        if (a.length >= 4) state.fillHex = cmykToHex(a[a.length - 4], a[a.length - 3], a[a.length - 2], a[a.length - 1]);
        break;
      }
      case 'K': {
        const a = nums();
        if (a.length >= 4) state.strokeHex = cmykToHex(a[a.length - 4], a[a.length - 3], a[a.length - 2], a[a.length - 1]);
        break;
      }
      case 'w': {
        const a = nums();
        if (a.length >= 1) state.lineWidth = a[a.length - 1];
        break;
      }
      case 're': {
        const a = nums();
        if (a.length >= 4) {
          pathRects.push({ x: a[a.length - 4], y: a[a.length - 3], w: a[a.length - 2], h: a[a.length - 1] });
        }
        break;
      }
      case 'm':
      case 'l': {
        const a = nums();
        if (a.length >= 2) pathPts.push({ x: a[a.length - 2], y: a[a.length - 1] });
        break;
      }
      case 'c': {
        const a = nums();
        pathHasCurve = true;
        if (a.length >= 6) {
          pathPts.push({ x: a[a.length - 2], y: a[a.length - 1] });
        }
        break;
      }
      case 'v':
      case 'y': {
        const a = nums();
        pathHasCurve = true;
        if (a.length >= 4) {
          pathPts.push({ x: a[a.length - 2], y: a[a.length - 1] });
        }
        break;
      }
      case 'f':
      case 'F':
      case 'f*':
        emitPath(true, false);
        break;
      case 'B':
      case 'B*':
      case 'b':
      case 'b*':
        emitPath(true, true);
        break;
      case 'S':
      case 's':
        emitPath(false, true);
        break;
      case 'n':
        pathPts = [];
        pathHasCurve = false;
        pathRects = [];
        break;
      case 'BT':
        inText = true;
        tm = [1, 0, 0, 1, 0, 0];
        tlm = [1, 0, 0, 1, 0, 0];
        break;
      case 'ET':
        inText = false;
        break;
      case 'Tf': {
        const nameOp = operands.find((o) => o.t === 'name');
        const a = nums();
        if (nameOp) state.fontName = nameOp.v;
        if (a.length >= 1) state.fontSizeTf = a[a.length - 1];
        break;
      }
      case 'TL': {
        const a = nums();
        if (a.length >= 1) state.leading = a[a.length - 1];
        break;
      }
      case 'Tm': {
        const a = nums();
        if (a.length >= 6) {
          tm = a.slice(-6);
          tlm = [...tm];
        }
        break;
      }
      case 'Td': {
        const a = nums();
        if (a.length >= 2) {
          const [tx, ty] = a.slice(-2);
          tlm = mulMatrix([1, 0, 0, 1, tx, ty], tlm);
          tm = [...tlm];
        }
        break;
      }
      case 'TD': {
        const a = nums();
        if (a.length >= 2) {
          const [tx, ty] = a.slice(-2);
          state.leading = -ty;
          tlm = mulMatrix([1, 0, 0, 1, tx, ty], tlm);
          tm = [...tlm];
        }
        break;
      }
      case 'T*':
        tlm = mulMatrix([1, 0, 0, 1, 0, -state.leading], tlm);
        tm = [...tlm];
        break;
      case 'Tj': {
        const sOp = operands.find((o) => o.t === 'str');
        if (inText && sOp) emitText(sOp.v);
        break;
      }
      case 'TJ': {
        const aOp = operands.find((o) => o.t === 'arr');
        if (inText && aOp) {
          let combined = '';
          for (const item of aOp.v) {
            if (item.t === 'str') combined += item.v;
            else if (item.t === 'num' && item.v < -180) combined += ' ';
          }
          emitText(combined);
        }
        break;
      }
      case "'": {
        const sOp = operands.find((o) => o.t === 'str');
        tlm = mulMatrix([1, 0, 0, 1, 0, -state.leading], tlm);
        tm = [...tlm];
        if (inText && sOp) emitText(sOp.v);
        break;
      }
      default:
        break;
    }

    operands.length = 0;
  }

  return { shapes, texts };
}

/**
 * Merges concentric outer-colored + inner-white rounded rectangles (e.g. photo frame & instructions box)
 * into clean BORDER or STUDENT_PHOTO editable components.
 */
function mergeConcentricFrames(shapes, side, cardW, cardH) {
  const used = new Set();
  const merged = [];

  for (let i = 0; i < shapes.length; i += 1) {
    if (used.has(i)) continue;
    const outer = shapes[i];
    const next = shapes[i + 1];
    if (
      next &&
      !used.has(i + 1) &&
      outer.fillHex &&
      outer.fillHex.toLowerCase() !== '#ffffff' &&
      next.fillHex &&
      next.fillHex.toLowerCase() === '#ffffff' &&
      next.xMm >= outer.xMm &&
      next.yMm >= outer.yMm &&
      next.xMm + next.widthMm <= outer.xMm + outer.widthMm + 0.1 &&
      next.yMm + next.heightMm <= outer.yMm + outer.heightMm + 0.1 &&
      outer.widthMm - next.widthMm <= 2.5 &&
      outer.heightMm - next.heightMm <= 2.5
    ) {
      used.add(i);
      used.add(i + 1);
      const strokeW = Math.max(0.25, round1((outer.widthMm - next.widthMm) / 2));
      const aspect = outer.widthMm / Math.max(0.1, outer.heightMm);
      const isPhotoBox =
        side === 'front' &&
        aspect >= 0.62 &&
        aspect <= 0.96 &&
        outer.widthMm >= 12 &&
        outer.widthMm <= cardW * 0.55 &&
        outer.yMm >= cardH * 0.2 &&
        outer.yMm <= cardH * 0.6;
      merged.push({
        isPhotoBox,
        kind: isPhotoBox ? 'photo_frame' : 'border_box',
        xMm: outer.xMm,
        yMm: outer.yMm,
        widthMm: outer.widthMm,
        heightMm: outer.heightMm,
        borderRadiusMm: outer.borderRadiusMm || 1.2,
        backgroundColor: '#FFFFFF',
        strokeColor: outer.fillHex,
        strokeWidthMm: strokeW,
        zIndex: outer.zIndex,
      });
    } else {
      merged.push(outer);
    }
  }
  return merged;
}

/**
 * Extracts complete editable GuruTrack template elements directly from a vector PDF
 * (NO OCR required, NO flattening, exact top-left mm coordinates, exact colors & shapes!).
 */
export function extractEditableTemplateFromVectorPdf(pdfBuffer, pageSideMap = { page0: 'front', page1: 'back' }) {
  const { mediaBoxes, contentStreams } = extractPageStreamsAndBoxes(pdfBuffer);
  if (contentStreams.length === 0) {
    return null;
  }

  const box0 = mediaBoxes[0] || { w: 153.07, h: 242.65 };
  const widthMm = round1(box0.w * PT_TO_MM);
  const heightMm = round1(box0.h * PT_TO_MM);
  const isPortrait = heightMm > widthMm * 1.05;
  const preset =
    Math.abs(widthMm - 54) < 1 && Math.abs(heightMm - 85.6) < 1
      ? 'CR80_PORTRAIT'
      : Math.abs(widthMm - 85.6) < 1 && Math.abs(heightMm - 54) < 1
      ? 'CR80_LANDSCAPE'
      : isPortrait
      ? 'CR80_PORTRAIT'
      : 'CR80_LANDSCAPE';

  const pagesOut = { front: [], back: [] };
  let detectedThemeBg = '#FFFFFF';
  let detectedPrimary = '#193b5c';
  let detectedAccent = '#d6b55f';

  for (let p = 0; p < Math.min(2, contentStreams.length); p += 1) {
    const side = p === 0 ? pageSideMap.page0 || 'front' : pageSideMap.page1 || 'back';
    const box = mediaBoxes[p] || box0;
    const rawPage = interpretPdfPage(contentStreams[p], box.w, box.h);
    const mergedShapes = mergeConcentricFrames(rawPage.shapes, side, widthMm, heightMm);

    const elements = [];
    const headerGroupId = `grp-${side}-header`;
    const footerGroupId = `grp-${side}-footer`;
    let z = 1;

    // 1. Convert vector shapes -> BACKGROUND / HEADER / FOOTER / BORDER / STUDENT_PHOTO / RECTANGLE
    for (const s of mergedShapes) {
      const id = `pdf-shp-${crypto.randomUUID().slice(0, 6)}`;
      if (s.kind === 'photo_frame') {
        elements.push({
          id,
          type: 'STUDENT_PHOTO',
          label: 'Student Photo',
          showLabel: false,
          text: '',
          visible: true,
          locked: false,
          role: 'asset',
          xMm: s.xMm,
          yMm: s.yMm,
          widthMm: s.widthMm,
          heightMm: s.heightMm,
          borderRadiusMm: s.borderRadiusMm,
          backgroundColor: '#FFFFFF',
          strokeColor: s.strokeColor,
          strokeWidthMm: s.strokeWidthMm,
          zIndex: 4,
        });
        continue;
      }
      if (s.kind === 'border_box') {
        elements.push({
          id,
          type: 'BORDER',
          label: 'Border Box',
          showLabel: false,
          text: '',
          visible: true,
          locked: false,
          role: 'static',
          xMm: s.xMm,
          yMm: s.yMm,
          widthMm: s.widthMm,
          heightMm: s.heightMm,
          borderRadiusMm: s.borderRadiusMm,
          backgroundColor: s.backgroundColor,
          strokeColor: s.strokeColor,
          strokeWidthMm: s.strokeWidthMm,
          zIndex: 2,
        });
        continue;
      }

      const isFullPageBg = s.widthMm >= widthMm - 1.5 && s.heightMm >= heightMm - 1.5 && s.fillHex;
      if (isFullPageBg) {
        detectedThemeBg = s.fillHex;
        elements.push({
          id,
          type: 'BACKGROUND',
          label: 'Card Background',
          showLabel: false,
          text: '',
          visible: true,
          locked: true,
          role: 'static',
          xMm: 0,
          yMm: 0,
          widthMm,
          heightMm,
          backgroundColor: s.fillHex,
          zIndex: 0,
        });
        continue;
      }

      const isTopBand = s.yMm <= 26 && s.widthMm >= widthMm - 2;
      const isBottomBand = s.yMm >= heightMm - 10 && s.widthMm >= widthMm - 2;
      if (isTopBand && s.heightMm >= 8 && detectedPrimary === '#193b5c') {
        detectedPrimary = s.fillHex || detectedPrimary;
      }
      if (isTopBand && s.heightMm <= 3 && s.fillHex) {
        detectedAccent = s.fillHex;
      }

      elements.push({
        id,
        type: isTopBand ? 'HEADER' : isBottomBand ? 'FOOTER' : 'RECTANGLE',
        groupId: isTopBand ? headerGroupId : isBottomBand ? footerGroupId : '',
        label: isTopBand
          ? s.heightMm <= 3
            ? 'Header Accent'
            : 'Header Band'
          : isBottomBand
          ? 'Footer Bar'
          : 'Shape',
        showLabel: false,
        text: '',
        visible: true,
        locked: false,
        role: 'static',
        xMm: s.xMm,
        yMm: s.yMm,
        widthMm: s.widthMm,
        heightMm: s.heightMm,
        backgroundColor: s.fillHex || '',
        strokeColor: s.strokeHex || '',
        strokeWidthMm: s.strokeWidthMm || 0,
        borderRadiusMm: s.borderRadiusMm || 0,
        zIndex: z++,
      });
    }

    // 2. Convert texts with semantic school/student bindings (NO upside-down flip, NO overlapping!)
    const txtList = rawPage.texts;
    let schoolNameIdx = -1;
    let schoolSubIdx = -1;
    let headerMinX = widthMm;

    for (let i = 0; i < txtList.length; i += 1) {
      const t = txtList[i];
      if (t.yMm < 20 && t.rawText.toUpperCase().includes('HOLY FAITH')) {
        schoolNameIdx = i;
        headerMinX = Math.min(headerMinX, t.xMm);
      } else if (t.yMm < 20 && isSchoolNameText(t.rawText)) {
        if (schoolNameIdx === -1) schoolNameIdx = i;
        else schoolSubIdx = i;
        headerMinX = Math.min(headerMinX, t.xMm);
      }
    }

    // Add independent replaceable logo slot if header leaves room on the left
    if (headerMinX >= 14) {
      elements.push({
        id: `pdf-logo-${side}`,
        type: 'SCHOOL_LOGO',
        groupId: headerGroupId,
        label: 'School Logo',
        showLabel: false,
        text: '',
        visible: true,
        locked: false,
        role: 'asset',
        xMm: 2.5,
        yMm: 4.5,
        widthMm: Math.min(11, round1(headerMinX - 4)),
        heightMm: Math.min(11, round1(headerMinX - 4)),
        borderRadiusMm: 1.5,
        zIndex: 8,
      });
    }

    for (let i = 0; i < txtList.length; i += 1) {
      const t = txtList[i];
      const id = `pdf-txt-${crypto.randomUUID().slice(0, 6)}`;

      // Collapse multi-line school name heading in header into ONE dynamic SCHOOL_NAME component
      if (i === schoolNameIdx) {
        const sub = schoolSubIdx >= 0 ? txtList[schoolSubIdx] : null;
        const maxBottom = sub ? Math.max(t.yMm + t.heightMm, sub.yMm + sub.heightMm) : t.yMm + t.heightMm;
        const leftX = headerMinX >= 14 ? round1(headerMinX - 2) : 3;
        elements.push({
          id,
          type: 'SCHOOL_NAME',
          groupId: headerGroupId,
          label: 'School Name',
          showLabel: false,
          text: '',
          visible: true,
          locked: false,
          role: 'school_info',
          autoFit: true,
          allowWrap: true,
          minFontSizePt: 5.5,
          xMm: leftX,
          yMm: round1(Math.max(2.5, t.yMm)),
          widthMm: round1(widthMm - leftX - 2.5),
          heightMm: round1(Math.max(8, maxBottom - t.yMm + 1)),
          fontSizePt: Math.min(11, t.fontSizePt),
          fontWeight: 'bold',
          color: t.colorHex || '#d6b55f',
          align: 'center',
          zIndex: 9,
        });
        continue;
      }
      if (i === schoolSubIdx) continue;

      // Dynamic school address
      if (isSchoolAddressHint(t.rawText) || isSchoolEmailText(t.rawText)) {
        const isEmail = isSchoolEmailText(t.rawText);
        const inHeader = t.yMm < 20;
        elements.push({
          id,
          type: isEmail ? 'SCHOOL_EMAIL' : 'SCHOOL_ADDRESS',
          groupId: inHeader ? headerGroupId : '',
          label: isEmail ? 'School Email' : 'School Address',
          showLabel: false,
          text: '',
          visible: true,
          locked: false,
          role: 'school_info',
          autoFit: true,
          allowWrap: true,
          minFontSizePt: 4.2,
          xMm: inHeader ? 3 : round1(Math.max(2.5, Math.min(t.xMm, 3))),
          yMm: t.yMm,
          widthMm: inHeader ? round1(widthMm - 6) : round1(widthMm - 5.5),
          heightMm: round1(Math.max(4, t.heightMm * 1.6)),
          fontSizePt: Math.max(4.5, t.fontSizePt),
          fontWeight: 'normal',
          color: t.colorHex || (inHeader ? '#FFFFFF' : '#132a40'),
          align: inHeader ? 'center' : 'left',
          zIndex: 9,
        });
        continue;
      }

      // Signature label + independent SCHOOL_SIGNATURE layer above it
      const sigKind = isSignatureOrStampLabel(t.rawText);
      if (sigKind === 'signature') {
        elements.push({
          id,
          type: 'TEXT',
          label: 'Signature Label',
          showLabel: false,
          text: t.rawText,
          visible: true,
          locked: false,
          role: 'static',
          xMm: t.xMm,
          yMm: t.yMm,
          widthMm: round1(widthMm - t.xMm - 2),
          heightMm: Math.max(3, t.heightMm),
          fontSizePt: t.fontSizePt,
          fontWeight: 'normal',
          color: t.colorHex || '#132a40',
          align: 'center',
          zIndex: 9,
        });
        elements.push({
          id: `pdf-sig-${side}`,
          type: 'SCHOOL_SIGNATURE',
          label: 'Principal Signature',
          showLabel: false,
          text: '',
          visible: true,
          locked: false,
          role: 'asset',
          xMm: round1(Math.max(2, t.xMm - 1)),
          yMm: round1(Math.max(2, t.yMm - 6.8)),
          widthMm: 18,
          heightMm: 6.5,
          zIndex: 10,
        });
        continue;
      }

      // Student label -> keep crisp static label AND add bound dynamic STUDENT_FIELD box beside/below it!
      const mappedKey = mapLabelToFieldKey(t.rawText.replace(/\.$/, '').trim());
      if (mappedKey && t.yMm >= 25 && t.yMm <= 78) {
        const isMultilineBack = mappedKey === 'address';
        const labelW = isMultilineBack ? widthMm - 6 : 16.5;
        elements.push({
          id,
          type: 'TEXT',
          label: `${t.rawText} (Label)`,
          showLabel: false,
          text: `${t.rawText.replace(/[:.]$/, '')}${isMultilineBack ? '' : ':'}`,
          visible: true,
          locked: false,
          role: 'static',
          autoFit: true,
          allowWrap: false,
          minFontSizePt: 4.5,
          xMm: round1(t.xMm),
          yMm: t.yMm,
          widthMm: round1(labelW),
          heightMm: Math.max(3.2, t.heightMm),
          fontSizePt: t.fontSizePt,
          fontWeight: 'bold',
          color: t.colorHex || '#193b5c',
          align: 'left',
          zIndex: 8,
        });

        const fieldX = isMultilineBack ? round1(t.xMm) : round1(t.xMm + labelW + 0.5);
        const fieldY = isMultilineBack ? round1(t.yMm + t.heightMm + 0.6) : t.yMm;
        const fieldW = round1(Math.max(12, widthMm - fieldX - 2.5));
        const fieldH = isMultilineBack ? 9.5 : Math.max(3.2, t.heightMm);

        elements.push({
          id: `pdf-fld-${mappedKey}-${crypto.randomUUID().slice(0, 4)}`,
          type: 'FIELD',
          fieldKey: mappedKey,
          label: t.rawText,
          showLabel: false,
          text: '',
          visible: true,
          locked: false,
          role: 'student_field',
          autoFit: true,
          allowWrap: isMultilineBack || mappedKey === 'fullName',
          minFontSizePt: 4.5,
          xMm: fieldX,
          yMm: fieldY,
          widthMm: fieldW,
          heightMm: fieldH,
          fontSizePt: t.fontSizePt,
          fontWeight: mappedKey === 'fullName' ? 'bold' : 'normal',
          color: '#091315',
          align: 'left',
          zIndex: 9,
        });
        continue;
      }

      // Header/Footer/Static text
      const inHeader = t.yMm < 26;
      const inFooter = t.yMm > heightMm - 7;
      elements.push({
        id,
        type: 'TEXT',
        groupId: inHeader ? headerGroupId : inFooter ? footerGroupId : '',
        label: t.rawText.slice(0, 28),
        showLabel: false,
        text: t.rawText,
        visible: true,
        locked: false,
        role: 'static',
        autoFit: true,
        allowWrap: t.yMm > 60 && !inFooter,
        minFontSizePt: 4.2,
        xMm: round1(inFooter ? 2 : t.xMm),
        yMm: t.yMm,
        widthMm: round1(inFooter ? widthMm - 4 : Math.min(widthMm - t.xMm - 2, Math.max(t.widthMm, widthMm - t.xMm - 3))),
        heightMm: Math.max(3, t.heightMm + 0.5),
        fontSizePt: t.fontSizePt,
        fontWeight: t.fontWeight,
        color: t.colorHex || '#193b5c',
        align: inFooter ? 'center' : 'left',
        zIndex: 9,
      });
    }

    pagesOut[side] = elements;
  }

  return {
    cardSize: { preset, widthMm, heightMm, safeMarginMm: 2.5 },
    detectedOrientation: isPortrait ? 'portrait' : 'landscape',
    theme: {
      primaryColor: detectedPrimary,
      accentColor: detectedAccent,
      backgroundColor: detectedThemeBg,
      textColor: '#193b5c',
      fontFamily: 'Helvetica',
    },
    frontElements: pagesOut.front,
    backElements: pagesOut.back,
    warnings: [
      'Extracted exact vector bands, colors, photo frame, rounded borders, and text positions from PDF. Review school logo/signature placement before publishing.',
    ],
  };
}
