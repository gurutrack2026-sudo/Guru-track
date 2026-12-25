import PDFDocument from 'pdfkit';
import sharp from 'sharp';
import QRCode from 'qrcode';
import { getStorageProvider } from '../storage/index.js';
import {
  mmToPt,
  buildCardScene,
  renderSceneToSvg,
  detectElementCollisions,
} from './layoutEngine.js';
import { registerCardFonts, resolvePdfFontName, getLoadedFontSummary } from './pdfFonts.js';

export { mmToPt, getLoadedFontSummary };

export const VALID_PDF_QUALITIES = new Set(['vector', 'raster300', 'raster600']);

export function normalizePdfQuality(raw) {
  const q = String(raw || 'vector').trim().toLowerCase();
  return VALID_PDF_QUALITIES.has(q) ? q : 'vector';
}

function bufferToDataUri(buf, mimeType = 'image/png') {
  if (!buf) return null;
  if (typeof buf === 'string') return buf;
  return `data:${mimeType};base64,${buf.toString('base64')}`;
}

async function fetchImageForPdf(fileRef, { label = 'Image asset', preferJpeg = false } = {}) {
  if (!fileRef) return { entry: null, missing: null };
  try {
    const storage = getStorageProvider();
    const obj = await storage.getObjectBuffer(fileRef);
    if (!obj?.buffer || obj.buffer.length === 0) {
      return {
        entry: null,
        missing: { ref: fileRef, label, reason: 'Asset file not found in storage.' },
      };
    }
    const meta = await sharp(obj.buffer).metadata();
    // Preserve alpha transparency for logos/signatures/stamps/overlays; encode opaque photos compactly
    if (preferJpeg && !meta.hasAlpha) {
      const jpg = await sharp(obj.buffer)
        .rotate()
        .jpeg({ quality: 94, mozjpeg: true })
        .toBuffer();
      return { entry: { buffer: jpg, mimeType: 'image/jpeg' }, missing: null };
    }
    const png = await sharp(obj.buffer).rotate().png().toBuffer();
    return { entry: { buffer: png, mimeType: 'image/png' }, missing: null };
  } catch (err) {
    return {
      entry: null,
      missing: {
        ref: fileRef,
        label,
        reason: err?.message || 'Unable to decode image asset.',
      },
    };
  }
}

async function applyNormalizedCrop(entry, crop, label) {
  if (!entry?.buffer || !crop) return { entry, missing: null };
  const c = crop;
  if (!(c.x > 0 || c.y > 0 || c.width < 1 || c.height < 1)) {
    return { entry, missing: null };
  }
  try {
    const meta = await sharp(entry.buffer).metadata();
    if (meta.width && meta.height) {
      const left = Math.max(0, Math.min(meta.width - 1, Math.round(c.x * meta.width)));
      const top = Math.max(0, Math.min(meta.height - 1, Math.round(c.y * meta.height)));
      const cropW = Math.max(1, Math.min(meta.width - left, Math.round(c.width * meta.width)));
      const cropH = Math.max(1, Math.min(meta.height - top, Math.round(c.height * meta.height)));
      const croppedBuf = await sharp(entry.buffer)
        .extract({ left, top, width: cropW, height: cropH })
        .png()
        .toBuffer();
      return { entry: { buffer: croppedBuf, mimeType: 'image/png' }, missing: null };
    }
  } catch (err) {
    return {
      entry,
      missing: { ref: '', label, reason: `Crop failed: ${err?.message || 'invalid region'}` },
    };
  }
  return { entry, missing: null };
}

export async function preloadSchoolAndTemplateAssets(template, school) {
  const missingAssets = [];
  const layerImageSpecs = [];
  const seenRefs = new Set();

  for (const el of [...(template?.frontElements || []), ...(template?.backElements || [])]) {
    if (el && el.visible !== false && !el.isGuide && el.type === 'IMAGE' && el.assetRef) {
      const ref = el.assetRef;
      if (!seenRefs.has(ref)) {
        seenRefs.add(ref);
        layerImageSpecs.push({ ref, label: el.label || 'Template image layer' });
      }
    }
  }

  const [logoRes, sigRes, stampRes, frontBgRes, backBgRes] = await Promise.all([
    fetchImageForPdf(school?.logoFileRef, { label: 'School Logo' }),
    fetchImageForPdf(school?.signatureFileRef, { label: 'Principal Signature' }),
    fetchImageForPdf(school?.stampFileRef, { label: 'School Stamp' }),
    fetchImageForPdf(template?.frontBackgroundRef, { label: 'Front Background Image' }),
    fetchImageForPdf(template?.backBackgroundRef, { label: 'Back Background Image' }),
  ]);

  if (logoRes.missing) missingAssets.push(logoRes.missing);
  if (sigRes.missing) missingAssets.push(sigRes.missing);
  if (stampRes.missing) missingAssets.push(stampRes.missing);
  if (frontBgRes.missing) missingAssets.push(frontBgRes.missing);
  if (backBgRes.missing) missingAssets.push(backBgRes.missing);

  const rawLayerEntries = new Map();
  await Promise.all(
    layerImageSpecs.map(async ({ ref, label }) => {
      const r = await fetchImageForPdf(ref, { label });
      if (r.entry) rawLayerEntries.set(ref, r.entry);
      if (r.missing) missingAssets.push(r.missing);
    })
  );

  // Pre-crop any IMAGE element that specifies normalized crop bounds (keyed by el.id + fallback ref)
  const layerImages = new Map();
  for (const el of [...(template?.frontElements || []), ...(template?.backElements || [])]) {
    if (el && el.visible !== false && !el.isGuide && el.type === 'IMAGE' && el.assetRef) {
      const baseEntry = rawLayerEntries.get(el.assetRef);
      if (!baseEntry) continue;
      const cropped = await applyNormalizedCrop(baseEntry, el.crop, el.label || 'Image layer');
      if (cropped.entry) {
        if (el.id) layerImages.set(el.id, cropped.entry);
        if (!layerImages.has(el.assetRef)) layerImages.set(el.assetRef, cropped.entry);
      }
    }
  }

  return {
    logo: logoRes.entry,
    signature: sigRes.entry,
    stamp: stampRes.entry,
    frontBg: frontBgRes.entry,
    backBg: backBgRes.entry,
    layerImages,
    missingAssets,
  };
}

export async function fetchStudentPhotoAsset(student) {
  const ref = student?.processedPhotoRef || student?.originalPhotoRef;
  if (!ref) return { entry: null, missing: null };
  return fetchImageForPdf(ref, {
    label: `Student Photo (${student?.admissionNumber || student?.fullName || 'student'})`,
    preferJpeg: true,
  });
}

function createMissingAssetsError(missingAssets) {
  const list = missingAssets.map((m) => m.label || m.ref).join(', ');
  const err = new Error(`Missing or unreadable card assets: ${list}`);
  err.code = 'MISSING_CARD_ASSETS';
  err.statusCode = 422;
  err.details = { missingAssets };
  return err;
}

function createDocMeasurer(doc, fontRegistry) {
  return (text, fontSizePt, fontMeta) => {
    const fontName = resolvePdfFontName(
      fontMeta?.fontFamily || 'Helvetica',
      fontMeta?.fontWeight || 'normal',
      text,
      fontRegistry
    );
    return doc.font(fontName).fontSize(fontSizePt).widthOfString(String(text || ''));
  };
}

function buildAssetMapForScene(sharedAssets, photoEntry, asDataUri = false) {
  const convert = (entry) =>
    entry ? (asDataUri ? bufferToDataUri(entry.buffer, entry.mimeType) : entry.buffer) : null;

  const layerImages = new Map();
  if (sharedAssets?.layerImages instanceof Map) {
    for (const [k, v] of sharedAssets.layerImages.entries()) {
      const converted = convert(v);
      if (converted) layerImages.set(k, converted);
    }
  }
  return {
    logo: convert(sharedAssets?.logo),
    signature: convert(sharedAssets?.signature),
    stamp: convert(sharedAssets?.stamp),
    frontBg: convert(sharedAssets?.frontBg),
    backBg: convert(sharedAssets?.backBg),
    photo: convert(photoEntry),
    layerImages,
  };
}

/**
 * Checks whether a single student's data fits cleanly inside the active template
 * using the exact same shared buildCardScene() engine used for preview and PDF rendering.
 */
export function checkStudentFitErrors({ template, student, school, includeSide = 'both' }) {
  const errors = [];
  const wPt = mmToPt(template?.cardSize?.widthMm || 85.6);
  const hPt = mmToPt(template?.cardSize?.heightMm || 54.0);
  const doc = new PDFDocument({ size: [wPt, hPt], margin: 0 });
  const fontRegistry = registerCardFonts(doc);
  const measureWidthPt = createDocMeasurer(doc, fontRegistry);

  const sides =
    includeSide === 'front' ? ['front'] : includeSide === 'back' ? ['back'] : ['front', 'back'];

  for (const side of sides) {
    const scene = buildCardScene({
      template,
      side,
      student,
      school,
      assets: {},
      measureWidthPt,
      interactivePreview: false,
      includeGuides: false,
    });
    for (const err of scene.overflowErrors) {
      errors.push(`${err.label} (${err.side}): ${err.reason}`);
    }
  }
  doc.end();
  return errors;
}

export function getTemplateCollisionsSummary(template) {
  return {
    front: detectElementCollisions(template?.frontElements || []),
    back: detectElementCollisions(template?.backElements || []),
  };
}

/**
 * Renders one card side directly to a standalone, print-ready SVG string
 * using the exact same fonts, metrics, scene layout, and image assets as PDF output.
 */
export async function renderCardSideSvgBuffer({
  template,
  school,
  student,
  side = 'front',
  sharedAssets = null,
  photoEntry = undefined,
  strictAssets = true,
  showOuterBorder = true,
  widthPx = null,
  heightPx = null,
}) {
  const assets = sharedAssets || (await preloadSchoolAndTemplateAssets(template, school));
  const resolvedPhoto =
    photoEntry !== undefined
      ? { entry: photoEntry, missing: null }
      : await fetchStudentPhotoAsset(student);

  const missingAssets = [...(assets.missingAssets || [])];
  if (resolvedPhoto.missing) missingAssets.push(resolvedPhoto.missing);
  if (strictAssets && missingAssets.length > 0) {
    throw createMissingAssetsError(missingAssets);
  }

  const wPt = mmToPt(template.cardSize.widthMm);
  const hPt = mmToPt(template.cardSize.heightMm);
  const measureDoc = new PDFDocument({ size: [wPt, hPt], margin: 0 });
  const fontRegistry = registerCardFonts(measureDoc);
  const measureWidthPt = createDocMeasurer(measureDoc, fontRegistry);

  const scene = buildCardScene({
    template,
    side,
    student,
    school,
    assets: buildAssetMapForScene(assets, resolvedPhoto.entry, true),
    qrMatrices: buildQrMatricesForScene(template, side, student, school),
    measureWidthPt,
    interactivePreview: false,
    includeGuides: false,
  });
  measureDoc.end();

  const svg = renderSceneToSvg(scene, {
    includeXmlDecl: true,
    showOuterBorder,
    widthPx,
    heightPx,
  });

  return {
    svg,
    buffer: Buffer.from(svg, 'utf8'),
    scene,
    missingAssets,
    fontSources: fontRegistry.sources,
  };
}

const docImageCache = new WeakMap();

function getCachedPdfImage(doc, buf) {
  let map = docImageCache.get(doc);
  if (!map) {
    map = new WeakMap();
    docImageCache.set(doc, map);
  }
  let img = map.get(buf);
  if (!img) {
    img = doc.openImage(buf);
    map.set(buf, img);
  }
  return img;
}

function buildQrMatricesForScene(template, side, student, school) {
  const map = new Map();
  const els = (side === 'front' ? template?.frontElements : template?.backElements) || [];
  for (const el of els) {
    if (!el || el.visible === false || el.isGuide || el.type !== 'QR_CODE') continue;
    const adm = String(student?.admissionNumber || '').trim();
    if (!adm) continue;
    const mode = el.qrPayloadMode || 'admissionNumber';
    const payload =
      mode === 'verificationUrl' && school?.code
        ? `GURUTRACK:${String(school.code).trim()}:${adm}`
        : adm;
    if (map.has(payload)) continue;
    try {
      const qr = QRCode.create(payload, { errorCorrectionLevel: 'M' });
      const size = qr.modules.size;
      const grid = [];
      for (let r = 0; r < size; r += 1) {
        const row = [];
        for (let c = 0; c < size; c += 1) {
          row.push(Boolean(qr.modules.get(r, c)));
        }
        grid.push(row);
      }
      map.set(payload, grid);
    } catch {
      // Fall back to display matrix inside cardScene
    }
  }
  return map;
}

function drawVectorImage(doc, buf, frame, fitMode = 'contain', opacity = 1, node = null) {
  const inner = frame.inner;
  const x = mmToPt(inner.xMm);
  const y = mmToPt(inner.yMm);
  const w = mmToPt(inner.widthMm);
  const h = mmToPt(inner.heightMm);
  const r = mmToPt(inner.radiusMm);
  const img = getCachedPdfImage(doc, buf);
  const zoom = node?.photoZoom || 1;
  const dw = w * zoom;
  const dh = h * zoom;
  const dx = x - (dw - w) / 2 + (node?.photoOffsetX || 0) * w;
  const dy = y - (dh - h) / 2 + (node?.photoOffsetY || 0) * h;

  doc.save();
  doc.opacity(opacity);
  if (r > 0.05) doc.roundedRect(x, y, w, h, r).clip();
  else doc.rect(x, y, w, h).clip();
  if (fitMode === 'cover') {
    doc.image(img, dx, dy, { cover: [dw, dh], align: 'center', valign: 'center' });
  } else {
    doc.image(img, dx, dy, { fit: [dw, dh], align: 'center', valign: 'center' });
  }
  doc.restore();
}

function withPdfRotation(doc, node, drawFn) {
  if (!node.rotation || Math.abs(node.rotation) < 0.01) {
    drawFn();
    return;
  }
  const cx = mmToPt(node.xMm + node.widthMm / 2);
  const cy = mmToPt(node.yMm + node.heightMm / 2);
  doc.save();
  doc.rotate(node.rotation, { origin: [cx, cy] });
  drawFn();
  doc.restore();
}

function drawSceneToPdfVector(doc, { originX, originY, scene, fontRegistry, showOuterBorder = true }) {
  const widthPt = mmToPt(scene.cardSize.widthMm);
  const heightPt = mmToPt(scene.cardSize.heightMm);
  // Prevent PDFKit's text LineWrapper from auto-emitting a phantom blank page
  // when footer text sits within a few points of the bottom card edge.
  const prevBottomMargin = doc.page.margins.bottom;
  doc.page.margins.bottom = -1000;

  try {
    doc.save();
    doc.translate(originX, originY);
    doc.rect(0, 0, widthPt, heightPt).clip();

    // Base background fill
    doc.rect(0, 0, widthPt, heightPt).fill(scene.backgroundColor || '#FFFFFF');

    // Optional clean reconstructed background image
    if (scene.backgroundAsset && Buffer.isBuffer(scene.backgroundAsset)) {
      const bgImg = getCachedPdfImage(doc, scene.backgroundAsset);
      doc.image(bgImg, 0, 0, { width: widthPt, height: heightPt });
    }

  for (const node of scene.nodes) {
    const opacity = typeof node.opacity === 'number' ? node.opacity : 1;

    if (node.kind === 'svg_path') {
      withPdfRotation(doc, node, () => {
        const vb = node.viewBox || { x: 0, y: 0, w: node.widthMm || 1, h: node.heightMm || 1 };
        const sx = mmToPt(node.widthMm) / Math.max(0.001, vb.w);
        const sy = mmToPt(node.heightMm) / Math.max(0.001, vb.h);
        const tx = mmToPt(node.xMm) - vb.x * sx;
        const ty = mmToPt(node.yMm) - vb.y * sy;
        doc.save();
        doc.opacity(opacity);
        doc.translate(tx, ty).scale(sx, sy);
        const strokeW = node.strokeWidthMm > 0 ? mmToPt(node.strokeWidthMm) / Math.max(0.01, (sx + sy) / 2) : 0;
        doc.path(node.pathData);
        if (node.fill && node.strokeColor && strokeW > 0) {
          doc.lineWidth(strokeW).lineCap('round').lineJoin('round').fillAndStroke(node.fill, node.strokeColor);
        } else if (node.fill) {
          doc.fill(node.fill);
        } else if (node.strokeColor && strokeW > 0) {
          doc.lineWidth(strokeW).lineCap('round').lineJoin('round').stroke(node.strokeColor);
        }
        doc.restore();
      });
      continue;
    }

    if (node.kind === 'icon') {
      withPdfRotation(doc, node, () => {
        const def = node.iconDef;
        const sx = mmToPt(node.widthMm) / def.viewBox;
        const sy = mmToPt(node.heightMm) / def.viewBox;
        doc.save();
        doc.opacity(opacity);
        doc.translate(mmToPt(node.xMm), mmToPt(node.yMm)).scale(sx, sy);
        for (const d of def.paths) {
          doc.path(d);
          if (def.mode === 'fill') {
            doc.fill(node.color || '#FFFFFF');
          } else {
            doc.lineWidth(2).lineCap('round').lineJoin('round').stroke(node.color || '#FFFFFF');
          }
        }
        doc.restore();
      });
      continue;
    }

    if (node.kind === 'gradient') {
      withPdfRotation(doc, node, () => {
        const x = mmToPt(node.xMm);
        const y = mmToPt(node.yMm);
        const w = mmToPt(node.widthMm);
        const h = mmToPt(node.heightMm);
        const r = mmToPt(node.borderRadiusMm || 0);
        const rad = (node.gradient.angle * Math.PI) / 180;
        const cx = x + w / 2;
        const cy = y + h / 2;
        const grad = doc.linearGradient(
          cx - Math.sin(rad) * (w / 2),
          cy - Math.cos(rad) * (h / 2),
          cx + Math.sin(rad) * (w / 2),
          cy + Math.cos(rad) * (h / 2)
        );
        grad.stop(0, node.gradient.from).stop(1, node.gradient.to);
        doc.save().opacity(opacity);
        if (r > 0.05) doc.roundedRect(x, y, w, h, r).fill(grad);
        else doc.rect(x, y, w, h).fill(grad);
        doc.restore();
      });
      continue;
    }

    if (node.kind === 'qr_code') {
      withPdfRotation(doc, node, () => {
        const m = node.matrix;
        const dim = m.length;
        const x = mmToPt(node.xMm);
        const y = mmToPt(node.yMm);
        const w = mmToPt(node.widthMm);
        const h = mmToPt(node.heightMm);
        const pad = Math.min(w, h) * 0.04;
        const cell = (Math.min(w, h) - pad * 2) / dim;
        const ox = x + (w - cell * dim) / 2;
        const oy = y + (h - cell * dim) / 2;
        doc.save().opacity(opacity);
        doc.rect(x, y, w, h).fill(node.backgroundColor || '#FFFFFF');
        doc.fillColor(node.color || '#091315');
        for (let rIdx = 0; rIdx < dim; rIdx += 1) {
          for (let cIdx = 0; cIdx < dim; cIdx += 1) {
            if (m[rIdx][cIdx]) {
              doc.rect(ox + cIdx * cell, oy + rIdx * cell, cell + 0.05, cell + 0.05).fill();
            }
          }
        }
        doc.restore();
      });
      continue;
    }

    if (node.kind === 'barcode') {
      withPdfRotation(doc, node, () => {
        const enc = node.encoded;
        const x = mmToPt(node.xMm);
        const y = mmToPt(node.yMm);
        const w = mmToPt(node.widthMm);
        const h = mmToPt(node.heightMm);
        const labelH = node.showText ? Math.min(mmToPt(2.6), h * 0.28) : 0;
        const barH = Math.max(mmToPt(2), h - labelH - mmToPt(0.5));
        const quietX = w * 0.04;
        const modW = Math.max(0.2, w - quietX * 2) / Math.max(1, enc.totalModules);
        doc.save().opacity(opacity);
        doc.rect(x, y, w, h).fill(node.backgroundColor || '#FFFFFF');
        doc.fillColor(node.color || '#091315');
        for (const [start, bw] of enc.bars) {
          doc.rect(x + quietX + start * modW, y + mmToPt(0.2), bw * modW + 0.02, barH).fill();
        }
        if (node.showText) {
          const fs = Math.max(4, labelH * 0.72);
          const fontName = resolvePdfFontName('Helvetica', 'bold', enc.text, fontRegistry);
          doc.font(fontName).fontSize(fs).fillColor(node.color || '#091315').text(enc.text, x, y + h - mmToPt(0.35), {
            width: w,
            align: 'center',
            lineBreak: false,
            baseline: 'alphabetic',
          });
        }
        doc.restore();
      });
      continue;
    }

    if (node.kind === 'shape') {
      withPdfRotation(doc, node, () => {
        doc.save();
        doc.opacity(opacity);
        const x = mmToPt(node.xMm);
        const y = mmToPt(node.yMm);
        const w = mmToPt(node.widthMm);
        const h = mmToPt(node.heightMm);
        const r = mmToPt(node.borderRadiusMm || 0);
        const sw = mmToPt(node.strokeWidthMm || 0);

        if (node.shape === 'circle') {
          const cx = x + w / 2;
          const cy = y + h / 2;
          const rx = Math.max(0.1, (w - sw) / 2);
          const ry = Math.max(0.1, (h - sw) / 2);
          if (node.fill) doc.ellipse(cx, cy, rx, ry).fill(node.fill);
          if (node.strokeColor && sw > 0) {
            doc.lineWidth(sw).ellipse(cx, cy, rx, ry).stroke(node.strokeColor);
          }
        } else if (node.shape === 'polygon' && node.points) {
          const nums = node.points.trim().split(/[\s,]+/).map(Number).filter(Number.isFinite);
          const pts = [];
          for (let i = 0; i + 1 < nums.length; i += 2) {
            pts.push([mmToPt(nums[i]), mmToPt(nums[i + 1])]);
          }
          if (pts.length >= 3) {
            if (node.fill && node.strokeColor && sw > 0) {
              doc.lineWidth(sw).polygon(...pts).fillAndStroke(node.fill, node.strokeColor);
            } else if (node.fill) {
              doc.polygon(...pts).fill(node.fill);
            } else if (node.strokeColor && sw > 0) {
              doc.lineWidth(sw).polygon(...pts).stroke(node.strokeColor);
            }
          }
        } else if (node.shape === 'line') {
          const lineW = Math.max(0.4, sw);
          doc.lineWidth(lineW).strokeColor(node.strokeColor || '#091315');
          if (w >= h) doc.moveTo(x, y + h / 2).lineTo(x + w, y + h / 2).stroke();
          else doc.moveTo(x + w / 2, y).lineTo(x + w / 2, y + h).stroke();
        } else {
          if (node.fill) {
            if (r > 0.05) doc.roundedRect(x, y, w, h, r).fill(node.fill);
            else doc.rect(x, y, w, h).fill(node.fill);
          }
          if (node.strokeColor && sw > 0) {
            const s = node.frame.stroke;
            const sx = mmToPt(s.xMm);
            const sy = mmToPt(s.yMm);
            const swBox = mmToPt(s.widthMm);
            const shBox = mmToPt(s.heightMm);
            const sr = mmToPt(s.radiusMm);
            doc.lineWidth(sw);
            if (sr > 0.05) doc.roundedRect(sx, sy, swBox, shBox, sr).stroke(node.strokeColor);
            else doc.rect(sx, sy, swBox, shBox).stroke(node.strokeColor);
          }
        }
        doc.restore();
      });
      continue;
    }

    if (node.kind === 'image') {
      withPdfRotation(doc, node, () => {
        if (node.src && Buffer.isBuffer(node.src)) {
          drawVectorImage(doc, node.src, node.frame, node.fitMode, opacity, node);
        } else if (node.role === 'photo' && node.backgroundColor) {
          const inner = node.frame.inner;
          doc.save().opacity(opacity);
          const r = mmToPt(inner.radiusMm);
          if (r > 0.05) {
            doc.roundedRect(mmToPt(inner.xMm), mmToPt(inner.yMm), mmToPt(inner.widthMm), mmToPt(inner.heightMm), r).fill(node.backgroundColor);
          } else {
            doc.rect(mmToPt(inner.xMm), mmToPt(inner.yMm), mmToPt(inner.widthMm), mmToPt(inner.heightMm)).fill(node.backgroundColor);
          }
          doc.restore();
        }

        if (node.role === 'photo' && node.borderWidthMm > 0) {
          const s = node.frame.stroke;
          const bw = mmToPt(node.borderWidthMm);
          const sr = mmToPt(s.radiusMm);
          doc.save().opacity(opacity).lineWidth(bw);
          if (sr > 0.05) {
            doc.roundedRect(mmToPt(s.xMm), mmToPt(s.yMm), mmToPt(s.widthMm), mmToPt(s.heightMm), sr).stroke(node.borderColor);
          } else {
            doc.rect(mmToPt(s.xMm), mmToPt(s.yMm), mmToPt(s.widthMm), mmToPt(s.heightMm)).stroke(node.borderColor);
          }
          doc.restore();
        }
      });
      continue;
    }

    if (node.kind === 'logo_fallback') {
      const x = mmToPt(node.xMm);
      const y = mmToPt(node.yMm);
      const w = mmToPt(node.widthMm);
      const h = mmToPt(node.heightMm);
      const sw = 0.6;
      const fs = Math.max(4.5, Math.min(w, h) * 0.34);
      const fontName = resolvePdfFontName('Helvetica', 'bold', node.text, fontRegistry);
      doc.save().opacity(opacity);
      doc.roundedRect(x + sw / 2, y + sw / 2, w - sw, h - sw, mmToPt(node.borderRadiusMm)).fillAndStroke('#EAE4D4', '#091315');
      doc.font(fontName).fontSize(fs).fillColor('#091315').text(node.text, x, y + h / 2 + fs * 0.34, {
        width: w,
        align: 'center',
        lineBreak: false,
        baseline: 'alphabetic',
      });
      doc.restore();
      continue;
    }

    if (node.kind === 'qr_placeholder') {
      const x = mmToPt(node.xMm);
      const y = mmToPt(node.yMm);
      const w = mmToPt(node.widthMm);
      const h = mmToPt(node.heightMm);
      const sw = 0.5;
      const fs = Math.max(5, Math.min(8, h * 0.28));
      const fontName = resolvePdfFontName('Helvetica', 'bold', node.text, fontRegistry);
      doc.save().opacity(opacity);
      doc.roundedRect(x + sw / 2, y + sw / 2, w - sw, h - sw, mmToPt(node.borderRadiusMm)).lineWidth(sw).stroke('#091315');
      doc.font(fontName).fontSize(fs).fillColor('#091315').text(node.text, x, y + h / 2 + fs * 0.34, {
        width: w,
        align: 'center',
        lineBreak: false,
        baseline: 'alphabetic',
      });
      doc.restore();
      continue;
    }

    if (node.kind === 'text') {
      const leftPt = mmToPt(node.textLeftMm);
      const widthBoxPt = Math.max(4, mmToPt(node.textWidthMm));
      doc.save().opacity(opacity).fillColor(node.color);
      for (const line of node.lines) {
        if (!line.text) continue;
        const fontName = resolvePdfFontName(node.fontFamily, node.fontWeight, line.text, fontRegistry);
        doc
          .font(fontName)
          .fontSize(node.fontSizePt)
          .text(line.text, leftPt, mmToPt(line.baselineYMm), {
            width: widthBoxPt,
            align: node.align,
            lineBreak: false,
            baseline: 'alphabetic',
          });
      }
      doc.restore();
    }
  }

    if (showOuterBorder) {
      doc.rect(0.225, 0.225, widthPt - 0.45, heightPt - 0.45).lineWidth(0.45).stroke('#D4D4D8');
    }

    doc.restore();
  } finally {
    doc.page.margins.bottom = prevBottomMargin;
  }
}

async function drawCardSide(
  doc,
  {
    originX,
    originY,
    template,
    side,
    student,
    school,
    sharedAssets,
    photoEntry,
    fontRegistry,
    quality = 'vector',
    showOuterBorder = true,
  }
) {
  const mode = normalizePdfQuality(quality);

  if (mode === 'raster300' || mode === 'raster600') {
    const dpi = mode === 'raster600' ? 600 : 300;
    const widthPx = Math.round((template.cardSize.widthMm / 25.4) * dpi);
    const heightPx = Math.round((template.cardSize.heightMm / 25.4) * dpi);

    const svgScene = buildCardScene({
      template,
      side,
      student,
      school,
      assets: buildAssetMapForScene(sharedAssets, photoEntry, true),
      qrMatrices: buildQrMatricesForScene(template, side, student, school),
      measureWidthPt: createDocMeasurer(doc, fontRegistry),
      interactivePreview: false,
      includeGuides: false,
    });
    const svg = renderSceneToSvg(svgScene, {
      includeXmlDecl: true,
      widthPx,
      heightPx,
      showOuterBorder,
    });
    const rasterBuf = await sharp(Buffer.from(svg, 'utf8')).png({ compressionLevel: 2 }).toBuffer();
    doc.image(rasterBuf, originX, originY, {
      width: mmToPt(template.cardSize.widthMm),
      height: mmToPt(template.cardSize.heightMm),
    });
    return;
  }

  const scene = buildCardScene({
    template,
    side,
    student,
    school,
    assets: buildAssetMapForScene(sharedAssets, photoEntry, false),
    qrMatrices: buildQrMatricesForScene(template, side, student, school),
    measureWidthPt: createDocMeasurer(doc, fontRegistry),
    interactivePreview: false,
    includeGuides: false,
  });

  drawSceneToPdfVector(doc, {
    originX,
    originY,
    scene,
    fontRegistry,
    showOuterBorder,
  });
}

export async function generateSingleStudentPdfBuffer({
  template,
  school,
  student,
  includeSide = 'both', // 'front' | 'back' | 'both'
  sharedAssets = null,
  quality = 'vector',
  strictAssets = true,
}) {
  const widthPt = mmToPt(template.cardSize.widthMm);
  const heightPt = mmToPt(template.cardSize.heightMm);
  const assets = sharedAssets || (await preloadSchoolAndTemplateAssets(template, school));
  const photoRes = await fetchStudentPhotoAsset(student);

  const missingAssets = [...(assets.missingAssets || [])];
  if (photoRes.missing) missingAssets.push(photoRes.missing);
  if (strictAssets && missingAssets.length > 0) {
    throw createMissingAssetsError(missingAssets);
  }

  const doc = new PDFDocument({
    size: [widthPt, heightPt],
    margin: 0,
    info: {
      Title: `${student.fullName} (${student.admissionNumber}) - ID Card`,
      Author: school.name,
      Creator: 'GuruTrack',
    },
  });
  const fontRegistry = registerCardFonts(doc);

  const chunks = [];
  doc.on('data', (c) => chunks.push(c));
  const donePromise = new Promise((resolve) => doc.on('end', () => resolve(Buffer.concat(chunks))));

  let firstPage = true;
  if (includeSide === 'front' || includeSide === 'both') {
    await drawCardSide(doc, {
      originX: 0,
      originY: 0,
      template,
      side: 'front',
      student,
      school,
      sharedAssets: assets,
      photoEntry: photoRes.entry,
      fontRegistry,
      quality,
    });
    firstPage = false;
  }

  if (includeSide === 'back' || includeSide === 'both') {
    if (!firstPage) doc.addPage({ size: [widthPt, heightPt], margin: 0 });
    await drawCardSide(doc, {
      originX: 0,
      originY: 0,
      template,
      side: 'back',
      student,
      school,
      sharedAssets: assets,
      photoEntry: photoRes.entry,
      fontRegistry,
      quality,
    });
  }

  doc.end();
  return donePromise;
}

/**
 * Generates an A4 print-ready class/school grid PDF.
 * Fetches each student photo lazily per batch so 1,400+ students never exhaust RAM.
 */
export async function generateClassGridPdfBuffer({
  template,
  school,
  students,
  includeSide = 'both',
  quality = 'vector',
  strictAssets = true,
  onStudentDone = null,
}) {
  const cardWPt = mmToPt(template.cardSize.widthMm);
  const cardHPt = mmToPt(template.cardSize.heightMm);
  const pageWPt = mmToPt(210);
  const pageHPt = mmToPt(297);
  const marginPt = mmToPt(10);
  const gapPt = mmToPt(5);

  const cols = Math.max(1, Math.floor((pageWPt - marginPt * 2 + gapPt) / (cardWPt + gapPt)));
  const rows = Math.max(1, Math.floor((pageHPt - marginPt * 2 - mmToPt(10) + gapPt) / (cardHPt + gapPt)));
  const perPage = cols * rows;

  const gridTotalW = cols * cardWPt + (cols - 1) * gapPt;
  const startX = (pageWPt - gridTotalW) / 2;
  const startY = marginPt + mmToPt(8);

  const sharedAssets = await preloadSchoolAndTemplateAssets(template, school);
  if (strictAssets && sharedAssets.missingAssets.length > 0) {
    throw createMissingAssetsError(sharedAssets.missingAssets);
  }

  const doc = new PDFDocument({
    size: 'A4',
    margin: 0,
    info: {
      Title: `${school.name} - ID Cards`,
      Author: school.name,
      Creator: 'GuruTrack',
    },
  });
  const fontRegistry = registerCardFonts(doc);
  const headerFont = resolvePdfFontName('Helvetica', 'bold', school.name, fontRegistry);

  const chunks = [];
  doc.on('data', (c) => chunks.push(c));
  const donePromise = new Promise((resolve) => doc.on('end', () => resolve(Buffer.concat(chunks))));

  const renderBatchPage = async (batch, photoMap, side, isFirstPage) => {
    if (!isFirstPage) doc.addPage({ size: 'A4', margin: 0 });
    doc
      .font(headerFont)
      .fontSize(9)
      .fillColor('#091315')
      .text(
        `${school.name} — ${side.toUpperCase()} SIDE (${template.cardSize.widthMm} × ${template.cardSize.heightMm} mm)`,
        marginPt,
        mmToPt(5),
        { width: pageWPt - marginPt * 2, align: 'left' }
      );

    for (let i = 0; i < batch.length; i += 1) {
      const col = i % cols;
      const row = Math.floor(i / cols);
      const drawCol = side === 'back' && includeSide === 'both' ? cols - 1 - col : col;
      const x = startX + drawCol * (cardWPt + gapPt);
      const y = startY + row * (cardHPt + gapPt);

      await drawCardSide(doc, {
        originX: x,
        originY: y,
        template,
        side,
        student: batch[i],
        school,
        sharedAssets,
        photoEntry: photoMap.get(String(batch[i]._id)) || null,
        fontRegistry,
        quality,
      });
    }
  };

  let firstPage = true;
  for (let i = 0; i < students.length; i += perPage) {
    const batch = students.slice(i, i + perPage);
    const photoMap = new Map();
    const batchMissing = [];
    await Promise.all(
      batch.map(async (s) => {
        const res = await fetchStudentPhotoAsset(s);
        if (res.entry) photoMap.set(String(s._id), res.entry);
        if (res.missing) batchMissing.push(res.missing);
      })
    );
    if (strictAssets && batchMissing.length > 0) {
      doc.end();
      throw createMissingAssetsError(batchMissing);
    }

    if (includeSide === 'front' || includeSide === 'both') {
      await renderBatchPage(batch, photoMap, 'front', firstPage);
      firstPage = false;
    }
    if (includeSide === 'back' || includeSide === 'both') {
      await renderBatchPage(batch, photoMap, 'back', firstPage);
      firstPage = false;
    }
    if (onStudentDone) {
      for (const s of batch) await onStudentDone(s);
    }
    photoMap.clear();
  }

  doc.end();
  return donePromise;
}
