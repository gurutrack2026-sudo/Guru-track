import { useEffect, useState } from 'react';
import {
  X,
  Upload,
  AlertTriangle,
  CheckCircle2,
  Loader2,
  RotateCcw,
  Trash2,
  ArrowRight,
  Cpu,
  Eye,
  EyeOff,
} from 'lucide-react';
import { apiRequest, resolveApiAssetUrl } from '../lib/api';

const CARD_SIZE_PRESETS = {
  CR80_LANDSCAPE: { label: 'CR80 Landscape (85.6 × 54 mm)', widthMm: 85.6, heightMm: 54.0 },
  CR80_PORTRAIT: { label: 'CR80 Portrait (54 × 85.6 mm)', widthMm: 54.0, heightMm: 85.6 },
  BADGE_90X60: { label: 'Badge (90 × 60 mm)', widthMm: 90.0, heightMm: 60.0 },
  CUSTOM: { label: 'Custom Size (mm)', widthMm: 85.6, heightMm: 54.0 },
};

const ACTION_OPTIONS = [
  { value: 'field', label: 'Student Field' },
  { value: 'custom_field', label: 'Custom Field Key' },
  { value: 'school_name', label: 'School Name (Live)' },
  { value: 'school_logo', label: 'School Logo (Live)' },
  { value: 'student_photo', label: 'Student Photo Frame' },
  { value: 'image_asset', label: 'Extracted Image / Stamp / Sign' },
  { value: 'static_text', label: 'Static Text Label' },
  { value: 'ignore', label: 'Ignore (Do not print)' },
];

function confidenceBadge(score) {
  const pct = Math.round((Number(score) || 0) * 100);
  if (pct >= 85) return { label: `High (${pct}%)`, cls: 'bg-ink text-cream' };
  if (pct >= 60) return { label: `Review (${pct}%)`, cls: 'border border-ink bg-cream text-ink' };
  return { label: `Low (${pct}%)`, cls: 'border border-dashed border-ink bg-ink/10 text-ink' };
}

function serializeDetectionsForPatch(detections) {
  return (detections || []).map((d) => ({
    id: d.id,
    side: d.side,
    kind: d.kind,
    rawText: d.rawText || '',
    confidence: Number(d.confidence ?? 0.5),
    bboxMm: {
      xMm: Number(d.bboxMm?.xMm ?? 0),
      yMm: Number(d.bboxMm?.yMm ?? 0),
      widthMm: Math.max(2, Number(d.bboxMm?.widthMm ?? 10)),
      heightMm: Math.max(2, Number(d.bboxMm?.heightMm ?? 5)),
    },
    proposedAction: d.proposedAction,
    proposedFieldKey: d.proposedFieldKey || '',
    label: d.label || '',
    isPlaceholder: Boolean(d.isPlaceholder),
    needsReview: Boolean(d.needsReview),
    extractedAssetRef: d.extractedAssetRef || '',
  }));
}

export function DesignAnalysisWizard({
  initialDraft = null,
  workerStatus = null,
  fieldDefinitions = [],
  onClose,
  onConverted,
  onDraftChanged,
}) {
  const [draft, setDraft] = useState(initialDraft);
  const [reviewSide, setReviewSide] = useState('front');

  // Upload step state
  const [name, setName] = useState('');
  const [sourceType, setSourceType] = useState('pdf'); // 'pdf' | 'images' | 'svg'
  const [preset, setPreset] = useState('CR80_LANDSCAPE');
  const [widthMm, setWidthMm] = useState(85.6);
  const [heightMm, setHeightMm] = useState(54.0);
  const [page0Side, setPage0Side] = useState('front');
  const [page1Side, setPage1Side] = useState('back');
  const [frontFile, setFrontFile] = useState(null);
  const [backFile, setBackFile] = useState(null);
  const [frontPreviewLocal, setFrontPreviewLocal] = useState('');
  const [backPreviewLocal, setBackPreviewLocal] = useState('');

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    if (!frontFile || sourceType === 'pdf') {
      setFrontPreviewLocal('');
      return;
    }
    const url = URL.createObjectURL(frontFile);
    setFrontPreviewLocal(url);
    return () => URL.revokeObjectURL(url);
  }, [frontFile, sourceType]);

  useEffect(() => {
    if (!backFile || sourceType === 'pdf') {
      setBackPreviewLocal('');
      return;
    }
    const url = URL.createObjectURL(backFile);
    setBackPreviewLocal(url);
    return () => URL.revokeObjectURL(url);
  }, [backFile, sourceType]);

  const activeFields = (fieldDefinitions || []).filter((f) => !f.archived);

  const handlePresetChange = (nextPreset) => {
    setPreset(nextPreset);
    if (nextPreset !== 'CUSTOM') {
      setWidthMm(CARD_SIZE_PRESETS[nextPreset].widthMm);
      setHeightMm(CARD_SIZE_PRESETS[nextPreset].heightMm);
    }
  };

  const handleAnalyzeSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setNotice('');
    if (name.trim().length < 2) {
      setError('Enter a template name (at least 2 characters).');
      return;
    }
    if (!frontFile && !backFile) {
      setError(
        sourceType === 'pdf'
          ? 'Please select a PDF file to analyze.'
          : 'Please select a front and/or back design file.'
      );
      return;
    }

    setBusy(true);
    try {
      const fd = new FormData();
      fd.append('name', name.trim());
      fd.append(
        'cardSize',
        JSON.stringify({
          preset,
          widthMm: Number(widthMm),
          heightMm: Number(heightMm),
          safeMarginMm: 3,
        })
      );
      fd.append(
        'pageSideMap',
        JSON.stringify({
          page0: page0Side,
          page1: page1Side,
        })
      );
      if (frontFile) fd.append('frontFile', frontFile);
      if (sourceType !== 'pdf' && backFile) fd.append('backFile', backFile);

      const res = await apiRequest('/api/templates/drafts', {
        method: 'POST',
        body: fd,
      });
      setDraft(res.draft);
      setReviewSide('front');
      setNotice('Analysis finished. Review every detected layer before converting to a draft template.');
      onDraftChanged?.();
    } catch (err) {
      setError(err.message || 'Design analysis failed.');
    } finally {
      setBusy(false);
    }
  };

  const updateDetection = (detId, patch) => {
    setDraft((prev) => ({
      ...prev,
      detections: (prev.detections || []).map((d) =>
        d.id === detId ? { ...d, ...patch } : d
      ),
    }));
  };

  const handleSaveDraft = async () => {
    if (!draft) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const res = await apiRequest(`/api/templates/drafts/${draft._id}`, {
        method: 'PATCH',
        body: {
          name: draft.name,
          pageSideMap: draft.pageSideMap,
          backgroundMode: draft.backgroundMode,
          detections: serializeDetectionsForPatch(draft.detections),
        },
      });
      setDraft(res.draft);
      setNotice('Draft review changes saved.');
      onDraftChanged?.();
    } catch (err) {
      setError(err.message || 'Failed to save draft changes.');
    } finally {
      setBusy(false);
    }
  };

  const handleRetry = async () => {
    if (!draft) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const res = await apiRequest(`/api/templates/drafts/${draft._id}/retry`, {
        method: 'POST',
      });
      setDraft(res.draft);
      setNotice('Re-ran local design analysis.');
      onDraftChanged?.();
    } catch (err) {
      setError(err.message || 'Retry failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleDiscard = async () => {
    if (!draft) return;
    setBusy(true);
    setError('');
    try {
      await apiRequest(`/api/templates/drafts/${draft._id}`, { method: 'DELETE' });
      onDraftChanged?.();
      onClose();
    } catch (err) {
      setError(err.message || 'Failed to discard draft.');
    } finally {
      setBusy(false);
    }
  };

  const handleConvert = async () => {
    if (!draft) return;
    setBusy(true);
    setError('');
    try {
      // Save any pending edits in review state first
      await apiRequest(`/api/templates/drafts/${draft._id}`, {
        method: 'PATCH',
        body: {
          name: draft.name,
          pageSideMap: draft.pageSideMap,
          backgroundMode: draft.backgroundMode,
          detections: serializeDetectionsForPatch(draft.detections),
        },
      });
      const res = await apiRequest(`/api/templates/drafts/${draft._id}/convert`, {
        method: 'POST',
      });
      onDraftChanged?.();
      onConverted?.(res.template, draft.warnings || []);
    } catch (err) {
      setError(err.message || 'Failed to convert draft into template.');
    } finally {
      setBusy(false);
    }
  };

  const sideDetections = (draft?.detections || []).filter((d) => d.side === reviewSide);
  const sidePreviewUrl = draft?.previewUrls?.[reviewSide]
    ? resolveApiAssetUrl(draft.previewUrls[reviewSide])
    : '';
  const sideBgMode = draft?.backgroundMode?.[reviewSide] || 'guide';
  const cardW = draft?.cardSize?.widthMm || 85.6;
  const cardH = draft?.cardSize?.heightMm || 54.0;
  const previewScale = Math.min(340 / cardW, 240 / cardH);

  return (
    <div className="fixed inset-0 z-50 bg-ink/60 flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-cream border-2 border-ink rounded-2xl w-full max-w-5xl max-h-[92vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-ink/20 flex items-center justify-between gap-3 shrink-0">
          <div>
            <h2 className="text-lg font-bold text-ink">
              {draft
                ? `Review Analysis Draft: ${draft.name}`
                : 'Analyze & Import Card Design (Local / Private)'}
            </h2>
            <p className="text-xs text-ink/70">
              All processing stays inside your server — zero external AI APIs or cloud keys. AI drafts never auto-activate.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close wizard"
            className="p-2 rounded-lg border border-ink/25 hover:bg-ink/10 text-ink"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-4">
          {/* Worker status banner */}
          {workerStatus && (
            <div className="border border-ink/30 rounded-xl p-3 bg-ink/5 flex items-start gap-2.5 text-xs text-ink">
              <Cpu className="h-4 w-4 shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <p className="font-bold">
                  Local OCR Worker:{' '}
                  {workerStatus.online
                    ? workerStatus.ocrReady
                      ? 'Online (RapidOCR + PyMuPDF)'
                      : 'Online (Vector PDF only; OCR degraded)'
                    : 'Offline (built-in SVG / selectable PDF / manual guide mode active)'}
                </p>
                <p className="text-ink/80">{workerStatus.message}</p>
              </div>
            </div>
          )}

          {error && (
            <div className="border border-ink bg-ink/10 rounded-lg px-3 py-2 text-xs text-ink flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {notice && (
            <div className="border border-ink/30 bg-ink/5 rounded-lg px-3 py-2 text-xs text-ink flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>{notice}</span>
            </div>
          )}

          {!draft ? (
            /* Step 1: Upload & configure */
            <form onSubmit={handleAnalyzeSubmit} className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-ink mb-1">
                    Template Name
                  </label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. Holly Faith 2026-27 Card"
                    className="w-full px-3 py-2 rounded-lg border border-ink/35 bg-cream text-sm text-ink"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-ink mb-1">
                    Card Size Preset
                  </label>
                  <select
                    value={preset}
                    onChange={(e) => handlePresetChange(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-ink/35 bg-cream text-sm text-ink"
                  >
                    {Object.entries(CARD_SIZE_PRESETS).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {preset === 'CUSTOM' && (
                <div className="grid grid-cols-2 gap-3 max-w-sm">
                  <div>
                    <label className="block text-xs font-medium text-ink/80 mb-1">Width (mm)</label>
                    <input
                      type="number"
                      step="0.1"
                      min="30"
                      max="210"
                      value={widthMm}
                      onChange={(e) => setWidthMm(Number(e.target.value))}
                      className="w-full px-2.5 py-1.5 rounded border border-ink/35 bg-cream text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-ink/80 mb-1">Height (mm)</label>
                    <input
                      type="number"
                      step="0.1"
                      min="30"
                      max="297"
                      value={heightMm}
                      onChange={(e) => setHeightMm(Number(e.target.value))}
                      className="w-full px-2.5 py-1.5 rounded border border-ink/35 bg-cream text-xs"
                    />
                  </div>
                </div>
              )}

              <div>
                <p className="text-xs font-semibold text-ink mb-2">Source Format</p>
                <div className="flex flex-wrap gap-2">
                  {[
                    { id: 'pdf', label: 'Two-Page PDF' },
                    { id: 'images', label: 'Front / Back Images (PNG, JPG, WebP)' },
                    { id: 'svg', label: 'Layered SVG Files' },
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        setSourceType(opt.id);
                        setFrontFile(null);
                        setBackFile(null);
                      }}
                      className={`px-3.5 py-2 rounded-lg border text-xs font-semibold ${
                        sourceType === opt.id
                          ? 'bg-ink text-cream border-ink'
                          : 'bg-cream text-ink border-ink/30 hover:bg-ink/5'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="border border-ink/25 rounded-xl p-3 bg-ink/5 text-xs text-ink/85 space-y-1">
                <p className="font-semibold">Privacy &amp; Safety Reminder</p>
                <p>
                  Upload a blank or redacted card design whenever possible. Sample student names, admission numbers, phone numbers, and helper placeholders (like &ldquo;Student full name&rdquo;) are never copied into student records.
                </p>
              </div>

              {sourceType === 'pdf' ? (
                <div className="space-y-3 border border-ink/20 rounded-xl p-4">
                  <label className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-ink bg-cream text-xs font-semibold text-ink cursor-pointer hover:bg-ink/5">
                    <Upload className="h-4 w-4" />
                    {frontFile ? `Selected: ${frontFile.name}` : 'Choose 1- or 2-page PDF (max 10 MB)'}
                    <input
                      type="file"
                      accept="application/pdf,.pdf"
                      onChange={(e) => setFrontFile(e.target.files?.[0] || null)}
                      className="hidden"
                    />
                  </label>
                  <div className="grid grid-cols-2 gap-3 max-w-md pt-2">
                    <div>
                      <label className="block text-[11px] font-medium text-ink/80 mb-1">
                        Page 1 represents:
                      </label>
                      <select
                        value={page0Side}
                        onChange={(e) => setPage0Side(e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded border border-ink/35 bg-cream text-xs"
                      >
                        <option value="front">Front Side</option>
                        <option value="back">Back Side</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-ink/80 mb-1">
                        Page 2 represents:
                      </label>
                      <select
                        value={page1Side}
                        onChange={(e) => setPage1Side(e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded border border-ink/35 bg-cream text-xs"
                      >
                        <option value="back">Back Side</option>
                        <option value="front">Front Side</option>
                      </select>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="border border-ink/20 rounded-xl p-4 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-ink">File 1 Side:</span>
                      <select
                        value={page0Side}
                        onChange={(e) => setPage0Side(e.target.value)}
                        className="px-2 py-1 rounded border border-ink/35 bg-cream text-xs"
                      >
                        <option value="front">Front</option>
                        <option value="back">Back</option>
                      </select>
                    </div>
                    <label className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-ink/40 bg-cream text-xs font-semibold text-ink cursor-pointer hover:bg-ink/5">
                      <Upload className="h-3.5 w-3.5" />
                      {frontFile ? frontFile.name : `Choose ${sourceType === 'svg' ? '.svg' : 'PNG/JPG/WebP'}`}
                      <input
                        type="file"
                        accept={
                          sourceType === 'svg'
                            ? 'image/svg+xml,.svg'
                            : 'image/png,image/jpeg,image/webp'
                        }
                        onChange={(e) => setFrontFile(e.target.files?.[0] || null)}
                        className="hidden"
                      />
                    </label>
                    {frontPreviewLocal && (
                      <img
                        src={frontPreviewLocal}
                        alt="Original file 1 preview"
                        className="max-h-40 rounded border border-ink/20 object-contain"
                      />
                    )}
                  </div>

                  <div className="border border-ink/20 rounded-xl p-4 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-ink">File 2 Side (optional):</span>
                      <select
                        value={page1Side}
                        onChange={(e) => setPage1Side(e.target.value)}
                        className="px-2 py-1 rounded border border-ink/35 bg-cream text-xs"
                      >
                        <option value="back">Back</option>
                        <option value="front">Front</option>
                      </select>
                    </div>
                    <label className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-ink/40 bg-cream text-xs font-semibold text-ink cursor-pointer hover:bg-ink/5">
                      <Upload className="h-3.5 w-3.5" />
                      {backFile ? backFile.name : `Choose ${sourceType === 'svg' ? '.svg' : 'PNG/JPG/WebP'}`}
                      <input
                        type="file"
                        accept={
                          sourceType === 'svg'
                            ? 'image/svg+xml,.svg'
                            : 'image/png,image/jpeg,image/webp'
                        }
                        onChange={(e) => setBackFile(e.target.files?.[0] || null)}
                        className="hidden"
                      />
                    </label>
                    {backPreviewLocal && (
                      <img
                        src={backPreviewLocal}
                        alt="Original file 2 preview"
                        className="max-h-40 rounded border border-ink/20 object-contain"
                      />
                    )}
                  </div>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-ink/20">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-lg border border-ink/35 text-xs font-semibold text-ink hover:bg-ink/5"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-ink text-cream text-xs font-semibold hover:opacity-90 disabled:opacity-50"
                >
                  {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ArrowRight className="h-3.5 w-3.5" />}
                  Upload &amp; Analyze Locally
                </button>
              </div>
            </form>
          ) : (
            /* Step 2: Review detections, side-by-side preview, and convert */
            <div className="space-y-4">
              {/* Draft metadata & status */}
              <div className="flex flex-wrap items-center justify-between gap-3 border border-ink/20 rounded-xl p-3 bg-cream">
                <div className="space-y-0.5 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="px-2 py-0.5 rounded bg-ink text-cream font-bold text-[10px]">
                      STATUS: {draft.status}
                    </span>
                    <span className="px-2 py-0.5 rounded border border-ink/40 font-semibold text-[10px]">
                      ENGINE: {draft.analyzerMode}
                    </span>
                    <span className="text-ink/70">
                      {cardW} × {cardH} mm • {(draft.detections || []).length} total detection(s)
                    </span>
                  </div>
                  {draft.analyzerMessage && (
                    <p className="text-ink/80">{draft.analyzerMessage}</p>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleRetry}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-ink/35 text-xs font-semibold text-ink hover:bg-ink/5"
                  >
                    <RotateCcw className="h-3.5 w-3.5" /> Retry Analysis
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleDiscard}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-ink/50 text-xs font-semibold text-ink hover:bg-ink/10"
                  >
                    <Trash2 className="h-3.5 w-3.5" /> Discard Draft
                  </button>
                </div>
              </div>

              {(draft.warnings || []).length > 0 && (
                <div className="border-2 border-ink rounded-xl p-3 space-y-1 text-xs text-ink">
                  <p className="font-bold flex items-center gap-1.5">
                    <AlertTriangle className="h-4 w-4 shrink-0" />
                    Analysis Warnings ({draft.warnings.length})
                  </p>
                  <ul className="list-disc pl-5 space-y-0.5 text-ink/85">
                    {draft.warnings.map((w, i) => (
                      <li key={i}>{w}</li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Side selector & background guide toggle */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="inline-flex rounded-lg border border-ink/30 p-0.5">
                  {['front', 'back'].map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => setReviewSide(s)}
                      className={`px-3.5 py-1.5 rounded-md text-xs font-semibold capitalize ${
                        reviewSide === s ? 'bg-ink text-cream' : 'text-ink/80 hover:bg-ink/5'
                      }`}
                    >
                      {s} Side ({(draft.detections || []).filter((d) => d.side === s).length})
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() =>
                    setDraft((prev) => ({
                      ...prev,
                      backgroundMode: {
                        ...(prev.backgroundMode || { front: 'guide', back: 'guide' }),
                        [reviewSide]: sideBgMode === 'guide' ? 'hide' : 'guide',
                      },
                    }))
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-ink text-xs font-semibold text-ink hover:bg-ink/5"
                >
                  {sideBgMode === 'guide' ? (
                    <>
                      <Eye className="h-3.5 w-3.5" /> Original kept as locked visual guide
                    </>
                  ) : (
                    <>
                      <EyeOff className="h-3.5 w-3.5" /> Original guide hidden on export
                    </>
                  )}
                </button>
              </div>

              {/* Side-by-side preview */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="border border-ink/25 rounded-xl p-3 space-y-2">
                  <p className="text-xs font-bold text-ink">
                    Original ({reviewSide.toUpperCase()})
                  </p>
                  <div className="flex items-center justify-center bg-ink/5 rounded-lg p-3 min-h-[180px]">
                    {sidePreviewUrl ? (
                      <img
                        src={sidePreviewUrl}
                        alt={`Original ${reviewSide} design`}
                        className="border border-ink/30 object-contain"
                        style={{
                          maxWidth: `${cardW * previewScale}px`,
                          maxHeight: `${cardH * previewScale}px`,
                        }}
                      />
                    ) : (
                      <p className="text-xs text-ink/70 text-center px-4">
                        No raster preview stored for this side (PDF page rendering requires local ai-worker/).
                      </p>
                    )}
                  </div>
                </div>

                <div className="border border-ink/25 rounded-xl p-3 space-y-2">
                  <p className="text-xs font-bold text-ink">
                    Reconstructed Draft Overlay ({reviewSide.toUpperCase()})
                  </p>
                  <div className="flex items-center justify-center bg-ink/5 rounded-lg p-3 min-h-[180px]">
                    <div
                      className="relative border border-ink bg-cream overflow-hidden"
                      style={{
                        width: `${cardW * previewScale}px`,
                        height: `${cardH * previewScale}px`,
                      }}
                    >
                      {sideBgMode === 'guide' && sidePreviewUrl && (
                        <img
                          src={sidePreviewUrl}
                          alt=""
                          className="absolute inset-0 w-full h-full object-cover opacity-25 pointer-events-none"
                        />
                      )}
                      {sideDetections
                        .filter((d) => d.proposedAction !== 'ignore')
                        .map((d) => (
                          <div
                            key={d.id}
                            title={`${d.proposedAction}: ${d.proposedFieldKey || d.rawText || d.label}`}
                            className="absolute border border-ink bg-cream/80 text-[8px] leading-tight text-ink font-semibold overflow-hidden px-0.5 truncate"
                            style={{
                              left: `${d.bboxMm.xMm * previewScale}px`,
                              top: `${d.bboxMm.yMm * previewScale}px`,
                              width: `${d.bboxMm.widthMm * previewScale}px`,
                              height: `${d.bboxMm.heightMm * previewScale}px`,
                            }}
                          >
                            {d.proposedAction === 'field' || d.proposedAction === 'custom_field'
                              ? `[${d.proposedFieldKey || 'field'}]`
                              : d.proposedAction === 'student_photo'
                              ? 'PHOTO'
                              : d.proposedAction === 'school_logo'
                              ? 'LOGO'
                              : d.proposedAction === 'school_name'
                              ? 'SCHOOL NAME'
                              : d.proposedAction === 'image_asset'
                              ? 'IMG'
                              : d.rawText || d.label}
                          </div>
                        ))}
                    </div>
                  </div>
                </div>
              </div>

              {/* Detections mapping table */}
              <div className="border border-ink/25 rounded-xl overflow-hidden">
                <div className="px-3 py-2 bg-ink/5 border-b border-ink/20 text-xs font-bold text-ink">
                  Detected Elements — {reviewSide.toUpperCase()} Side
                </div>
                {sideDetections.length === 0 ? (
                  <p className="p-4 text-xs text-ink/70 text-center">
                    No elements detected on the {reviewSide} side. You can still convert this draft and add editable layers manually in the Card Designer.
                  </p>
                ) : (
                  <div className="overflow-x-auto max-h-64 overflow-y-auto">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead className="bg-ink/5 border-b border-ink/15 text-[11px] font-semibold text-ink/80">
                        <tr>
                          <th className="px-3 py-2">Detected Content</th>
                          <th className="px-3 py-2">Confidence</th>
                          <th className="px-3 py-2">Side</th>
                          <th className="px-3 py-2">Convert As</th>
                          <th className="px-3 py-2">Target Field Key</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-ink/10">
                        {sideDetections.map((det) => {
                          const conf = confidenceBadge(det.confidence);
                          return (
                            <tr key={det.id} className={det.proposedAction === 'ignore' ? 'opacity-55' : ''}>
                              <td className="px-3 py-2 max-w-[200px]">
                                <div className="flex items-center gap-2">
                                  {det.extractedAssetUrl && (
                                    <img
                                      src={resolveApiAssetUrl(det.extractedAssetUrl)}
                                      alt={det.label || 'Crop'}
                                      className="h-8 w-8 rounded border border-ink/25 object-contain shrink-0 bg-cream"
                                    />
                                  )}
                                  <div className="min-w-0">
                                    <p className="font-semibold text-ink truncate">
                                      {det.rawText || det.label || det.kind}
                                    </p>
                                    {det.isPlaceholder && (
                                      <p className="text-[10px] text-ink/70">
                                        Placeholder detected (never printed literally)
                                      </p>
                                    )}
                                  </div>
                                </div>
                              </td>
                              <td className="px-3 py-2 whitespace-nowrap">
                                <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${conf.cls}`}>
                                  {conf.label}
                                </span>
                              </td>
                              <td className="px-3 py-2">
                                <select
                                  value={det.side}
                                  onChange={(e) => updateDetection(det.id, { side: e.target.value })}
                                  className="px-1.5 py-1 rounded border border-ink/30 bg-cream text-[11px]"
                                >
                                  <option value="front">front</option>
                                  <option value="back">back</option>
                                </select>
                              </td>
                              <td className="px-3 py-2">
                                <select
                                  value={det.proposedAction}
                                  onChange={(e) =>
                                    updateDetection(det.id, {
                                      proposedAction: e.target.value,
                                      needsReview: false,
                                    })
                                  }
                                  className="px-1.5 py-1 rounded border border-ink/30 bg-cream text-[11px]"
                                >
                                  {ACTION_OPTIONS.filter(
                                    (o) => o.value !== 'image_asset' || Boolean(det.extractedAssetRef)
                                  ).map((o) => (
                                    <option key={o.value} value={o.value}>
                                      {o.label}
                                    </option>
                                  ))}
                                </select>
                              </td>
                              <td className="px-3 py-2">
                                {det.proposedAction === 'field' ? (
                                  <select
                                    value={det.proposedFieldKey || ''}
                                    onChange={(e) =>
                                      updateDetection(det.id, {
                                        proposedFieldKey: e.target.value,
                                        needsReview: false,
                                      })
                                    }
                                    className="px-1.5 py-1 rounded border border-ink/30 bg-cream text-[11px]"
                                  >
                                    <option value="">Select field...</option>
                                    {activeFields.map((f) => (
                                      <option key={f.key} value={f.key}>
                                        {f.label || f.key} ({f.key})
                                      </option>
                                    ))}
                                  </select>
                                ) : det.proposedAction === 'custom_field' ? (
                                  <input
                                    type="text"
                                    value={det.proposedFieldKey || ''}
                                    onChange={(e) =>
                                      updateDetection(det.id, {
                                        proposedFieldKey: e.target.value.replace(/[^a-zA-Z0-9_]/g, ''),
                                      })
                                    }
                                    placeholder="customFieldKey"
                                    className="w-32 px-1.5 py-1 rounded border border-ink/30 bg-cream text-[11px]"
                                  />
                                ) : (
                                  <span className="text-ink/50">—</span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Footer actions */}
              <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-ink/20">
                <p className="text-[11px] text-ink/70">
                  Converting creates an editable <strong>DRAFT</strong> template — it will not replace your active template until you review and click &ldquo;Set as Active&rdquo;.
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleSaveDraft}
                    className="px-3.5 py-2 rounded-lg border border-ink/40 text-xs font-semibold text-ink hover:bg-ink/5"
                  >
                    Save Draft Changes
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleConvert}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-ink text-cream text-xs font-semibold hover:opacity-90 disabled:opacity-50"
                  >
                    {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                    Convert to Editable Draft Template
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
