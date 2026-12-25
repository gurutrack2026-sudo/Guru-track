import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { env } from '../config/env.js';
import { hasDevanagari } from '../../../shared/cardScene.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FONTS_DIR = path.resolve(__dirname, '../../assets/fonts');

const cache = new Map();

function pickExistingFont(candidates) {
  for (const c of candidates) {
    if (c && c.path && fs.existsSync(c.path)) {
      return {
        available: true,
        path: c.path,
        boldPath: c.boldPath && fs.existsSync(c.boldPath) ? c.boldPath : c.path,
        family: c.family || null,
        boldFamily: c.boldFamily || c.family || null,
        source: c.source,
      };
    }
  }
  return {
    available: false,
    path: '',
    boldPath: '',
    family: null,
    boldFamily: null,
    source: 'builtin-fallback',
  };
}

export function resolveUnicodeFontConfig() {
  if (cache.has('unicode')) return cache.get('unicode');
  const cfg = pickExistingFont([
    env.pdfUnicodeFontPath
      ? {
          path: env.pdfUnicodeFontPath,
          boldPath: env.pdfUnicodeFontBoldPath || env.pdfUnicodeFontPath,
          source: 'env',
        }
      : null,
    {
      path: path.join(FONTS_DIR, 'NotoSansDevanagari-Regular.ttf'),
      boldPath: path.join(FONTS_DIR, 'NotoSansDevanagari-Bold.ttf'),
      source: 'bundled-noto',
    },
    {
      path: 'C:\\Windows\\Fonts\\Nirmala.ttc',
      boldPath: 'C:\\Windows\\Fonts\\Nirmala.ttc',
      family: 'NirmalaUI',
      boldFamily: 'NirmalaUI-Bold',
      source: 'windows-system-nirmala',
    },
    {
      path: '/usr/share/fonts/truetype/noto/NotoSansDevanagari-Regular.ttf',
      boldPath: '/usr/share/fonts/truetype/noto/NotoSansDevanagari-Bold.ttf',
      source: 'linux-noto-devanagari',
    },
  ]);
  cache.set('unicode', cfg);
  return cfg;
}

export function resolveFamilyFontConfig(fontFamily = 'Helvetica') {
  const key = fontFamily === 'Times-Roman' ? 'serif' : fontFamily === 'Courier' ? 'mono' : 'sans';
  if (cache.has(key)) return cache.get(key);

  let cfg;
  if (key === 'serif') {
    cfg = pickExistingFont([
      {
        path: path.join(FONTS_DIR, 'LiberationSerif-Regular.ttf'),
        boldPath: path.join(FONTS_DIR, 'LiberationSerif-Bold.ttf'),
        source: 'bundled-liberation-serif',
      },
      {
        path: 'C:\\Windows\\Fonts\\times.ttf',
        boldPath: 'C:\\Windows\\Fonts\\timesbd.ttf',
        source: 'windows-system-times',
      },
      {
        path: '/usr/share/fonts/truetype/liberation/LiberationSerif-Regular.ttf',
        boldPath: '/usr/share/fonts/truetype/liberation/LiberationSerif-Bold.ttf',
        source: 'linux-liberation-serif',
      },
    ]);
  } else if (key === 'mono') {
    cfg = pickExistingFont([
      {
        path: path.join(FONTS_DIR, 'LiberationMono-Regular.ttf'),
        boldPath: path.join(FONTS_DIR, 'LiberationMono-Bold.ttf'),
        source: 'bundled-liberation-mono',
      },
      {
        path: 'C:\\Windows\\Fonts\\cour.ttf',
        boldPath: 'C:\\Windows\\Fonts\\courbd.ttf',
        source: 'windows-system-courier',
      },
      {
        path: '/usr/share/fonts/truetype/liberation/LiberationMono-Regular.ttf',
        boldPath: '/usr/share/fonts/truetype/liberation/LiberationMono-Bold.ttf',
        source: 'linux-liberation-mono',
      },
    ]);
  } else {
    cfg = pickExistingFont([
      process.env.PDF_SANS_FONT_PATH
        ? {
            path: process.env.PDF_SANS_FONT_PATH,
            boldPath: process.env.PDF_SANS_FONT_BOLD_PATH || process.env.PDF_SANS_FONT_PATH,
            source: 'env-sans',
          }
        : null,
      {
        path: path.join(FONTS_DIR, 'LiberationSans-Regular.ttf'),
        boldPath: path.join(FONTS_DIR, 'LiberationSans-Bold.ttf'),
        source: 'bundled-liberation-sans',
      },
      {
        path: path.join(FONTS_DIR, 'NotoSans-Regular.ttf'),
        boldPath: path.join(FONTS_DIR, 'NotoSans-Bold.ttf'),
        source: 'bundled-noto-sans',
      },
      {
        path: 'C:\\Windows\\Fonts\\arial.ttf',
        boldPath: 'C:\\Windows\\Fonts\\arialbd.ttf',
        source: 'windows-system-arial',
      },
      {
        path: '/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf',
        boldPath: '/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf',
        source: 'linux-liberation-sans',
      },
      {
        path: '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
        boldPath: '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
        source: 'linux-dejavu-sans',
      },
    ]);
  }
  cache.set(key, cfg);
  return cfg;
}

function tryRegisterPair(doc, regName, boldName, cfg) {
  if (!cfg?.available) return false;
  try {
    if (cfg.family) {
      doc.registerFont(regName, cfg.path, cfg.family);
      doc.registerFont(boldName, cfg.boldPath, cfg.boldFamily || cfg.family);
    } else {
      doc.registerFont(regName, cfg.path);
      doc.registerFont(boldName, cfg.boldPath);
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Registers exact TrueType/OpenType fonts matching browser preview metrics.
 * Returns a font registry descriptor consumed by resolvePdfFontName().
 */
export function registerCardFonts(doc) {
  const unicode = tryRegisterPair(doc, 'GTUnicode', 'GTUnicode-Bold', resolveUnicodeFontConfig());
  const sans = tryRegisterPair(doc, 'GTSans', 'GTSans-Bold', resolveFamilyFontConfig('Helvetica'));
  const serif = tryRegisterPair(doc, 'GTSerif', 'GTSerif-Bold', resolveFamilyFontConfig('Times-Roman'));
  const mono = tryRegisterPair(doc, 'GTMono', 'GTMono-Bold', resolveFamilyFontConfig('Courier'));

  return {
    unicode,
    sans,
    serif,
    mono,
    sources: {
      sans: resolveFamilyFontConfig('Helvetica').source,
      serif: resolveFamilyFontConfig('Times-Roman').source,
      mono: resolveFamilyFontConfig('Courier').source,
      unicode: resolveUnicodeFontConfig().source,
    },
  };
}

export function resolvePdfFontName(fontFamily, weight, text, registry) {
  const isBold = weight === 'bold';
  if (registry?.unicode && hasDevanagari(text)) {
    return isBold ? 'GTUnicode-Bold' : 'GTUnicode';
  }
  if (fontFamily === 'Times-Roman') {
    if (registry?.serif) return isBold ? 'GTSerif-Bold' : 'GTSerif';
    return isBold ? 'Times-Bold' : 'Times-Roman';
  }
  if (fontFamily === 'Courier') {
    if (registry?.mono) return isBold ? 'GTMono-Bold' : 'GTMono';
    return isBold ? 'Courier-Bold' : 'Courier';
  }
  if (registry?.sans) return isBold ? 'GTSans-Bold' : 'GTSans';
  return isBold ? 'Helvetica-Bold' : 'Helvetica';
}

export function getLoadedFontSummary() {
  return {
    sans: resolveFamilyFontConfig('Helvetica'),
    serif: resolveFamilyFontConfig('Times-Roman'),
    mono: resolveFamilyFontConfig('Courier'),
    unicode: resolveUnicodeFontConfig(),
  };
}
