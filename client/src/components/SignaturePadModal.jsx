import { useEffect, useRef, useState } from 'react';
import { X, Eraser, Check, Loader2, Undo2 } from 'lucide-react';
import { apiRequest } from '../lib/api';

const INK_COLORS = [
  { label: 'Black', value: '#091315' },
  { label: 'Navy', value: '#0C285D' },
  { label: 'Blue', value: '#1D4ED8' },
];

const PEN_SIZES = [
  { label: 'Fine', value: 2.2 },
  { label: 'Medium', value: 3.4 },
  { label: 'Bold', value: 5.0 },
];

/**
 * Exports a transparent PNG tightly cropped to the drawn ink strokes so the
 * Principal's signature never shrinks to a tiny dot inside a huge empty canvas.
 */
function exportTrimmedTransparentPng(canvas) {
  const ctx = canvas.getContext('2d');
  const { width, height } = canvas;
  const imgData = ctx.getImageData(0, 0, width, height);
  const d = imgData.data;

  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (d[(y * width + x) * 4 + 3] > 10) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX < minX || maxY < minY) {
    return null;
  }

  const pad = 12;
  const sx = Math.max(0, minX - pad);
  const sy = Math.max(0, minY - pad);
  const sw = Math.min(width - sx, maxX - minX + 1 + pad * 2);
  const sh = Math.min(height - sy, maxY - minY + 1 + pad * 2);

  const out = document.createElement('canvas');
  out.width = sw;
  out.height = sh;
  const outCtx = out.getContext('2d');
  outCtx.drawImage(canvas, sx, sy, sw, sh, 0, 0, sw, sh);

  return new Promise((resolve, reject) => {
    out.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('Could not export signature image.'));
    }, 'image/png');
  });
}

/**
 * Reusable Principal Signature Pad modal.
 * Works with mouse, trackpad, touch, and stylus; uploads a trimmed transparent
 * PNG directly to POST /api/school/assets/signature (school-scoped & Principal-only).
 */
export function SignaturePadModal({ isOpen, onClose, onSaved }) {
  const canvasRef = useRef(null);
  const drawingRef = useRef(false);
  const strokesRef = useRef([]);
  const currentStrokeRef = useRef(null);

  const [inkColor, setInkColor] = useState('#0C285D');
  const [penSize, setPenSize] = useState(3.4);
  const [hasInk, setHasInk] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const redrawAll = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    for (const stroke of strokesRef.current) {
      if (stroke.points.length === 0) continue;
      ctx.beginPath();
      ctx.strokeStyle = stroke.color;
      ctx.lineWidth = stroke.size;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      if (stroke.points.length === 1) {
        ctx.arc(stroke.points[0].x, stroke.points[0].y, stroke.size / 2, 0, Math.PI * 2);
        ctx.fillStyle = stroke.color;
        ctx.fill();
      } else {
        ctx.moveTo(stroke.points[0].x, stroke.points[0].y);
        for (let i = 1; i < stroke.points.length; i += 1) {
          ctx.lineTo(stroke.points[i].x, stroke.points[i].y);
        }
        ctx.stroke();
      }
    }
    setHasInk(strokesRef.current.length > 0);
  };

  useEffect(() => {
    if (!isOpen) return;
    strokesRef.current = [];
    currentStrokeRef.current = null;
    setHasInk(false);
    setError('');
    setTimeout(redrawAll, 0);
  }, [isOpen]);

  if (!isOpen) return null;

  const getCanvasPoint = (e) => {
    const canvas = canvasRef.current;
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * canvas.width,
      y: ((e.clientY - rect.top) / rect.height) * canvas.height,
    };
  };

  const handlePointerDown = (e) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    const pt = getCanvasPoint(e);
    drawingRef.current = true;
    const stroke = { color: inkColor, size: penSize, points: [pt] };
    currentStrokeRef.current = stroke;
    strokesRef.current.push(stroke);
    redrawAll();
  };

  const handlePointerMove = (e) => {
    if (!drawingRef.current || !currentStrokeRef.current) return;
    e.preventDefault();
    const pt = getCanvasPoint(e);
    currentStrokeRef.current.points.push(pt);
    redrawAll();
  };

  const handlePointerUp = () => {
    drawingRef.current = false;
    currentStrokeRef.current = null;
  };

  const handleUndo = () => {
    strokesRef.current.pop();
    redrawAll();
  };

  const handleClear = () => {
    strokesRef.current = [];
    currentStrokeRef.current = null;
    setError('');
    redrawAll();
  };

  const handleSave = async () => {
    const canvas = canvasRef.current;
    if (!canvas || strokesRef.current.length === 0) {
      setError('Please draw your signature first.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const blob = await exportTrimmedTransparentPng(canvas);
      if (!blob) {
        setError('Please draw your signature first.');
        setSaving(false);
        return;
      }
      const fd = new FormData();
      fd.append('image', blob, 'principal-signature.png');
      const res = await apiRequest('/api/school/assets/signature', {
        method: 'POST',
        body: fd,
      });
      onSaved?.(res.school);
      onClose?.();
    } catch (err) {
      setError(err.message || 'Could not save signature.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-ink/60 flex items-center justify-center p-4">
      <div className="bg-cream border-2 border-ink rounded-xl w-full max-w-lg p-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="font-headline text-xl font-semibold text-ink">
              Draw Principal Signature
            </h2>
            <p className="text-xs text-ink/70">
              Sign with mouse, trackpad, or finger — saved as a clean transparent PNG.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close signature pad"
            className="p-2 rounded-lg border border-ink/25 text-ink hover:bg-ink/10"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {error && (
          <div className="border border-ink bg-ink/5 rounded-lg px-3 py-2 text-xs text-ink font-medium">
            {error}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2">
            <span className="font-semibold text-ink/75">Ink:</span>
            {INK_COLORS.map((c) => (
              <button
                key={c.value}
                type="button"
                onClick={() => setInkColor(c.value)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded border font-medium ${
                  inkColor === c.value
                    ? 'bg-ink text-cream border-ink'
                    : 'bg-cream text-ink border-ink/30 hover:bg-ink/5'
                }`}
              >
                <span
                  className="w-2.5 h-2.5 rounded-full border border-cream/50"
                  style={{ backgroundColor: c.value }}
                />
                {c.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5">
            <span className="font-semibold text-ink/75">Pen:</span>
            {PEN_SIZES.map((p) => (
              <button
                key={p.value}
                type="button"
                onClick={() => setPenSize(p.value)}
                className={`px-2 py-1 rounded border font-medium ${
                  penSize === p.value
                    ? 'bg-ink text-cream border-ink'
                    : 'bg-cream text-ink border-ink/30 hover:bg-ink/5'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

        <div className="relative rounded-lg border-2 border-dashed border-ink/45 bg-white overflow-hidden">
          <canvas
            ref={canvasRef}
            width={760}
            height={260}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            onPointerLeave={handlePointerUp}
            className="w-full h-44 sm:h-52 touch-none cursor-crosshair block"
          />
          <div className="pointer-events-none absolute inset-x-8 bottom-8 border-b border-ink/20" />
          {!hasInk && (
            <span className="pointer-events-none absolute inset-0 flex items-center justify-center text-xs text-ink/40">
              Sign here above the line
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleUndo}
              disabled={!hasInk || saving}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-ink/35 text-xs font-semibold text-ink hover:bg-ink/5 disabled:opacity-40"
            >
              <Undo2 className="h-3.5 w-3.5" /> Undo
            </button>
            <button
              type="button"
              onClick={handleClear}
              disabled={!hasInk || saving}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-ink/35 text-xs font-semibold text-ink hover:bg-ink/5 disabled:opacity-40"
            >
              <Eraser className="h-3.5 w-3.5" /> Clear
            </button>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 rounded-lg border border-ink/35 text-xs font-semibold text-ink hover:bg-ink/5"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSave}
              disabled={!hasInk || saving}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-ink text-cream text-xs font-semibold hover:opacity-90 disabled:opacity-45"
            >
              {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
              Save Signature
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
