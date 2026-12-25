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
  getStudentFieldValue,
  resolveElementText as sharedResolveElementText,
  computeEffectiveBoxHeightMm,
  wrapTextWithMeasurer,
  fitTextToBox,
  detectElementCollisions,
  computeInsetFrame,
  buildCardScene as sharedBuildCardScene,
  renderSceneToSvg,
} from '../../../shared/cardScene.mjs';
import { isPlaceholderHelperText } from './placeholderRules.js';
import { resolveUnicodeFontConfig } from './pdfFonts.js';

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
  getStudentFieldValue,
  computeEffectiveBoxHeightMm,
  wrapTextWithMeasurer,
  fitTextToBox,
  detectElementCollisions,
  computeInsetFrame,
  renderSceneToSvg,
  resolveUnicodeFontConfig,
};

export function resolveElementText(el, student, school, options = {}) {
  return sharedResolveElementText(el, student, school, {
    ...options,
    isPlaceholderHelperText,
  });
}

export function buildCardScene(options) {
  return sharedBuildCardScene({
    ...options,
    isPlaceholderHelperText,
  });
}
