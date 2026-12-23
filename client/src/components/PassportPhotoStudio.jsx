import { useEffect, useRef, useState, useCallback } from 'react';
import {
  Camera,
  Upload,
  Wand2,
  RotateCcw,
  CheckCircle2,
  AlertTriangle,
  X,
  ZoomIn,
  ZoomOut,
  Loader2,
  RefreshCw,
} from 'lucide-react';
import { removeBackground } from '@imgly/background-removal';
import { apiRequest, resolveApiAssetUrl } from '../lib/api';
import { AlertBanner } from './StatusFeedback';

const CROP_W = 280;
const CROP_H = 360; // Exact 35 x 45 mm (7:9) passport ratio
const EXPORT_W = 700;
const EXPORT_H = 900;

/**
 * Analyzes the cropped portrait canvas to give a live indicator of whether
 * a face is positioned near the center & eye-line guide.
 * Uses native FaceDetector when available, with a deterministic pixel-symmetry &
 * skin-tone/luminance region fallback so it never crashes.
 */
async function analyzeFaceAlignment(canvas) {
  if (!canvas) return { status: 'unknown', label: 'Load a photo to check alignment' };

  if (typeof window !== 'undefined' && 'FaceDetector' in window) {
    try {
      const detector = new window.FaceDetector({ fastMode: true, maxDetectedFaces: 2 });
      const faces = await detector.detect(canvas);
      if (faces.length === 0) {
        return {
          status: 'adjust',
          label: 'No face detected inside frame — center face inside oval guide',
        };
      }
      const box = faces[0].boundingBox;
      const cx = box.x + box.width / 2;
      const cy = box.y + box.height / 2;
      const dx = Math.abs(cx - CROP_W / 2) / CROP_W;
      const dy = Math.abs(cy - CROP_H * 0.44) / CROP_H;
      const widthRatio = box.width / CROP_W;

      if (widthRatio < 0.28) {
        return { status: 'adjust', label: 'Face looks too small — zoom in closer' };
      }
      if (widthRatio > 0.78) {
        return { status: 'adjust', label: 'Face looks too close — zoom out slightly' };
      }
      if (dx > 0.11 || dy > 0.12) {
        const hints = [];
        if (cx < CROP_W / 2 - CROP_W * 0.11) hints.push('move photo right');
        if (cx > CROP_W / 2 + CROP_W * 0.11) hints.push('move photo left');
        if (cy < CROP_H * 0.44 - CROP_H * 0.12) hints.push('move photo down');
        if (cy > CROP_H * 0.44 + CROP_H * 0.12) hints.push('move photo up');
        return {
          status: 'adjust',
          label: `Needs adjustment: ${hints.join(' & ')}`,
        };
      }
      return { status: 'centered', label: 'Face centered & aligned with eye-line' };
    } catch {
      // Fall through to pixel heuristic
    }
  }

  // Deterministic pixel-region fallback (checks central oval vs outer border contrast)
  try {
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const imgData = ctx.getImageData(0, 0, CROP_W, CROP_H).data;

    let headMass = 0;
    let sumX = 0;
    let sumY = 0;
    let eyeBandVariance = 0;

    for (let y = 30; y < CROP_H - 60; y += 4) {
      for (let x = 30; x < CROP_W - 30; x += 4) {
        const idx = (y * CROP_W + x) * 4;
        const r = imgData[idx];
        const g = imgData[idx + 1];
        const b = imgData[idx + 2];
        // Broad skin/hair/face presence heuristic relative to bright white bg
        const isNotPureBg = r < 240 || g < 240 || b < 240;
        const isSkinLike = r > 60 && g > 40 && b > 25 && r >= g && r >= b;
        if (isNotPureBg && isSkinLike && y < CROP_H * 0.72) {
          headMass += 1;
          sumX += x;
          sumY += y;
        }
        if (y >= CROP_H * 0.34 && y <= CROP_H * 0.48 && x >= CROP_W * 0.28 && x <= CROP_W * 0.72) {
          const lum = 0.299 * r + 0.587 * g + 0.114 * b;
          if (lum < 120) eyeBandVariance += 1;
        }
      }
    }

    if (headMass < 40) {
      return {
        status: 'adjust',
        label: 'Position student head inside the oval guide',
      };
    }

    const cx = sumX / headMass;
    const cy = sumY / headMass;
    const dx = Math.abs(cx - CROP_W / 2) / CROP_W;
    const dy = Math.abs(cy - CROP_H * 0.43) / CROP_H;

    if (dx > 0.14 || dy > 0.14) {
      const hints = [];
      if (cx < CROP_W * 0.36) hints.push('shift right');
      if (cx > CROP_W * 0.64) hints.push('shift left');
      if (cy < CROP_H * 0.29) hints.push('shift down');
      if (cy > CROP_H * 0.57) hints.push('shift up');
      return {
        status: 'adjust',
        label: `Needs adjustment: ${hints.join(', ') || 'align inside oval'}`,
      };
    }

    if (eyeBandVariance < 3) {
      return {
        status: 'adjust',
        label: 'Align eyes along the dashed eye-line guide',
      };
    }

    return { status: 'centered', label: 'Face centered & aligned with eye-line' };
  } catch {
    return { status: 'unknown', label: 'Use oval & eye-line guides to align face' };
  }
}

function compositeOnWhite(transparentBlob) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(transparentBlob);
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = EXPORT_W;
        canvas.height = EXPORT_H;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, EXPORT_W, EXPORT_H);
        ctx.drawImage(img, 0, 0, EXPORT_W, EXPORT_H);
        canvas.toBlob(
          (outBlob) => {
            URL.revokeObjectURL(url);
            if (!outBlob) reject(new Error('Failed to render white-background portrait'));
            else resolve(outBlob);
          },
          'image/jpeg',
          0.94
        );
      } catch (err) {
        URL.revokeObjectURL(url);
        reject(err);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Failed to load background-removed image'));
    };
    img.src = url;
  });
}

export function PassportPhotoStudio({
  student,
  serverRemoveBgConfigured,
  onClose,
  onUpdated,
}) {
  const [sourceUrl, setSourceUrl] = useState(
    student.originalPhotoUrl ? resolveApiAssetUrl(student.originalPhotoUrl) : null
  );
  const [loadedImage, setLoadedImage] = useState(null);
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const dragStartRef = useRef({ x: 0, y: 0, ox: 0, oy: 0 });

  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const videoRef = useRef(null);
  const streamRef = useRef(null);

  const cropCanvasRef = useRef(null);
  const [alignment, setAlignment] = useState({
    status: 'unknown',
    label: 'Load or capture a photo to check alignment',
  });

  const [processingBg, setProcessingBg] = useState(false);
  const [processingStage, setProcessingStage] = useState('');
  const [processedBlob, setProcessedBlob] = useState(null);
  const [processedPreviewUrl, setProcessedPreviewUrl] = useState(
    student.processedPhotoUrl ? resolveApiAssetUrl(student.processedPhotoUrl) : null
  );
  const [bgError, setBgError] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [saveSuccess, setSaveSuccess] = useState('');

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  }, []);

  useEffect(() => {
    return () => stopCamera();
  }, [stopCamera]);

  // Load image object whenever sourceUrl changes
  useEffect(() => {
    if (!sourceUrl) {
      setLoadedImage(null);
      return;
    }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      setLoadedImage(img);
      setZoom(1);
      setOffset({ x: 0, y: 0 });
    };
    img.onerror = () => {
      setSaveError('Unable to load source image for cropping.');
    };
    img.src = sourceUrl;
  }, [sourceUrl]);

  // Draw cropped preview on canvas & run face alignment check
  useEffect(() => {
    const canvas = cropCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, CROP_W, CROP_H);
    ctx.fillStyle = '#F4F4F5';
    ctx.fillRect(0, 0, CROP_W, CROP_H);

    if (!loadedImage) return;

    const baseScale = Math.max(
      CROP_W / loadedImage.width,
      CROP_H / loadedImage.height
    );
    const scale = baseScale * zoom;
    const drawW = loadedImage.width * scale;
    const drawH = loadedImage.height * scale;
    const drawX = (CROP_W - drawW) / 2 + offset.x;
    const drawY = (CROP_H - drawH) / 2 + offset.y;

    ctx.drawImage(loadedImage, drawX, drawY, drawW, drawH);

    const timer = setTimeout(() => {
      analyzeFaceAlignment(canvas).then(setAlignment);
    }, 120);
    return () => clearTimeout(timer);
  }, [loadedImage, zoom, offset]);

  const startCamera = async () => {
    setCameraError('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 960 }, height: { ideal: 1280 } },
        audio: false,
      });
      streamRef.current = stream;
      setCameraActive(true);
      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
        }
      });
    } catch (err) {
      setCameraError(
        `Camera access unavailable (${err.message || 'permission denied'}). You can still upload a photo file.`
      );
    }
  };

  const captureFromCamera = () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth) return;
    const tmp = document.createElement('canvas');
    tmp.width = video.videoWidth;
    tmp.height = video.videoHeight;
    const ctx = tmp.getContext('2d');
    ctx.drawImage(video, 0, 0);
    tmp.toBlob(
      (blob) => {
        if (!blob) return;
        const objUrl = URL.createObjectURL(blob);
        setSourceUrl(objUrl);
        setProcessedBlob(null);
        setProcessedPreviewUrl(null);
        setBgError('');
        stopCamera();
      },
      'image/jpeg',
      0.95
    );
  };

  const handleFileSelect = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setSaveError('');
    setBgError('');
    if (!['image/jpeg', 'image/jpg', 'image/png', 'image/webp'].includes(file.type)) {
      setSaveError('Please select a JPG, PNG, or WebP image file.');
      return;
    }
    if (file.size > 6 * 1024 * 1024) {
      setSaveError('Image must be smaller than 6 MB.');
      return;
    }
    const objUrl = URL.createObjectURL(file);
    setSourceUrl(objUrl);
    setProcessedBlob(null);
    setProcessedPreviewUrl(null);
    stopCamera();
  };

  const exportCroppedOriginalBlob = () =>
    new Promise((resolve, reject) => {
      if (!loadedImage) {
        reject(new Error('No photo loaded'));
        return;
      }
      const out = document.createElement('canvas');
      out.width = EXPORT_W;
      out.height = EXPORT_H;
      const ctx = out.getContext('2d');
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, EXPORT_W, EXPORT_H);

      const ratio = EXPORT_W / CROP_W;
      const baseScale = Math.max(
        CROP_W / loadedImage.width,
        CROP_H / loadedImage.height
      );
      const scale = baseScale * zoom * ratio;
      const drawW = loadedImage.width * scale;
      const drawH = loadedImage.height * scale;
      const drawX = (EXPORT_W - drawW) / 2 + offset.x * ratio;
      const drawY = (EXPORT_H - drawH) / 2 + offset.y * ratio;
      ctx.drawImage(loadedImage, drawX, drawY, drawW, drawH);

      out.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error('Failed to export cropped image'))),
        'image/jpeg',
        0.94
      );
    });

  const handleBrowserBgRemoval = async () => {
    if (!loadedImage) return;
    setProcessingBg(true);
    setBgError('');
    setSaveSuccess('');
    setProcessingStage('Preparing cropped 35 × 45 mm portrait...');
    try {
      const croppedBlob = await exportCroppedOriginalBlob();
      setProcessingStage('Running neural background segmentation (preserves face & hair)...');
      const transparentBlob = await removeBackground(croppedBlob, {
        progress: (key, current, total) => {
          if (total > 0) {
            const pct = Math.round((current / total) * 100);
            setProcessingStage(`Loading segmentation model (${pct}%)...`);
          }
        },
      });
      setProcessingStage('Compositing onto clean white background...');
      const whiteBgBlob = await compositeOnWhite(transparentBlob);
      const url = URL.createObjectURL(whiteBgBlob);
      setProcessedBlob(whiteBgBlob);
      setProcessedPreviewUrl(url);
    } catch (err) {
      setProcessedBlob(null);
      setBgError(
        `Automatic background removal failed (${err?.message || 'model error'}). Original photo is preserved — you can retry, adjust lighting, or configure REMOVE_BG_API_KEY on the backend.`
      );
    } finally {
      setProcessingBg(false);
      setProcessingStage('');
    }
  };

  const handleSave = async ({ useServerRemoveBg = false } = {}) => {
    if (!loadedImage) {
      setSaveError('Please capture or upload a photo first.');
      return;
    }
    setSaving(true);
    setSaveError('');
    setSaveSuccess('');
    try {
      const origBlob = await exportCroppedOriginalBlob();
      const formData = new FormData();
      formData.append('original', origBlob, `${student.admissionNumber}-orig.jpg`);
      if (processedBlob) {
        formData.append('processed', processedBlob, `${student.admissionNumber}-white.jpg`);
      } else if (useServerRemoveBg) {
        formData.append('useServerRemoveBg', 'true');
      } else if (bgError) {
        formData.append('bgRemovalError', bgError);
      }

      const data = await apiRequest(`/api/students/${student._id}/photo`, {
        method: 'POST',
        body: formData,
      });

      if (data.student.photoStatus === 'FAILED') {
        setBgError(
          data.student.photoProcessingError ||
            'Server background removal failed. Original photo was preserved.'
        );
      } else {
        setSaveSuccess(
          data.student.photoStatus === 'PROCESSED'
            ? 'Original and white-background passport photo saved persistently.'
            : 'Original cropped photo saved persistently.'
        );
      }
      onUpdated(data.student);
    } catch (err) {
      setSaveError(err.message || 'Failed to save student photo.');
    } finally {
      setSaving(false);
    }
  };

  const handleRevertToOriginal = async () => {
    setSaving(true);
    setSaveError('');
    setSaveSuccess('');
    try {
      const data = await apiRequest(`/api/students/${student._id}/photo/revert`, {
        method: 'POST',
      });
      setProcessedBlob(null);
      setProcessedPreviewUrl(null);
      setBgError('');
      setSaveSuccess('Reverted to original portrait photo. You can re-crop or re-process.');
      onUpdated(data.student);
    } catch (err) {
      setSaveError(err.message || 'Failed to revert photo.');
    } finally {
      setSaving(false);
    }
  };

  const handlePointerDown = (e) => {
    if (!loadedImage) return;
    setDragging(true);
    dragStartRef.current = {
      x: e.clientX,
      y: e.clientY,
      ox: offset.x,
      oy: offset.y,
    };
  };

  const handlePointerMove = (e) => {
    if (!dragging) return;
    setOffset({
      x: dragStartRef.current.ox + (e.clientX - dragStartRef.current.x),
      y: dragStartRef.current.oy + (e.clientY - dragStartRef.current.y),
    });
  };

  const handlePointerUp = () => setDragging(false);

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-3 sm:p-6 overflow-y-auto">
      <div className="bg-white rounded-2xl shadow-xl border border-zinc-200 max-w-4xl w-full overflow-hidden my-auto">
        <div className="px-5 py-4 border-b border-zinc-200 flex items-center justify-between bg-emerald-50/50">
          <div>
            <h2 className="text-lg font-bold text-zinc-900">
              Passport Photo Studio — {student.fullName}
            </h2>
            <p className="text-xs text-zinc-600">
              Admission No: <span className="font-semibold">{student.admissionNumber}</span> •
              Passport proportion 35 × 45 mm • Status:{' '}
              <span className="font-semibold text-emerald-800">{student.photoStatus}</span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-zinc-500 hover:bg-zinc-200/60"
            aria-label="Close photo studio"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-5 space-y-4 max-h-[82vh] overflow-y-auto">
          {saveError && <AlertBanner type="error" message={saveError} onClose={() => setSaveError('')} />}
          {bgError && <AlertBanner type="warning" title="Background Removal Notice" message={bgError} />}
          {saveSuccess && <AlertBanner type="success" message={saveSuccess} />}
          {cameraError && <AlertBanner type="warning" message={cameraError} />}

          {/* Source Selection Bar */}
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={cameraActive ? stopCamera : startCamera}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-sm font-medium bg-emerald-600 text-white hover:bg-emerald-700"
            >
              <Camera className="h-4 w-4" />
              {cameraActive ? 'Stop Camera' : 'Use Camera'}
            </button>

            <label className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-sm font-medium bg-white border border-zinc-300 text-zinc-800 hover:bg-stone-50 cursor-pointer">
              <Upload className="h-4 w-4 text-emerald-700" />
              Upload Photo File
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={handleFileSelect}
                className="hidden"
              />
            </label>

            {student.processedPhotoRef && (
              <button
                type="button"
                disabled={saving}
                onClick={handleRevertToOriginal}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-sm font-medium bg-amber-50 border border-amber-300 text-amber-900 hover:bg-amber-100"
              >
                <RotateCcw className="h-4 w-4" />
                Revert to Original
              </button>
            )}
          </div>

          {cameraActive && (
            <div className="bg-zinc-900 rounded-xl p-4 flex flex-col items-center gap-3">
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                className="w-64 h-80 object-cover rounded-lg border-2 border-emerald-400"
              />
              <button
                type="button"
                onClick={captureFromCamera}
                className="px-5 py-2.5 rounded-lg bg-amber-500 text-white font-semibold text-sm hover:bg-amber-600"
              >
                Capture Snapshot
              </button>
            </div>
          )}

          {/* Main Workspace: Passport Cropper + White BG Result */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-start">
            {/* Left: Interactive 35x45 Cropper */}
            <div className="bg-stone-50 border border-zinc-200 rounded-xl p-4 flex flex-col items-center">
              <div className="flex items-center justify-between w-full mb-2">
                <span className="text-xs font-semibold uppercase tracking-wide text-zinc-600">
                  1. Passport Crop (35 × 45 mm)
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setZoom(1);
                    setOffset({ x: 0, y: 0 });
                  }}
                  className="text-xs text-emerald-700 hover:underline flex items-center gap-1"
                >
                  <RefreshCw className="h-3 w-3" /> Reset Crop
                </button>
              </div>

              <div
                className="relative rounded-lg overflow-hidden border-2 border-emerald-600 select-none touch-none bg-zinc-100"
                style={{ width: CROP_W, height: CROP_H, cursor: loadedImage ? 'grab' : 'default' }}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerLeave={handlePointerUp}
              >
                <canvas ref={cropCanvasRef} width={CROP_W} height={CROP_H} className="block" />

                {/* Face-position & eye-line SVG guide */}
                <svg
                  viewBox={`0 0 ${CROP_W} ${CROP_H}`}
                  className="absolute inset-0 pointer-events-none"
                >
                  {/* Eye-line horizontal guide (~44% height) */}
                  <line
                    x1="14"
                    y1={CROP_H * 0.43}
                    x2={CROP_W - 14}
                    y2={CROP_H * 0.43}
                    stroke="#D97706"
                    strokeWidth="1.5"
                    strokeDasharray="6 4"
                  />
                  <text
                    x="18"
                    y={CROP_H * 0.43 - 5}
                    fill="#B45309"
                    fontSize="10"
                    fontWeight="bold"
                  >
                    EYE LINE
                  </text>
                  {/* Oval face position guide */}
                  <ellipse
                    cx={CROP_W / 2}
                    cy={CROP_H * 0.44}
                    rx="72"
                    ry="96"
                    fill="none"
                    stroke={alignment.status === 'centered' ? '#059669' : '#D97706'}
                    strokeWidth="2"
                    strokeDasharray="6 4"
                  />
                </svg>

                {!loadedImage && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center text-zinc-500">
                    <Upload className="h-7 w-7 mb-2 text-zinc-400" />
                    <p className="text-xs font-medium">
                      Capture with camera or upload a student portrait
                    </p>
                  </div>
                )}
              </div>

              {/* Alignment Indicator */}
              <div
                className={`mt-3 w-full px-3 py-2 rounded-lg text-xs font-medium flex items-center gap-2 ${
                  alignment.status === 'centered'
                    ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                    : alignment.status === 'adjust'
                    ? 'bg-amber-50 text-amber-900 border border-amber-200'
                    : 'bg-zinc-100 text-zinc-600'
                }`}
              >
                {alignment.status === 'centered' ? (
                  <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                ) : (
                  <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" />
                )}
                <span>{alignment.label}</span>
              </div>

              {/* Zoom Controls */}
              <div className="mt-3 w-full flex items-center gap-2">
                <ZoomOut className="h-4 w-4 text-zinc-500" />
                <input
                  type="range"
                  min="1"
                  max="2.5"
                  step="0.05"
                  value={zoom}
                  disabled={!loadedImage}
                  onChange={(e) => setZoom(Number(e.target.value))}
                  className="flex-1 accent-emerald-600"
                />
                <ZoomIn className="h-4 w-4 text-zinc-500" />
                <span className="text-xs font-mono text-zinc-600 w-10 text-right">
                  {zoom.toFixed(1)}×
                </span>
              </div>
            </div>

            {/* Right: Processed White-Background Preview */}
            <div className="bg-stone-50 border border-zinc-200 rounded-xl p-4 flex flex-col items-center">
              <div className="flex items-center justify-between w-full mb-2">
                <span className="text-xs font-semibold uppercase tracking-wide text-zinc-600">
                  2. White-Background Portrait
                </span>
                <span className="text-[11px] text-zinc-500">Original preserved separately</span>
              </div>

              <div
                className="rounded-lg border border-zinc-300 bg-white flex items-center justify-center overflow-hidden"
                style={{ width: CROP_W, height: CROP_H }}
              >
                {processingBg ? (
                  <div className="p-6 text-center">
                    <Loader2 className="h-8 w-8 animate-spin text-emerald-600 mx-auto mb-3" />
                    <p className="text-xs font-medium text-zinc-700">{processingStage}</p>
                  </div>
                ) : processedPreviewUrl ? (
                  <img
                    src={processedPreviewUrl}
                    alt="Processed white-background portrait"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="p-6 text-center text-zinc-400">
                    <Wand2 className="h-7 w-7 mx-auto mb-2" />
                    <p className="text-xs">
                      Click “Remove Background (White)” to segment the portrait onto clean white.
                    </p>
                  </div>
                )}
              </div>

              <div className="mt-4 w-full space-y-2">
                <button
                  type="button"
                  disabled={!loadedImage || processingBg || saving}
                  onClick={handleBrowserBgRemoval}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-sm font-semibold bg-amber-500 text-white hover:bg-amber-600 disabled:opacity-50"
                >
                  <Wand2 className="h-4 w-4" />
                  {processingBg ? 'Removing Background...' : 'Remove Background (Browser AI)'}
                </button>

                {serverRemoveBgConfigured && (
                  <button
                    type="button"
                    disabled={!loadedImage || processingBg || saving}
                    onClick={() => handleSave({ useServerRemoveBg: true })}
                    className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg text-sm font-medium bg-white border border-emerald-600 text-emerald-700 hover:bg-emerald-50 disabled:opacity-50"
                  >
                    Process via Server remove.bg & Save
                  </button>
                )}

                <button
                  type="button"
                  disabled={!loadedImage || processingBg || saving}
                  onClick={() => handleSave({ useServerRemoveBg: false })}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-sm font-semibold bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  {saving ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" /> Saving to Storage...
                    </>
                  ) : processedBlob ? (
                    'Save Original + White-BG Photo'
                  ) : (
                    'Save Cropped Original Photo'
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
