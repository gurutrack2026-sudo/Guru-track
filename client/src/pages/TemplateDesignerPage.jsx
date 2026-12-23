import { useEffect, useState } from 'react';
import {
  Save,
  Copy,
  CheckCircle2,
  Plus,
  Upload,
  Trash2,
  AlertTriangle,
  Eye,
  EyeOff,
  Loader2,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { AlertBanner, LoadingState } from '../components/StatusFeedback';
import {
  CardPreviewCanvas,
  detectTemplateWarnings,
} from '../components/CardPreviewCanvas';

const SAMPLE_PREVIEW_STUDENT = {
  fullName: 'Aarav Nitin Kulkarni',
  admissionNumber: 'HF-1001',
  className: 'Standard 5',
  division: 'A',
  rollNumber: '01',
  dateOfBirth: '2015-04-12',
  bloodGroup: 'O+',
  mobileNumber: '9822011001',
  address: '14 Ganesh Nagar, Bharadi',
  academicYear: '2026-27',
};

const CARD_SIZE_PRESETS = {
  CR80_LANDSCAPE: { label: 'CR80 Landscape (85.6 × 54 mm)', widthMm: 85.6, heightMm: 54.0 },
  CR80_PORTRAIT: { label: 'CR80 Portrait (54 × 85.6 mm)', widthMm: 54.0, heightMm: 85.6 },
  BADGE_90X60: { label: 'Event / ID Badge (90 × 60 mm)', widthMm: 90.0, heightMm: 60.0 },
  CUSTOM: { label: 'Custom Size (mm)', widthMm: 85.6, heightMm: 54.0 },
};

const STUDENT_FIELD_KEYS = [
  { key: 'fullName', defaultLabel: 'Name' },
  { key: 'admissionNumber', defaultLabel: 'Adm. No' },
  { key: 'classDivision', defaultLabel: 'Class' },
  { key: 'rollNumber', defaultLabel: 'Roll No' },
  { key: 'dateOfBirth', defaultLabel: 'DOB' },
  { key: 'bloodGroup', defaultLabel: 'Blood' },
  { key: 'mobileNumber', defaultLabel: 'Mobile' },
  { key: 'address', defaultLabel: 'Address' },
  { key: 'academicYear', defaultLabel: 'Session' },
];

export function TemplateDesignerPage() {
  const { user, school } = useAuth();
  const [templates, setTemplates] = useState([]);
  const [activeTemplateId, setActiveTemplateId] = useState(null);
  const [selectedId, setSelectedId] = useState(null);
  const [draft, setDraft] = useState(null);
  const [side, setSide] = useState('front');
  const [selectedElementId, setSelectedElementId] = useState(null);
  const [showSafeMargins, setShowSafeMargins] = useState(true);
  const [previewStudent, setPreviewStudent] = useState(SAMPLE_PREVIEW_STUDENT);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const loadTemplates = async (preferredId) => {
    setLoading(true);
    setError('');
    try {
      const [tplRes, stuRes] = await Promise.all([
        apiRequest('/api/templates'),
        apiRequest('/api/students?limit=1&cardStatus=READY').catch(() => ({ students: [] })),
      ]);
      const list = tplRes.templates || [];
      setTemplates(list);
      setActiveTemplateId(tplRes.activeTemplateId);
      if (stuRes.students?.[0]) {
        setPreviewStudent(stuRes.students[0]);
      }

      const pickId = preferredId || selectedId || tplRes.activeTemplateId || list[0]?._id;
      const found = list.find((t) => t._id === pickId) || list[0];
      if (found) {
        setSelectedId(found._id);
        setDraft(structuredClone(found));
      }
    } catch (err) {
      setError(err.message || 'Failed to load templates.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadTemplates();
  }, []);

  if (loading || !draft) return <LoadingState message="Loading ID card designer..." />;

  const listKey = side === 'front' ? 'frontElements' : 'backElements';
  const currentElements = draft[listKey] || [];
  const selectedElement = currentElements.find((e) => e.id === selectedElementId) || null;
  const warnings = detectTemplateWarnings(draft, side, previewStudent);

  const selectTemplate = (id) => {
    const found = templates.find((t) => t._id === id);
    if (found) {
      setSelectedId(found._id);
      setDraft(structuredClone(found));
      setSelectedElementId(null);
      setError('');
      setSuccess('');
    }
  };

  const updateElement = (elId, patch) => {
    setDraft((prev) => ({
      ...prev,
      [listKey]: (prev[listKey] || []).map((el) =>
        el.id === elId ? { ...el, ...patch } : el
      ),
    }));
  };

  const addElement = (kind, fieldKey = '') => {
    const id = `el-${Date.now().toString(36)}`;
    let newEl;
    if (kind === 'FIELD') {
      const def = STUDENT_FIELD_KEYS.find((f) => f.key === fieldKey) || STUDENT_FIELD_KEYS[0];
      newEl = {
        id,
        type: 'FIELD',
        fieldKey: def.key,
        label: def.defaultLabel,
        showLabel: true,
        text: '',
        visible: true,
        xMm: 5,
        yMm: 15,
        widthMm: 45,
        heightMm: 5,
        fontSizePt: 7.5,
        fontWeight: 'normal',
        color: draft.theme?.textColor || '#18181B',
        backgroundColor: '',
        align: 'left',
        borderRadiusMm: 0,
        zIndex: 4,
      };
    } else if (kind === 'CUSTOM_TEXT') {
      newEl = {
        id,
        type: 'CUSTOM_TEXT',
        label: 'Custom Text',
        showLabel: false,
        text: 'Custom Label',
        visible: true,
        xMm: 5,
        yMm: 35,
        widthMm: 40,
        heightMm: 5,
        fontSizePt: 7,
        fontWeight: 'bold',
        color: draft.theme?.primaryColor || '#059669',
        backgroundColor: '',
        align: 'left',
        borderRadiusMm: 0,
        zIndex: 4,
      };
    } else if (kind === 'SCHOOL_LOGO') {
      newEl = {
        id,
        type: 'SCHOOL_LOGO',
        label: 'School Logo',
        showLabel: false,
        text: '',
        visible: true,
        xMm: 4,
        yMm: 4,
        widthMm: 9,
        heightMm: 9,
        borderRadiusMm: 1.5,
        zIndex: 4,
      };
    }
    if (!newEl) return;
    setDraft((prev) => ({
      ...prev,
      [listKey]: [...(prev[listKey] || []), newEl],
    }));
    setSelectedElementId(id);
  };

  const removeElement = (elId) => {
    setDraft((prev) => ({
      ...prev,
      [listKey]: (prev[listKey] || []).filter((e) => e.id !== elId),
    }));
    if (selectedElementId === elId) setSelectedElementId(null);
  };

  const handleSave = async () => {
    setSaving(true);
    setError('');
    setSuccess('');
    try {
      const payload = {
        name: draft.name,
        description: draft.description || '',
        cardSize: {
          preset: draft.cardSize.preset,
          widthMm: Number(draft.cardSize.widthMm),
          heightMm: Number(draft.cardSize.heightMm),
          safeMarginMm: Number(draft.cardSize.safeMarginMm || 3),
        },
        theme: draft.theme,
        frontElements: draft.frontElements,
        backElements: draft.backElements,
      };
      const res = await apiRequest(`/api/templates/${draft._id}`, {
        method: 'PUT',
        body: payload,
      });
      setSuccess(`Saved template "${res.template.name}".`);
      await loadTemplates(res.template._id);
    } catch (err) {
      setError(err.message || 'Failed to save template.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveAsNew = async () => {
    setSaving(true);
    setError('');
    setSuccess('');
    try {
      const payload = {
        name: `${draft.name} (Custom)`,
        description: draft.description || '',
        cardSize: {
          preset: draft.cardSize.preset,
          widthMm: Number(draft.cardSize.widthMm),
          heightMm: Number(draft.cardSize.heightMm),
          safeMarginMm: Number(draft.cardSize.safeMarginMm || 3),
        },
        theme: draft.theme,
        frontElements: draft.frontElements,
        backElements: draft.backElements,
      };
      const res = await apiRequest('/api/templates', {
        method: 'POST',
        body: payload,
      });
      setSuccess(`Created new template "${res.template.name}".`);
      await loadTemplates(res.template._id);
    } catch (err) {
      setError(err.message || 'Failed to create template.');
    } finally {
      setSaving(false);
    }
  };

  const handleDuplicate = async () => {
    setSaving(true);
    setError('');
    setSuccess('');
    try {
      const res = await apiRequest(`/api/templates/${draft._id}/duplicate`, {
        method: 'POST',
      });
      setSuccess(`Duplicated template "${res.template.name}".`);
      await loadTemplates(res.template._id);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleActivate = async () => {
    setSaving(true);
    setError('');
    setSuccess('');
    try {
      await apiRequest(`/api/templates/${draft._id}/activate`, {
        method: 'POST',
      });
      setActiveTemplateId(draft._id);
      setSuccess(`"${draft.name}" is now the active template for printing.`);
      await loadTemplates(draft._id);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleBackgroundUpload = async (e, targetSide) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setSaving(true);
    setError('');
    setSuccess('');
    try {
      const fd = new FormData();
      fd.append('background', file);
      const res = await apiRequest(`/api/templates/${draft._id}/background/${targetSide}`, {
        method: 'POST',
        body: fd,
      });
      setDraft(structuredClone(res.template));
      setSuccess(`Uploaded ${targetSide} background frame.`);
      await loadTemplates(res.template._id);
    } catch (err) {
      setError(err.message || 'Background upload failed.');
    } finally {
      setSaving(false);
    }
  };

  const handleRemoveBackground = async (targetSide) => {
    setSaving(true);
    setError('');
    try {
      const res = await apiRequest(`/api/templates/${draft._id}/background/${targetSide}`, {
        method: 'DELETE',
      });
      setDraft(structuredClone(res.template));
      setSuccess(`Removed ${targetSide} background image.`);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Top Toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-zinc-900">ID Card Template Designer</h1>
          <p className="text-sm text-zinc-600">
            Drag and resize elements in physical millimeters, customize fields & backgrounds, and set the active print template.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={saving}
            onClick={handleDuplicate}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-zinc-300 bg-white text-xs font-semibold hover:bg-stone-50"
          >
            <Copy className="h-3.5 w-3.5" /> Duplicate
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={handleSaveAsNew}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-zinc-300 bg-white text-xs font-semibold hover:bg-stone-50"
          >
            <Plus className="h-3.5 w-3.5" /> Save as New
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={handleSave}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700"
          >
            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
            Save Template
          </button>
          {user.role === 'PRINCIPAL' && (
            <button
              type="button"
              disabled={saving || activeTemplateId === draft._id}
              onClick={handleActivate}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-amber-500 text-white text-xs font-semibold hover:bg-amber-600 disabled:opacity-50"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              {activeTemplateId === draft._id ? 'Active Template' : 'Set as Active'}
            </button>
          )}
        </div>
      </div>

      {error && <AlertBanner type="error" message={error} onClose={() => setError('')} />}
      {success && <AlertBanner type="success" message={success} onClose={() => setSuccess('')} />}

      {/* Template Picker Bar */}
      <div className="bg-white border border-zinc-200 rounded-xl p-3 flex flex-wrap items-center gap-2">
        <span className="text-xs font-semibold text-zinc-500 px-2">Templates:</span>
        {templates.map((t) => (
          <button
            key={t._id}
            type="button"
            onClick={() => selectTemplate(t._id)}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors flex items-center gap-1.5 ${
              t._id === draft._id
                ? 'bg-emerald-600 text-white border-emerald-600'
                : 'bg-stone-50 text-zinc-700 border-zinc-200 hover:bg-emerald-50'
            }`}
          >
            <span>{t.name}</span>
            {t._id === activeTemplateId && (
              <span className="px-1.5 py-0.2 rounded bg-amber-400 text-zinc-950 text-[10px] font-bold">
                ACTIVE
              </span>
            )}
          </button>
        ))}
      </div>

      {/* Main 3-column Designer Grid */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* Left: Template Settings & Layers */}
        <div className="xl:col-span-4 space-y-4">
          <div className="bg-white border border-zinc-200 rounded-xl p-4 space-y-3">
            <h2 className="text-sm font-bold text-zinc-900">Template & Card Dimensions</h2>
            <div>
              <label className="block text-xs font-medium text-zinc-700 mb-1">
                Template Name
              </label>
              <input
                type="text"
                value={draft.name}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                className="w-full px-3 py-1.5 rounded-lg border border-zinc-300 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-700 mb-1">
                Card Size Preset
              </label>
              <select
                value={draft.cardSize.preset}
                onChange={(e) => {
                  const presetKey = e.target.value;
                  const p = CARD_SIZE_PRESETS[presetKey];
                  setDraft({
                    ...draft,
                    cardSize: {
                      ...draft.cardSize,
                      preset: presetKey,
                      widthMm: presetKey === 'CUSTOM' ? draft.cardSize.widthMm : p.widthMm,
                      heightMm: presetKey === 'CUSTOM' ? draft.cardSize.heightMm : p.heightMm,
                    },
                  });
                }}
                className="w-full px-3 py-1.5 rounded-lg border border-zinc-300 text-sm bg-white"
              >
                {Object.entries(CARD_SIZE_PRESETS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="block text-[11px] font-medium text-zinc-600 mb-1">
                  Width (mm)
                </label>
                <input
                  type="number"
                  step="0.1"
                  min="30"
                  max="210"
                  value={draft.cardSize.widthMm}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      cardSize: {
                        ...draft.cardSize,
                        preset: 'CUSTOM',
                        widthMm: Number(e.target.value),
                      },
                    })
                  }
                  className="w-full px-2 py-1.5 rounded border border-zinc-300 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-zinc-600 mb-1">
                  Height (mm)
                </label>
                <input
                  type="number"
                  step="0.1"
                  min="30"
                  max="297"
                  value={draft.cardSize.heightMm}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      cardSize: {
                        ...draft.cardSize,
                        preset: 'CUSTOM',
                        heightMm: Number(e.target.value),
                      },
                    })
                  }
                  className="w-full px-2 py-1.5 rounded border border-zinc-300 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-zinc-600 mb-1">
                  Safe Margin
                </label>
                <input
                  type="number"
                  step="0.5"
                  min="1"
                  max="10"
                  value={draft.cardSize.safeMarginMm}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      cardSize: { ...draft.cardSize, safeMarginMm: Number(e.target.value) },
                    })
                  }
                  className="w-full px-2 py-1.5 rounded border border-zinc-300 text-xs"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] font-medium text-zinc-600 mb-1">
                  Font Family
                </label>
                <select
                  value={draft.theme?.fontFamily || 'Helvetica'}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      theme: { ...draft.theme, fontFamily: e.target.value },
                    })
                  }
                  className="w-full px-2 py-1.5 rounded border border-zinc-300 text-xs bg-white"
                >
                  <option value="Helvetica">Helvetica (Sans)</option>
                  <option value="Times-Roman">Times (Serif)</option>
                  <option value="Courier">Courier (Mono)</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-zinc-600 mb-1">
                  Card Background
                </label>
                <input
                  type="color"
                  value={draft.theme?.backgroundColor || '#FFFFFF'}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      theme: { ...draft.theme, backgroundColor: e.target.value },
                    })
                  }
                  className="w-full h-8 rounded border border-zinc-300 cursor-pointer"
                />
              </div>
            </div>

            {/* Custom Front/Back Background Upload */}
            <div className="pt-2 border-t border-zinc-100 space-y-2">
              <p className="text-xs font-semibold text-zinc-700">
                Custom {side === 'front' ? 'Front' : 'Back'} Background / Frame
              </p>
              <div className="flex flex-wrap gap-2">
                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-zinc-300 text-xs font-medium hover:bg-stone-50 cursor-pointer">
                  <Upload className="h-3.5 w-3.5 text-emerald-700" />
                  Upload {side} image
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={(e) => handleBackgroundUpload(e, side)}
                    className="hidden"
                  />
                </label>
                {(side === 'front' ? draft.frontBackgroundRef : draft.backBackgroundRef) && (
                  <button
                    type="button"
                    onClick={() => handleRemoveBackground(side)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-red-200 text-red-700 text-xs hover:bg-red-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" /> Clear
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Element Visibility & Add Controls */}
          <div className="bg-white border border-zinc-200 rounded-xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-zinc-900">
                {side === 'front' ? 'Front' : 'Back'} Elements
              </h2>
              <div className="flex gap-1">
                <button
                  type="button"
                  onClick={() => addElement('CUSTOM_TEXT')}
                  className="px-2 py-1 rounded bg-emerald-50 text-emerald-800 text-[11px] font-semibold hover:bg-emerald-100"
                >
                  + Text
                </button>
                <select
                  value=""
                  onChange={(e) => {
                    if (e.target.value) addElement('FIELD', e.target.value);
                  }}
                  className="px-2 py-1 rounded bg-amber-50 text-amber-900 text-[11px] font-semibold border border-amber-200"
                >
                  <option value="">+ Field...</option>
                  {STUDENT_FIELD_KEYS.map((f) => (
                    <option key={f.key} value={f.key}>
                      {f.defaultLabel}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="space-y-1 max-h-60 overflow-y-auto pr-1">
              {currentElements.map((el) => (
                <div
                  key={el.id}
                  onClick={() => setSelectedElementId(el.id)}
                  className={`flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs cursor-pointer border ${
                    selectedElementId === el.id
                      ? 'bg-amber-50 border-amber-300 text-amber-950'
                      : 'bg-stone-50 border-zinc-200 text-zinc-700 hover:bg-zinc-100'
                  }`}
                >
                  <span className="truncate font-medium">
                    {el.label || el.fieldKey || el.type}
                  </span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        updateElement(el.id, { visible: el.visible === false });
                      }}
                      title={el.visible === false ? 'Show element' : 'Hide element'}
                      className="p-1 text-zinc-500 hover:text-zinc-900"
                    >
                      {el.visible === false ? (
                        <EyeOff className="h-3.5 w-3.5" />
                      ) : (
                        <Eye className="h-3.5 w-3.5" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        removeElement(el.id);
                      }}
                      title="Delete element"
                      className="p-1 text-zinc-400 hover:text-red-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Center: Interactive Live Canvas */}
        <div className="xl:col-span-5 bg-white border border-zinc-200 rounded-xl p-5 flex flex-col items-center space-y-4">
          <div className="w-full flex items-center justify-between">
            <div className="inline-flex rounded-lg border border-zinc-200 p-0.5 bg-stone-50">
              <button
                type="button"
                onClick={() => {
                  setSide('front');
                  setSelectedElementId(null);
                }}
                className={`px-3.5 py-1.5 rounded-md text-xs font-semibold ${
                  side === 'front' ? 'bg-emerald-600 text-white' : 'text-zinc-600'
                }`}
              >
                Front Side
              </button>
              <button
                type="button"
                onClick={() => {
                  setSide('back');
                  setSelectedElementId(null);
                }}
                className={`px-3.5 py-1.5 rounded-md text-xs font-semibold ${
                  side === 'back' ? 'bg-emerald-600 text-white' : 'text-zinc-600'
                }`}
              >
                Back Side
              </button>
            </div>

            <label className="inline-flex items-center gap-1.5 text-xs text-zinc-700 cursor-pointer">
              <input
                type="checkbox"
                checked={showSafeMargins}
                onChange={(e) => setShowSafeMargins(e.target.checked)}
                className="accent-amber-600"
              />
              Safe Margin Guide ({draft.cardSize.safeMarginMm} mm)
            </label>
          </div>

          <div className="p-4 bg-stone-100 rounded-xl border border-zinc-200 overflow-auto max-w-full flex justify-center">
            <CardPreviewCanvas
              template={draft}
              side={side}
              student={previewStudent}
              school={school}
              pxPerMm={4.2}
              interactive
              showSafeMargins={showSafeMargins}
              selectedElementId={selectedElementId}
              onSelectElement={setSelectedElementId}
              onChangeElement={updateElement}
            />
          </div>

          <p className="text-[11px] text-zinc-500 text-center">
            Drag elements to reposition • Drag bottom-right amber handle to resize • Size:{' '}
            {draft.cardSize.widthMm} × {draft.cardSize.heightMm} mm
          </p>

          {warnings.length > 0 && (
            <div className="w-full bg-amber-50 border border-amber-200 rounded-lg p-3 space-y-1">
              <p className="text-xs font-bold text-amber-900 flex items-center gap-1.5">
                <AlertTriangle className="h-4 w-4 text-amber-600" />
                Layout & Overflow Warnings ({warnings.length})
              </p>
              <ul className="text-xs text-amber-800 space-y-0.5 pl-5 list-disc">
                {warnings.map((w, i) => (
                  <li key={i}>
                    <span className="font-semibold">{w.label}:</span> {w.reason}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        {/* Right: Selected Element Inspector */}
        <div className="xl:col-span-3 bg-white border border-zinc-200 rounded-xl p-4 space-y-3">
          <h2 className="text-sm font-bold text-zinc-900">Element Properties</h2>
          {!selectedElement ? (
            <p className="text-xs text-zinc-500 py-6 text-center">
              Click any element on the card preview or in the Elements list to edit its label, font, colors, and mm coordinates.
            </p>
          ) : (
            <div className="space-y-3 text-xs">
              {selectedElement.type === 'FIELD' && (
                <>
                  <div>
                    <label className="block font-medium text-zinc-700 mb-1">
                      Editable Field Label
                    </label>
                    <input
                      type="text"
                      value={selectedElement.label || ''}
                      onChange={(e) =>
                        updateElement(selectedElement.id, { label: e.target.value })
                      }
                      className="w-full px-2.5 py-1.5 rounded border border-zinc-300"
                    />
                  </div>
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={selectedElement.showLabel !== false}
                      onChange={(e) =>
                        updateElement(selectedElement.id, { showLabel: e.target.checked })
                      }
                    />
                    Show field label prefix
                  </label>
                </>
              )}

              {['HEADER_TEXT', 'FOOTER_TEXT', 'CUSTOM_TEXT'].includes(selectedElement.type) && (
                <div>
                  <label className="block font-medium text-zinc-700 mb-1">Text</label>
                  <textarea
                    rows={2}
                    value={selectedElement.text || ''}
                    onChange={(e) =>
                      updateElement(selectedElement.id, { text: e.target.value })
                    }
                    className="w-full px-2.5 py-1.5 rounded border border-zinc-300"
                  />
                </div>
              )}

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-medium text-zinc-700 mb-1">X (mm)</label>
                  <input
                    type="number"
                    step="0.5"
                    value={selectedElement.xMm}
                    onChange={(e) =>
                      updateElement(selectedElement.id, { xMm: Number(e.target.value) })
                    }
                    className="w-full px-2 py-1.5 rounded border border-zinc-300"
                  />
                </div>
                <div>
                  <label className="block font-medium text-zinc-700 mb-1">Y (mm)</label>
                  <input
                    type="number"
                    step="0.5"
                    value={selectedElement.yMm}
                    onChange={(e) =>
                      updateElement(selectedElement.id, { yMm: Number(e.target.value) })
                    }
                    className="w-full px-2 py-1.5 rounded border border-zinc-300"
                  />
                </div>
                <div>
                  <label className="block font-medium text-zinc-700 mb-1">Width (mm)</label>
                  <input
                    type="number"
                    step="0.5"
                    min="2"
                    value={selectedElement.widthMm}
                    onChange={(e) =>
                      updateElement(selectedElement.id, { widthMm: Number(e.target.value) })
                    }
                    className="w-full px-2 py-1.5 rounded border border-zinc-300"
                  />
                </div>
                <div>
                  <label className="block font-medium text-zinc-700 mb-1">Height (mm)</label>
                  <input
                    type="number"
                    step="0.5"
                    min="2"
                    value={selectedElement.heightMm}
                    onChange={(e) =>
                      updateElement(selectedElement.id, { heightMm: Number(e.target.value) })
                    }
                    className="w-full px-2 py-1.5 rounded border border-zinc-300"
                  />
                </div>
              </div>

              {!['SCHOOL_LOGO', 'STUDENT_PHOTO'].includes(selectedElement.type) && (
                <>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block font-medium text-zinc-700 mb-1">
                        Font Size (pt)
                      </label>
                      <input
                        type="number"
                        step="0.5"
                        min="4"
                        max="36"
                        value={selectedElement.fontSizePt || 8}
                        onChange={(e) =>
                          updateElement(selectedElement.id, {
                            fontSizePt: Number(e.target.value),
                          })
                        }
                        className="w-full px-2 py-1.5 rounded border border-zinc-300"
                      />
                    </div>
                    <div>
                      <label className="block font-medium text-zinc-700 mb-1">Weight</label>
                      <select
                        value={selectedElement.fontWeight || 'normal'}
                        onChange={(e) =>
                          updateElement(selectedElement.id, { fontWeight: e.target.value })
                        }
                        className="w-full px-2 py-1.5 rounded border border-zinc-300 bg-white"
                      >
                        <option value="normal">Normal</option>
                        <option value="bold">Bold</option>
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block font-medium text-zinc-700 mb-1">
                        Text Color
                      </label>
                      <input
                        type="color"
                        value={selectedElement.color || '#18181B'}
                        onChange={(e) =>
                          updateElement(selectedElement.id, { color: e.target.value })
                        }
                        className="w-full h-8 rounded border border-zinc-300 cursor-pointer"
                      />
                    </div>
                    <div>
                      <label className="block font-medium text-zinc-700 mb-1">
                        Fill Color
                      </label>
                      <input
                        type="color"
                        value={selectedElement.backgroundColor || '#FFFFFF'}
                        onChange={(e) =>
                          updateElement(selectedElement.id, {
                            backgroundColor: e.target.value,
                          })
                        }
                        className="w-full h-8 rounded border border-zinc-300 cursor-pointer"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block font-medium text-zinc-700 mb-1">Alignment</label>
                    <select
                      value={selectedElement.align || 'left'}
                      onChange={(e) =>
                        updateElement(selectedElement.id, { align: e.target.value })
                      }
                      className="w-full px-2 py-1.5 rounded border border-zinc-300 bg-white"
                    >
                      <option value="left">Left</option>
                      <option value="center">Center</option>
                      <option value="right">Right</option>
                    </select>
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
