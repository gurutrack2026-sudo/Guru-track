import { useEffect, useState, useRef, useCallback } from 'react';
import {
  ArrowLeft,
  Undo2,
  Redo2,
  Eye,
  MoreVertical,
  Type,
  UserCheck,
  Camera,
  Shield,
  PenTool,
  Stamp,
  Image as ImageIcon,
  Square,
  Layers,
  Plus,
  Upload,
  Trash2,
  Lock,
  Unlock,
  ChevronDown,
  ChevronUp,
  ZoomIn,
  ZoomOut,
  Maximize2,
  Copy,
  Archive,
  RotateCcw,
  Wrench,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  X,
  SlidersHorizontal,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { LoadingState } from '../components/StatusFeedback';
import {
  CardPreviewCanvas,
  detectTemplateWarnings,
} from '../components/CardPreviewCanvas';
import { ManageFieldsDrawer } from '../components/ManageFieldsDrawer';
import { SmartImportWizard } from '../components/SmartImportWizard';
import { SignaturePadModal } from '../components/SignaturePadModal';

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
  customFields: {},
};

function stripAssetUrls(elements) {
  return (elements || []).map((el) => {
    const clean = { ...el };
    delete clean.assetUrl;
    return clean;
  });
}

function makeElementId(prefix = 'el') {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

export function TemplateDesignerPage() {
  const { school, setSchool } = useAuth();

  // Server data
  const [activeTemplate, setActiveTemplate] = useState(null);
  const [archivedTemplates, setArchivedTemplates] = useState([]);
  const [draft, setDraft] = useState(null);
  const [fields, setFields] = useState([]);
  const [fieldsDirty, setFieldsDirty] = useState(false);
  const [previewStudent, setPreviewStudent] = useState(SAMPLE_PREVIEW_STUDENT);
  const [workerStatus, setWorkerStatus] = useState(null);
  const [fontCapabilities, setFontCapabilities] = useState(null);

  // UI view state
  const [mode, setMode] = useState('overview'); // 'overview' | 'editor'
  const [side, setSide] = useState('front');
  const [selectedElementId, setSelectedElementId] = useState(null);
  const [previewMode, setPreviewMode] = useState(false);
  const [showRefOverlay, setShowRefOverlay] = useState(false);
  const [showSafeMargins, setShowSafeMargins] = useState(true);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [activeToolMenu, setActiveToolMenu] = useState(null); // 'fields' | 'shapes' | 'school' | null

  // Drawers & Modals
  const [moreOpen, setMoreOpen] = useState(false);
  const [fieldsDrawerOpen, setFieldsDrawerOpen] = useState(false);
  const [archivedModalOpen, setArchivedModalOpen] = useState(false);
  const [importWizardOpen, setImportWizardOpen] = useState(false);
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [publishModalOpen, setPublishModalOpen] = useState(false);
  const [sigPadOpen, setSigPadOpen] = useState(false);
  const [schoolEditDraft, setSchoolEditDraft] = useState({});
  const [savingSchoolField, setSavingSchoolField] = useState(false);

  // History stack for Undo/Redo
  const [history, setHistory] = useState([]);
  const [historyIdx, setHistoryIdx] = useState(-1);
  const skipHistoryRef = useRef(false);

  // Auto-save state
  const [saveState, setSaveState] = useState('saved'); // 'saved' | 'saving' | 'failed'
  const saveTimerRef = useRef(null);
  const isInitialDraftLoadRef = useRef(true);

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState({ type: '', text: '' });

  // Viewport width for responsive Fit-to-Screen scaling (no horizontal scroll on 360/390px)
  const canvasAreaRef = useRef(null);
  const [canvasAreaWidth, setCanvasAreaWidth] = useState(600);

  useEffect(() => {
    const updateSize = () => {
      if (canvasAreaRef.current) {
        setCanvasAreaWidth(Math.max(260, canvasAreaRef.current.clientWidth - 24));
      } else if (typeof window !== 'undefined') {
        setCanvasAreaWidth(Math.max(260, Math.min(820, window.innerWidth - 36)));
      }
    };
    updateSize();
    window.addEventListener('resize', updateSize);
    return () => window.removeEventListener('resize', updateSize);
  }, [mode, selectedElementId]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [tplRes, fieldsRes, stuRes, draftsRes] = await Promise.all([
        apiRequest('/api/templates'),
        apiRequest('/api/school/student-fields'),
        apiRequest('/api/students?limit=1&cardStatus=READY').catch(() => ({ students: [] })),
        apiRequest('/api/templates/drafts').catch(() => ({ drafts: [], workerStatus: null })),
      ]);

      const list = tplRes.templates || [];
      const active =
        list.find((t) => t.isActive) ||
        list.find((t) => String(t._id) === String(tplRes.activeTemplateId)) ||
        list[0] ||
        null;
      setActiveTemplate(active);
      setArchivedTemplates(tplRes.archivedTemplates || []);
      setFontCapabilities(tplRes.fontCapabilities || null);
      if (tplRes.activeDraft) {
        setDraft((prev) => prev || tplRes.activeDraft);
      }
      setFields(fieldsRes.fields || []);
      if (stuRes.students?.[0]) {
        setPreviewStudent(stuRes.students[0]);
      }
      if (draftsRes?.workerStatus) {
        setWorkerStatus(draftsRes.workerStatus);
      }
    } catch (err) {
      setBanner({ type: 'error', text: err.message || 'Failed to load Card Designer.' });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const pushDraftSnapshot = useCallback(
    (nextDraft) => {
      if (skipHistoryRef.current) {
        skipHistoryRef.current = false;
        return;
      }
      setHistory((prev) => {
        const sliced = prev.slice(0, historyIdx + 1);
        const next = [...sliced, structuredClone(nextDraft)].slice(-40);
        setHistoryIdx(next.length - 1);
        return next;
      });
    },
    [historyIdx]
  );

  const openDraftInEditor = useCallback((draftDoc, initialSide = null) => {
    const cloned = structuredClone(draftDoc);
    isInitialDraftLoadRef.current = true;
    setDraft(cloned);
    if (Array.isArray(cloned.draftFieldSchema) && cloned.draftFieldSchema.length > 0) {
      setFields(cloned.draftFieldSchema);
      setFieldsDirty(true);
    }
    setHistory([cloned]);
    setHistoryIdx(0);
    setSelectedElementId(null);
    setPreviewMode(false);
    const hasFrontContent =
      Boolean(cloned.frontBackgroundRef || cloned.frontBackgroundUrl) ||
      (cloned.frontElements || []).length > 0;
    const hasBackContent =
      Boolean(cloned.backBackgroundRef || cloned.backBackgroundUrl) ||
      (cloned.backElements || []).length > 0;
    const resolvedSide =
      initialSide === 'back' || initialSide === 'front'
        ? initialSide
        : !hasFrontContent && hasBackContent
        ? 'back'
        : 'front';
    setSide(resolvedSide);
    setSaveState('saved');
    setZoom(1);
    setMode('editor');
  }, []);

  // Auto-save draft changes (NEVER writes to published active template!)
  const persistDraftNow = useCallback(
    async (draftToSave, fieldsOverride = undefined) => {
      if (!draftToSave?._id || draftToSave.isActive) return;
      setSaveState('saving');
      try {
        const payload = {
          name: draftToSave.name,
          description: draftToSave.description || '',
          cardSize: {
            preset: draftToSave.cardSize?.preset || 'CR80_LANDSCAPE',
            widthMm: Number(draftToSave.cardSize?.widthMm || 85.6),
            heightMm: Number(draftToSave.cardSize?.heightMm || 54.0),
            safeMarginMm: Number(draftToSave.cardSize?.safeMarginMm ?? 3.0),
          },
          theme: draftToSave.theme || {
            primaryColor: '#091315',
            accentColor: '#091315',
            backgroundColor: '#FFFFFF',
            textColor: '#091315',
            fontFamily: 'Helvetica',
          },
          frontElements: stripAssetUrls(draftToSave.frontElements),
          backElements: stripAssetUrls(draftToSave.backElements),
        };
        if (fieldsOverride !== undefined) {
          payload.draftFieldSchema = fieldsOverride;
        }
        await apiRequest(`/api/templates/${draftToSave._id}`, {
          method: 'PUT',
          body: payload,
        });
        setSaveState('saved');
      } catch {
        setSaveState('failed');
      }
    },
    []
  );

  useEffect(() => {
    if (mode !== 'editor' || !draft?._id || draft.isActive) return;
    if (isInitialDraftLoadRef.current) {
      isInitialDraftLoadRef.current = false;
      return;
    }
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    setSaveState('saving');
    saveTimerRef.current = setTimeout(() => {
      persistDraftNow(draft, fieldsDirty ? fields : undefined);
    }, 1100);
    return () => {
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    };
  }, [draft, fields, fieldsDirty, mode, persistDraftNow]);

  const mutateDraft = (updater, recordHistory = true) => {
    setDraft((prev) => {
      if (!prev) return prev;
      const next = typeof updater === 'function' ? updater(prev) : updater;
      if (recordHistory) {
        pushDraftSnapshot(next);
      }
      return next;
    });
  };

  const handleUndo = () => {
    if (historyIdx <= 0) return;
    const nextIdx = historyIdx - 1;
    setHistoryIdx(nextIdx);
    setDraft(structuredClone(history[nextIdx]));
  };

  const handleRedo = () => {
    if (historyIdx >= history.length - 1) return;
    const nextIdx = historyIdx + 1;
    setHistoryIdx(nextIdx);
    setDraft(structuredClone(history[nextIdx]));
  };

  // Actions from Overview
  const handleEditActive = async () => {
    if (!activeTemplate) return;
    setBusy(true);
    setBanner({ type: '', text: '' });
    try {
      const res = await apiRequest(`/api/templates/${activeTemplate._id}/ensure-draft`, {
        method: 'POST',
      });
      openDraftInEditor(res.template);
    } catch (err) {
      setBanner({ type: 'error', text: err.message || 'Could not open draft.' });
    } finally {
      setBusy(false);
    }
  };

  const handleCreateNew = async (orientation) => {
    setCreateModalOpen(false);
    setBusy(true);
    setBanner({ type: '', text: '' });
    try {
      const isPortrait = orientation === 'portrait';
      const res = await apiRequest('/api/templates', {
        method: 'POST',
        body: {
          name: isPortrait ? 'New Portrait ID Card' : 'New Landscape ID Card',
          description: 'Custom card design draft',
          cardSize: {
            preset: isPortrait ? 'CR80_PORTRAIT' : 'CR80_LANDSCAPE',
            widthMm: isPortrait ? 54.0 : 85.6,
            heightMm: isPortrait ? 85.6 : 54.0,
            safeMarginMm: 3.0,
          },
          theme: {
            primaryColor: '#091315',
            accentColor: '#091315',
            backgroundColor: '#FFFFFF',
            textColor: '#091315',
            fontFamily: 'Helvetica',
          },
          frontElements: [
            {
              id: makeElementId('hdr'),
              type: 'HEADER_TEXT',
              label: 'Header',
              showLabel: false,
              text: 'STUDENT ID CARD',
              visible: true,
              xMm: 0,
              yMm: 0,
              widthMm: isPortrait ? 54.0 : 85.6,
              heightMm: 11,
              fontSizePt: 7,
              fontWeight: 'bold',
              color: '#FFFFFF',
              backgroundColor: '#091315',
              align: 'center',
              zIndex: 1,
            },
            {
              id: makeElementId('sname'),
              type: 'SCHOOL_NAME',
              label: 'School Name',
              showLabel: false,
              text: '',
              visible: true,
              xMm: 12,
              yMm: 2,
              widthMm: isPortrait ? 39 : 66,
              heightMm: 5.5,
              fontSizePt: 7.5,
              fontWeight: 'bold',
              color: '#FFFFFF',
              align: 'left',
              zIndex: 2,
            },
            {
              id: makeElementId('logo'),
              type: 'SCHOOL_LOGO',
              label: 'School Logo',
              showLabel: false,
              visible: true,
              xMm: 2.5,
              yMm: 1.5,
              widthMm: 8,
              heightMm: 8,
              borderRadiusMm: 1,
              zIndex: 3,
            },
            {
              id: makeElementId('photo'),
              type: 'STUDENT_PHOTO',
              label: 'Student Photo',
              showLabel: false,
              visible: true,
              xMm: isPortrait ? 15.5 : 4,
              yMm: 15,
              widthMm: isPortrait ? 23 : 20,
              heightMm: isPortrait ? 29 : 25,
              borderRadiusMm: 1.5,
              zIndex: 2,
            },
            {
              id: makeElementId('fn'),
              type: 'FIELD',
              fieldKey: 'fullName',
              label: 'Full Name',
              showLabel: false,
              visible: true,
              xMm: isPortrait ? 4 : 27,
              yMm: isPortrait ? 48 : 15,
              widthMm: isPortrait ? 46 : 54,
              heightMm: 6,
              fontSizePt: 10,
              fontWeight: 'bold',
              color: '#091315',
              align: isPortrait ? 'center' : 'left',
              zIndex: 2,
            },
          ],
          backElements: [
            {
              id: makeElementId('baddr'),
              type: 'FIELD',
              fieldKey: 'address',
              label: 'Address',
              showLabel: true,
              visible: true,
              xMm: 4,
              yMm: 12,
              widthMm: isPortrait ? 46 : 77,
              heightMm: 14,
              fontSizePt: 7.5,
              fontWeight: 'normal',
              color: '#091315',
              align: 'left',
              zIndex: 2,
            },
            {
              id: makeElementId('bmob'),
              type: 'FIELD',
              fieldKey: 'mobileNumber',
              label: 'Mobile',
              showLabel: true,
              visible: true,
              xMm: 4,
              yMm: 28,
              widthMm: isPortrait ? 46 : 77,
              heightMm: 5.5,
              fontSizePt: 8,
              fontWeight: 'bold',
              color: '#091315',
              align: 'left',
              zIndex: 2,
            },
          ],
        },
      });
      openDraftInEditor(res.template);
    } catch (err) {
      setBanner({ type: 'error', text: err.message || 'Could not create new template.' });
    } finally {
      setBusy(false);
    }
  };

  const handleDuplicate = async () => {
    setMoreOpen(false);
    const target = mode === 'editor' ? draft : activeTemplate;
    if (!target) return;
    setBusy(true);
    try {
      const res = await apiRequest(`/api/templates/${target._id}/duplicate`, { method: 'POST' });
      openDraftInEditor(res.template);
      setBanner({ type: 'success', text: `Created draft copy "${res.template.name}".` });
    } catch (err) {
      setBanner({ type: 'error', text: err.message || 'Duplicate failed.' });
    } finally {
      setBusy(false);
    }
  };

  const handleRepair = async () => {
    setMoreOpen(false);
    const target = mode === 'editor' ? draft : activeTemplate;
    if (!target) return;
    setBusy(true);
    try {
      let editable = target;
      if (target.isActive) {
        const dRes = await apiRequest(`/api/templates/${target._id}/ensure-draft`, { method: 'POST' });
        editable = dRes.template;
      }
      const res = await apiRequest(`/api/templates/${editable._id}/repair`, { method: 'POST' });
      openDraftInEditor(res.template);
      setBanner({
        type: 'success',
        text: `Repaired draft: ${res.fixedCount} bound, ${res.removedCount} removed, ${res.guideHiddenCount} guide(s) hidden, ${res.linesSlimmedCount} line(s) fixed.`,
      });
    } catch (err) {
      setBanner({ type: 'error', text: err.message || 'Repair failed.' });
    } finally {
      setBusy(false);
    }
  };

  const handleRestoreArchived = async (tpl) => {
    setArchivedModalOpen(false);
    setBusy(true);
    try {
      await apiRequest(`/api/templates/${tpl._id}/restore`, { method: 'POST' });
      setBanner({ type: 'success', text: `Restored "${tpl.name}" as the active card design.` });
      await loadAll();
      setMode('overview');
    } catch (err) {
      setBanner({ type: 'error', text: err.message || 'Restore failed.' });
    } finally {
      setBusy(false);
    }
  };

  const handleDiscardDraft = async () => {
    setMoreOpen(false);
    if (!draft?._id || draft.isActive) return;
    setBusy(true);
    try {
      await apiRequest(`/api/templates/${draft._id}`, { method: 'DELETE' });
      setDraft(null);
      setMode('overview');
      setBanner({ type: 'success', text: 'Draft discarded. Active published design unchanged.' });
      await loadAll();
    } catch (err) {
      setBanner({ type: 'error', text: err.message || 'Could not discard draft.' });
    } finally {
      setBusy(false);
    }
  };

  // Unified School Asset Upload (logo / signature / stamp — transparent PNG!)
  const handleSchoolAssetUpload = async (kind, file) => {
    if (!file) return;
    setBusy(true);
    setBanner({ type: '', text: '' });
    try {
      const fd = new FormData();
      fd.append('image', file);
      const res = await apiRequest(`/api/school/assets/${kind}`, { method: 'POST', body: fd });
      setSchool(res.school);
      setBanner({ type: 'success', text: `Updated school ${kind}.` });
    } catch (err) {
      setBanner({ type: 'error', text: err.message || `Failed to upload ${kind}.` });
    } finally {
      setBusy(false);
    }
  };

  const handleSchoolAssetRemove = async (kind) => {
    setBusy(true);
    try {
      const res = await apiRequest(`/api/school/assets/${kind}`, { method: 'DELETE' });
      setSchool(res.school);
      setBanner({ type: 'success', text: `Removed school ${kind}.` });
    } catch (err) {
      setBanner({ type: 'error', text: err.message || `Failed to remove ${kind}.` });
    } finally {
      setBusy(false);
    }
  };

  // Element Creation Helpers (Left Toolbar)
  const listKey = side === 'front' ? 'frontElements' : 'backElements';

  const addElementToSide = (el) => {
    setActiveToolMenu(null);
    mutateDraft((prev) => ({
      ...prev,
      [listKey]: [...(prev[listKey] || []), el],
    }));
    setSelectedElementId(el.id);
  };

  const addBasicTool = (kind) => {
    const w = draft?.cardSize?.widthMm || 85.6;
    const h = draft?.cardSize?.heightMm || 54.0;
    const id = makeElementId(kind.toLowerCase());
    if (kind === 'TEXT') {
      addElementToSide({
        id, type: 'CUSTOM_TEXT', label: 'Text', showLabel: false, text: 'Label text',
        visible: true, locked: false, autoFit: true, allowWrap: true, minFontSizePt: 5,
        xMm: Math.round((w * 0.15) * 10) / 10, yMm: Math.round((h * 0.45) * 10) / 10,
        widthMm: Math.min(40, w - 10), heightMm: 5.5,
        fontSizePt: 8, fontWeight: 'bold', color: '#091315', align: 'left', zIndex: 5,
      });
    } else if (kind === 'PHOTO') {
      addElementToSide({
        id, type: 'STUDENT_PHOTO', label: 'Student Photo', showLabel: false,
        visible: true, locked: false, xMm: 4, yMm: 14, widthMm: 20, heightMm: 25,
        borderRadiusMm: 1.5, zIndex: 3,
      });
    } else if (kind === 'LOGO') {
      addElementToSide({
        id, type: 'SCHOOL_LOGO', label: 'School Logo', showLabel: false,
        visible: true, locked: false, xMm: 4, yMm: 3, widthMm: 9, heightMm: 9,
        borderRadiusMm: 1, zIndex: 4,
      });
    } else if (kind === 'SIGNATURE') {
      addElementToSide({
        id, type: 'SCHOOL_SIGNATURE', label: 'Principal Signature', showLabel: false,
        visible: true, locked: false, xMm: Math.max(4, w - 24), yMm: Math.max(4, h - 14),
        widthMm: 19, heightMm: 7, opacity: 1, zIndex: 5,
      });
    } else if (kind === 'STAMP') {
      addElementToSide({
        id, type: 'SCHOOL_STAMP', label: 'School Stamp', showLabel: false,
        visible: true, locked: false, xMm: Math.max(4, w - 18), yMm: Math.max(4, h - 20),
        widthMm: 12, heightMm: 12, opacity: 0.9, zIndex: 6,
      });
    } else if (kind === 'RECT') {
      addElementToSide({
        id, type: 'BADGE', svgShape: 'rect', label: 'Rectangle', showLabel: false, text: '',
        visible: true, locked: false, xMm: 0, yMm: 0, widthMm: w, heightMm: 10,
        backgroundColor: '#091315', strokeColor: '', strokeWidthMm: 0, borderRadiusMm: 0, opacity: 1, zIndex: 1,
      });
    } else if (kind === 'LINE') {
      addElementToSide({
        id, type: 'BADGE', svgShape: 'line', label: 'Divider Line', showLabel: false, text: '',
        visible: true, locked: false, xMm: 4, yMm: Math.round(h / 2), widthMm: Math.max(10, w - 8), heightMm: 0.3,
        color: '#091315', strokeColor: '#091315', strokeWidthMm: 0.3, opacity: 1, zIndex: 2,
      });
    } else if (kind === 'CIRCLE') {
      addElementToSide({
        id, type: 'BADGE', svgShape: 'circle', label: 'Circle', showLabel: false, text: '',
        visible: true, locked: false, xMm: 10, yMm: 10, widthMm: 12, heightMm: 12,
        backgroundColor: '', strokeColor: '#091315', strokeWidthMm: 0.5, borderRadiusMm: 20, opacity: 1, zIndex: 2,
      });
    } else if (kind === 'CURVE') {
      addElementToSide({
        id, type: 'CURVE', name: 'Decorative Curve', label: 'Decorative Curve', showLabel: false, text: '',
        visible: true, locked: false, printable: true, xMm: 0, yMm: Math.round(h * 0.2), widthMm: w, heightMm: 8,
        color: '#f2b613', strokeColor: '#f2b613', strokeWidthMm: 0.8, opacity: 1, linkedColorGroup: 'accent',
        controlPoints: [
          { xMm: 0, yMm: 6 },
          { xMm: Math.round(w * 0.5 * 10) / 10, yMm: 0 },
          { xMm: w, yMm: 5 },
        ],
        zIndex: 3,
      });
    } else if (kind === 'QR') {
      addElementToSide({
        id, type: 'QR_CODE', fieldKey: 'admissionNumber', label: 'Student QR Code', showLabel: false,
        qrPayloadMode: 'admissionNumber', visible: true, locked: false, printable: true,
        xMm: 4, yMm: Math.max(4, h - 22), widthMm: 12, heightMm: 12, color: '#091315', backgroundColor: '#FFFFFF', zIndex: 8,
      });
    } else if (kind === 'BARCODE') {
      addElementToSide({
        id, type: 'BARCODE', fieldKey: 'admissionNumber', label: 'Student Barcode', showLabel: true,
        barcodeFormat: 'CODE128', qrPayloadMode: 'admissionNumber', visible: true, locked: false, printable: true,
        xMm: Math.max(4, w - 34), yMm: Math.max(4, h - 18), widthMm: 28, heightMm: 7.5, color: '#091315', backgroundColor: '#FFFFFF', zIndex: 8,
      });
    } else if (kind === 'ICON') {
      addElementToSide({
        id, type: 'ICON', iconName: 'globe', label: 'Vector Icon', showLabel: false,
        visible: true, locked: false, printable: true, xMm: 6, yMm: Math.max(4, h - 8), widthMm: 3, heightMm: 3,
        color: '#091315', opacity: 1, zIndex: 8,
      });
    }
  };

  // Mode 1: Auto Arrange unlocked student fields & matching labels without touching locked or decorative elements
  const handleAutoArrangeFields = () => {
    if (!draft) return;
    mutateDraft((prev) => {
      const h = prev.cardSize?.heightMm || 85.6;
      const w = prev.cardSize?.widthMm || 54.0;
      const safe = prev.cardSize?.safeMarginMm ?? 2.5;
      const els = [...(prev[listKey] || [])];
      const unlockedFields = els
        .filter((e) => e.visible !== false && !e.locked && ['FIELD', 'STUDENT_FIELD'].includes(e.type) && e.fieldKey !== 'address')
        .sort((a, b) => a.yMm - b.yMm);
      if (unlockedFields.length === 0) return prev;

      const photoEl = els.find((e) => e.visible !== false && e.type === 'STUDENT_PHOTO');
      const startY = photoEl && photoEl.yMm + photoEl.heightMm < h * 0.65
        ? photoEl.yMm + photoEl.heightMm + 2.5
        : Math.max(safe + 18, unlockedFields[0].yMm);
      const bottomLimit = h - 12;
      const rowStep = Math.max(3.2, Math.min(4.8, (bottomLimit - startY) / Math.max(1, unlockedFields.length)));

      const fieldYMap = new Map();
      unlockedFields.forEach((f, idx) => {
        fieldYMap.set(f.id, Math.round((startY + idx * rowStep) * 10) / 10);
      });

      const nextEls = els.map((el) => {
        if (fieldYMap.has(el.id)) {
          return { ...el, yMm: fieldYMap.get(el.id), widthMm: Math.min(el.widthMm, w - el.xMm - safe) };
        }
        // Keep unlocked row label aligned with its closest sibling field by original Y
        if (!el.locked && ['TEXT', 'STATIC_TEXT', 'CUSTOM_TEXT'].includes(el.type) && (el.text || '').trim().endsWith(':')) {
          const match = unlockedFields.find((f) => Math.abs(f.yMm - el.yMm) < 1.8 && f.xMm > el.xMm);
          if (match && fieldYMap.has(match.id)) {
            return { ...el, yMm: fieldYMap.get(match.id) };
          }
        }
        return el;
      });
      return { ...prev, [listKey]: nextEls };
    });
    setBanner({ type: 'success', text: 'Auto-arranged unlocked student fields. Press Undo to revert.' });
  };

  const applyColorToLinked = (prop, hexValue, targetEl) => {
    const grp = targetEl?.linkedColorGroup || '';
    const matchColor = prop === 'strokeColor' ? targetEl?.strokeColor : prop === 'backgroundColor' ? targetEl?.backgroundColor : targetEl?.color;
    mutateDraft((prev) => {
      const updateArr = (arr) =>
        (arr || []).map((e) => {
          if (e.id === targetEl.id) return { ...e, [prop]: hexValue };
          if (grp && e.linkedColorGroup === grp) {
            if (e.type === 'CURVE' || e.type === 'LINE') return { ...e, strokeColor: hexValue, color: hexValue };
            if (e.type === 'SVG_PATH' || e.type === 'ROUNDED_RECTANGLE' || e.type === 'RECTANGLE') {
              return { ...e, [prop === 'strokeColor' ? 'backgroundColor' : prop]: hexValue };
            }
            return { ...e, [prop]: hexValue };
          }
          if (!grp && matchColor && e[prop] === matchColor && !['STUDENT_PHOTO', 'SCHOOL_LOGO', 'IMAGE'].includes(e.type)) {
            return { ...e, [prop]: hexValue };
          }
          return e;
        });
      return { ...prev, frontElements: updateArr(prev.frontElements), backElements: updateArr(prev.backElements) };
    });
  };

  const addStudentFieldLayer = (field) => {
    const h = draft?.cardSize?.heightMm || 54.0;
    const w = draft?.cardSize?.widthMm || 85.6;
    const existingCount = (draft?.[listKey] || []).filter((e) => e.type === 'FIELD').length;
    addElementToSide({
      id: makeElementId('fld'),
      type: 'FIELD',
      fieldKey: field.key,
      label: field.label,
      showLabel: field.key !== 'fullName',
      text: '',
      visible: true,
      locked: false,
      autoFit: true,
      allowWrap: field.type === 'multiline' || field.key === 'address',
      minFontSizePt: 5,
      xMm: Math.min(w - 30, 26),
      yMm: Math.min(h - 8, 14 + (existingCount % 6) * 5.5),
      widthMm: Math.min(48, w - 10),
      heightMm: field.type === 'multiline' ? 10 : 5,
      fontSizePt: field.key === 'fullName' ? 9.5 : 7.5,
      fontWeight: field.key === 'fullName' ? 'bold' : 'normal',
      color: draft?.theme?.textColor || '#091315',
      align: 'left',
      zIndex: 4,
    });
  };

  const addSchoolInfoLayer = (type, label) => {
    const w = draft?.cardSize?.widthMm || 85.6;
    addElementToSide({
      id: makeElementId('sch'),
      type,
      label,
      showLabel: false,
      text: '',
      visible: true,
      locked: false,
      autoFit: true,
      allowWrap: type === 'SCHOOL_ADDRESS' || type === 'SCHOOL_NAME',
      minFontSizePt: 5,
      xMm: 4,
      yMm: 4,
      widthMm: Math.min(54, w - 8),
      heightMm: type === 'SCHOOL_ADDRESS' ? 8 : 5.5,
      fontSizePt: type === 'SCHOOL_NAME' ? 8 : 6.5,
      fontWeight: type === 'SCHOOL_NAME' ? 'bold' : 'normal',
      color: '#091315',
      align: 'left',
      zIndex: 4,
    });
  };

  const handleToggleFieldOnCard = (fieldDef, targetSide) => {
    mutateDraft((prev) => {
      const stripKey = (arr) =>
        (arr || []).map((e) =>
          ['FIELD', 'STUDENT_FIELD'].includes(e.type) && e.fieldKey === fieldDef.key
            ? { ...e, visible: false }
            : e
        );
      if (!targetSide || targetSide === 'off') {
        return {
          ...prev,
          frontElements: stripKey(prev.frontElements),
          backElements: stripKey(prev.backElements),
        };
      }
      const keyName = targetSide === 'back' ? 'backElements' : 'frontElements';
      const otherName = targetSide === 'back' ? 'frontElements' : 'backElements';
      const existing = (prev[keyName] || []).find(
        (e) => ['FIELD', 'STUDENT_FIELD'].includes(e.type) && e.fieldKey === fieldDef.key
      );
      if (existing) {
        return {
          ...prev,
          [otherName]: stripKey(prev[otherName]),
          [keyName]: (prev[keyName] || []).map((e) =>
            e.id === existing.id ? { ...e, visible: true } : e
          ),
        };
      }
      const h = prev.cardSize?.heightMm || 54.0;
      const w = prev.cardSize?.widthMm || 85.6;
      const newEl = {
        id: makeElementId('fld'),
        type: 'FIELD',
        fieldKey: fieldDef.key,
        label: fieldDef.label,
        showLabel: fieldDef.key !== 'fullName',
        text: '',
        visible: true,
        locked: false,
        autoFit: true,
        allowWrap: fieldDef.type === 'multiline' || fieldDef.key === 'address',
        minFontSizePt: 4.5,
        xMm: 4,
        yMm: Math.min(h - 8, 20),
        widthMm: Math.min(48, w - 8),
        heightMm: fieldDef.type === 'multiline' ? 10 : 5,
        fontSizePt: 7.5,
        fontWeight: 'normal',
        color: '#091315',
        align: 'left',
        zIndex: 8,
      };
      return {
        ...prev,
        [otherName]: stripKey(prev[otherName]),
        [keyName]: [...(prev[keyName] || []), newEl],
      };
    });
  };

  const handleImageUploadToDraft = async (file, replaceElementId = '') => {
    if (!file || !draft?._id) return;
    setBusy(true);
    try {
      await persistDraftNow(draft, fieldsDirty ? fields : undefined);
      const fd = new FormData();
      fd.append('image', file);
      fd.append('side', side);
      if (replaceElementId) fd.append('replaceElementId', replaceElementId);
      const res = await apiRequest(`/api/templates/${draft._id}/assets`, { method: 'POST', body: fd });
      skipHistoryRef.current = false;
      mutateDraft(res.template);
      if (res.layerId) setSelectedElementId(res.layerId);
    } catch (err) {
      setBanner({ type: 'error', text: err.message || 'Image upload failed.' });
    } finally {
      setBusy(false);
    }
  };

  const handleBackgroundUpload = async (file) => {
    if (!file || !draft?._id) return;
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append('background', file);
      const res = await apiRequest(`/api/templates/${draft._id}/background/${side}`, {
        method: 'POST',
        body: fd,
      });
      mutateDraft(res.template);
    } catch (err) {
      setBanner({ type: 'error', text: err.message || 'Background upload failed.' });
    } finally {
      setBusy(false);
    }
  };

  const handleRemoveBackground = async () => {
    if (!draft?._id) return;
    setBusy(true);
    try {
      const res = await apiRequest(`/api/templates/${draft._id}/background/${side}`, {
        method: 'DELETE',
      });
      mutateDraft(res.template);
    } catch (err) {
      setBanner({ type: 'error', text: err.message || 'Could not remove background.' });
    } finally {
      setBusy(false);
    }
  };

  const updateSelectedElement = (patch, recordHistory = false) => {
    if (!selectedElementId) return;
    setDraft((prev) => {
      if (!prev) return prev;
      const next = {
        ...prev,
        [listKey]: (prev[listKey] || []).map((e) =>
          e.id === selectedElementId ? { ...e, ...patch } : e
        ),
      };
      if (recordHistory) pushDraftSnapshot(next);
      return next;
    });
  };

  const moveSelectedToOtherSide = () => {
    const el = (draft?.[listKey] || []).find((e) => e.id === selectedElementId);
    if (!el) return;
    const otherKey = side === 'front' ? 'backElements' : 'frontElements';
    const nextSide = side === 'front' ? 'back' : 'front';
    mutateDraft((prev) => ({
      ...prev,
      [listKey]: (prev[listKey] || []).filter((e) => e.id !== el.id),
      [otherKey]: [...(prev[otherKey] || []), el],
    }));
    setSide(nextSide);
  };

  const duplicateSelected = () => {
    const el = (draft?.[listKey] || []).find((e) => e.id === selectedElementId);
    if (!el) return;
    const copy = {
      ...structuredClone(el),
      id: makeElementId('dup'),
      xMm: Math.min((draft.cardSize?.widthMm || 85.6) - el.widthMm, el.xMm + 2),
      yMm: Math.min((draft.cardSize?.heightMm || 54.0) - el.heightMm, el.yMm + 2),
    };
    addElementToSide(copy);
  };

  const deleteSelected = () => {
    if (!selectedElementId) return;
    mutateDraft((prev) => ({
      ...prev,
      [listKey]: (prev[listKey] || []).filter((e) => e.id !== selectedElementId),
    }));
    setSelectedElementId(null);
  };

  const openPublishModal = async () => {
    setActiveToolMenu(null);
    setMoreOpen(false);
    if (draft?._id && !draft.isActive) {
      await persistDraftNow(draft, fieldsDirty ? fields : undefined);
    }
    setPublishModalOpen(true);
  };

  const handlePublishConfirm = async () => {
    if (!draft?._id) return;
    setBusy(true);
    setBanner({ type: '', text: '' });
    try {
      const payload = fieldsDirty ? { fieldSchema: fields } : {};
      const res = await apiRequest(`/api/templates/${draft._id}/publish`, {
        method: 'POST',
        body: payload,
      });
      setPublishModalOpen(false);
      setFieldsDirty(false);
      setDraft(null);
      setMode('overview');
      setBanner({
        type: 'success',
        text: `Published v${res.version} — now active for every student in your school.`,
      });
      await loadAll();
    } catch (err) {
      setBanner({ type: 'error', text: err.message || 'Publish blocked.' });
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <LoadingState message="Loading Card Designer..." />;

  const activeTemplateHasIssues =
    (activeTemplate?.placeholderIssues?.length || 0) > 0 ||
    (activeTemplate?.guideIssues?.length || 0) > 0;

  // === OVERVIEW MODE (Default — simple, calm, zero clutter!) ===
  if (mode === 'overview') {
    const ovWidthMm = activeTemplate?.cardSize?.widthMm || 85.6;
    const ovScale = Math.min(4.0, Math.max(2.6, Math.min(340, canvasAreaWidth) / ovWidthMm));

    return (
      <div className="space-y-6 overflow-x-hidden">
        {/* Clean Minimal Header */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-ink/15 pb-4">
          <div className="space-y-1">
            <h1 className="font-headline text-3xl font-semibold tracking-tight text-ink">
              Card Designer
            </h1>
            {activeTemplate ? (
              <p className="text-sm text-ink/75">
                {activeTemplate.name} · v{activeTemplate.version || 1} · Active
                {activeTemplate.hasUsableBackSide === false ? ' · Front only' : ''}
              </p>
            ) : (
              <p className="text-sm text-ink/75">No active design published yet.</p>
            )}
          </div>

          {/* Primary Actions: Edit Design | Import Design | Create New | More */}
          <div className="flex flex-wrap items-center gap-2 relative">
            {activeTemplate && (
              <button
                type="button"
                disabled={busy}
                onClick={handleEditActive}
                className="min-h-[42px] px-4 py-2 rounded-lg bg-ink text-cream text-sm font-semibold hover:opacity-90 disabled:opacity-50"
              >
                Edit Design
              </button>
            )}
            <button
              type="button"
              disabled={busy}
              onClick={() => setImportWizardOpen(true)}
              className="min-h-[42px] px-4 py-2 rounded-lg border border-ink bg-cream text-ink text-sm font-semibold hover:bg-ink/5"
            >
              Import Design
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => setCreateModalOpen(true)}
              className="min-h-[42px] px-4 py-2 rounded-lg border border-ink/40 bg-cream text-ink text-sm font-semibold hover:bg-ink/5"
            >
              Create New
            </button>
            <div className="relative">
              <button
                type="button"
                onClick={() => setMoreOpen((v) => !v)}
                aria-label="More options"
                className="min-h-[42px] min-w-[42px] inline-flex items-center justify-center rounded-lg border border-ink/40 bg-cream text-ink hover:bg-ink/5"
              >
                <MoreVertical className="h-4 w-4" />
              </button>
              {moreOpen && (
                <div className="absolute right-0 mt-1.5 w-52 bg-cream border border-ink rounded-lg py-1 z-40 text-sm">
                  <button
                    type="button"
                    onClick={() => {
                      setMoreOpen(false);
                      setFieldsDrawerOpen(true);
                    }}
                    className="w-full text-left px-3.5 py-2 hover:bg-ink/10 flex items-center gap-2 text-ink"
                  >
                    <SlidersHorizontal className="h-4 w-4" /> Manage Fields
                  </button>
                  {activeTemplate && (
                    <button
                      type="button"
                      onClick={handleDuplicate}
                      className="w-full text-left px-3.5 py-2 hover:bg-ink/10 flex items-center gap-2 text-ink"
                    >
                      <Copy className="h-4 w-4" /> Duplicate
                    </button>
                  )}
                  {activeTemplate && activeTemplateHasIssues && (
                    <button
                      type="button"
                      onClick={handleRepair}
                      className="w-full text-left px-3.5 py-2 hover:bg-ink/10 flex items-center gap-2 text-ink font-medium"
                    >
                      <Wrench className="h-4 w-4" /> Repair Template
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setMoreOpen(false);
                      setArchivedModalOpen(true);
                    }}
                    className="w-full text-left px-3.5 py-2 hover:bg-ink/10 flex items-center gap-2 text-ink"
                  >
                    <Archive className="h-4 w-4" /> Archived Templates ({archivedTemplates.length})
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        {banner.text && (
          <div className="border border-ink/40 bg-ink/5 rounded-lg px-4 py-2.5 text-sm text-ink flex items-center justify-between gap-2">
            <span>{banner.text}</span>
            <button type="button" onClick={() => setBanner({ type: '', text: '' })} aria-label="Dismiss">
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* Quiet Draft Resume Strip if an unpublished draft exists */}
        {draft && !draft.isActive && (
          <div className="border border-dashed border-ink/50 rounded-lg px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-sm text-ink">
            <span>Draft in progress: <strong>{draft.name}</strong></span>
            <button
              type="button"
              onClick={() => openDraftInEditor(draft)}
              className="underline font-semibold text-ink"
            >
              Resume Editing
            </button>
          </div>
        )}

        {/* Quiet One-Line Repair Notice if legacy active template has visible guide/placeholders */}
        {activeTemplateHasIssues && (
          <div className="border border-ink rounded-lg px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-ink">
            <span className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              Active card has unresolved placeholder or reference-guide layers that should be repaired.
            </span>
            <button
              type="button"
              onClick={handleRepair}
              className="px-3 py-1 rounded bg-ink text-cream font-semibold"
            >
              Repair in Draft
            </button>
          </div>
        )}

        {/* Clean Front & Back Preview of the Single Active Card */}
        {activeTemplate && (
          <div
            ref={canvasAreaRef}
            className="border border-ink/20 rounded-xl p-6 sm:p-8 flex flex-wrap items-center justify-center gap-8 sm:gap-12 bg-ink/[0.03]"
          >
            <div className="space-y-2.5 text-center">
              <p className="text-xs font-semibold uppercase tracking-wide text-ink/65">Front</p>
              <CardPreviewCanvas
                template={activeTemplate}
                side="front"
                student={previewStudent}
                school={school}
                pxPerMm={ovScale}
                isPreview
              />
            </div>

            <div className="space-y-2.5 text-center">
              <p className="text-xs font-semibold uppercase tracking-wide text-ink/65">Back</p>
              {activeTemplate.hasUsableBackSide ? (
                <CardPreviewCanvas
                  template={activeTemplate}
                  side="back"
                  student={previewStudent}
                  school={school}
                  pxPerMm={ovScale}
                  isPreview
                />
              ) : (
                <div
                  className="border border-dashed border-ink/35 flex flex-col items-center justify-center text-xs text-ink/65 gap-2 p-4"
                  style={{
                    width: `${(activeTemplate.cardSize?.widthMm || 85.6) * ovScale}px`,
                    height: `${(activeTemplate.cardSize?.heightMm || 54.0) * ovScale}px`,
                  }}
                >
                  <span>No back side configured</span>
                  <button
                    type="button"
                    onClick={handleEditActive}
                    className="underline font-semibold text-ink"
                  >
                    Add back side
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Modals & Drawers */}
        {importWizardOpen && (
          <SmartImportWizard
            activeTemplate={activeTemplate}
            workerStatus={workerStatus}
            fieldDefinitions={fields}
            onClose={() => setImportWizardOpen(false)}
            onConverted={(createdDraft, initialSide) => {
              setImportWizardOpen(false);
              openDraftInEditor(createdDraft, initialSide);
            }}
          />
        )}

        {fieldsDrawerOpen && (
          <ManageFieldsDrawer
            fields={fields}
            template={activeTemplate}
            saveHint="Changes save immediately for Teacher & Clerk forms when you click Done."
            onChangeFields={(next) => {
              setFields(next);
              setFieldsDirty(true);
            }}
            onToggleFieldOnCard={async (fieldDef, targetSide) => {
              if (!activeTemplate) return;
              const res = await apiRequest(`/api/templates/${activeTemplate._id}/ensure-draft`, { method: 'POST' });
              const nextDraft = structuredClone(res.template);
              const stripKey = (arr) =>
                (arr || []).map((e) =>
                  ['FIELD', 'STUDENT_FIELD'].includes(e.type) && e.fieldKey === fieldDef.key
                    ? { ...e, visible: false }
                    : e
                );
              if (!targetSide || targetSide === 'off') {
                nextDraft.frontElements = stripKey(nextDraft.frontElements);
                nextDraft.backElements = stripKey(nextDraft.backElements);
              } else {
                const keyName = targetSide === 'back' ? 'backElements' : 'frontElements';
                const otherName = targetSide === 'back' ? 'frontElements' : 'backElements';
                nextDraft[otherName] = stripKey(nextDraft[otherName]);
                const existing = (nextDraft[keyName] || []).find(
                  (e) => ['FIELD', 'STUDENT_FIELD'].includes(e.type) && e.fieldKey === fieldDef.key
                );
                if (existing) {
                  nextDraft[keyName] = (nextDraft[keyName] || []).map((e) =>
                    e.id === existing.id ? { ...e, visible: true } : e
                  );
                } else {
                  const h = nextDraft.cardSize?.heightMm || 54.0;
                  const w = nextDraft.cardSize?.widthMm || 85.6;
                  nextDraft[keyName] = [
                    ...(nextDraft[keyName] || []),
                    {
                      id: makeElementId('fld'),
                      type: 'FIELD',
                      fieldKey: fieldDef.key,
                      label: fieldDef.label,
                      showLabel: fieldDef.key !== 'fullName',
                      text: '',
                      visible: true,
                      locked: false,
                      autoFit: true,
                      allowWrap: fieldDef.type === 'multiline' || fieldDef.key === 'address',
                      minFontSizePt: 4.5,
                      xMm: 4,
                      yMm: Math.min(h - 8, 20),
                      widthMm: Math.min(48, w - 8),
                      heightMm: fieldDef.type === 'multiline' ? 10 : 5,
                      fontSizePt: 7.5,
                      fontWeight: 'normal',
                      color: '#091315',
                      align: 'left',
                      zIndex: 8,
                    },
                  ];
                }
              }
              openDraftInEditor(nextDraft);
            }}
            onClose={async () => {
              setFieldsDrawerOpen(false);
              if (fieldsDirty && activeTemplate) {
                try {
                  await apiRequest('/api/school/student-fields', {
                    method: 'PUT',
                    body: { fields, confirmDeleteWithData: false },
                  });
                  setFieldsDirty(false);
                  setBanner({ type: 'success', text: 'Updated student fields — live immediately for teachers.' });
                  await loadAll();
                } catch (err) {
                  setBanner({ type: 'error', text: err.message || 'Could not update fields.' });
                }
              }
            }}
          />
        )}

        {createModalOpen && (
          <div className="fixed inset-0 z-50 bg-ink/50 flex items-center justify-center p-4">
            <div className="bg-cream border-2 border-ink rounded-xl p-5 w-full max-w-sm space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="font-headline text-xl font-semibold text-ink">Create New Card</h2>
                <button type="button" onClick={() => setCreateModalOpen(false)} aria-label="Close">
                  <X className="h-4 w-4 text-ink" />
                </button>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => handleCreateNew('landscape')}
                  className="p-4 border border-ink rounded-lg hover:bg-ink hover:text-cream text-center space-y-2 transition-colors"
                >
                  <div className="mx-auto w-14 h-9 border-2 border-current rounded-sm" />
                  <p className="text-xs font-semibold">Landscape</p>
                </button>
                <button
                  type="button"
                  onClick={() => handleCreateNew('portrait')}
                  className="p-4 border border-ink rounded-lg hover:bg-ink hover:text-cream text-center space-y-2 transition-colors"
                >
                  <div className="mx-auto w-9 h-14 border-2 border-current rounded-sm" />
                  <p className="text-xs font-semibold">Portrait</p>
                </button>
              </div>
            </div>
          </div>
        )}

        {archivedModalOpen && (
          <div className="fixed inset-0 z-50 bg-ink/50 flex items-center justify-center p-4">
            <div className="bg-cream border-2 border-ink rounded-xl w-full max-w-md max-h-[80vh] flex flex-col overflow-hidden">
              <div className="px-5 py-4 border-b border-ink/20 flex items-center justify-between">
                <h2 className="font-headline text-xl font-semibold text-ink">Archived Templates</h2>
                <button type="button" onClick={() => setArchivedModalOpen(false)} aria-label="Close">
                  <X className="h-4 w-4 text-ink" />
                </button>
              </div>
              <div className="p-4 overflow-y-auto space-y-2">
                {archivedTemplates.length === 0 ? (
                  <p className="text-sm text-ink/70 text-center py-6">No archived templates yet.</p>
                ) : (
                  archivedTemplates.map((t) => (
                    <div
                      key={t._id}
                      className="border border-ink/25 rounded-lg p-3 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-ink truncate">{t.name}</p>
                        <p className="text-xs text-ink/65">
                          v{t.version || 1} · {t.cardSize?.widthMm} × {t.cardSize?.heightMm} mm
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleRestoreArchived(t)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-ink text-cream text-xs font-semibold shrink-0"
                      >
                        <RotateCcw className="h-3.5 w-3.5" /> Restore
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // === CANVA-STYLE CANVAS EDITOR MODE ===
  if (!draft) return null;

  const currentElements = draft[listKey] || [];
  const selectedElement = currentElements.find((e) => e.id === selectedElementId) || null;
  const cardW = draft.cardSize?.widthMm || 85.6;
  const cardH = draft.cardSize?.heightMm || 54.0;
  const fitPxPerMm = Math.max(2.6, Math.min(6.2, (canvasAreaWidth - 20) / cardW));
  const pxPerMm = fitPxPerMm * zoom;
  const sideWarnings = detectTemplateWarnings(draft, side, previewStudent, school);

  const frontGuides = (draft.frontElements || []).filter((e) => e.visible !== false && e.isGuide);
  const backGuides = (draft.backElements || []).filter((e) => e.visible !== false && e.isGuide);
  const frontPlaceholders = detectTemplateWarnings(draft, 'front', previewStudent, school);
  const backPlaceholders = detectTemplateWarnings(draft, 'back', previewStudent, school);

  const publishBlockers = [];
  if ((draft.frontElements || []).filter((e) => e.visible !== false && !e.isGuide).length === 0 && !draft.frontBackgroundRef) {
    publishBlockers.push('Front side has no printable elements.');
  }
  if (frontGuides.length + backGuides.length > 0) {
    publishBlockers.push(`${frontGuides.length + backGuides.length} visible visual-guide layer(s) must be hidden or deleted before publishing.`);
  }
  const hasBack =
    Boolean(draft.backBackgroundRef) ||
    (draft.backElements || []).some((e) => e.visible !== false && !e.isGuide);

  const crop = selectedElement?.crop || { x: 0, y: 0, width: 1, height: 1 };

  const toolItems = [
    { id: 'TEXT', label: 'Text', icon: Type, onClick: () => addBasicTool('TEXT') },
    { id: 'FIELDS', label: 'Student', icon: UserCheck, onClick: () => setActiveToolMenu(activeToolMenu === 'fields' ? null : 'fields') },
    { id: 'SCHOOL', label: 'School', icon: Shield, onClick: () => setActiveToolMenu(activeToolMenu === 'school' ? null : 'school') },
    { id: 'PHOTO', label: 'Photo', icon: Camera, onClick: () => addBasicTool('PHOTO') },
    { id: 'LOGO', label: 'Logo', icon: Shield, onClick: () => addBasicTool('LOGO') },
    { id: 'SIGNATURE', label: 'Signature', icon: PenTool, onClick: () => addBasicTool('SIGNATURE') },
    { id: 'STAMP', label: 'Stamp', icon: Stamp, onClick: () => addBasicTool('STAMP') },
    { id: 'IMAGE', label: 'Image', icon: ImageIcon, upload: (f) => handleImageUploadToDraft(f, '') },
    { id: 'SHAPES', label: 'Shapes', icon: Square, onClick: () => setActiveToolMenu(activeToolMenu === 'shapes' ? null : 'shapes') },
    { id: 'BG', label: 'Background', icon: ImageIcon, onClick: () => setActiveToolMenu(activeToolMenu === 'bg' ? null : 'bg') },
    { id: 'LAYERS', label: 'Layers', icon: Layers, onClick: () => setActiveToolMenu(activeToolMenu === 'layers' ? null : 'layers') },
  ];

  const renderElementPropertiesBody = (el) => (
    <div className="space-y-3 text-xs">
      <div className="flex items-center justify-between gap-2 pb-2 border-b border-ink/15">
        <span className="font-semibold text-ink truncate">{el.label || el.type}</span>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => updateSelectedElement({ locked: !el.locked }, true)}
            title={el.locked ? 'Unlock' : 'Lock'}
            className="p-1.5 rounded border border-ink/25 hover:bg-ink/10"
          >
            {el.locked ? <Lock className="h-3.5 w-3.5" /> : <Unlock className="h-3.5 w-3.5" />}
          </button>
          <button
            type="button"
            onClick={duplicateSelected}
            title="Duplicate"
            className="p-1.5 rounded border border-ink/25 hover:bg-ink/10"
          >
            <Copy className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={deleteSelected}
            title="Delete"
            className="p-1.5 rounded border border-ink/40 hover:bg-ink/10"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Contextual Controls per Element Type */}
      {['CUSTOM_TEXT', 'TEXT', 'STATIC_TEXT', 'HEADER_TEXT', 'FOOTER_TEXT', 'HEADER', 'FOOTER'].includes(el.type) && (
        <div>
          <label className="block font-medium text-ink/80 mb-1">Text</label>
          <textarea
            rows={2}
            value={el.text || ''}
            onChange={(e) => updateSelectedElement({ text: e.target.value })}
            placeholder="Optional text inside this layer"
            className="w-full px-2.5 py-1.5 rounded border border-ink/35 bg-cream text-ink"
          />
        </div>
      )}

      {['SCHOOL_NAME', 'SCHOOL_ADDRESS', 'SCHOOL_CONTACT', 'SCHOOL_EMAIL', 'SCHOOL_WEBSITE', 'ACADEMIC_YEAR'].includes(el.type) && (() => {
        const schoolKeyMap = {
          SCHOOL_NAME: { key: 'name', label: 'School Name' },
          SCHOOL_ADDRESS: { key: 'address', label: 'School Address' },
          SCHOOL_CONTACT: { key: 'phone', label: 'School Phone' },
          SCHOOL_EMAIL: { key: 'email', label: 'School Email' },
          SCHOOL_WEBSITE: { key: 'website', label: 'School Website (https://...)' },
          ACADEMIC_YEAR: { key: 'currentAcademicYear', label: 'Academic Year' },
        };
        const meta = schoolKeyMap[el.type];
        const currentVal = school?.[meta.key] || '';
        const draftVal = schoolEditDraft[el.id] !== undefined ? schoolEditDraft[el.id] : currentVal;
        return (
          <div className="space-y-1.5 border border-ink/20 rounded-lg p-2.5 bg-ink/5">
            <label className="block text-[11px] font-semibold text-ink">
              {meta.label} (updates all cards)
            </label>
            {el.type === 'SCHOOL_ADDRESS' ? (
              <textarea
                rows={2}
                value={draftVal}
                onChange={(e) => setSchoolEditDraft((prev) => ({ ...prev, [el.id]: e.target.value }))}
                className="w-full px-2 py-1 rounded border border-ink/35 bg-cream text-ink"
              />
            ) : (
              <input
                type={el.type === 'SCHOOL_EMAIL' ? 'email' : el.type === 'SCHOOL_WEBSITE' ? 'url' : 'text'}
                value={draftVal}
                onChange={(e) => setSchoolEditDraft((prev) => ({ ...prev, [el.id]: e.target.value }))}
                placeholder={el.type === 'SCHOOL_WEBSITE' ? 'https://yourschool.edu' : ''}
                className="w-full px-2 py-1 rounded border border-ink/35 bg-cream text-ink"
              />
            )}
            <button
              type="button"
              disabled={savingSchoolField}
              onClick={async () => {
                setSavingSchoolField(true);
                try {
                  const res = await apiRequest('/api/school/settings', {
                    method: 'PATCH',
                    body: {
                      name: school?.name || 'School',
                      address: school?.address || '',
                      phone: school?.phone || '',
                      email: school?.email || '',
                      website: school?.website || '',
                      principalName: school?.principalName || '',
                      currentAcademicYear: school?.currentAcademicYear || '2026-27',
                      [meta.key]: draftVal,
                    },
                  });
                  setSchool(res.school);
                  setSchoolEditDraft((prev) => {
                    const next = { ...prev };
                    delete next[el.id];
                    return next;
                  });
                  setBanner({ type: 'success', text: `${meta.label} updated across all cards.` });
                } catch (err) {
                  setBanner({ type: 'error', text: err.message || `Could not save ${meta.label}.` });
                } finally {
                  setSavingSchoolField(false);
                }
              }}
              className="px-2.5 py-1 rounded bg-ink text-cream text-[11px] font-semibold hover:opacity-90 disabled:opacity-50"
            >
              {savingSchoolField ? 'Saving...' : `Save ${meta.label}`}
            </button>
          </div>
        );
      })()}

      {el.groupId && (
        <div className="flex items-center justify-between gap-2 p-2 rounded border border-ink/25 bg-ink/5 text-[11px]">
          <span className="truncate font-medium">Grouped element</span>
          <button
            type="button"
            onClick={() => updateSelectedElement({ groupId: '' }, true)}
            className="underline font-semibold shrink-0"
          >
            Ungroup
          </button>
        </div>
      )}

      {['FIELD', 'STUDENT_FIELD'].includes(el.type) && (
        <div className="space-y-2">
          <div>
            <label className="block font-medium text-ink/80 mb-1">Student field</label>
            <select
              value={el.fieldKey || ''}
              onChange={(e) => {
                const f = fields.find((x) => x.key === e.target.value);
                updateSelectedElement({ fieldKey: e.target.value, label: f?.label || e.target.value }, true);
              }}
              className="w-full px-2 py-1.5 rounded border border-ink/35 bg-cream text-ink"
            >
              {fields.filter((f) => !f.archived).map((f) => (
                <option key={f.key} value={f.key}>
                  {f.label}
                </option>
              ))}
            </select>
          </div>
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={el.showLabel !== false}
              onChange={(e) => updateSelectedElement({ showLabel: e.target.checked }, true)}
              className="accent-ink"
            />
            Show label prefix
          </label>
          {el.showLabel !== false && (
            <div>
              <label className="block text-[11px] text-ink/75 mb-1">Label prefix</label>
              <input
                type="text"
                value={el.label || ''}
                onChange={(e) => updateSelectedElement({ label: e.target.value })}
                placeholder="e.g. Class, Std, ID"
                className="w-full px-2 py-1 rounded border border-ink/35 bg-cream text-ink"
              />
            </div>
          )}
          {(el.fieldKey === 'classDivision' || el.fieldKey === 'className') && (
            <div>
              <label className="block text-[11px] text-ink/75 mb-1">Class display format</label>
              <select
                value={el.valueFormat || 'full'}
                onChange={(e) => updateSelectedElement({ valueFormat: e.target.value }, true)}
                className="w-full px-2 py-1 rounded border border-ink/35 bg-cream text-ink"
              >
                <option value="full">Standard 5 - A (Full)</option>
                <option value="short_dash">5th - A</option>
                <option value="numeric_dash">5 - A</option>
                <option value="short_only">5th (Class only)</option>
                <option value="numeric_only">5 (Number only)</option>
                <option value="roman_dash">V - A (Roman)</option>
                <option value="roman_only">V (Roman only)</option>
              </select>
            </div>
          )}
        </div>
      )}

      {['SCHOOL_LOGO', 'SCHOOL_SIGNATURE', 'SIGNATURE', 'SCHOOL_STAMP', 'STAMP'].includes(el.type) && (
        <div className="space-y-2">
          <p className="text-[11px] text-ink/70">
            Upload a transparent PNG authorized by your school.
          </p>
          <div className="flex flex-wrap gap-2">
            <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-ink text-xs font-semibold cursor-pointer hover:bg-ink/5">
              <Upload className="h-3.5 w-3.5" />
              Upload / Replace
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="hidden"
                onChange={(e) => {
                  const kind =
                    el.type === 'SCHOOL_LOGO'
                      ? 'logo'
                      : el.type === 'SCHOOL_SIGNATURE' || el.type === 'SIGNATURE'
                      ? 'signature'
                      : 'stamp';
                  handleSchoolAssetUpload(kind, e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
            </label>
            {(el.type === 'SCHOOL_SIGNATURE' || el.type === 'SIGNATURE') && (
              <button
                type="button"
                onClick={() => setSigPadOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-ink text-xs font-semibold hover:bg-ink/5"
              >
                <PenTool className="h-3.5 w-3.5" /> Draw
              </button>
            )}
            <button
              type="button"
              onClick={() =>
                handleSchoolAssetRemove(
                  el.type === 'SCHOOL_LOGO'
                    ? 'logo'
                    : el.type === 'SCHOOL_SIGNATURE' || el.type === 'SIGNATURE'
                    ? 'signature'
                    : 'stamp'
                )
              }
              className="px-2.5 py-1.5 rounded border border-ink/35 text-xs hover:bg-ink/5"
            >
              Remove file
            </button>
          </div>
        </div>
      )}

      {el.type === 'IMAGE' && (
        <div className="space-y-2">
          <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-ink text-xs font-semibold cursor-pointer hover:bg-ink/5">
            <Upload className="h-3.5 w-3.5" /> Replace image
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="hidden"
              onChange={(e) => {
                handleImageUploadToDraft(e.target.files?.[0], el.id);
                e.target.value = '';
              }}
            />
          </label>
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(el.isGuide)}
              onChange={(e) => updateSelectedElement({ isGuide: e.target.checked }, true)}
              className="accent-ink"
            />
            Non-printing reference only
          </label>
        </div>
      )}

      {['CURVE', 'SVG_PATH', 'LINE', 'RECTANGLE', 'ROUNDED_RECTANGLE', 'CIRCLE', 'ELLIPSE'].includes(el.type) && (
        <div className="space-y-2 border border-ink/20 rounded-lg p-2.5 bg-ink/5">
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[11px] text-ink/75 mb-1">Stroke / Curve</label>
              <input
                type="color"
                value={el.strokeColor || el.color || '#091315'}
                onChange={(e) => updateSelectedElement({ strokeColor: e.target.value, color: e.target.value })}
                className="w-full h-8 rounded border border-ink/35 cursor-pointer"
              />
            </div>
            <div>
              <label className="block text-[11px] text-ink/75 mb-1">Thickness (mm)</label>
              <input
                type="number"
                step="0.1"
                min="0"
                max="5"
                value={el.strokeWidthMm ?? 0.5}
                onChange={(e) => updateSelectedElement({ strokeWidthMm: Number(e.target.value) })}
                className="w-full px-2 py-1 rounded border border-ink/35 bg-cream"
              />
            </div>
          </div>
          {el.type !== 'CURVE' && el.type !== 'LINE' && (
            <div>
              <label className="block text-[11px] text-ink/75 mb-1">Shape Fill</label>
              <input
                type="color"
                value={el.backgroundColor || '#012c5f'}
                onChange={(e) => updateSelectedElement({ backgroundColor: e.target.value })}
                className="w-full h-8 rounded border border-ink/35 cursor-pointer"
              />
            </div>
          )}
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[11px] text-ink/75 mb-1">Opacity</label>
              <input
                type="range"
                min="0.1"
                max="1"
                step="0.05"
                value={typeof el.opacity === 'number' ? el.opacity : 1}
                onChange={(e) => updateSelectedElement({ opacity: Number(e.target.value) })}
                className="w-full accent-ink"
              />
            </div>
            <div>
              <label className="block text-[11px] text-ink/75 mb-1">Rotate (°)</label>
              <input
                type="number"
                step="1"
                min="-180"
                max="180"
                value={el.rotation || 0}
                onChange={(e) => updateSelectedElement({ rotation: Number(e.target.value) })}
                className="w-full px-2 py-1 rounded border border-ink/35 bg-cream"
              />
            </div>
          </div>
          <button
            type="button"
            onClick={() =>
              applyColorToLinked(
                el.type === 'CURVE' || el.type === 'LINE' ? 'strokeColor' : 'backgroundColor',
                el.type === 'CURVE' || el.type === 'LINE' ? el.strokeColor || el.color || '#091315' : el.backgroundColor || '#012c5f',
                el
              )
            }
            className="w-full py-1.5 rounded border border-ink/40 bg-cream text-[11px] font-semibold text-ink hover:bg-ink/10"
          >
            Apply color to linked elements
          </button>
          {el.type === 'CURVE' && (
            <p className="text-[10px] text-ink/70">Drag the circular control handles on the canvas to reshape this curve.</p>
          )}
        </div>
      )}

      {el.type === 'STUDENT_PHOTO' && (
        <div className="space-y-2 border border-ink/20 rounded-lg p-2.5 bg-ink/5">
          <div>
            <label className="block text-[11px] text-ink/75 mb-1">Frame Shape</label>
            <div className="grid grid-cols-3 gap-1">
              {[
                ['rect', 'Square'],
                ['rounded', 'Rounded'],
                ['circle', 'Circle'],
              ].map(([id, lbl]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => updateSelectedElement({ photoShape: id }, true)}
                  className={`py-1 rounded border text-[10px] font-semibold ${
                    (el.photoShape || 'rounded') === id ? 'bg-ink text-cream border-ink' : 'bg-cream border-ink/30 text-ink'
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[11px] text-ink/75 mb-1">Border Color</label>
              <input
                type="color"
                value={el.strokeColor || '#52525B'}
                onChange={(e) => updateSelectedElement({ strokeColor: e.target.value })}
                className="w-full h-8 rounded border border-ink/35 cursor-pointer"
              />
            </div>
            <div>
              <label className="block text-[11px] text-ink/75 mb-1">Border (mm)</label>
              <input
                type="number"
                step="0.1"
                min="0"
                max="3"
                value={el.strokeWidthMm ?? 0.4}
                onChange={(e) => updateSelectedElement({ strokeWidthMm: Number(e.target.value) })}
                className="w-full px-2 py-1 rounded border border-ink/35 bg-cream"
              />
            </div>
          </div>
          <div>
            <label className="block text-[11px] text-ink/75 mb-1">Photo Zoom ({(el.photoZoom || 1).toFixed(1)}×)</label>
            <input
              type="range"
              min="1"
              max="2.5"
              step="0.1"
              value={el.photoZoom || 1}
              onChange={(e) => updateSelectedElement({ photoZoom: Number(e.target.value) })}
              className="w-full accent-ink"
            />
          </div>
        </div>
      )}

      {el.type === 'ICON' && (
        <div className="space-y-2 border border-ink/20 rounded-lg p-2.5 bg-ink/5">
          <div>
            <label className="block text-[11px] text-ink/75 mb-1">Icon</label>
            <select
              value={el.iconName || 'globe'}
              onChange={(e) => updateSelectedElement({ iconName: e.target.value }, true)}
              className="w-full px-2 py-1 rounded border border-ink/35 bg-cream text-ink"
            >
              {['globe', 'phone', 'mail', 'location', 'info', 'calendar', 'shield', 'user', 'check'].map((ic) => (
                <option key={ic} value={ic}>{ic}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] text-ink/75 mb-1">Color</label>
            <input
              type="color"
              value={el.color || '#091315'}
              onChange={(e) => updateSelectedElement({ color: e.target.value })}
              className="w-full h-8 rounded border border-ink/35 cursor-pointer"
            />
          </div>
        </div>
      )}

      {['QR_CODE', 'BARCODE'].includes(el.type) && (
        <div className="space-y-2 border border-ink/20 rounded-lg p-2.5 bg-ink/5">
          <p className="text-[10px] text-ink/75">
            Privacy-safe: encodes only the student ID (never Aadhaar, phone, DOB, or address).
          </p>
          <select
            value={el.qrPayloadMode || 'admissionNumber'}
            onChange={(e) => updateSelectedElement({ qrPayloadMode: e.target.value }, true)}
            className="w-full px-2 py-1 rounded border border-ink/35 bg-cream text-ink"
          >
            <option value="admissionNumber">Admission / Student ID</option>
            <option value="verificationUrl">School Code + Student ID</option>
          </select>
        </div>
      )}

      {/* Typography / Color controls for text & shapes */}
      {!['SCHOOL_LOGO', 'SCHOOL_SIGNATURE', 'SCHOOL_STAMP', 'STUDENT_PHOTO', 'IMAGE', 'CURVE', 'SVG_PATH', 'ICON', 'QR_CODE', 'BARCODE'].includes(el.type) && (
        <div className="space-y-2.5 pt-1">
          {el.type !== 'BADGE' && (
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] text-ink/75 mb-1">Size (pt)</label>
                <input
                  type="number"
                  step="0.5"
                  min="4"
                  max="36"
                  value={el.fontSizePt || 8}
                  onChange={(e) => updateSelectedElement({ fontSizePt: Number(e.target.value) })}
                  className="w-full px-2 py-1 rounded border border-ink/35 bg-cream"
                />
              </div>
              <div>
                <label className="block text-[11px] text-ink/75 mb-1">Weight</label>
                <select
                  value={el.fontWeight || 'normal'}
                  onChange={(e) => updateSelectedElement({ fontWeight: e.target.value }, true)}
                  className="w-full px-2 py-1 rounded border border-ink/35 bg-cream"
                >
                  <option value="normal">Regular</option>
                  <option value="bold">Bold</option>
                </select>
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[11px] text-ink/75 mb-1">
                {el.type === 'BADGE' ? 'Border' : 'Text color'}
              </label>
              <input
                type="color"
                value={el.type === 'BADGE' ? el.strokeColor || el.color || '#091315' : el.color || '#091315'}
                onChange={(e) =>
                  updateSelectedElement(
                    el.type === 'BADGE'
                      ? { strokeColor: e.target.value, color: e.target.value }
                      : { color: e.target.value }
                  )
                }
                className="w-full h-8 rounded border border-ink/35 cursor-pointer"
              />
            </div>
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-[11px] text-ink/75">Fill</label>
                {el.backgroundColor && (
                  <button
                    type="button"
                    onClick={() => updateSelectedElement({ backgroundColor: '' }, true)}
                    className="text-[10px] underline text-ink/70 hover:text-ink"
                  >
                    Clear
                  </button>
                )}
              </div>
              <input
                type="color"
                value={el.backgroundColor || '#FFFFFF'}
                onChange={(e) => updateSelectedElement({ backgroundColor: e.target.value })}
                className="w-full h-8 rounded border border-ink/35 cursor-pointer"
              />
            </div>
          </div>

          {el.type !== 'BADGE' && (
            <div>
              <label className="block text-[11px] text-ink/75 mb-1">Alignment</label>
              <div className="grid grid-cols-3 gap-1">
                {['left', 'center', 'right'].map((a) => (
                  <button
                    key={a}
                    type="button"
                    onClick={() => updateSelectedElement({ align: a }, true)}
                    className={`py-1 rounded border text-[11px] capitalize ${
                      (el.align || 'left') === a ? 'bg-ink text-cream border-ink' : 'border-ink/25 text-ink'
                    }`}
                  >
                    {a}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      <button
        type="button"
        onClick={moveSelectedToOtherSide}
        className="w-full py-1.5 rounded border border-ink/35 text-xs font-medium text-ink hover:bg-ink/5"
      >
        Move to {side === 'front' ? 'Back' : 'Front'} side
      </button>

      {/* Collapsed Advanced Settings (technical mm / Z-index / opacity / crop / auto-fit) */}
      <div className="border-t border-ink/15 pt-2">
        <button
          type="button"
          onClick={() => setAdvancedOpen((v) => !v)}
          className="w-full flex items-center justify-between py-1 text-[11px] font-semibold text-ink/75"
        >
          <span>Advanced Settings</span>
          {advancedOpen ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
        </button>

        {advancedOpen && (
          <div className="pt-2 space-y-2 text-[11px]">
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-ink/70 mb-0.5">X (mm)</label>
                <input
                  type="number"
                  step="0.5"
                  value={el.xMm}
                  onChange={(e) => updateSelectedElement({ xMm: Number(e.target.value) })}
                  className="w-full px-2 py-1 rounded border border-ink/30 bg-cream"
                />
              </div>
              <div>
                <label className="block text-ink/70 mb-0.5">Y (mm)</label>
                <input
                  type="number"
                  step="0.5"
                  value={el.yMm}
                  onChange={(e) => updateSelectedElement({ yMm: Number(e.target.value) })}
                  className="w-full px-2 py-1 rounded border border-ink/30 bg-cream"
                />
              </div>
              <div>
                <label className="block text-ink/70 mb-0.5">Width (mm)</label>
                <input
                  type="number"
                  step="0.5"
                  min="0.3"
                  value={el.widthMm}
                  onChange={(e) => updateSelectedElement({ widthMm: Number(e.target.value) })}
                  className="w-full px-2 py-1 rounded border border-ink/30 bg-cream"
                />
              </div>
              <div>
                <label className="block text-ink/70 mb-0.5">Height (mm)</label>
                <input
                  type="number"
                  step="0.5"
                  min="0.3"
                  value={el.heightMm}
                  onChange={(e) => updateSelectedElement({ heightMm: Number(e.target.value) })}
                  className="w-full px-2 py-1 rounded border border-ink/30 bg-cream"
                />
              </div>
              <div>
                <label className="block text-ink/70 mb-0.5">Layer (Z)</label>
                <input
                  type="number"
                  value={el.zIndex ?? 1}
                  onChange={(e) => updateSelectedElement({ zIndex: Number(e.target.value) })}
                  className="w-full px-2 py-1 rounded border border-ink/30 bg-cream"
                />
              </div>
              <div>
                <label className="block text-ink/70 mb-0.5">Opacity ({Math.round((el.opacity ?? 1) * 100)}%)</label>
                <input
                  type="range"
                  min="0.1"
                  max="1"
                  step="0.05"
                  value={el.opacity ?? 1}
                  onChange={(e) => updateSelectedElement({ opacity: Number(e.target.value) })}
                  className="w-full accent-ink mt-1"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-ink/70 mb-0.5">Safe margin (mm)</label>
                <input
                  type="number"
                  step="0.5"
                  min="1"
                  max="10"
                  value={draft.cardSize?.safeMarginMm ?? 3}
                  onChange={(e) =>
                    mutateDraft((prev) => ({
                      ...prev,
                      cardSize: { ...prev.cardSize, safeMarginMm: Number(e.target.value) },
                    }))
                  }
                  className="w-full px-2 py-1 rounded border border-ink/30 bg-cream"
                />
              </div>
              <div>
                <label className="block text-ink/70 mb-0.5">Min font (pt)</label>
                <input
                  type="number"
                  step="0.5"
                  min="4"
                  max="14"
                  value={el.minFontSizePt ?? 5}
                  onChange={(e) => updateSelectedElement({ minFontSizePt: Number(e.target.value) })}
                  className="w-full px-2 py-1 rounded border border-ink/30 bg-cream"
                />
              </div>
            </div>

            {el.type === 'IMAGE' && (
              <div className="grid grid-cols-2 gap-2 pt-1">
                {['x', 'y', 'width', 'height'].map((k) => (
                  <div key={k}>
                    <label className="block text-ink/70 mb-0.5">Crop {k.toUpperCase()} (%)</label>
                    <input
                      type="number"
                      min={k === 'x' || k === 'y' ? 0 : 10}
                      max={k === 'x' || k === 'y' ? 90 : 100}
                      value={Math.round((crop[k] ?? (k === 'width' || k === 'height' ? 1 : 0)) * 100)}
                      onChange={(e) =>
                        updateSelectedElement({
                          crop: {
                            ...crop,
                            [k]: Math.max(0, Math.min(1, Number(e.target.value) / 100)),
                          },
                        })
                      }
                      className="w-full px-2 py-1 rounded border border-ink/30 bg-cream"
                    />
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div className="flex flex-col h-[calc(100vh-5rem)] lg:h-[calc(100vh-4rem)] -m-4 sm:-m-6 lg:-m-8 bg-cream overflow-hidden">
      {/* Top Editor Bar */}
      <header className="px-3 sm:px-4 py-2.5 border-b border-ink/20 bg-cream flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={() => {
              setSelectedElementId(null);
              setMode('overview');
            }}
            className="min-h-[38px] px-2.5 rounded-lg border border-ink/25 text-ink hover:bg-ink/5 inline-flex items-center gap-1.5 text-xs font-semibold shrink-0"
          >
            <ArrowLeft className="h-4 w-4" />
            <span className="hidden sm:inline">Done</span>
          </button>
          <input
            type="text"
            value={draft.name}
            onChange={(e) => mutateDraft((prev) => ({ ...prev, name: e.target.value }), false)}
            aria-label="Design name"
            className="font-semibold text-sm text-ink bg-transparent border-b border-transparent hover:border-ink/30 focus:border-ink focus:outline-none px-1 py-0.5 min-w-0 max-w-[140px] sm:max-w-[220px] truncate"
          />
          <span className="hidden md:inline-block text-[11px] text-ink/65 shrink-0">
            {saveState === 'saving'
              ? 'Saving...'
              : saveState === 'failed'
              ? 'Save failed'
              : 'Saved'}
          </span>
          {saveState === 'failed' && (
            <button
              type="button"
              onClick={() => persistDraftNow(draft, fieldsDirty ? fields : undefined)}
              className="text-[11px] underline font-semibold text-ink shrink-0"
            >
              Retry
            </button>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            disabled={historyIdx <= 0}
            onClick={handleUndo}
            aria-label="Undo"
            className="p-2 rounded-lg border border-ink/25 text-ink hover:bg-ink/5 disabled:opacity-35"
          >
            <Undo2 className="h-4 w-4" />
          </button>
          <button
            type="button"
            disabled={historyIdx >= history.length - 1}
            onClick={handleRedo}
            aria-label="Redo"
            className="p-2 rounded-lg border border-ink/25 text-ink hover:bg-ink/5 disabled:opacity-35"
          >
            <Redo2 className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => {
              setSelectedElementId(null);
              setPreviewMode((v) => !v);
            }}
            className={`min-h-[38px] px-3 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 ${
              previewMode ? 'bg-ink text-cream border-ink' : 'border-ink/35 text-ink hover:bg-ink/5'
            }`}
          >
            <Eye className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Preview</span>
          </button>
          <button
            type="button"
            onClick={openPublishModal}
            className="min-h-[38px] px-3.5 rounded-lg bg-ink text-cream text-xs font-semibold hover:opacity-90"
          >
            Publish
          </button>
          <div className="relative">
            <button
              type="button"
              onClick={() => setMoreOpen((v) => !v)}
              aria-label="More editor actions"
              className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-lg border border-ink/35 text-ink hover:bg-ink/5"
            >
              <MoreVertical className="h-4 w-4" />
            </button>
            {moreOpen && (
              <div className="absolute right-0 mt-1.5 w-52 bg-cream border border-ink rounded-lg py-1 z-50 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    setMoreOpen(false);
                    setFieldsDrawerOpen(true);
                  }}
                  className="w-full text-left px-3.5 py-2 hover:bg-ink/10 text-ink flex items-center gap-2"
                >
                  <SlidersHorizontal className="h-3.5 w-3.5" /> Manage Fields
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMoreOpen(false);
                    setShowRefOverlay((v) => !v);
                  }}
                  className="w-full text-left px-3.5 py-2 hover:bg-ink/10 text-ink"
                >
                  {showRefOverlay ? 'Hide Reference Onion-Skin' : 'Show Reference Onion-Skin'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMoreOpen(false);
                    setShowSafeMargins((v) => !v);
                  }}
                  className="w-full text-left px-3.5 py-2 hover:bg-ink/10 text-ink"
                >
                  {showSafeMargins ? 'Hide Safe Margin Guide' : 'Show Safe Margin Guide'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMoreOpen(false);
                    mutateDraft((prev) => ({
                      ...prev,
                      cardSize: {
                        ...prev.cardSize,
                        widthMm: prev.cardSize.heightMm,
                        heightMm: prev.cardSize.widthMm,
                        preset:
                          prev.cardSize.heightMm > prev.cardSize.widthMm
                            ? 'CR80_LANDSCAPE'
                            : 'CR80_PORTRAIT',
                      },
                    }));
                  }}
                  className="w-full text-left px-3.5 py-2 hover:bg-ink/10 text-ink"
                >
                  Swap Portrait / Landscape
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMoreOpen(false);
                    handleAutoArrangeFields();
                  }}
                  className="w-full text-left px-3.5 py-2 hover:bg-ink/10 text-ink flex items-center gap-2"
                >
                  <SlidersHorizontal className="h-3.5 w-3.5" /> Auto Arrange Fields
                </button>
                <button
                  type="button"
                  onClick={handleRepair}
                  className="w-full text-left px-3.5 py-2 hover:bg-ink/10 text-ink flex items-center gap-2"
                >
                  <Wrench className="h-3.5 w-3.5" /> Auto-Repair Draft
                </button>
                <button
                  type="button"
                  onClick={handleDiscardDraft}
                  className="w-full text-left px-3.5 py-2 hover:bg-ink/10 text-ink flex items-center gap-2 border-t border-ink/15"
                >
                  <Trash2 className="h-3.5 w-3.5" /> Discard Draft
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Main Editor Body */}
      <div className="flex-1 flex min-h-0 overflow-hidden relative">
        {/* Desktop Left Toolbar */}
        <aside className="hidden lg:flex flex-col w-20 border-r border-ink/20 bg-cream py-2 px-1.5 gap-1 shrink-0 overflow-y-auto">
          {toolItems.map((tool) => {
            const Icon = tool.icon;
            if (tool.upload) {
              return (
                <label
                  key={tool.id}
                  className="flex flex-col items-center justify-center py-2.5 rounded-lg text-[10px] font-medium text-ink hover:bg-ink/10 cursor-pointer gap-1"
                >
                  <Icon className="h-4 w-4" />
                  <span>{tool.label}</span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    onChange={(e) => {
                      tool.upload(e.target.files?.[0]);
                      e.target.value = '';
                    }}
                  />
                </label>
              );
            }
            return (
              <button
                key={tool.id}
                type="button"
                onClick={tool.onClick}
                className={`flex flex-col items-center justify-center py-2.5 rounded-lg text-[10px] font-medium gap-1 ${
                  activeToolMenu === tool.id.toLowerCase()
                    ? 'bg-ink text-cream'
                    : 'text-ink hover:bg-ink/10'
                }`}
              >
                <Icon className="h-4 w-4" />
                <span>{tool.label}</span>
              </button>
            );
          })}
        </aside>

        {/* Contextual Flyout for Student Fields / Shapes / Background */}
        {activeToolMenu && (
          <div className="fixed lg:static inset-x-3 bottom-16 lg:inset-auto z-40 lg:z-20 lg:w-60 bg-cream border lg:border-0 lg:border-r border-ink lg:border-ink/20 rounded-xl lg:rounded-none p-3.5 overflow-y-auto max-h-[55vh] lg:max-h-full shrink-0 space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <p className="font-semibold text-ink capitalize">{activeToolMenu}</p>
              <button type="button" onClick={() => setActiveToolMenu(null)} aria-label="Close panel">
                <X className="h-4 w-4 text-ink" />
              </button>
            </div>

            {activeToolMenu === 'fields' && (
              <div className="space-y-3">
                <div className="space-y-1">
                  <p className="text-[11px] font-semibold text-ink/60 uppercase">Student</p>
                  {fields.filter((f) => !f.archived).map((f) => (
                    <button
                      key={f.key}
                      type="button"
                      onClick={() => addStudentFieldLayer(f)}
                      className="w-full text-left px-2.5 py-2 rounded border border-ink/20 hover:bg-ink/10 flex items-center justify-between"
                    >
                      <span>{f.label}</span>
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  ))}
                </div>

                <div className="space-y-1 pt-2 border-t border-ink/15">
                  <p className="text-[11px] font-semibold text-ink/60 uppercase">School</p>
                  {[
                    ['SCHOOL_NAME', 'School Name'],
                    ['SCHOOL_ADDRESS', 'School Address'],
                    ['SCHOOL_CONTACT', 'School Phone'],
                    ['SCHOOL_EMAIL', 'School Email'],
                    ['ACADEMIC_YEAR', 'Academic Year'],
                  ].map(([t, lbl]) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => addSchoolInfoLayer(t, lbl)}
                      className="w-full text-left px-2.5 py-2 rounded border border-ink/20 hover:bg-ink/10 flex items-center justify-between"
                    >
                      <span>{lbl}</span>
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setActiveToolMenu(null);
                    setFieldsDrawerOpen(true);
                  }}
                  className="w-full py-2 rounded bg-ink text-cream font-semibold"
                >
                  Manage Fields
                </button>
              </div>
            )}

            {activeToolMenu === 'school' && (
              <div className="space-y-1.5">
                {[
                  ['SCHOOL_NAME', 'School Name'],
                  ['SCHOOL_ADDRESS', 'School Address'],
                  ['SCHOOL_CONTACT', 'School Phone'],
                  ['SCHOOL_EMAIL', 'School Email'],
                  ['ACADEMIC_YEAR', 'Academic Year'],
                ].map(([t, lbl]) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => addSchoolInfoLayer(t, lbl)}
                    className="w-full text-left px-2.5 py-2 rounded border border-ink/20 hover:bg-ink/10 flex items-center justify-between"
                  >
                    <span>{lbl}</span>
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                ))}
              </div>
            )}

            {activeToolMenu === 'layers' && (
              <div className="space-y-1.5">
                {[...currentElements]
                  .sort((a, b) => (b.zIndex || 1) - (a.zIndex || 1))
                  .map((item) => (
                    <div
                      key={item.id}
                      onClick={() => setSelectedElementId(item.id)}
                      className={`px-2 py-1.5 rounded border flex items-center justify-between gap-1 cursor-pointer ${
                        selectedElementId === item.id ? 'bg-ink text-cream border-ink' : 'border-ink/20 hover:bg-ink/5'
                      }`}
                    >
                      <span className="truncate text-[11px] font-medium">
                        {item.groupId ? `[G] ` : ''}
                        {item.label || item.text || item.type}
                      </span>
                      <div className="flex items-center gap-0.5 shrink-0">
                        <button
                          type="button"
                          title="Bring forward"
                          onClick={(e) => {
                            e.stopPropagation();
                            mutateDraft((prev) => ({
                              ...prev,
                              [listKey]: prev[listKey].map((x) =>
                                x.id === item.id ? { ...x, zIndex: (x.zIndex || 1) + 1 } : x
                              ),
                            }));
                          }}
                          className="p-0.5 hover:opacity-70"
                        >
                          <ChevronUp className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          title="Send backward"
                          onClick={(e) => {
                            e.stopPropagation();
                            mutateDraft((prev) => ({
                              ...prev,
                              [listKey]: prev[listKey].map((x) =>
                                x.id === item.id ? { ...x, zIndex: Math.max(0, (x.zIndex || 1) - 1) } : x
                              ),
                            }));
                          }}
                          className="p-0.5 hover:opacity-70"
                        >
                          <ChevronDown className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          title={item.visible === false ? 'Show' : 'Hide'}
                          onClick={(e) => {
                            e.stopPropagation();
                            mutateDraft((prev) => ({
                              ...prev,
                              [listKey]: prev[listKey].map((x) =>
                                x.id === item.id ? { ...x, visible: x.visible === false } : x
                              ),
                            }));
                          }}
                          className="p-0.5 hover:opacity-70"
                        >
                          <Eye className={`h-3 w-3 ${item.visible === false ? 'opacity-35' : ''}`} />
                        </button>
                      </div>
                    </div>
                  ))}
              </div>
            )}

            {activeToolMenu === 'shapes' && (
              <div className="space-y-1.5">
                <button
                  type="button"
                  onClick={() => addBasicTool('RECT')}
                  className="w-full text-left px-3 py-2 rounded border border-ink/25 hover:bg-ink/10 font-medium"
                >
                  Rectangle / Header Bar
                </button>
                <button
                  type="button"
                  onClick={() => addBasicTool('CIRCLE')}
                  className="w-full text-left px-3 py-2 rounded border border-ink/25 hover:bg-ink/10 font-medium"
                >
                  Circle / Ring
                </button>
                <button
                  type="button"
                  onClick={() => addBasicTool('LINE')}
                  className="w-full text-left px-3 py-2 rounded border border-ink/25 hover:bg-ink/10 font-medium"
                >
                  Divider Line
                </button>
                <button
                  type="button"
                  onClick={() => addBasicTool('CURVE')}
                  className="w-full text-left px-3 py-2 rounded border border-ink/25 hover:bg-ink/10 font-medium"
                >
                  Editable Curve (Bezier)
                </button>
                <button
                  type="button"
                  onClick={() => addBasicTool('ICON')}
                  className="w-full text-left px-3 py-2 rounded border border-ink/25 hover:bg-ink/10 font-medium"
                >
                  Vector Icon (Globe / Phone / Mail)
                </button>
                <button
                  type="button"
                  onClick={() => addBasicTool('QR')}
                  className="w-full text-left px-3 py-2 rounded border border-ink/25 hover:bg-ink/10 font-medium"
                >
                  Dynamic QR Code (Student ID)
                </button>
                <button
                  type="button"
                  onClick={() => addBasicTool('BARCODE')}
                  className="w-full text-left px-3 py-2 rounded border border-ink/25 hover:bg-ink/10 font-medium"
                >
                  Dynamic Barcode (Code 128)
                </button>
              </div>
            )}

            {activeToolMenu === 'bg' && (
              <div className="space-y-3">
                <div>
                  <label className="block text-[11px] text-ink/75 mb-1">Card Base Color</label>
                  <input
                    type="color"
                    value={draft.theme?.backgroundColor || '#FFFFFF'}
                    onChange={(e) =>
                      mutateDraft((prev) => ({
                        ...prev,
                        theme: { ...prev.theme, backgroundColor: e.target.value },
                      }))
                    }
                    className="w-full h-9 rounded border border-ink/35 cursor-pointer"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-ink/75 mb-1">Card Font</label>
                  <select
                    value={draft.theme?.fontFamily || 'Helvetica'}
                    onChange={(e) =>
                      mutateDraft((prev) => ({
                        ...prev,
                        theme: { ...prev.theme, fontFamily: e.target.value },
                      }))
                    }
                    className="w-full px-2 py-1.5 rounded border border-ink/35 bg-cream"
                  >
                    <option value="Helvetica">Sans (Helvetica)</option>
                    <option value="Times-Roman">Serif (Times)</option>
                    <option value="Courier">Mono (Courier)</option>
                  </select>
                </div>
                <label className="w-full inline-flex items-center justify-center gap-1.5 py-2 rounded border border-ink font-semibold cursor-pointer hover:bg-ink/5">
                  <Upload className="h-3.5 w-3.5" /> Upload {side} background
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    onChange={(e) => {
                      handleBackgroundUpload(e.target.files?.[0]);
                      e.target.value = '';
                    }}
                  />
                </label>
                {(side === 'front' ? draft.frontBackgroundRef : draft.backBackgroundRef) && (
                  <button
                    type="button"
                    onClick={handleRemoveBackground}
                    className="w-full py-1.5 rounded border border-ink/35 hover:bg-ink/5"
                  >
                    Remove background image
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {/* Center Responsive Canvas Workspace */}
        <section
          ref={canvasAreaRef}
          onClick={() => {
            setSelectedElementId(null);
            setMoreOpen(false);
          }}
          className="flex-1 min-w-0 flex flex-col items-center justify-center p-3 sm:p-6 overflow-auto bg-ink/[0.04] gap-4 pb-20 lg:pb-6"
        >
          {/* Quiet Side Switch + Zoom Controls */}
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex flex-wrap items-center justify-center gap-3 bg-cream border border-ink/25 rounded-lg px-2 py-1"
          >
            <div className="inline-flex rounded border border-ink/20 overflow-hidden">
              {['front', 'back'].map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => {
                    setSide(s);
                    setSelectedElementId(null);
                  }}
                  className={`px-3 py-1 text-xs font-semibold capitalize ${
                    side === s ? 'bg-ink text-cream' : 'text-ink hover:bg-ink/5'
                  }`}
                >
                  {s}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setZoom((z) => Math.max(0.5, Math.round((z - 0.15) * 100) / 100))}
                aria-label="Zoom out"
                className="p-1 text-ink hover:bg-ink/10 rounded"
              >
                <ZoomOut className="h-3.5 w-3.5" />
              </button>
              <span className="text-[11px] font-medium w-10 text-center text-ink">
                {Math.round(zoom * 100)}%
              </span>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.min(2, Math.round((z + 0.15) * 100) / 100))}
                aria-label="Zoom in"
                className="p-1 text-ink hover:bg-ink/10 rounded"
              >
                <ZoomIn className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setZoom(1)}
                title="Fit to screen"
                aria-label="Fit to screen"
                className="p-1 text-ink hover:bg-ink/10 rounded"
              >
                <Maximize2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <CardPreviewCanvas
            template={draft}
            side={side}
            student={previewStudent}
            school={school}
            pxPerMm={pxPerMm}
            interactive={!previewMode}
            isPreview={previewMode}
            showSafeMargins={showSafeMargins}
            showReferenceOverlay={showRefOverlay}
            selectedElementId={selectedElementId}
            onSelectElement={setSelectedElementId}
            onChangeElement={(id, patch) => {
              setDraft((prev) => ({
                ...prev,
                [listKey]: (prev[listKey] || []).map((e) => (e.id === id ? { ...e, ...patch } : e)),
              }));
            }}
            onCommitChange={() => pushDraftSnapshot(draft)}
          />

          {sideWarnings.length > 0 && !previewMode && (
            <p className="text-[11px] text-ink/75 text-center max-w-md">
              {sideWarnings.length} layout check note(s) on {side} side — tap an outlined box to adjust.
            </p>
          )}
        </section>

        {/* Desktop Right Properties Panel — HIDDEN when nothing is selected! */}
        {selectedElement && !previewMode && (
          <aside className="hidden lg:block w-64 border-l border-ink/20 bg-cream p-4 overflow-y-auto shrink-0">
            {renderElementPropertiesBody(selectedElement)}
          </aside>
        )}

        {/* Mobile Bottom Sheet Properties when an element is tapped */}
        {selectedElement && !previewMode && (
          <div className="lg:hidden fixed inset-x-0 bottom-14 z-40 max-h-[48vh] bg-cream border-t-2 border-ink p-4 overflow-y-auto">
            {renderElementPropertiesBody(selectedElement)}
            <button
              type="button"
              onClick={() => setSelectedElementId(null)}
              className="mt-3 w-full py-2 rounded border border-ink/40 text-xs font-semibold text-ink"
            >
              Close Properties
            </button>
          </div>
        )}
      </div>

      {/* Mobile Compact Bottom Editing Toolbar */}
      <nav
        aria-label="Mobile card tools"
        className="lg:hidden fixed inset-x-0 bottom-0 z-30 bg-cream border-t border-ink/25 flex items-center gap-1 overflow-x-auto px-2 py-1.5"
      >
        {toolItems.map((tool) => {
          const Icon = tool.icon;
          if (tool.upload) {
            return (
              <label
                key={tool.id}
                className="min-w-[56px] min-h-[44px] flex flex-col items-center justify-center rounded-lg text-[10px] font-medium text-ink shrink-0 cursor-pointer"
              >
                <Icon className="h-4 w-4" />
                <span>{tool.label}</span>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="hidden"
                  onChange={(e) => {
                    tool.upload(e.target.files?.[0]);
                    e.target.value = '';
                  }}
                />
              </label>
            );
          }
          return (
            <button
              key={tool.id}
              type="button"
              onClick={tool.onClick}
              className={`min-w-[56px] min-h-[44px] flex flex-col items-center justify-center rounded-lg text-[10px] font-medium shrink-0 ${
                activeToolMenu === tool.id.toLowerCase() ? 'bg-ink text-cream' : 'text-ink'
              }`}
            >
              <Icon className="h-4 w-4" />
              <span>{tool.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Manage Fields Drawer */}
      {fieldsDrawerOpen && (
        <ManageFieldsDrawer
          fields={fields}
          template={draft}
          onChangeFields={(next) => {
            setFields(next);
            setFieldsDirty(true);
          }}
          onToggleFieldOnCard={handleToggleFieldOnCard}
          onClose={() => {
            setFieldsDrawerOpen(false);
            if (fieldsDirty && draft?._id && !draft.isActive) {
              persistDraftNow(draft, fields);
            }
          }}
        />
      )}

      {/* Unified Publish Review Modal */}
      {publishModalOpen && (
        <div className="fixed inset-0 z-50 bg-ink/60 flex items-center justify-center p-4">
          <div className="bg-cream border-2 border-ink rounded-xl w-full max-w-md p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-headline text-xl font-semibold text-ink">Publish Card Design</h2>
              <button type="button" onClick={() => setPublishModalOpen(false)} aria-label="Close">
                <X className="h-4 w-4 text-ink" />
              </button>
            </div>

            <div className="space-y-2 text-xs text-ink/85">
              <p>
                Publishing <strong>{draft.name}</strong> will make it the single active card design for every student in your school. The previous active version will be archived safely and all existing student records are preserved.
              </p>
              {fieldsDirty && (
                <p className="font-semibold text-ink">
                  • Updated student form fields will be published atomically with this design.
                </p>
              )}
              {!hasBack && (
                <p className="border border-ink/35 bg-ink/5 rounded p-2">
                  No back side designed — front-only printing will be enabled until you add a back side.
                </p>
              )}
              {fontCapabilities && !fontCapabilities.devanagariReady && (
                <p className="border border-ink/35 bg-ink/5 rounded p-2">
                  {fontCapabilities.note}
                </p>
              )}
              {publishBlockers.length > 0 && (
                <div className="border border-ink rounded p-2.5 bg-ink/10 space-y-1">
                  <p className="font-bold flex items-center gap-1.5">
                    <AlertTriangle className="h-4 w-4 shrink-0" /> Cannot publish yet:
                  </p>
                  {publishBlockers.map((b, i) => (
                    <p key={i}>• {b}</p>
                  ))}
                </div>
              )}
              {(frontPlaceholders.length > 0 || backPlaceholders.length > 0) && publishBlockers.length === 0 && (
                <p className="text-ink/70">
                  Tip: {frontPlaceholders.length + backPlaceholders.length} layout/margin check(s) found. You can still publish if intentional.
                </p>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-ink/20">
              <button
                type="button"
                onClick={() => setPublishModalOpen(false)}
                className="px-4 py-2 rounded-lg border border-ink/35 text-xs font-semibold text-ink"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busy || publishBlockers.length > 0}
                onClick={handlePublishConfirm}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-ink text-cream text-xs font-semibold hover:opacity-90 disabled:opacity-45"
              >
                {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                Publish Design
              </button>
            </div>
          </div>
        </div>
      )}

      <SignaturePadModal
        isOpen={sigPadOpen}
        onClose={() => setSigPadOpen(false)}
        onSaved={(updatedSchool) => {
          setSchool(updatedSchool);
          setBanner({ type: 'success', text: 'Principal signature saved.' });
        }}
      />
    </div>
  );
}
