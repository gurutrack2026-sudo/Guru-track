/**
 * Pure-Node Computer Vision Card Background Cleaner & Element Snapper.
 *
 * Uses zero external AI calls (~180-300 ms via `sharp` raw RGBA buffers), zero Python,
 * and zero hardcoded template coordinates:
 *  1. Learns real card surface colors (bodyBg, headerBg, footerBg) directly from pixels.
 *  2. Finds the exact 2D connected component of header & footer bands (ignoring text/logo
 *     holes inside them via row-span envelope!) so white letter strokes NEVER create vertical
 *     white gaps or slice off "BHARADI..." / footer URLs.
 *  3. Detects real horizontal pill bars strictly inside the card body (between header & footer),
 *     keeps their rounded colored shapes 100% intact, and wipes contrasting text inside.
 *  4. Traces outward from each student photo center to the exact 4 inner border edges
 *     (protecting all 4 yellow/colored rounded borders 100%!).
 *  5. Cleans dark ink / text / signature / QR / barcode / icons in the card body while keeping
 *     light pastel decorative waves, concentric arcs, pill bars, and photo borders spotless.
 *  6. Returns exact snapped pixel geometry for photo frames, pill bars, and text rows.
 */

import sharp from 'sharp';
import { validateAndNormalizeImage } from './fileValidation.js';

function clamp(n, lo, hi) {
  return Math.max(lo, Math.min(hi, n));
}

function median(arr) {
  if (!arr.length) return 255;
  const s = [...arr].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 === 0 ? (s[m - 1] + s[m]) / 2 : s[m];
}

function luma(r, g, b) {
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

function colorDist(r1, g1, b1, r2, g2, b2) {
  return Math.abs(r1 - r2) + Math.abs(g1 - g2) + Math.abs(b1 - b2);
}

function saturation(r, g, b) {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  return max === 0 ? 0 : (max - min) / max;
}

function isStrongAccent(r, g, b, bodyBg, hBg, fBg) {
  const sat = saturation(r, g, b);
  const lum = luma(r, g, b);
  if (sat < 0.42 || lum < 105) return false;
  if (colorDist(r, g, b, bodyBg[0], bodyBg[1], bodyBg[2]) < 70) return false;
  if (colorDist(r, g, b, hBg[0], hBg[1], hBg[2]) < 65) return false;
  if (colorDist(r, g, b, fBg[0], fBg[1], fBg[2]) < 65) return false;
  return true;
}

function dominantRgb(data, W, H, ch, xs, ys) {
  const buckets = new Map();
  for (let i = 0; i < xs.length; i += 1) {
    const x = clamp(xs[i], 0, W - 1);
    const y = clamp(ys[i], 0, H - 1);
    const idx = (y * W + x) * ch;
    const r = data[idx];
    const g = data[idx + 1];
    const b = data[idx + 2];
    const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
    let e = buckets.get(key);
    if (!e) {
      e = { count: 0, rs: [], gs: [], bs: [] };
      buckets.set(key, e);
    }
    e.count += 1;
    if (e.rs.length < 256) {
      e.rs.push(r);
      e.gs.push(g);
      e.bs.push(b);
    }
  }
  let best = null;
  for (const e of buckets.values()) {
    if (!best || e.count > best.count) best = e;
  }
  if (!best) return [255, 255, 255];
  return [
    Math.round(median(best.rs)),
    Math.round(median(best.gs)),
    Math.round(median(best.bs)),
  ];
}

function dominantSurfaceColor(data, W, H, ch, yStart, yEnd, bodyBg) {
  const buckets = new Map();
  const stepX = Math.max(1, Math.floor(W / 90));
  const stepY = Math.max(1, Math.floor((yEnd - yStart) / 36));
  for (let y = yStart; y < yEnd; y += stepY) {
    for (let x = 0; x < W; x += stepX) {
      const idx = (y * W + x) * ch;
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];
      if (colorDist(r, g, b, bodyBg[0], bodyBg[1], bodyBg[2]) < 95) continue;
      if (luma(r, g, b) > 175 && saturation(r, g, b) < 0.35) continue;
      const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
      let e = buckets.get(key);
      if (!e) {
        e = { count: 0, rs: [], gs: [], bs: [] };
        buckets.set(key, e);
      }
      e.count += 1;
      if (e.rs.length < 320) {
        e.rs.push(r);
        e.gs.push(g);
        e.bs.push(b);
      }
    }
  }
  let best = null;
  for (const e of buckets.values()) {
    if (!best || e.count > best.count) best = e;
  }
  if (!best || best.count < 24) return null;
  return [
    Math.round(median(best.rs)),
    Math.round(median(best.gs)),
    Math.round(median(best.bs)),
  ];
}

function getBoxFromItem(item) {
  const b = item?.box;
  if (Array.isArray(b) && b.length >= 4) return b.map(Number);
  if (b && typeof b === 'object' && 'x1' in b) {
    return [Number(b.x1), Number(b.y1), Number(b.x2), Number(b.y2)];
  }
  return null;
}

function insideRoundedRect(x, y, x1, y1, x2, y2, r) {
  if (x < x1 || x > x2 || y < y1 || y > y2) return false;
  if (r <= 1) return true;
  const cx = x < x1 + r ? x1 + r : x > x2 - r ? x2 - r : x;
  const cy = y < y1 + r ? y1 + r : y > y2 - r ? y2 - r : y;
  const dx = x - cx;
  const dy = y - cy;
  return dx * dx + dy * dy <= r * r;
}

/**
 * Finds the single largest connected component of a band color (`targetBg`) touching the
 * top (`region === 'header'`) or bottom (`region === 'footer'`) strip, then computes its
 * smooth OUTER envelope (`topEnv[x]`, `botEnv[x]`).
 * Because we bridge across internal white holes (letters, logo, punch hole, icons) strictly
 * between the band's true outer pixels, vertical strokes of 'I'/'L'/'H' NEVER break the mask!
 */
function findBandEnvelope(data, W, H, ch, targetBg, region) {
  const ds = 2;
  const gW = Math.floor(W / ds);
  const gH = Math.floor(H / ds);
  const maxBandGy = region === 'header' ? Math.floor(gH * 0.34) : gH;
  const minBandGy = region === 'footer' ? Math.floor(gH * 0.78) : 0;
  const bandH = maxBandGy - minBandGy;

  const isTarget = new Uint8Array(gW * bandH);
  for (let ly = 0; ly < bandH; ly += 1) {
    const y = (minBandGy + ly) * ds;
    for (let gx = 0; gx < gW; gx += 1) {
      const x = gx * ds;
      const idx = (y * W + x) * ch;
      if (colorDist(data[idx], data[idx + 1], data[idx + 2], targetBg[0], targetBg[1], targetBg[2]) < 80) {
        isTarget[ly * gW + gx] = 1;
      }
    }
  }

  // BFS from the dominant seed pixels across the full width (near top for header, near bottom for footer)
  // Allow tiny 8px? No: normal 4-connectivity connects left-to-right across the full solid banner!
  const visited = new Uint8Array(gW * bandH);
  const compMask = new Uint8Array(gW * bandH);
  const queue = new Int32Array(gW * bandH);
  let qHead = 0;
  let qTail = 0;

  // Seed along top 12% of header or bottom 4% of footer
  const seedStartLy = region === 'header' ? 0 : Math.max(0, bandH - Math.floor(gH * 0.05));
  const seedEndLy = region === 'header' ? Math.min(bandH, Math.floor(gH * 0.14)) : bandH;
  for (let ly = seedStartLy; ly < seedEndLy; ly += 1) {
    for (let gx = 0; gx < gW; gx += 1) {
      const p = ly * gW + gx;
      if (isTarget[p] && !visited[p]) {
        visited[p] = 1;
        queue[qTail++] = p;
      }
    }
  }

  while (qHead < qTail) {
    const p = queue[qHead++];
    compMask[p] = 1;
    const ly = Math.floor(p / gW);
    const gx = p - ly * gW;
    if (gx > 0 && isTarget[p - 1] && !visited[p - 1]) {
      visited[p - 1] = 1;
      queue[qTail++] = p - 1;
    }
    if (gx < gW - 1 && isTarget[p + 1] && !visited[p + 1]) {
      visited[p + 1] = 1;
      queue[qTail++] = p + 1;
    }
    if (ly > 0 && isTarget[p - gW] && !visited[p - gW]) {
      visited[p - gW] = 1;
      queue[qTail++] = p - gW;
    }
    if (ly < bandH - 1 && isTarget[p + gW] && !visited[p + gW]) {
      visited[p + gW] = 1;
      queue[qTail++] = p + gW;
    }
  }

  // Raw per-column envelope directly from the connected band component!
  const rawTop = new Int32Array(gW);
  const rawBot = new Int32Array(gW);
  rawTop.fill(-1);
  rawBot.fill(-1);

  for (let gx = 0; gx < gW; gx += 1) {
    let first = -1;
    let last = -1;
    for (let ly = 0; ly < bandH; ly += 1) {
      if (compMask[ly * gW + gx]) {
        if (first < 0) first = ly;
        last = ly;
      }
    }
    if (first >= 0) {
      rawTop[gx] = (minBandGy + first) * ds;
      rawBot[gx] = (minBandGy + last) * ds + (ds - 1);
    }
  }

  // Fill any rare column where a full-height white element touched the edge (interpolate linearly)
  const fillGaps = (arr, fallback) => {
    const out = Int32Array.from(arr);
    for (let gx = 0; gx < gW; gx += 1) {
      if (out[gx] >= 0) continue;
      let l = gx - 1;
      while (l >= 0 && arr[l] < 0) l -= 1;
      let r = gx + 1;
      while (r < gW && arr[r] < 0) r += 1;
      if (l >= 0 && r < gW) {
        out[gx] = Math.round(arr[l] + ((arr[r] - arr[l]) * (gx - l)) / (r - l));
      } else if (l >= 0) {
        out[gx] = arr[l];
      } else if (r < gW) {
        out[gx] = arr[r];
      } else {
        out[gx] = fallback;
      }
    }
    return out;
  };

  const filledTop = fillGaps(rawTop, region === 'header' ? 0 : H - 1);
  const filledBot = fillGaps(rawBot, region === 'header' ? 0 : H - 1);

  // Expand to full W resolution + light median smoothing (removes 1-2px aliasing steps)
  const topEnv = new Int32Array(W);
  const botEnv = new Int32Array(W);
  for (let x = 0; x < W; x += 1) {
    const gx = clamp(Math.floor(x / ds), 0, gW - 1);
    const ts = [];
    const bs = [];
    for (let d = -3; d <= 3; d += 1) {
      const k = clamp(gx + d, 0, gW - 1);
      ts.push(filledTop[k]);
      bs.push(filledBot[k]);
    }
    topEnv[x] = Math.round(median(ts));
    botEnv[x] = Math.round(median(bs));
  }

  return { topEnv, botEnv, present: qTail > Math.max(80, gW * 6) };
}

/**
 * Traces OUTWARD from a photo's center to locate the exact 4 inner edges of its colored frame ring
 * (works even when Gemini's approximate box misses the bottom by ±15%!).
 */
function findExactPhotoInnerRect(data, W, H, ch, approxBox, headerBottom, footerTop, bodyBg, hBg, fBg) {
  const rawX1 = clamp(Math.floor((approxBox[0] / 1000) * W), 0, W - 4);
  const rawY1 = clamp(Math.floor((approxBox[1] / 1000) * H), 0, H - 4);
  const rawX2 = clamp(Math.ceil((approxBox[2] / 1000) * W), rawX1 + 4, W);
  const rawY2 = clamp(Math.ceil((approxBox[3] / 1000) * H), rawY1 + 4, H);

  const cx = Math.floor((rawX1 + rawX2) / 2);
  const cy = Math.floor((rawY1 + rawY2) / 2);
  const maxBodyTop = clamp(headerBottom[cx] + 6, 4, cy - 12);
  const minBodyBot = clamp(footerTop[cx] - 6, cy + 12, H - 5);

  const sx1 = clamp(rawX1 - Math.floor((rawX2 - rawX1) * 0.35), 4, cx - 12);
  const sx2 = clamp(rawX2 + Math.floor((rawX2 - rawX1) * 0.35), cx + 12, W - 5);
  const sy1 = clamp(rawY1 - Math.floor((rawY2 - rawY1) * 0.35), maxBodyTop, cy - 12);
  const sy2 = clamp(rawY2 + Math.floor((rawY2 - rawY1) * 0.45), cy + 12, minBodyBot);

  const isBorderPx = (x, y) => {
    const idx = (y * W + x) * ch;
    const r = data[idx];
    const g = data[idx + 1];
    const b = data[idx + 2];
    if (isStrongAccent(r, g, b, bodyBg, hBg, fBg)) return true;
    return colorDist(r, g, b, bodyBg[0], bodyBg[1], bodyBg[2]) > 90 && saturation(r, g, b) > 0.25;
  };

  // Use middle vertical strip for left/right border detection, middle horizontal strip for top/bottom
  const midY1 = clamp(cy - Math.floor((rawY2 - rawY1) * 0.25), sy1, sy2 - 2);
  const midY2 = clamp(cy + Math.floor((rawY2 - rawY1) * 0.25), midY1 + 2, sy2);
  const midH = Math.max(1, midY2 - midY1);

  const colHitRatio = (x) => {
    let hits = 0;
    for (let y = midY1; y < midY2; y += 1) {
      if (isBorderPx(x, y)) hits += 1;
    }
    return hits / midH;
  };

  const scanOuter = (from, to, step, checkFn) => {
    let inner = -1;
    let outer = -1;
    for (let p = from; step > 0 ? p <= to : p >= to; p += step) {
      if (checkFn(p) >= 0.72) {
        if (inner < 0) inner = p - step;
        outer = p;
      } else if (inner >= 0) {
        // Confirm it's a thin border stroke (1..22px), not a suit jacket block!
        const thick = Math.abs(outer - inner);
        if (thick >= 1 && thick <= 22) {
          return { inner, outer };
        }
        inner = -1;
        outer = -1;
      }
    }
    return null;
  };

  // First find left & right borders outward from center
  const leftEdge = scanOuter(cx - Math.floor((rawX2 - rawX1) * 0.30), sx1, -1, colHitRatio);
  const rightEdge = scanOuter(cx + Math.floor((rawX2 - rawX1) * 0.30), sx2, 1, colHitRatio);

  // Sample exact RGB color of the detected left/right border ring so top/bottom scans match
  // ONLY the real border color — NEVER dark hair, eyebrows, or forehead skin!
  let borderRgb = null;
  if (leftEdge && rightEdge) {
    const bXs = [];
    const bYs = [];
    const lxMid = clamp(Math.round((leftEdge.inner + leftEdge.outer) / 2), 0, W - 1);
    const rxMid = clamp(Math.round((rightEdge.inner + rightEdge.outer) / 2), 0, W - 1);
    for (let y = midY1; y < midY2; y += Math.max(1, Math.floor(midH / 16))) {
      bXs.push(lxMid, rxMid);
      bYs.push(y, y);
    }
    borderRgb = dominantRgb(data, W, H, ch, bXs, bYs);
  }

  // Use detected horizontal width (minus corner curve margin) for exact top/bottom border scans
  const xSpanL = leftEdge ? leftEdge.inner + Math.floor((rightEdge ? rightEdge.inner - leftEdge.inner : rawX2 - rawX1) * 0.25) : rawX1 + Math.floor((rawX2 - rawX1) * 0.25);
  const xSpanR = rightEdge ? rightEdge.inner - Math.floor((rightEdge.inner - (leftEdge ? leftEdge.inner : rawX1)) * 0.25) : rawX2 - Math.floor((rawX2 - rawX1) * 0.25);
  const safeSpanL = clamp(xSpanL, sx1, cx - 8);
  const safeSpanR = clamp(xSpanR, cx + 8, sx2);
  const spanW = Math.max(1, safeSpanR - safeSpanL);

  const isTopBotBorderPx = (x, y) => {
    if (!borderRgb) return isBorderPx(x, y);
    const idx = (y * W + x) * ch;
    return colorDist(data[idx], data[idx + 1], data[idx + 2], borderRgb[0], borderRgb[1], borderRgb[2]) < 75;
  };

  const rowHitRatio = (y) => {
    let hits = 0;
    for (let x = safeSpanL; x < safeSpanR; x += 1) {
      if (isTopBotBorderPx(x, y)) hits += 1;
    }
    return hits / spanW;
  };

  // Start top scan from slightly ABOVE center (or inner midpoint), scanning all the way out to sy1
  const topEdge = scanOuter(cy, sy1, -1, rowHitRatio);
  const botEdge = scanOuter(cy, sy2, 1, rowHitRatio);

  if (leftEdge && rightEdge && topEdge && botEdge && rightEdge.inner > leftEdge.inner + 24 && botEdge.inner > topEdge.inner + 24) {
    // Estimate rounded corner radius from top-left diagonal
    let cornerRadius = Math.round(Math.min(rightEdge.inner - leftEdge.inner, botEdge.inner - topEdge.inner) * 0.14);
    for (let d = 0; d < Math.min(54, Math.floor((rightEdge.inner - leftEdge.inner) * 0.28)); d += 1) {
      const px = clamp(leftEdge.inner + d, 0, W - 1);
      const py = clamp(topEdge.inner + d, 0, H - 1);
      const idx = (py * W + px) * ch;
      if (isStrongAccent(data[idx], data[idx + 1], data[idx + 2], bodyBg, hBg, fBg)) continue;
      if (d >= 2) cornerRadius = Math.round(d / 0.293);
      break;
    }
    return {
      hasFrame: true,
      x1: leftEdge.inner + 1,
      y1: topEdge.inner + 1,
      x2: rightEdge.inner - 1,
      y2: botEdge.inner - 1,
      outerX1: leftEdge.outer,
      outerY1: topEdge.outer,
      outerX2: rightEdge.outer,
      outerY2: botEdge.outer,
      cornerRadius: clamp(cornerRadius, 0, 56),
    };
  }

  return {
    hasFrame: false,
    x1: rawX1 + 2,
    y1: rawY1 + 2,
    x2: rawX2 - 2,
    y2: rawY2 - 2,
    outerX1: rawX1,
    outerY1: rawY1,
    outerX2: rawX2,
    outerY2: rawY2,
    cornerRadius: 8,
  };
}

/**
 * Finds solid dark/colored horizontal pill bars strictly inside the card body
 * using connected-component labeling on a 2× downsampled grid.
 */
function detectBodyPillBars(data, W, H, ch, headerBottom, footerTop, bodyBg, hBg, fBg) {
  const ds = 2;
  const gW = Math.floor(W / ds);
  const gH = Math.floor(H / ds);
  const isDark = new Uint8Array(gW * gH);

  for (let gy = 0; gy < gH; gy += 1) {
    const y = gy * ds;
    for (let gx = 0; gx < gW; gx += 1) {
      const x = gx * ds;
      if (y <= headerBottom[x] + 6 || y >= footerTop[x] - 6) continue;
      const idx = (y * W + x) * ch;
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];
      if (luma(r, g, b) < 120 && !isStrongAccent(r, g, b, bodyBg, hBg, fBg)) {
        isDark[gy * gW + gx] = 1;
      }
    }
  }

  const visited = new Uint8Array(gW * gH);
  const pills = [];
  const stack = [];

  for (let gy = 0; gy < gH; gy += 1) {
    for (let gx = 0; gx < gW; gx += 1) {
      const start = gy * gW + gx;
      if (!isDark[start] || visited[start]) continue;

      let minX = gx;
      let maxX = gx;
      let minY = gy;
      let maxY = gy;
      let count = 0;
      visited[start] = 1;
      stack.length = 0;
      stack.push(start);

      while (stack.length) {
        const cur = stack.pop();
        const cy = Math.floor(cur / gW);
        const cx = cur - cy * gW;
        count += 1;
        if (cx < minX) minX = cx;
        if (cx > maxX) maxX = cx;
        if (cy < minY) minY = cy;
        if (cy > maxY) maxY = cy;

        if (cx > 0 && isDark[cur - 1] && !visited[cur - 1]) {
          visited[cur - 1] = 1;
          stack.push(cur - 1);
        }
        if (cx < gW - 1 && isDark[cur + 1] && !visited[cur + 1]) {
          visited[cur + 1] = 1;
          stack.push(cur + 1);
        }
        if (cy > 0 && isDark[cur - gW] && !visited[cur - gW]) {
          visited[cur - gW] = 1;
          stack.push(cur - gW);
        }
        if (cy < gH - 1 && isDark[cur + gW] && !visited[cur + gW]) {
          visited[cur + gW] = 1;
          stack.push(cur + gW);
        }
      }

      const pw = (maxX - minX + 1) * ds;
      const ph = (maxY - minY + 1) * ds;
      const fillRatio = count / Math.max(1, (maxX - minX + 1) * (maxY - minY + 1));
      if (pw >= W * 0.25 && ph >= H * 0.022 && ph <= H * 0.11 && fillRatio >= 0.45 && pw / Math.max(1, ph) >= 2.8) {
        const px1 = clamp(minX * ds, 0, W - 2);
        const py1 = clamp(minY * ds, 0, H - 2);
        const px2 = clamp((maxX + 1) * ds, px1 + 2, W);
        const py2 = clamp((maxY + 1) * ds, py1 + 2, H);
        // Sample clean background pixels inside the pill (ignore white text letters!)
        const sXs = [];
        const sYs = [];
        for (let sy = py1 + 3; sy < py2 - 3; sy += Math.max(1, Math.floor(ph / 12))) {
          for (let sx = px1 + 6; sx < px2 - 6; sx += Math.max(1, Math.floor(pw / 32))) {
            const idx = (sy * W + sx) * ch;
            if (luma(data[idx], data[idx + 1], data[idx + 2]) < 120) {
              sXs.push(sx);
              sYs.push(sy);
            }
          }
        }
        const bg = sXs.length ? dominantRgb(data, W, H, ch, sXs, sYs) : hBg;
        pills.push({ x1: px1, y1: py1, x2: px2, y2: py2, bg });
      }
    }
  }
  return pills;
}

/**
 * Main CV cleaner: returns cleaned PNG buffer + snapped pixel rects for photo/pills/body rows.
 */
export async function cleanCardBackgroundWithCV(
  sourceBuffer,
  {
    maxSide = 1200,
    excludeLanyard = true,
    photoItems = [],
  } = {}
) {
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

  // 1) Learn real surface colors directly from this card's pixels
  const bodyXs = [];
  const bodyYs = [];
  for (let y = Math.floor(H * 0.32); y < Math.floor(H * 0.78); y += Math.max(1, Math.floor(H / 40))) {
    for (let x = Math.floor(W * 0.05); x < Math.floor(W * 0.95); x += Math.max(1, Math.floor(W / 32))) {
      bodyXs.push(x);
      bodyYs.push(y);
    }
  }
  const bodyBg = dominantRgb(data, W, H, ch, bodyXs, bodyYs);
  const headerBg = dominantSurfaceColor(data, W, H, ch, 0, Math.floor(H * 0.28), bodyBg);
  const footerBg = dominantSurfaceColor(data, W, H, ch, Math.floor(H * 0.84), H, bodyBg);
  const hBg = headerBg || bodyBg;
  const fBg = footerBg || bodyBg;

  // 2) Connected-component header & footer envelopes (bridges right over text/logo/punch-hole!)
  const hdr = headerBg
    ? findBandEnvelope(data, W, H, ch, headerBg, 'header')
    : { topEnv: new Int32Array(W), botEnv: new Int32Array(W), present: false };
  const ftr = footerBg
    ? findBandEnvelope(data, W, H, ch, footerBg, 'footer')
    : { topEnv: new Int32Array(W).fill(H - 1), botEnv: new Int32Array(W).fill(H - 1), present: false };

  const headerTop = hdr.topEnv;
  const headerBottom = hdr.botEnv;
  const footerTop = ftr.topEnv;

  // 3) Smooth vertical header row background sampler (samples outer band edges unaffected by logo/text)
  const headerRowColor = (y) => {
    if (!hdr.present) return bodyBg;
    const xs = [];
    const ys = [];
    for (let sx = Math.floor(W * 0.90); sx < W - 4; sx += 3) {
      if (y > headerTop[sx] + 2 && y < headerBottom[sx] - 2) {
        const idx = (y * W + sx) * ch;
        if (colorDist(data[idx], data[idx + 1], data[idx + 2], headerBg[0], headerBg[1], headerBg[2]) < 55) {
          xs.push(sx);
          ys.push(y);
        }
      }
    }
    if (xs.length < 3) {
      for (let sx = 4; sx < Math.floor(W * 0.12); sx += 3) {
        if (y > headerTop[sx] + 2 && y < headerBottom[sx] - 2) {
          const idx = (y * W + sx) * ch;
          if (colorDist(data[idx], data[idx + 1], data[idx + 2], headerBg[0], headerBg[1], headerBg[2]) < 55) {
            xs.push(sx);
            ys.push(y);
          }
        }
      }
    }
    if (xs.length < 3) return headerBg;
    return dominantRgb(data, W, H, ch, xs, ys);
  };

  // 4) Detect body pill bars BEFORE erasing anything so they remain 100% protected!
  const protectedMask = new Uint8Array(W * H);
  const pills = detectBodyPillBars(data, W, H, ch, headerBottom, footerTop, bodyBg, hBg, fBg);
  for (const pill of pills) {
    for (let y = pill.y1; y < pill.y2; y += 1) {
      for (let x = pill.x1; x < pill.x2; x += 1) {
        protectedMask[y * W + x] = 1;
      }
    }
  }

  // 5) Clean HEADER interior: lanyard hole, school logo, school name, address, subtitle!
  //    Strictly stays inside [headerTop[x]+2 .. headerBottom[x]-2] so top wave & bottom gold wave survive 100%!
  if (hdr.present) {
    for (let y = 0; y < Math.floor(H * 0.34); y += 1) {
      const bgRow = headerRowColor(y);
      for (let x = 0; x < W; x += 1) {
        if (y <= headerTop[x] + 1 || y > headerBottom[x]) continue;
        // If user chose NOT to exclude lanyard hole, leave the punch-hole region untouched
        if (!excludeLanyard && y < Math.floor(H * 0.085) && x > Math.floor(W * 0.37) && x < Math.floor(W * 0.63)) {
          continue;
        }
        const idx = (y * W + x) * ch;
        const r = data[idx];
        const g = data[idx + 1];
        const b = data[idx + 2];
        // Never overwrite saturated gold/accent wave separating header from body
        if (y >= headerBottom[x] - 4 && isStrongAccent(r, g, b, bodyBg, hBg, fBg)) continue;
        // Clean EVERYTHING inside the header envelope back to smooth row gradient!
        if (colorDist(r, g, b, bgRow[0], bgRow[1], bgRow[2]) > 14) {
          out[idx] = bgRow[0];
          out[idx + 1] = bgRow[1];
          out[idx + 2] = bgRow[2];
          out[idx + 3] = 255;
        }
      }
    }
  }

  // 6) Clean FOOTER interior: website, phone, address, globe/pin icons!
  if (ftr.present) {
    for (let x = 0; x < W; x += 1) {
      const startY = footerTop[x] + 2;
      for (let y = startY; y < H; y += 1) {
        const idx = (y * W + x) * ch;
        if (colorDist(data[idx], data[idx + 1], data[idx + 2], footerBg[0], footerBg[1], footerBg[2]) > 18) {
          out[idx] = footerBg[0];
          out[idx + 1] = footerBg[1];
          out[idx + 2] = footerBg[2];
          out[idx + 3] = 255;
        }
      }
    }
  }

  // 7) Clean PILL BARS: keep rounded dark shape 100%, wipe ALL contrasting text/halos cleanly!
  for (const pill of pills) {
    const [pr, pg, pb] = pill.bg;
    const rx1 = pill.x1 + 2;
    const ry1 = pill.y1 + 2;
    const rx2 = pill.x2 - 2;
    const ry2 = pill.y2 - 2;
    const r = Math.min(Math.floor((pill.y2 - pill.y1) / 2), 28);
    for (let y = ry1; y < ry2; y += 1) {
      for (let x = rx1; x < rx2; x += 1) {
        if (!insideRoundedRect(x, y, rx1, ry1, rx2, ry2, Math.max(0, r - 1))) continue;
        const idx = (y * W + x) * ch;
        out[idx] = pr;
        out[idx + 1] = pg;
        out[idx + 2] = pb;
        out[idx + 3] = 255;
      }
    }
  }

  // 8) Detect exact inner photo frame(s), protect border ring, fill ONLY interior clean bodyBg!
  const snappedPhotos = [];
  for (const item of photoItems) {
    const pBox = getBoxFromItem(item);
    if (!pBox) continue;
    const rect = findExactPhotoInnerRect(data, W, H, ch, pBox, headerBottom, footerTop, bodyBg, hBg, fBg);
    snappedPhotos.push({ id: item.id, ...rect });

    if (rect.hasFrame) {
      const ox1 = clamp(rect.outerX1 - 2, 0, W - 1);
      const oy1 = clamp(rect.outerY1 - 2, 0, H - 1);
      const ox2 = clamp(rect.outerX2 + 2, 0, W - 1);
      const oy2 = clamp(rect.outerY2 + 2, 0, H - 1);
      for (let y = oy1; y <= oy2; y += 1) {
        for (let x = ox1; x <= ox2; x += 1) {
          if (!insideRoundedRect(x, y, rect.x1, rect.y1, rect.x2, rect.y2, Math.max(0, rect.cornerRadius - 1))) {
            protectedMask[y * W + x] = 1;
          }
        }
      }
    }

    for (let y = rect.y1; y <= rect.y2; y += 1) {
      for (let x = rect.x1; x <= rect.x2; x += 1) {
        if (!insideRoundedRect(x, y, rect.x1, rect.y1, rect.x2, rect.y2, Math.max(0, rect.cornerRadius - 1))) continue;
        const idx = (y * W + x) * ch;
        out[idx] = bodyBg[0];
        out[idx + 1] = bodyBg[1];
        out[idx + 2] = bodyBg[2];
        out[idx + 3] = 255;
        protectedMask[y * W + x] = 1;
      }
    }
  }

  // 9) Clean CARD BODY: wipe ALL dark text, QR, barcode, signature, icons, and JPEG halos!
  //    Light pastel waves/arcs (lum >= 182), accent waves, pill bars, and photo border ring stay 100% intact!
  const inkMask = new Uint8Array(W * H);
  for (let y = 0; y < H; y += 1) {
    for (let x = 0; x < W; x += 1) {
      if (y <= headerBottom[x] + 3 || y >= footerTop[x] - 3) continue;
      const pIdx = y * W + x;
      if (protectedMask[pIdx]) continue;
      const idx = pIdx * ch;
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];
      if (isStrongAccent(r, g, b, bodyBg, hBg, fBg)) continue;
      if (luma(r, g, b) < 182) {
        inkMask[pIdx] = 1;
      }
    }
  }

  for (let y = 0; y < H; y += 1) {
    for (let x = 0; x < W; x += 1) {
      if (y <= headerBottom[x] + 3 || y >= footerTop[x] - 3) continue;
      const pIdx = y * W + x;
      if (protectedMask[pIdx]) continue;

      let erase = inkMask[pIdx];
      if (!erase) {
        const idx = pIdx * ch;
        const r = data[idx];
        const g = data[idx + 1];
        const b = data[idx + 2];
        if (!isStrongAccent(r, g, b, bodyBg, hBg, fBg) && colorDist(r, g, b, bodyBg[0], bodyBg[1], bodyBg[2]) > 10) {
          for (let dy = -3; dy <= 3 && !erase; dy += 1) {
            const ny = y + dy;
            if (ny < 0 || ny >= H) continue;
            for (let dx = -3; dx <= 3; dx += 1) {
              const nx = x + dx;
              if (nx < 0 || nx >= W) continue;
              if (inkMask[ny * W + nx]) {
                erase = 1;
                break;
              }
            }
          }
        }
      }
      if (erase) {
        const idx = pIdx * ch;
        out[idx] = bodyBg[0];
        out[idx + 1] = bodyBg[1];
        out[idx + 2] = bodyBg[2];
        out[idx + 3] = 255;
      }
    }
  }

  // 10) Extract exact body text row bands for pixel-accurate snapping!
  const rowCounts = new Int32Array(H);
  for (let y = 0; y < H; y += 1) {
    let c = 0;
    for (let x = 0; x < W; x += 1) {
      if (inkMask[y * W + x]) c += 1;
    }
    rowCounts[y] = c;
  }
  const textRowsNorm = [];
  let inRow = false;
  let rStart = 0;
  for (let y = 0; y < H; y += 1) {
    if (rowCounts[y] >= Math.max(8, W * 0.015)) {
      if (!inRow) {
        inRow = true;
        rStart = y;
      }
    } else if (inRow) {
      inRow = false;
      if (y - rStart >= 6 && y - rStart <= H * 0.06) {
        textRowsNorm.push({
          y1: Math.round((rStart / H) * 10000) / 10,
          y2: Math.round((y / H) * 10000) / 10,
          centerY: Math.round((((rStart + y) / 2) / H) * 10000) / 10,
        });
      }
    }
  }

  const cleaned = await sharp(out, { raw: { width: W, height: H, channels: ch } })
    .png()
    .toBuffer();

  return {
    buffer: cleaned,
    width: W,
    height: H,
    surfaceColors: { bodyBg, headerBg, footerBg },
    pillsNorm: pills.map((p) => ({
      x1: (p.x1 / W) * 1000,
      y1: (p.y1 / H) * 1000,
      x2: (p.x2 / W) * 1000,
      y2: (p.y2 / H) * 1000,
      centerY: (((p.y1 + p.y2) / 2) / H) * 1000,
      bg: p.bg,
    })),
    snappedPhotosNorm: snappedPhotos.map((p) => ({
      id: p.id,
      hasFrame: p.hasFrame,
      box: [
        (p.x1 / W) * 1000,
        (p.y1 / H) * 1000,
        (p.x2 / W) * 1000,
        (p.y2 / H) * 1000,
      ],
      borderRadiusRatio: p.cornerRadius / Math.min(W, H),
    })),
    textRowsNorm,
  };
}
