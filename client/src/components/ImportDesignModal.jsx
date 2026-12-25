import { useState } from 'react';
import { X, Upload, FileCode2, FilePlus2, AlertTriangle, Loader2 } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { AlertBanner } from './StatusFeedback';

const PRESETS = {
  CR80_LANDSCAPE: { label: 'CR80 Landscape (85.6 × 54 mm)', widthMm: 85.6, heightMm: 54.0 },
  CR80_PORTRAIT: { label: 'CR80 Portrait (54 × 85.6 mm)', widthMm: 54.0, heightMm: 85.6 },
  BADGE_90X60: { label: 'Badge (90 × 60 mm)', widthMm: 90.0, heightMm: 60.0 },
  CUSTOM: { label: 'Custom Size (mm)', widthMm: 85.6, heightMm: 54.0 },
};

export function ImportDesignModal({ initialMode = 'blank', onClose, onCreated }) {
  const [mode, setMode] = useState(initialMode); // 'blank' | 'raster' | 'svg'
  const [name, setName] = useState('');
  const [preset, setPreset] = useState('CR80_LANDSCAPE');
  const [widthMm, setWidthMm] = useState(85.6);
  const [heightMm, setHeightMm] = useState(54.0);
  const [safeMarginMm, setSafeMarginMm] = useState(3.0);
  const [frontFile, setFrontFile] = useState(null);
  const [backFile, setBackFile] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    if (name.trim().length < 2) {
      setError('Enter a template name (at least 2 characters).');
      return;
    }
    if (mode !== 'blank' && !frontFile && !backFile) {
      setError('Select a front and/or back design file to import.');
      return;
    }

    setSubmitting(true);
    try {
      const fd = new FormData();
      fd.append('mode', mode);
      fd.append('name', name.trim());
      fd.append(
        'cardSize',
        JSON.stringify({
          preset,
          widthMm: Number(widthMm),
          heightMm: Number(heightMm),
          safeMarginMm: Number(safeMarginMm),
        })
      );
      if (frontFile) fd.append('frontFile', frontFile);
      if (backFile) fd.append('backFile', backFile);

      const res = await apiRequest('/api/templates/import-design', {
        method: 'POST',
        body: fd,
      });
      onCreated(res);
    } catch (err) {
      setError(err.message || 'Could not create template.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-ink/50 flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-cream border border-ink rounded-2xl max-w-2xl w-full shadow-xl overflow-hidden my-auto">
        <div className="px-5 py-4 border-b border-ink/20 flex items-center justify-between bg-ink/5">
          <div>
            <h2 className="text-lg font-bold text-ink">New Template / Import Design</h2>
            <p className="text-xs text-ink/70">
              Create a new school-scoped card template directly — no existing template selection required.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-1.5 rounded-lg text-ink/70 hover:bg-ink/10"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {error && <AlertBanner type="error" message={error} onClose={() => setError('')} />}

          {/* Mode Tabs */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            {[
              { id: 'blank', label: 'Blank Canvas', icon: FilePlus2 },
              { id: 'raster', label: 'Image Guide (PNG/JPG)', icon: Upload },
              { id: 'svg', label: 'Layered SVG', icon: FileCode2 },
            ].map((tab) => {
              const Icon = tab.icon;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setMode(tab.id);
                    setFrontFile(null);
                    setBackFile(null);
                    setError('');
                  }}
                  className={`flex items-center justify-center gap-2 px-3 py-2.5 rounded-lg border text-xs font-semibold transition-colors ${
                    mode === tab.id
                      ? 'bg-ink text-cream border-ink'
                      : 'bg-cream text-ink border-ink/35 hover:bg-ink/5'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  {tab.label}
                </button>
              );
            })}
          </div>

          {/* Honest Pre-Import Limitation Notices */}
          {mode === 'raster' && (
            <div className="border-2 border-ink bg-cream rounded-xl p-3.5 text-xs text-ink flex items-start gap-2.5">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="font-bold">Important: Flat images are not converted into editable text or logos</p>
                <p className="text-ink/85">
                  Uploading a PNG, JPG, or WebP imports it as a single selectable, locked visual-guide{' '}
                  <code>IMAGE</code> layer. Text and logos baked into that flat image remain part of the image.
                  Use it as a guide to recreate editable text, logo, photo, and student-field layers above it,
                  then hide or remove the guide before final PDF export if needed.
                </p>
              </div>
            </div>
          )}

          {mode === 'svg' && (
            <div className="border border-ink/40 bg-ink/5 rounded-xl p-3.5 text-xs text-ink flex items-start gap-2.5">
              <FileCode2 className="h-4 w-4 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="font-bold">Safe layered SVG import</p>
                <p className="text-ink/85">
                  Supported <code>&lt;text&gt;</code>, <code>&lt;rect&gt;</code>, <code>&lt;circle&gt;</code>,{' '}
                  <code>&lt;ellipse&gt;</code>, <code>&lt;line&gt;</code>, and embedded raster{' '}
                  <code>&lt;image&gt;</code> elements become independent selectable layers. Scripts, event
                  handlers, and external URLs are rejected. If the SVG is flattened or contains unsupported
                  effects (e.g., complex paths/filters), warnings will appear after import.
                </p>
              </div>
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-ink mb-1">
              Template Name *
            </label>
            <input
              type="text"
              required
              minLength={2}
              maxLength={100}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. 2026-27 School Card Design"
              className="w-full px-3 py-2 rounded-lg border border-ink/40 bg-cream text-sm text-ink"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-ink/80 mb-1">Card Size Preset</label>
              <select
                value={preset}
                onChange={(e) => {
                  const key = e.target.value;
                  setPreset(key);
                  if (key !== 'CUSTOM') {
                    setWidthMm(PRESETS[key].widthMm);
                    setHeightMm(PRESETS[key].heightMm);
                  }
                }}
                className="w-full px-3 py-2 rounded-lg border border-ink/35 bg-cream text-sm text-ink"
              >
                {Object.entries(PRESETS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-ink/80 mb-1">Width (mm)</label>
              <input
                type="number"
                step="0.1"
                min="30"
                max="210"
                value={widthMm}
                onChange={(e) => {
                  setPreset('CUSTOM');
                  setWidthMm(Number(e.target.value));
                }}
                className="w-full px-2.5 py-2 rounded-lg border border-ink/35 bg-cream text-sm text-ink"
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
                onChange={(e) => {
                  setPreset('CUSTOM');
                  setHeightMm(Number(e.target.value));
                }}
                className="w-full px-2.5 py-2 rounded-lg border border-ink/35 bg-cream text-sm text-ink"
              />
            </div>
          </div>

          <div className="max-w-[160px]">
            <label className="block text-xs font-medium text-ink/80 mb-1">Safe Margin (mm)</label>
            <input
              type="number"
              step="0.5"
              min="1"
              max="10"
              value={safeMarginMm}
              onChange={(e) => setSafeMarginMm(Number(e.target.value))}
              className="w-full px-2.5 py-2 rounded-lg border border-ink/35 bg-cream text-sm text-ink"
            />
          </div>

          {mode !== 'blank' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <label className="border-2 border-dashed border-ink/35 hover:border-ink rounded-xl p-4 flex flex-col items-center text-center cursor-pointer transition-colors">
                <Upload className="h-6 w-6 text-ink mb-1.5" />
                <span className="text-xs font-bold text-ink">Front Side File</span>
                <span className="text-[11px] text-ink/70 mt-0.5 break-all">
                  {frontFile
                    ? frontFile.name
                    : mode === 'svg'
                    ? 'Select .svg file (optional if back set)'
                    : 'PNG, JPG, or WebP (max 5 MB)'}
                </span>
                <input
                  type="file"
                  accept={mode === 'svg' ? '.svg,image/svg+xml' : 'image/png,image/jpeg,image/webp'}
                  onChange={(e) => setFrontFile(e.target.files?.[0] || null)}
                  className="hidden"
                />
              </label>

              <label className="border-2 border-dashed border-ink/35 hover:border-ink rounded-xl p-4 flex flex-col items-center text-center cursor-pointer transition-colors">
                <Upload className="h-6 w-6 text-ink mb-1.5" />
                <span className="text-xs font-bold text-ink">Back Side File</span>
                <span className="text-[11px] text-ink/70 mt-0.5 break-all">
                  {backFile
                    ? backFile.name
                    : mode === 'svg'
                    ? 'Select .svg file (optional if front set)'
                    : 'PNG, JPG, or WebP (max 5 MB)'}
                </span>
                <input
                  type="file"
                  accept={mode === 'svg' ? '.svg,image/svg+xml' : 'image/png,image/jpeg,image/webp'}
                  onChange={(e) => setBackFile(e.target.files?.[0] || null)}
                  className="hidden"
                />
              </label>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-3 border-t border-ink/20">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg border border-ink/35 text-sm font-medium text-ink hover:bg-ink/5"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-2 px-5 py-2 rounded-lg bg-ink text-cream text-sm font-semibold hover:opacity-90 disabled:opacity-50"
            >
              {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
              {mode === 'blank' ? 'Create Blank Template' : 'Import & Create Template'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
