/**
 * Pure-Node PDF page rasterizer using pdfjs-dist (Apache 2.0) + @napi-rs/canvas (MIT).
 * Zero Python, zero native Poppler binaries, works identically on Windows, Linux, and Docker.
 * Automatically filters out blank or title-only cover pages (e.g. Page 1 heading sheets).
 */

import { createCanvas, Path2D, Image as CanvasImage, ImageData } from '@napi-rs/canvas';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import sharp from 'sharp';

// Provide minimal canvas globals expected by pdfjs-dist in Node
if (typeof globalThis.DOMMatrix === 'undefined' && typeof globalThis.Path2D === 'undefined') {
  globalThis.Path2D = Path2D;
}
if (typeof globalThis.ImageData === 'undefined') {
  globalThis.ImageData = ImageData;
}

class NodeCanvasFactory {
  create(width, height) {
    const canvas = createCanvas(Math.max(1, Math.ceil(width)), Math.max(1, Math.ceil(height)));
    const context = canvas.getContext('2d');
    return { canvas, context };
  }
  reset(canvasAndContext, width, height) {
    canvasAndContext.canvas.width = Math.max(1, Math.ceil(width));
    canvasAndContext.canvas.height = Math.max(1, Math.ceil(height));
  }
  destroy(canvasAndContext) {
    canvasAndContext.canvas.width = 0;
    canvasAndContext.canvas.height = 0;
  }
}

async function measureNonWhiteFraction(pngBuffer) {
  const { data, info } = await sharp(pngBuffer)
    .resize(160, 160, { fit: 'inside' })
    .raw()
    .toBuffer({ resolveWithObject: true });

  const ch = info.channels;
  let nonWhite = 0;
  let colored = 0;
  const total = info.width * info.height;
  for (let i = 0; i < data.length; i += ch) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const luma = 0.299 * r + 0.587 * g + 0.114 * b;
    const sat = Math.max(r, g, b) - Math.min(r, g, b);
    if (luma < 238) nonWhite += 1;
    if (sat > 28) colored += 1;
  }
  return {
    nonWhiteFrac: nonWhite / Math.max(1, total),
    coloredFrac: colored / Math.max(1, total),
  };
}

/**
 * Renders up to `maxPages` pages of a PDF into PNG buffers, filtering out
 * heading-only/cover pages when richer graphic card pages exist.
 */
export async function renderPdfGraphicPages(pdfBuffer, { maxPages = 4, targetLongSidePx = 1800 } = {}) {
  const data = new Uint8Array(pdfBuffer);
  const loadingTask = pdfjsLib.getDocument({
    data,
    canvasFactory: new NodeCanvasFactory(),
    useSystemFonts: true,
    disableFontFace: true,
    verbosity: 0,
  });

  const pdfDoc = await loadingTask.promise;
  const count = Math.min(maxPages, pdfDoc.numPages);
  const allPages = [];

  try {
    for (let pageNum = 1; pageNum <= count; pageNum += 1) {
      const page = await pdfDoc.getPage(pageNum);
      const vp1 = page.getViewport({ scale: 1.0 });
      const longSide = Math.max(vp1.width, vp1.height, 1);
      const scale = Math.min(3.0, Math.max(1.0, targetLongSidePx / longSide));
      const viewport = page.getViewport({ scale });

      const factory = new NodeCanvasFactory();
      const canvasAndContext = factory.create(viewport.width, viewport.height);
      // Fill solid white first so transparent PDF pages render properly
      canvasAndContext.context.fillStyle = '#ffffff';
      canvasAndContext.context.fillRect(0, 0, canvasAndContext.canvas.width, canvasAndContext.canvas.height);

      await page.render({
        canvasContext: canvasAndContext.context,
        viewport,
        canvasFactory: factory,
      }).promise;

      const pngBuf = canvasAndContext.canvas.toBuffer('image/png');
      const stats = await measureNonWhiteFraction(pngBuf);
      allPages.push({
        pageNumber: pageNum,
        width: canvasAndContext.canvas.width,
        height: canvasAndContext.canvas.height,
        pointWidth: vp1.width,
        pointHeight: vp1.height,
        buffer: pngBuf,
        ...stats,
      });
      factory.destroy(canvasAndContext);
      page.cleanup();
    }
  } finally {
    if (typeof pdfDoc.destroy === 'function') {
      await pdfDoc.destroy();
    } else if (typeof loadingTask.destroy === 'function') {
      await loadingTask.destroy();
    }
  }

  // Keep graphic card pages (filter out sparse cover/title sheets when graphic pages exist!)
  const graphic = allPages.filter((p) => p.coloredFrac >= 0.025 || p.nonWhiteFrac >= 0.12);
  return graphic.length > 0 ? graphic : allPages.slice(0, 2);
}

/**
 * Crops a normalized [x1, y1, x2, y2] (0..1000) card region from a sheet PNG buffer.
 */
export async function cropNormalizedRegion(sheetBuffer, box, { maxSide = 1400 } = {}) {
  const meta = await sharp(sheetBuffer).metadata();
  const W = meta.width || 1000;
  const H = meta.height || 1000;
  const x1 = Math.max(0, Math.min(W - 10, Math.round((Number(box[0]) / 1000) * W)));
  const y1 = Math.max(0, Math.min(H - 10, Math.round((Number(box[1]) / 1000) * H)));
  const x2 = Math.max(x1 + 10, Math.min(W, Math.round((Number(box[2]) / 1000) * W)));
  const y2 = Math.max(y1 + 10, Math.min(H, Math.round((Number(box[3]) / 1000) * H)));

  const out = await sharp(sheetBuffer)
    .extract({ left: x1, top: y1, width: x2 - x1, height: y2 - y1 })
    .resize(maxSide, maxSide, { fit: 'inside', withoutEnlargement: true })
    .png()
    .toBuffer({ resolveWithObject: true });

  return { buffer: out.data, width: out.info.width, height: out.info.height };
}
