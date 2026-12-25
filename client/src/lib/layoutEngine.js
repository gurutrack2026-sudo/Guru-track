// Browser adapter re-exporting the exact canonical WYSIWYG scene engine
// shared with server/src/utils/pdfGenerator.js.

import {
  MM_TO_PT,
  PT_TO_MM,
  DEVANAGARI_RE,
  TEXT_PAD_PT,
  TEXT_PAD_MM,
  LINE_HEIGHT_RATIO,
  BASELINE_ASCENT_RATIO,
  mmToPt,
  ptToMm,
  hasDevanagari,
  resolvePreviewFontCss,
  getStudentFieldValue,
  resolveElementText,
  computeEffectiveBoxHeightMm,
  wrapTextWithMeasurer,
  fitTextToBox as sharedFitTextToBox,
  detectElementCollisions,
  computeInsetFrame,
  buildCardScene,
  renderSceneToSvg,
} from '../../../shared/cardScene.mjs';

export {
  MM_TO_PT,
  PT_TO_MM,
  DEVANAGARI_RE,
  TEXT_PAD_PT,
  TEXT_PAD_MM,
  LINE_HEIGHT_RATIO,
  BASELINE_ASCENT_RATIO,
  mmToPt,
  ptToMm,
  hasDevanagari,
  resolvePreviewFontCss,
  getStudentFieldValue,
  resolveElementText,
  computeEffectiveBoxHeightMm,
  wrapTextWithMeasurer,
  detectElementCollisions,
  computeInsetFrame,
  buildCardScene,
  renderSceneToSvg,
};

let measureCtx = null;

function getMeasureContext() {
  if (typeof document === 'undefined') return null;
  if (!measureCtx) {
    const canvas = document.createElement('canvas');
    measureCtx = canvas.getContext('2d');
  }
  return measureCtx;
}

export function createBrowserTextMeasurer(fontFamily, fontWeight = 'normal') {
  const ctx = getMeasureContext();
  return (str, fontSizePt, fontMeta = null) => {
    const s = String(str || '');
    if (!s) return 0;
    if (!ctx) {
      return s.length * fontSizePt * 0.54;
    }
    const family = fontMeta?.fontFamily || fontFamily || 'Helvetica';
    const weight = (fontMeta?.fontWeight || fontWeight) === 'bold' ? '700' : '400';
    ctx.font = `${weight} ${fontSizePt}pt ${resolvePreviewFontCss(family, s)}`;
    // Canvas returns CSS px at 96 dpi; convert to pt (72 / 96 = 0.75)
    return ctx.measureText(s).width * 0.75;
  };
}

export function fitTextToBox(opts) {
  const measurer =
    opts.measureWidthPt ||
    createBrowserTextMeasurer(opts.fontFamily || 'Helvetica', opts.fontWeight || 'normal');
  return sharedFitTextToBox({
    ...opts,
    measureWidthPt: measurer,
  });
}
