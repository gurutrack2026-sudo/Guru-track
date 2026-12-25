import { useId, useRef, useState } from 'react';
import { resolveApiAssetUrl } from '../lib/api';
import {
  buildCardScene,
  createBrowserTextMeasurer,
  resolvePreviewFontCss,
} from '../lib/layoutEngine';
import { PT_TO_MM } from '../../../shared/cardScene.mjs';

export function detectTemplateWarnings(template, side, student, school) {
  const warnings = [];
  const w = template?.cardSize?.widthMm || 85.6;
  const h = template?.cardSize?.heightMm || 54.0;
  const safe = template?.cardSize?.safeMarginMm ?? 3.0;
  const elements = (side === 'front' ? template?.frontElements : template?.backElements) || [];

  for (const el of elements) {
    if (el.visible === false || el.printable === false) continue;
    if (el.isGuide) {
      warnings.push({
        elementId: el.id,
        label: el.label || el.name || 'Reference Guide',
        reason: 'Non-printing guide layer visible — hide or remove before publishing',
      });
      continue;
    }

    const isFullBleed =
      ['HEADER_TEXT', 'FOOTER_TEXT', 'HEADER', 'FOOTER', 'BADGE', 'IMAGE', 'SVG_PATH', 'CURVE', 'BACKGROUND', 'GRADIENT'].includes(
        el.type
      ) &&
      (el.xMm <= 0.5 || el.widthMm >= w * 0.6);

    if (!isFullBleed && !['SCHOOL_STAMP', 'STAMP'].includes(el.type)) {
      if (
        el.xMm < safe - 0.1 ||
        el.yMm < safe - 0.1 ||
        el.xMm + el.widthMm > w - safe + 0.1 ||
        el.yMm + el.heightMm > h - safe + 0.1
      ) {
        warnings.push({
          elementId: el.id,
          label: el.label || el.name || el.fieldKey || el.type,
          reason: `Crosses ${safe} mm safe margin`,
        });
      }
    }
  }

  const scene = buildCardScene({
    template,
    side,
    student,
    school,
    assets: {},
    measureWidthPt: createBrowserTextMeasurer(template?.theme?.fontFamily || 'Helvetica', 'normal'),
    interactivePreview: false,
    includeGuides: false,
  });

  for (const err of scene.overflowErrors) {
    warnings.push({
      elementId: err.elementId,
      label: err.label,
      reason: err.reason,
    });
  }

  for (const col of scene.collisions) {
    warnings.push({
      elementId: col.aId,
      label: `${col.aLabel} / ${col.bLabel}`,
      reason: `Elements overlap (${col.overlapAreaMm2} mm²)`,
    });
  }

  return warnings;
}

function roundedRectPathD(x, y, w, h, r) {
  const cr = Math.max(0, Math.min(r, w / 2, h / 2));
  if (cr <= 0.001) {
    return `M${x},${y} h${w} v${h} h${-w} Z`;
  }
  return [
    `M${x + cr},${y}`,
    `h${w - cr * 2}`,
    `a${cr},${cr} 0 0 1 ${cr},${cr}`,
    `v${h - cr * 2}`,
    `a${cr},${cr} 0 0 1 ${-cr},${cr}`,
    `h${-(w - cr * 2)}`,
    `a${cr},${cr} 0 0 1 ${-cr},${-cr}`,
    `v${-(h - cr * 2)}`,
    `a${cr},${cr} 0 0 1 ${cr},${-cr}`,
    'Z',
  ].join(' ');
}

function rotationTransform(node) {
  if (!node.rotation || Math.abs(node.rotation) < 0.01) return undefined;
  const cx = node.xMm + node.widthMm / 2;
  const cy = node.yMm + node.heightMm / 2;
  return `rotate(${node.rotation} ${cx} ${cy})`;
}

export function CardPreviewCanvas({
  template,
  side = 'front',
  student,
  school,
  pxPerMm = 4.2,
  interactive = false,
  isPreview = false,
  showSafeMargins = false,
  showReferenceOverlay = false,
  selectedElementId = null,
  onSelectElement,
  onChangeElement,
  onCommitChange,
}) {
  const containerRef = useRef(null);
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const [dragState, setDragState] = useState(null);
  const [snapGuides, setSnapGuides] = useState({ v: null, h: null });

  if (!template) return null;

  const widthMm = template.cardSize?.widthMm || 85.6;
  const heightMm = template.cardSize?.heightMm || 54.0;
  const safeMarginMm = template.cardSize?.safeMarginMm ?? 3.0;
  const widthPx = widthMm * pxPerMm;
  const heightPx = heightMm * pxPerMm;

  const bgUrl =
    side === 'front'
      ? resolveApiAssetUrl(template.frontBackgroundUrl)
      : resolveApiAssetUrl(template.backBackgroundUrl);
  const refGuideUrl =
    side === 'front'
      ? resolveApiAssetUrl(template.referenceGuideUrls?.front)
      : resolveApiAssetUrl(template.referenceGuideUrls?.back);

  const logoUrl = resolveApiAssetUrl(school?.logoUrl);
  const signatureUrl = resolveApiAssetUrl(school?.signatureUrl);
  const stampUrl = resolveApiAssetUrl(school?.stampUrl);
  const studentPhotoUrl = resolveApiAssetUrl(
    student?.processedPhotoUrl || student?.originalPhotoUrl
  );

  const includeGuides = interactive && !isPreview;
  const scene = buildCardScene({
    template,
    side,
    student,
    school,
    assets: {
      logo: logoUrl,
      signature: signatureUrl,
      stamp: stampUrl,
      photo: studentPhotoUrl,
      frontBg: side === 'front' ? bgUrl : null,
      backBg: side === 'back' ? bgUrl : null,
      resolveUrl: resolveApiAssetUrl,
    },
    measureWidthPt: createBrowserTextMeasurer(template.theme?.fontFamily || 'Helvetica', 'normal'),
    interactivePreview: includeGuides,
    includeGuides,
  });

  const interactiveElements = interactive
    ? [...((side === 'front' ? template.frontElements : template.backElements) || [])]
        .filter((el) => el && el.visible !== false && (!isPreview || !el.isGuide) && el.type !== 'GROUP')
        .sort((a, b) => (a.zIndex || 1) - (b.zIndex || 1))
    : [];

  const selectedEl = interactive
    ? interactiveElements.find((el) => el.id === selectedElementId) || null
    : null;

  const collisionIds = interactive
    ? new Set(scene.collisions.flatMap((c) => [c.aId, c.bId]))
    : new Set();

  const startDrag = (e, el, mode, extra = {}) => {
    if (!interactive) return;
    e.stopPropagation();
    onSelectElement?.(el.id);
    if (el.locked) return;
    setDragState({
      id: el.id,
      mode,
      startX: e.clientX,
      startY: e.clientY,
      origXMm: el.xMm,
      origYMm: el.yMm,
      origWMm: el.widthMm,
      origHMm: el.heightMm,
      origPts: el.controlPoints ? el.controlPoints.map((p) => ({ ...p })) : null,
      ...extra,
    });
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };

  const onDragMove = (e) => {
    if (!dragState || !interactive) return;
    const dxMm = (e.clientX - dragState.startX) / pxPerMm;
    const dyMm = (e.clientY - dragState.startY) / pxPerMm;
    const round1 = (v) => Math.round(v * 10) / 10;

    if (dragState.mode === 'control_point' && dragState.origPts) {
      const idx = dragState.cpIndex;
      const nextPts = dragState.origPts.map((p, i) =>
        i === idx
          ? {
              xMm: round1(Math.max(-10, Math.min(dragState.origWMm + 10, p.xMm + dxMm))),
              yMm: round1(Math.max(-10, Math.min(dragState.origHMm + 10, p.yMm + dyMm))),
            }
          : p
      );
      onChangeElement?.(dragState.id, { controlPoints: nextPts, pathData: '' });
      return;
    }

    if (dragState.mode === 'move') {
      let nextX = Math.max(0, Math.min(widthMm - dragState.origWMm, dragState.origXMm + dxMm));
      let nextY = Math.max(0, Math.min(heightMm - dragState.origHMm, dragState.origYMm + dyMm));

      const threshold = 0.8;
      let vGuide = null;
      let hGuide = null;
      const centerX = widthMm / 2;
      const centerY = heightMm / 2;

      if (Math.abs(nextX + dragState.origWMm / 2 - centerX) < threshold) {
        nextX = centerX - dragState.origWMm / 2;
        vGuide = centerX;
      } else if (Math.abs(nextX - safeMarginMm) < threshold) {
        nextX = safeMarginMm;
        vGuide = safeMarginMm;
      } else if (Math.abs(nextX + dragState.origWMm - (widthMm - safeMarginMm)) < threshold) {
        nextX = widthMm - safeMarginMm - dragState.origWMm;
        vGuide = widthMm - safeMarginMm;
      }

      if (Math.abs(nextY + dragState.origHMm / 2 - centerY) < threshold) {
        nextY = centerY - dragState.origHMm / 2;
        hGuide = centerY;
      } else if (Math.abs(nextY - safeMarginMm) < threshold) {
        nextY = safeMarginMm;
        hGuide = safeMarginMm;
      } else if (Math.abs(nextY + dragState.origHMm - (heightMm - safeMarginMm)) < threshold) {
        nextY = heightMm - safeMarginMm - dragState.origHMm;
        hGuide = heightMm - safeMarginMm;
      }

      setSnapGuides({ v: vGuide, h: hGuide });
      onChangeElement?.(dragState.id, { xMm: round1(nextX), yMm: round1(nextY) });
    } else if (dragState.mode === 'resize') {
      setSnapGuides({ v: null, h: null });
      onChangeElement?.(dragState.id, {
        widthMm: round1(Math.max(2, Math.min(widthMm - dragState.origXMm, dragState.origWMm + dxMm))),
        heightMm: round1(Math.max(0.3, Math.min(heightMm - dragState.origYMm, dragState.origHMm + dyMm))),
      });
    }
  };

  const endDrag = () => {
    if (dragState) {
      setDragState(null);
      setSnapGuides({ v: null, h: null });
      onCommitChange?.();
    }
  };

  const cardClipId = `gt-card-clip-${uid}-${side}`;
  const clipDefs = [];
  const svgNodes = [];
  let clipIdx = 0;

  for (const node of scene.nodes) {
    const opacity = node.opacity < 0.999 ? node.opacity : undefined;
    const rot = rotationTransform(node);

    if (node.kind === 'svg_path') {
      const vb = node.viewBox || { x: 0, y: 0, w: node.widthMm || 1, h: node.heightMm || 1 };
      const sx = node.widthMm / Math.max(0.001, vb.w);
      const sy = node.heightMm / Math.max(0.001, vb.h);
      const tx = node.xMm - vb.x * sx;
      const ty = node.yMm - vb.y * sy;
      const scaledStroke =
        node.strokeWidthMm > 0
          ? node.strokeWidthMm / Math.max(0.01, (sx + sy) / 2)
          : undefined;
      svgNodes.push(
        <g key={node.id} transform={rot}>
          <g transform={`translate(${tx} ${ty}) scale(${sx} ${sy})`} opacity={opacity}>
            <path
              d={node.pathData}
              fill={node.fill || 'none'}
              stroke={node.strokeColor && node.strokeWidthMm > 0 ? node.strokeColor : undefined}
              strokeWidth={scaledStroke}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </g>
        </g>
      );
      continue;
    }

    if (node.kind === 'icon') {
      const def = node.iconDef;
      const sx = node.widthMm / def.viewBox;
      const sy = node.heightMm / def.viewBox;
      svgNodes.push(
        <g key={node.id} transform={rot}>
          <g transform={`translate(${node.xMm} ${node.yMm}) scale(${sx} ${sy})`} opacity={opacity}>
            {def.paths.map((d, idx) =>
              def.mode === 'fill' ? (
                <path key={idx} d={d} fill={node.color} />
              ) : (
                <path
                  key={idx}
                  d={d}
                  fill="none"
                  stroke={node.color}
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              )
            )}
          </g>
        </g>
      );
      continue;
    }

    if (node.kind === 'gradient') {
      const gradId = `gt-grad-${uid}-${side}-${clipIdx++}`;
      const rad = (node.gradient.angle * Math.PI) / 180;
      clipDefs.push(
        <linearGradient
          key={gradId}
          id={gradId}
          x1={`${(50 - Math.sin(rad) * 50).toFixed(1)}%`}
          y1={`${(50 - Math.cos(rad) * 50).toFixed(1)}%`}
          x2={`${(50 + Math.sin(rad) * 50).toFixed(1)}%`}
          y2={`${(50 + Math.cos(rad) * 50).toFixed(1)}%`}
        >
          <stop offset="0%" stopColor={node.gradient.from} />
          <stop offset="100%" stopColor={node.gradient.to} />
        </linearGradient>
      );
      svgNodes.push(
        <rect
          key={node.id}
          x={node.xMm}
          y={node.yMm}
          width={node.widthMm}
          height={node.heightMm}
          rx={node.borderRadiusMm || 0}
          ry={node.borderRadiusMm || 0}
          fill={`url(#${gradId})`}
          opacity={opacity}
          transform={rot}
        />
      );
      continue;
    }

    if (node.kind === 'qr_code') {
      const m = node.matrix;
      const dim = m.length;
      const pad = Math.min(node.widthMm, node.heightMm) * 0.04;
      const cell = (Math.min(node.widthMm, node.heightMm) - pad * 2) / dim;
      const ox = node.xMm + (node.widthMm - cell * dim) / 2;
      const oy = node.yMm + (node.heightMm - cell * dim) / 2;
      const rects = [];
      for (let r = 0; r < dim; r += 1) {
        for (let c = 0; c < dim; c += 1) {
          if (m[r][c]) {
            rects.push(
              <rect
                key={`${r}-${c}`}
                x={ox + c * cell}
                y={oy + r * cell}
                width={cell + 0.02}
                height={cell + 0.02}
                fill={node.color}
              />
            );
          }
        }
      }
      svgNodes.push(
        <g key={node.id} opacity={opacity} transform={rot}>
          <rect
            x={node.xMm}
            y={node.yMm}
            width={node.widthMm}
            height={node.heightMm}
            fill={node.backgroundColor}
          />
          {rects}
        </g>
      );
      continue;
    }

    if (node.kind === 'barcode') {
      const enc = node.encoded;
      const labelH = node.showText ? Math.min(2.6, node.heightMm * 0.28) : 0;
      const barH = Math.max(2, node.heightMm - labelH - 0.5);
      const quietX = node.widthMm * 0.04;
      const modW = Math.max(0.1, node.widthMm - quietX * 2) / Math.max(1, enc.totalModules);
      svgNodes.push(
        <g key={node.id} opacity={opacity} transform={rot}>
          <rect
            x={node.xMm}
            y={node.yMm}
            width={node.widthMm}
            height={node.heightMm}
            fill={node.backgroundColor}
          />
          {enc.bars.map(([start, bw], idx) => (
            <rect
              key={idx}
              x={node.xMm + quietX + start * modW}
              y={node.yMm + 0.2}
              width={bw * modW + 0.01}
              height={barH}
              fill={node.color}
            />
          ))}
          {node.showText && (
            <text
              x={node.xMm + node.widthMm / 2}
              y={node.yMm + node.heightMm - 0.35}
              textAnchor="middle"
              fontFamily="Arial, sans-serif"
              fontWeight="700"
              fontSize={Math.max(1.4, labelH * 0.72)}
              fill={node.color}
            >
              {enc.text}
            </text>
          )}
        </g>
      );
      continue;
    }

    if (node.kind === 'shape') {
      if (node.shape === 'circle') {
        const cx = node.xMm + node.widthMm / 2;
        const cy = node.yMm + node.heightMm / 2;
        const sw = node.strokeWidthMm || 0;
        svgNodes.push(
          <ellipse
            key={node.id}
            cx={cx}
            cy={cy}
            rx={Math.max(0.05, (node.widthMm - sw) / 2)}
            ry={Math.max(0.05, (node.heightMm - sw) / 2)}
            fill={node.fill || 'none'}
            stroke={node.strokeColor && sw > 0 ? node.strokeColor : undefined}
            strokeWidth={node.strokeColor && sw > 0 ? sw : undefined}
            opacity={opacity}
            transform={rot}
          />
        );
      } else if (node.shape === 'polygon' && node.points) {
        const sw = node.strokeWidthMm || 0;
        svgNodes.push(
          <polygon
            key={node.id}
            points={node.points}
            fill={node.fill || 'none'}
            stroke={node.strokeColor && sw > 0 ? node.strokeColor : undefined}
            strokeWidth={node.strokeColor && sw > 0 ? sw : undefined}
            opacity={opacity}
            transform={rot}
          />
        );
      } else if (node.shape === 'line') {
        const sw = Math.max(0.15, node.strokeWidthMm || 0.26);
        if (node.widthMm >= node.heightMm) {
          const ly = node.yMm + node.heightMm / 2;
          svgNodes.push(
            <line
              key={node.id}
              x1={node.xMm}
              y1={ly}
              x2={node.xMm + node.widthMm}
              y2={ly}
              stroke={node.strokeColor || '#091315'}
              strokeWidth={sw}
              opacity={opacity}
              transform={rot}
            />
          );
        } else {
          const lx = node.xMm + node.widthMm / 2;
          svgNodes.push(
            <line
              key={node.id}
              x1={lx}
              y1={node.yMm}
              x2={lx}
              y2={node.yMm + node.heightMm}
              stroke={node.strokeColor || '#091315'}
              strokeWidth={sw}
              opacity={opacity}
              transform={rot}
            />
          );
        }
      } else {
        const sw = node.strokeWidthMm || 0;
        svgNodes.push(
          <g key={node.id} opacity={opacity} transform={rot}>
            {node.fill && (
              <rect
                x={node.xMm}
                y={node.yMm}
                width={node.widthMm}
                height={node.heightMm}
                rx={node.borderRadiusMm || 0}
                ry={node.borderRadiusMm || 0}
                fill={node.fill}
              />
            )}
            {node.strokeColor && sw > 0 && (
              <rect
                x={node.frame.stroke.xMm}
                y={node.frame.stroke.yMm}
                width={node.frame.stroke.widthMm}
                height={node.frame.stroke.heightMm}
                rx={node.frame.stroke.radiusMm}
                ry={node.frame.stroke.radiusMm}
                fill="none"
                stroke={node.strokeColor}
                strokeWidth={sw}
              />
            )}
          </g>
        );
      }
      continue;
    }

    if (node.kind === 'image') {
      const inner = node.frame.inner;
      const clipId = `gt-clip-${uid}-${side}-${clipIdx++}`;
      clipDefs.push(
        <clipPath key={clipId} id={clipId}>
          <path d={roundedRectPathD(inner.xMm, inner.yMm, inner.widthMm, inner.heightMm, inner.radiusMm)} />
        </clipPath>
      );

      const crop = node.crop || { x: 0, y: 0, width: 1, height: 1 };
      const cw = Math.max(0.01, Math.min(1, crop.width || 1));
      const ch = Math.max(0.01, Math.min(1, crop.height || 1));
      const cx = Math.max(0, Math.min(1 - cw, crop.x || 0));
      const cy = Math.max(0, Math.min(1 - ch, crop.y || 0));
      const zoom = node.photoZoom || 1;
      const imgW = (inner.widthMm / cw) * zoom;
      const imgH = (inner.heightMm / ch) * zoom;
      const imgX =
        inner.xMm -
        (cx / cw) * inner.widthMm -
        (imgW - inner.widthMm / cw) / 2 +
        (node.photoOffsetX || 0) * inner.widthMm;
      const imgY =
        inner.yMm -
        (cy / ch) * inner.heightMm -
        (imgH - inner.heightMm / ch) / 2 +
        (node.photoOffsetY || 0) * inner.heightMm;

      svgNodes.push(
        <g key={node.id} opacity={opacity} transform={rot}>
          {node.src ? (
            <image
              href={node.src}
              x={imgX}
              y={imgY}
              width={imgW}
              height={imgH}
              preserveAspectRatio={node.fitMode === 'cover' ? 'xMidYMid slice' : 'xMidYMid meet'}
              clipPath={`url(#${clipId})`}
            />
          ) : node.role === 'photo' ? (
            <>
              <rect
                x={inner.xMm}
                y={inner.yMm}
                width={inner.widthMm}
                height={inner.heightMm}
                rx={inner.radiusMm}
                ry={inner.radiusMm}
                fill={node.backgroundColor || 'rgba(255,255,255,0.9)'}
              />
              {includeGuides && (
                <text
                  x={node.xMm + node.widthMm / 2}
                  y={node.yMm + node.heightMm / 2 + 0.8}
                  textAnchor="middle"
                  fontFamily="Arial, sans-serif"
                  fontSize="2.3"
                  fill="#52525B"
                >
                  Photo
                </text>
              )}
            </>
          ) : null}

          {node.role === 'photo' && node.borderWidthMm > 0 && (
            <rect
              x={node.frame.stroke.xMm}
              y={node.frame.stroke.yMm}
              width={node.frame.stroke.widthMm}
              height={node.frame.stroke.heightMm}
              rx={node.frame.stroke.radiusMm}
              ry={node.frame.stroke.radiusMm}
              fill="none"
              stroke={node.borderColor}
              strokeWidth={node.borderWidthMm}
            />
          )}

          {includeGuides && node.isGuide && (
            <>
              <rect x={node.xMm + 0.5} y={node.yMm + 0.5} width="14" height="3.2" fill="#091315" />
              <text
                x={node.xMm + 7.5}
                y={node.yMm + 2.8}
                textAnchor="middle"
                fontFamily="Arial, sans-serif"
                fontWeight="700"
                fontSize="2.0"
                fill="#EAE4D4"
              >
                REFERENCE
              </text>
            </>
          )}
        </g>
      );
      continue;
    }

    if (node.kind === 'placeholder_box') {
      const fs = 2.0;
      svgNodes.push(
        <g key={node.id}>
          <rect
            x={node.xMm + 0.15}
            y={node.yMm + 0.15}
            width={Math.max(0.5, node.widthMm - 0.3)}
            height={Math.max(0.5, node.heightMm - 0.3)}
            rx={node.rounded ? Math.min(node.widthMm, node.heightMm) / 2 : 0}
            fill="none"
            stroke="#091315"
            strokeOpacity="0.45"
            strokeWidth="0.22"
            strokeDasharray="0.8 0.6"
          />
          <text
            x={node.xMm + node.widthMm / 2}
            y={node.yMm + node.heightMm / 2 + fs * 0.34}
            textAnchor="middle"
            fontFamily="Arial, sans-serif"
            fontSize={fs}
            fill="#091315"
            opacity="0.65"
          >
            {node.text}
          </text>
        </g>
      );
      continue;
    }

    if (node.kind === 'logo_fallback') {
      const sw = 0.21;
      const fs = Math.max(1.5, Math.min(node.widthMm, node.heightMm) * 0.34);
      svgNodes.push(
        <g key={node.id} opacity={opacity} transform={rot}>
          <rect
            x={node.xMm + sw / 2}
            y={node.yMm + sw / 2}
            width={node.widthMm - sw}
            height={node.heightMm - sw}
            rx={node.borderRadiusMm}
            fill="#EAE4D4"
            stroke="#091315"
            strokeWidth={sw}
          />
          <text
            x={node.xMm + node.widthMm / 2}
            y={node.yMm + node.heightMm / 2 + fs * 0.34}
            textAnchor="middle"
            fontFamily="Arial, sans-serif"
            fontWeight="700"
            fontSize={fs}
            fill="#091315"
          >
            {node.text}
          </text>
        </g>
      );
      continue;
    }

    if (node.kind === 'text') {
      const anchor =
        node.align === 'center' ? 'middle' : node.align === 'right' ? 'end' : 'start';
      const weight = node.fontWeight === 'bold' ? 700 : 400;
      const ls = node.letterSpacing ? `${node.letterSpacing * PT_TO_MM}` : undefined;
      svgNodes.push(
        <g key={node.id} opacity={opacity} transform={rot}>
          {node.lines.map((line, i) =>
            line.text ? (
              <text
                key={i}
                x={line.anchorXMm}
                y={line.baselineYMm}
                textAnchor={anchor}
                dominantBaseline="alphabetic"
                fontFamily={resolvePreviewFontCss(node.fontFamily, line.text)}
                fontWeight={weight}
                fontStyle={node.fontStyle === 'italic' ? 'italic' : undefined}
                letterSpacing={ls}
                fontSize={node.fontSizeMm}
                fill={node.color}
              >
                {line.text}
              </text>
            ) : null
          )}
        </g>
      );
    }
  }

  return (
    <div
      ref={containerRef}
      onPointerMove={onDragMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onClick={() => interactive && onSelectElement?.(null)}
      className="relative overflow-hidden border border-ink/30 select-none shrink-0"
      style={{
        width: `${widthPx}px`,
        height: `${heightPx}px`,
        backgroundColor: scene.backgroundColor,
        touchAction: dragState ? 'none' : 'auto',
      }}
    >
      <svg
        xmlns="http://www.w3.org/2000/svg"
        width={widthPx}
        height={heightPx}
        viewBox={`0 0 ${widthMm} ${heightMm}`}
        className="block w-full h-full pointer-events-none"
      >
        <defs>
          <clipPath id={cardClipId}>
            <rect x="0" y="0" width={widthMm} height={heightMm} />
          </clipPath>
          {clipDefs}
        </defs>
        <g clipPath={`url(#${cardClipId})`}>
          <rect x="0" y="0" width={widthMm} height={heightMm} fill={scene.backgroundColor} />
          {scene.backgroundAsset && (
            <image
              href={scene.backgroundAsset}
              x="0"
              y="0"
              width={widthMm}
              height={heightMm}
              preserveAspectRatio="none"
            />
          )}
          {svgNodes}
        </g>
      </svg>

      {!isPreview && showReferenceOverlay && refGuideUrl && (
        <img
          src={refGuideUrl}
          alt=""
          className="absolute inset-0 w-full h-full object-contain opacity-30 pointer-events-none z-0"
        />
      )}

      {interactive && showSafeMargins && (
        <div
          className="absolute border border-dashed border-ink/50 pointer-events-none z-40"
          style={{
            left: `${safeMarginMm * pxPerMm}px`,
            top: `${safeMarginMm * pxPerMm}px`,
            right: `${safeMarginMm * pxPerMm}px`,
            bottom: `${safeMarginMm * pxPerMm}px`,
          }}
        />
      )}

      {interactive && snapGuides.v !== null && (
        <div
          className="absolute top-0 bottom-0 w-px bg-ink pointer-events-none z-50"
          style={{ left: `${snapGuides.v * pxPerMm}px` }}
        />
      )}
      {interactive && snapGuides.h !== null && (
        <div
          className="absolute left-0 right-0 h-px bg-ink pointer-events-none z-50"
          style={{ top: `${snapGuides.h * pxPerMm}px` }}
        />
      )}

      {/* Interactive selection / drag / resize / curve control point handles */}
      {interactive &&
        interactiveElements.map((el) => {
          const isSelected = selectedElementId === el.id;
          const fit = scene.textFitById.get(el.id);
          const hasOverflow = fit && !fit.fits;
          const hasCollision = collisionIds.has(el.id);
          const needsAttn = Boolean(el.needsReview || el.isUnresolved);

          return (
            <div
              key={el.id}
              onPointerDown={(e) => startDrag(e, el, 'move')}
              onClick={(e) => e.stopPropagation()}
              title={
                hasOverflow
                  ? fit.overflowReason
                  : hasCollision
                  ? 'Overlaps another element'
                  : needsAttn
                  ? 'Needs review — verify position, text, or graphic'
                  : el.name || el.label || el.type
              }
              style={{
                position: 'absolute',
                left: `${el.xMm * pxPerMm}px`,
                top: `${el.yMm * pxPerMm}px`,
                width: `${el.widthMm * pxPerMm}px`,
                height: `${Math.max(4, el.heightMm * pxPerMm)}px`,
                zIndex: el.zIndex || 1,
                transform: el.rotation ? `rotate(${el.rotation}deg)` : undefined,
                cursor: el.locked ? 'pointer' : 'move',
                touchAction: !el.locked ? 'none' : 'auto',
                outline: isSelected
                  ? el.locked
                    ? '2px dashed #091315'
                    : '2px solid #091315'
                  : 'none',
              }}
              className={!isSelected ? 'hover:outline hover:outline-1 hover:outline-dashed hover:outline-ink/50' : undefined}
            >
              {isSelected && !el.locked && (
                <div
                  onPointerDown={(e) => startDrag(e, el, 'resize')}
                  className="absolute right-0 bottom-0 h-3.5 w-3.5 bg-ink border border-cream cursor-nwse-resize z-50"
                  style={{ touchAction: 'none' }}
                />
              )}
            </div>
          );
        })}

      {/* Draggable quadratic/cubic Bezier control handles for selected CURVE */}
      {interactive &&
        selectedEl &&
        selectedEl.type === 'CURVE' &&
        !selectedEl.locked &&
        Array.isArray(selectedEl.controlPoints) &&
        selectedEl.controlPoints.map((cp, idx) => (
          <div
            key={`cp-${idx}`}
            onPointerDown={(e) => startDrag(e, selectedEl, 'control_point', { cpIndex: idx })}
            onClick={(e) => e.stopPropagation()}
            title={`Drag curve control point ${idx + 1}`}
            style={{
              position: 'absolute',
              left: `${(selectedEl.xMm + cp.xMm) * pxPerMm - 6}px`,
              top: `${(selectedEl.yMm + cp.yMm) * pxPerMm - 6}px`,
              width: '12px',
              height: '12px',
              borderRadius: '9999px',
              backgroundColor: idx === 1 ? '#EAE4D4' : '#091315',
              border: '2px solid #091315',
              cursor: 'grab',
              zIndex: 60,
              touchAction: 'none',
            }}
          />
        ))}
    </div>
  );
}
