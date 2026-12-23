import { useRef, useState } from 'react';
import { resolveApiAssetUrl } from '../lib/api';

function getStudentFieldValue(student, fieldKey) {
  if (!student) return '';
  switch (fieldKey) {
    case 'fullName':
      return student.fullName || '';
    case 'admissionNumber':
      return student.admissionNumber || '';
    case 'classDivision':
      return `${student.className || ''}${student.division ? ` - ${student.division}` : ''}`;
    case 'rollNumber':
      return student.rollNumber || '';
    case 'dateOfBirth':
      return student.dateOfBirth || '';
    case 'bloodGroup':
      return student.bloodGroup || '';
    case 'mobileNumber':
      return student.mobileNumber || '';
    case 'address':
      return student.address || '';
    case 'academicYear':
      return student.academicYear || '';
    default:
      return '';
  }
}

export function detectTemplateWarnings(template, side, student) {
  const warnings = [];
  const w = template.cardSize?.widthMm || 85.6;
  const h = template.cardSize?.heightMm || 54.0;
  const safe = template.cardSize?.safeMarginMm ?? 3.0;
  const elements = (side === 'front' ? template.frontElements : template.backElements) || [];

  for (const el of elements) {
    if (el.visible === false) continue;
    const isFullBleedBar =
      (el.type === 'HEADER_TEXT' || el.type === 'FOOTER_TEXT' || el.type === 'BADGE') &&
      (el.xMm === 0 || el.widthMm >= w * 0.6);

    if (!isFullBleedBar) {
      if (
        el.xMm < safe ||
        el.yMm < safe ||
        el.xMm + el.widthMm > w - safe ||
        el.yMm + el.heightMm > h - safe
      ) {
        warnings.push({
          elementId: el.id,
          label: el.label || el.fieldKey || el.type,
          reason: `Crosses ${safe} mm safe margin`,
        });
      }
    }

    // Estimate text overflow based on font size & bounding box
    let text = '';
    if (el.type === 'SCHOOL_NAME') text = 'HOLLY FAITH ENG PRI SCH BHARADI';
    else if (el.type === 'FIELD') {
      const val = getStudentFieldValue(student, el.fieldKey);
      text = el.showLabel && el.label ? `${el.label}: ${val}` : val;
    } else if (el.type !== 'SCHOOL_LOGO' && el.type !== 'STUDENT_PHOTO') {
      text = el.text || '';
    }

    if (text) {
      const ptToMm = 0.352778;
      const charWidthMm = (el.fontSizePt || 8) * ptToMm * 0.52;
      const lines = Math.max(1, Math.floor(el.heightMm / ((el.fontSizePt || 8) * ptToMm * 1.2)));
      const maxChars = Math.floor((el.widthMm / charWidthMm) * lines);
      if (text.length > maxChars + 2) {
        warnings.push({
          elementId: el.id,
          label: el.label || el.fieldKey || el.type,
          reason: `Text may overflow box (${text.length} chars vs ~${maxChars} fit)`,
        });
      }
    }
  }
  return warnings;
}

export function CardPreviewCanvas({
  template,
  side = 'front',
  student,
  school,
  pxPerMm = 4.2,
  interactive = false,
  showSafeMargins = false,
  selectedElementId = null,
  onSelectElement,
  onChangeElement,
}) {
  const containerRef = useRef(null);
  const [dragState, setDragState] = useState(null);

  if (!template) return null;

  const widthMm = template.cardSize?.widthMm || 85.6;
  const heightMm = template.cardSize?.heightMm || 54.0;
  const safeMarginMm = template.cardSize?.safeMarginMm ?? 3.0;
  const widthPx = widthMm * pxPerMm;
  const heightPx = heightMm * pxPerMm;

  const elements = [
    ...((side === 'front' ? template.frontElements : template.backElements) || []),
  ]
    .filter((el) => el.visible !== false)
    .sort((a, b) => (a.zIndex || 1) - (b.zIndex || 1));

  const bgUrl =
    side === 'front'
      ? resolveApiAssetUrl(template.frontBackgroundUrl)
      : resolveApiAssetUrl(template.backBackgroundUrl);

  const logoUrl = resolveApiAssetUrl(school?.logoUrl);
  const studentPhotoUrl = resolveApiAssetUrl(
    student?.processedPhotoUrl || student?.originalPhotoUrl
  );

  const startDrag = (e, el, mode) => {
    if (!interactive) return;
    e.stopPropagation();
    onSelectElement?.(el.id);
    setDragState({
      id: el.id,
      mode,
      startX: e.clientX,
      startY: e.clientY,
      origXMm: el.xMm,
      origYMm: el.yMm,
      origWMm: el.widthMm,
      origHMm: el.heightMm,
    });
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };

  const onDragMove = (e) => {
    if (!dragState || !interactive) return;
    const dxMm = (e.clientX - dragState.startX) / pxPerMm;
    const dyMm = (e.clientY - dragState.startY) / pxPerMm;
    const round1 = (v) => Math.round(v * 10) / 10;

    if (dragState.mode === 'move') {
      onChangeElement?.(dragState.id, {
        xMm: round1(Math.max(0, Math.min(widthMm - dragState.origWMm, dragState.origXMm + dxMm))),
        yMm: round1(Math.max(0, Math.min(heightMm - dragState.origHMm, dragState.origYMm + dyMm))),
      });
    } else if (dragState.mode === 'resize') {
      onChangeElement?.(dragState.id, {
        widthMm: round1(Math.max(4, Math.min(widthMm - dragState.origXMm, dragState.origWMm + dxMm))),
        heightMm: round1(Math.max(3, Math.min(heightMm - dragState.origYMm, dragState.origHMm + dyMm))),
      });
    }
  };

  const endDrag = () => setDragState(null);

  const fontCss =
    template.theme?.fontFamily === 'Times-Roman'
      ? 'Georgia, "Times New Roman", serif'
      : template.theme?.fontFamily === 'Courier'
      ? '"Courier New", monospace'
      : 'Inter, Helvetica, Arial, sans-serif';

  // Convert PDF pt to CSS px for our scale: 1pt = 0.352778mm
  const ptToPx = (pt) => pt * 0.352778 * pxPerMm;

  return (
    <div
      ref={containerRef}
      onPointerMove={onDragMove}
      onPointerUp={endDrag}
      onClick={() => interactive && onSelectElement?.(null)}
      className="relative overflow-hidden shadow-md border border-zinc-300 select-none shrink-0"
      style={{
        width: `${widthPx}px`,
        height: `${heightPx}px`,
        backgroundColor: template.theme?.backgroundColor || '#FFFFFF',
        fontFamily: fontCss,
      }}
    >
      {bgUrl && (
        <img
          src={bgUrl}
          alt={`${side} background`}
          className="absolute inset-0 w-full h-full object-cover pointer-events-none"
        />
      )}

      {showSafeMargins && (
        <div
          className="absolute border border-dashed border-amber-500/80 pointer-events-none z-40"
          style={{
            left: `${safeMarginMm * pxPerMm}px`,
            top: `${safeMarginMm * pxPerMm}px`,
            right: `${safeMarginMm * pxPerMm}px`,
            bottom: `${safeMarginMm * pxPerMm}px`,
          }}
        />
      )}

      {elements.map((el) => {
        const isSelected = interactive && selectedElementId === el.id;
        let textContent = '';
        if (el.type === 'SCHOOL_NAME') {
          textContent = school?.name || 'SCHOOL NAME';
        } else if (el.type === 'FIELD') {
          const val = getStudentFieldValue(student, el.fieldKey);
          textContent = el.showLabel && el.label ? `${el.label}: ${val}` : val;
        } else if (el.type !== 'SCHOOL_LOGO' && el.type !== 'STUDENT_PHOTO') {
          textContent = el.text || '';
        }

        const isBar = el.type === 'HEADER_TEXT' || el.type === 'FOOTER_TEXT';

        return (
          <div
            key={el.id}
            onPointerDown={(e) => startDrag(e, el, 'move')}
            onClick={(e) => e.stopPropagation()}
            style={{
              position: 'absolute',
              left: `${el.xMm * pxPerMm}px`,
              top: `${el.yMm * pxPerMm}px`,
              width: `${el.widthMm * pxPerMm}px`,
              height: `${el.heightMm * pxPerMm}px`,
              backgroundColor: el.backgroundColor || 'transparent',
              color: el.color || template.theme?.textColor || '#18181B',
              fontSize: `${ptToPx(el.fontSizePt || 8)}px`,
              fontWeight: el.fontWeight === 'bold' ? 700 : 400,
              textAlign: el.align || 'left',
              borderRadius: `${(el.borderRadiusMm || 0) * pxPerMm}px`,
              zIndex: el.zIndex || 1,
              cursor: interactive ? 'move' : 'default',
              outline: isSelected ? '2px solid #D97706' : 'none',
            }}
            className={`overflow-hidden ${
              isBar ? 'flex items-center justify-center px-1' : 'leading-tight'
            }`}
          >
            {el.type === 'SCHOOL_LOGO' ? (
              logoUrl ? (
                <img
                  src={logoUrl}
                  alt="Logo"
                  className="w-full h-full object-contain pointer-events-none"
                />
              ) : (
                <div className="w-full h-full rounded border border-emerald-200 bg-emerald-50 flex items-center justify-center text-emerald-800 font-bold text-[10px]">
                  {(school?.code || 'ID').slice(0, 3)}
                </div>
              )
            ) : el.type === 'STUDENT_PHOTO' ? (
              studentPhotoUrl ? (
                <img
                  src={studentPhotoUrl}
                  alt={student?.fullName || 'Student'}
                  className="w-full h-full object-cover border border-zinc-300 pointer-events-none"
                  style={{ borderRadius: `${(el.borderRadiusMm || 0) * pxPerMm}px` }}
                />
              ) : (
                <div className="w-full h-full bg-zinc-100 border border-dashed border-zinc-400 flex items-center justify-center text-[9px] text-zinc-500 text-center p-1">
                  Photo Missing
                </div>
              )
            ) : (
              <span className="w-full truncate whitespace-pre-wrap break-words">
                {textContent}
              </span>
            )}

            {isSelected && (
              <div
                onPointerDown={(e) => startDrag(e, el, 'resize')}
                title="Drag to resize"
                className="absolute bottom-0 right-0 w-3 h-3 bg-amber-500 border border-white cursor-nwse-resize z-50"
              />
            )}
          </div>
        );
      })}
    </div>
  );
}
