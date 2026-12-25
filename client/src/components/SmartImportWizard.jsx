import { useEffect, useMemo, useRef, useState } from 'react';
import {
  X,
  Upload,
  Loader2,
  AlertTriangle,
  CheckCircle2,
  RotateCcw,
  ArrowRight,
  Sparkles,
  Ban,
  ImagePlus,
} from 'lucide-react';
import { apiRequest, resolveApiAssetUrl } from '../lib/api';
import { CardPreviewCanvas } from './CardPreviewCanvas';

const ACTION_LABELS = [
  { value: 'field', label: 'Student Field' },
  { value: 'custom_field', label: 'Custom Field' },
  { value: 'school_name', label: 'School Name (Live)' },
  { value: 'school_address', label: 'School Address (Live)' },
  { value: 'school_contact', label: 'School Phone (Live)' },
  { value: 'school_email', label: 'School Email (Live)' },
  { value: 'school_website', label: 'School Website (Live)' },
  { value: 'academic_year', label: 'Academic Year (Live)' },
  { value: 'school_logo', label: 'School Logo (Live)' },
  { value: 'school_signature', label: 'Principal Signature' },
  { value: 'school_stamp', label: 'School Stamp' },
  { value: 'student_photo', label: 'Student Photo Frame' },
  { value: 'qr_code', label: 'Dynamic QR Code' },
  { value: 'barcode', label: 'Dynamic Barcode' },
  { value: 'svg_path', label: 'Vector Shape / Wave' },
  { value: 'curve', label: 'Editable Curve' },
  { value: 'shape', label: 'Shape / Pill / Line' },
  { value: 'icon', label: 'Vector Icon' },
  { value: 'image_asset', label: 'Graphic Image' },
  { value: 'static_text', label: 'Static Text' },
  { value: 'ignore', label: 'Remove / Ignore' },
];

const CATEGORY_NAMES = {
  static: 'Static',
  student_field: 'Student',
  school_info: 'School',
  asset: 'Asset',
  uncertain: 'Review',
};

const PREVIEW_SAMPLE_STUDENT = {
  fullName: 'Sample Student Name',
  admissionNumber: 'ID-1001',
  className: 'Standard 1',
  division: 'A',
  rollNumber: '01',
  dateOfBirth: '2016-05-12',
  bloodGroup: 'O+',
  mobileNumber: '9000000000',
  address: 'Sample Street, City',
  academicYear: '2026-27',
  customFields: {
    fatherName: 'Parent Name',
    dateOfIssue: '2026-06-15',
    validUntil: '2027-03-31',
    busRoute: 'Route 1',
  },
};

function serializeDetections(detections) {
  return (detections || []).map((d) => ({
    id: d.id,
    side: d.side,
    kind: d.kind,
    category: d.category || 'uncertain',
    rawText: d.rawText || '',
    color: d.color || '#091315',
    backgroundColor: d.backgroundColor || '',
    strokeColor: d.strokeColor || '',
    strokeWidthMm: Number(d.strokeWidthMm || 0),
    borderRadiusMm: Number(d.borderRadiusMm || 0),
    rotation: Number(d.rotation || 0),
    opacity: typeof d.opacity === 'number' ? d.opacity : 1,
    pathData: d.pathData || '',
    pathViewBox: d.pathViewBox || '',
    controlPoints: Array.isArray(d.controlPoints) ? d.controlPoints : undefined,
    iconName: d.iconName || '',
    linkedColorGroup: d.linkedColorGroup || '',
    zIndex: Number(d.zIndex || 1),
    align: d.align || 'left',
    fontSizePt: Number(d.fontSizePt || 8),
    fontWeight: d.fontWeight || 'normal',
    confidence: Number(d.confidence ?? 0.5),
    bboxMm: {
      xMm: Number(d.bboxMm?.xMm ?? 0),
      yMm: Number(d.bboxMm?.yMm ?? 0),
      widthMm: Math.max(0.2, Number(d.bboxMm?.widthMm ?? 10)),
      heightMm: Math.max(0.1, Number(d.bboxMm?.heightMm ?? 5)),
    },
    proposedAction: d.proposedAction,
    proposedFieldKey: d.proposedFieldKey || '',
    label: d.label || '',
    name: d.name || '',
    isPlaceholder: Boolean(d.isPlaceholder),
    needsReview: Boolean(d.needsReview),
    needsManualClean: Boolean(d.needsManualClean),
    isUnresolved: Boolean(d.isUnresolved),
    extractedAssetRef: d.extractedAssetRef || '',
  }));
}

function buildReviewTemplatePreview(draft) {
  if (!draft) return null;
  const toEl = (d) => {
    const bm = d.bboxMm || { xMm: 0, yMm: 0, widthMm: 10, heightMm: 5 };
    const common = {
      id: d.id,
      name: d.name || d.label,
      label: d.label || d.name,
      visible: d.proposedAction !== 'ignore',
      printable: true,
      isGuide: false,
      needsReview: Boolean(d.needsReview),
      xMm: bm.xMm,
      yMm: bm.yMm,
      widthMm: bm.widthMm,
      heightMm: bm.heightMm,
      opacity: typeof d.opacity === 'number' ? d.opacity : 1,
      rotation: Number(d.rotation || 0),
      zIndex: Number(d.zIndex || 1),
      color: d.color || '#091315',
      backgroundColor: d.backgroundColor || '',
      strokeColor: d.strokeColor || '',
      strokeWidthMm: Number(d.strokeWidthMm || 0),
      borderRadiusMm: Number(d.borderRadiusMm || 0),
    };
    if (d.proposedAction === 'svg_path' || d.kind === 'svg_path') {
      return { ...common, type: 'SVG_PATH', pathData: d.pathData, pathViewBox: d.pathViewBox };
    }
    if (d.proposedAction === 'curve' || d.kind === 'curve') {
      return {
        ...common,
        type: 'CURVE',
        pathData: d.pathData,
        pathViewBox: d.pathViewBox,
        controlPoints: d.controlPoints,
        strokeColor: d.strokeColor || d.color,
        strokeWidthMm: Math.max(0.25, d.strokeWidthMm || 0.6),
      };
    }
    if (d.proposedAction === 'icon' || d.kind === 'icon') {
      return { ...common, type: 'ICON', iconName: d.iconName || 'info' };
    }
    if (d.proposedAction === 'shape') {
      const isLine = bm.heightMm <= 1.2 && bm.widthMm > 5;
      return {
        ...common,
        type: isLine ? 'LINE' : bm.heightMm > 0 && d.borderRadiusMm > 0.3 ? 'ROUNDED_RECTANGLE' : 'RECTANGLE',
        backgroundColor: isLine ? '' : d.backgroundColor,
        strokeColor: d.strokeColor || (isLine ? d.color : ''),
        strokeWidthMm: d.strokeWidthMm || (isLine ? 0.3 : 0),
      };
    }
    if (d.proposedAction === 'student_photo') {
      const hasCleanBg = draft.backgroundMode?.[d.side] === 'clean' && Boolean(draft.cleanBackgroundUrls?.[d.side]);
      return {
        ...common,
        type: 'STUDENT_PHOTO',
        photoShape: 'rounded',
        strokeColor: hasCleanBg ? '' : d.strokeColor || '#52525B',
        strokeWidthMm: hasCleanBg ? 0 : (typeof d.strokeWidthMm === 'number' ? d.strokeWidthMm : 0.4),
        backgroundColor: hasCleanBg ? 'transparent' : '#FFFFFF',
      };
    }
    if (d.proposedAction === 'school_logo') return { ...common, type: 'SCHOOL_LOGO' };
    if (d.proposedAction === 'school_signature') return { ...common, type: 'SCHOOL_SIGNATURE' };
    if (d.proposedAction === 'school_stamp') return { ...common, type: 'SCHOOL_STAMP' };
    if (d.proposedAction === 'qr_code') return { ...common, type: 'QR_CODE', qrPayloadMode: 'admissionNumber' };
    if (d.proposedAction === 'barcode') return { ...common, type: 'BARCODE', barcodeFormat: 'CODE128', showLabel: true };
    if (d.proposedAction === 'field' || d.proposedAction === 'custom_field') {
      return {
        ...common,
        type: 'STUDENT_FIELD',
        fieldKey: d.proposedFieldKey || 'fullName',
        showLabel: false,
        fontSizePt: d.fontSizePt || 6.5,
        fontWeight: d.proposedFieldKey === 'fullName' ? 'bold' : d.fontWeight || 'normal',
        align: d.align || 'left',
        autoFit: true,
        allowWrap: d.proposedFieldKey === 'address',
        minFontSizePt: 4.2,
      };
    }
    if (['school_name', 'school_address', 'school_contact', 'school_email', 'school_website', 'academic_year'].includes(d.proposedAction)) {
      return {
        ...common,
        type: d.proposedAction.toUpperCase(),
        fontSizePt: d.fontSizePt || 7,
        fontWeight: d.proposedAction === 'school_name' ? 'bold' : d.fontWeight || 'normal',
        align: d.align || 'left',
        autoFit: true,
        allowWrap: d.proposedAction === 'school_name' || d.proposedAction === 'school_address',
        minFontSizePt: 4.0,
      };
    }
    return {
      ...common,
      type: 'STATIC_TEXT',
      text: d.rawText || '',
      fontSizePt: d.fontSizePt || 6.2,
      fontWeight: d.fontWeight || 'bold',
      align: d.align || 'left',
      autoFit: true,
      allowWrap: true,
      minFontSizePt: 4.0,
    };
  };
  const activeDets = (draft.detections || []).filter((d) => d.proposedAction !== 'ignore');
  const frontBgUrl =
    draft.backgroundMode?.front === 'clean' && draft.cleanBackgroundUrls?.front
      ? resolveApiAssetUrl(draft.cleanBackgroundUrls.front)
      : '';
  const backBgUrl =
    draft.backgroundMode?.back === 'clean' && draft.cleanBackgroundUrls?.back
      ? resolveApiAssetUrl(draft.cleanBackgroundUrls.back)
      : '';
  return {
    cardSize: draft.cardSize || { widthMm: 54, heightMm: 85.6, safeMarginMm: 2.5 },
    frontBackgroundUrl: frontBgUrl,
    backBackgroundUrl: backBgUrl,
    theme: {
      backgroundColor: draft.detectedPalette?.background || '#FFFFFF',
      textColor: '#091315',
      fontFamily: 'Helvetica',
    },
    frontElements: activeDets.filter((d) => d.side === 'front').map(toEl),
    backElements: activeDets.filter((d) => d.side === 'back').map(toEl),
  };
}

export function SmartImportWizard({
  initialDraft = null,
  activeTemplate = null,
  workerStatus = null,
  fieldDefinitions = [],
  onClose,
  onConverted,
}) {
  const [draft, setDraft] = useState(initialDraft);
  const [step, setStep] = useState(
    initialDraft
      ? ['QUEUED', 'ANALYZING'].includes(initialDraft.status)
        ? 'analyzing'
        : 'review'
      : 'upload'
  );
  // Default to instant, zero-AI Blank Card Template upload so schools go live in seconds!
  const [uploadTab, setUploadTab] = useState(initialDraft ? 'ai' : 'blank'); // 'blank' | 'file' | 'ai'
  const [addStarterFields, setAddStarterFields] = useState(true);
  const [addHeaderFooterSlots, setAddHeaderFooterSlots] = useState(true);
  const [headerFooterTextColor, setHeaderFooterTextColor] = useState('#FFFFFF');
  const [keepActiveOtherSide, setKeepActiveOtherSide] = useState(true);
  const [reviewSide, setReviewSide] = useState('front');

  const [name, setName] = useState('');
  const [importMode, setImportMode] = useState(initialDraft?.importMode || 'clean_bg');
  const [sidesMode, setSidesMode] = useState('two');
  const [frontFile, setFrontFile] = useState(null);
  const [backFile, setBackFile] = useState(null);
  const [page0Side, setPage0Side] = useState('front');
  const [page1Side, setPage1Side] = useState('back');
  const [excludeLanyardHole, setExcludeLanyardHole] = useState(true);
  const [detectedOri, setDetectedOri] = useState('portrait');
  const [widthMm, setWidthMm] = useState(54.0);
  const [heightMm, setHeightMm] = useState(85.6);
  const [frontLocalPreview, setFrontLocalPreview] = useState('');
  const [backLocalPreview, setBackLocalPreview] = useState('');

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const pollRef = useRef(null);

  const activeFields = (fieldDefinitions || []).filter((f) => !f.archived);

  // Poll progress only when a draft is queued/analyzing asynchronously
  useEffect(() => {
    if (!draft?._id || !['QUEUED', 'ANALYZING'].includes(draft.status)) return undefined;
    pollRef.current = setTimeout(async () => {
      try {
        const res = await apiRequest(`/api/templates/drafts/${draft._id}`);
        if (res.draft) {
          setDraft(res.draft);
          if (res.draft.status === 'NEEDS_REVIEW' || res.draft.status === 'READY') {
            setStep('review');
          } else if (res.draft.status === 'FAILED' || res.draft.status === 'CANCELLED') {
            setError(res.draft.errorMessage || 'Analysis did not complete.');
            setStep('review');
          }
        }
      } catch {
        // Keep polling gently unless closed
      }
    }, 1200);
    return () => {
      if (pollRef.current) clearTimeout(pollRef.current);
    };
  }, [draft]);

  const handleSelectFile = (slot, file) => {
    setError('');
    if (!file) return;
    if (slot === 'front') {
      setFrontFile(file);
      if (!name) setName(file.name.replace(/\.[^.]+$/, '').slice(0, 60));
      if (file.type.startsWith('image/') && !file.name.toLowerCase().endsWith('.svg')) {
        const url = URL.createObjectURL(file);
        const img = new Image();
        img.onload = () => {
          const isPortrait = img.naturalHeight > img.naturalWidth * 1.05;
          setDetectedOri(isPortrait ? 'portrait' : 'landscape');
          setWidthMm(isPortrait ? 54.0 : 85.6);
          setHeightMm(isPortrait ? 85.6 : 54.0);
        };
        img.src = url;
      }
    } else {
      setBackFile(file);
    }
  };

  useEffect(() => {
    if (!frontFile || frontFile.name.toLowerCase().endsWith('.pdf') || frontFile.name.toLowerCase().endsWith('.json')) {
      setFrontLocalPreview('');
      return;
    }
    const u = URL.createObjectURL(frontFile);
    setFrontLocalPreview(u);
    return () => URL.revokeObjectURL(u);
  }, [frontFile]);

  useEffect(() => {
    if (!backFile || backFile.name.toLowerCase().endsWith('.pdf')) {
      setBackLocalPreview('');
      return;
    }
    const u = URL.createObjectURL(backFile);
    setBackLocalPreview(u);
    return () => URL.revokeObjectURL(u);
  }, [backFile]);

  const buildStarterElements = (
    isPortrait,
    includeHeaderFooter,
    includeFront,
    includeBack,
    hfColor = '#FFFFFF'
  ) => {
    const uid = (p) => `${p}-${Math.random().toString(36).slice(2, 7)}`;
    const front = [];
    const back = [];

    if (isPortrait) {
      if (includeFront) {
        if (includeHeaderFooter) {
          front.push(
            {
              id: uid('logo'), type: 'SCHOOL_LOGO', label: 'School Logo', showLabel: false,
              visible: true, backgroundColor: '', strokeColor: '', strokeWidthMm: 0,
              xMm: 3, yMm: 3.5, widthMm: 10.5, heightMm: 10.5, borderRadiusMm: 1, zIndex: 3,
            },
            {
              id: uid('sname'), type: 'SCHOOL_NAME', label: 'School Name', showLabel: false, text: '',
              visible: true, autoFit: true, allowWrap: true, minFontSizePt: 4.5, backgroundColor: '',
              xMm: 15, yMm: 3.4, widthMm: 36, heightMm: 6.4,
              fontSizePt: 7.2, fontWeight: 'bold', color: hfColor, align: 'left', zIndex: 3,
            },
            {
              id: uid('saddr'), type: 'SCHOOL_ADDRESS', label: 'School Address', showLabel: false, text: '',
              visible: true, autoFit: true, allowWrap: true, minFontSizePt: 3.8, backgroundColor: '',
              xMm: 15, yMm: 10.1, widthMm: 36, heightMm: 4.4,
              fontSizePt: 4.5, fontWeight: 'normal', color: hfColor, align: 'left', zIndex: 3,
            },
            {
              id: uid('ftitle'), type: 'STATIC_TEXT', label: 'Card Title', showLabel: false,
              text: 'STUDENT IDENTITY CARD',
              visible: true, autoFit: true, allowWrap: false, minFontSizePt: 4, backgroundColor: '',
              xMm: 3, yMm: 17.8, widthMm: 48, heightMm: 3.6,
              fontSizePt: 5.5, fontWeight: 'bold', color: hfColor, align: 'center', zIndex: 3,
            },
            {
              id: uid('fweb'), type: 'SCHOOL_WEBSITE', label: 'School Website', showLabel: false, text: '',
              visible: true, autoFit: true, allowWrap: false, minFontSizePt: 3.8, backgroundColor: '',
              xMm: 3, yMm: 80.2, widthMm: 48, heightMm: 3.4,
              fontSizePt: 4.9, fontWeight: 'bold', color: hfColor, align: 'center', zIndex: 3,
            }
          );
        }
        front.push(
          {
            id: uid('photo'), type: 'STUDENT_PHOTO', label: 'Student Photo', showLabel: false,
            visible: true, photoShape: 'rounded', photoFit: 'cover',
            strokeColor: '', strokeWidthMm: 0, backgroundColor: '',
            xMm: 17, yMm: 23.5, widthMm: 20, heightMm: 22, borderRadiusMm: 2, zIndex: 4,
          },
          {
            id: uid('name'), type: 'STUDENT_FIELD', fieldKey: 'fullName', label: 'Name', showLabel: false,
            visible: true, autoFit: true, allowWrap: false, minFontSizePt: 5, backgroundColor: '',
            xMm: 3, yMm: 47.4, widthMm: 48, heightMm: 4.2,
            fontSizePt: 8, fontWeight: 'bold', color: '#091315', align: 'center', zIndex: 5,
          },
          {
            id: uid('cls'), type: 'STUDENT_FIELD', fieldKey: 'classDivision', label: 'Class', showLabel: true,
            valueFormat: 'short_dash',
            visible: true, autoFit: true, allowWrap: false, minFontSizePt: 4.5, backgroundColor: '',
            xMm: 3.5, yMm: 52.3, widthMm: 47, heightMm: 3.4,
            fontSizePt: 6.1, fontWeight: 'normal', color: '#091315', align: 'left', zIndex: 5,
          },
          {
            id: uid('roll'), type: 'STUDENT_FIELD', fieldKey: 'rollNumber', label: 'Roll No', showLabel: true,
            visible: true, autoFit: true, allowWrap: false, minFontSizePt: 4.5, backgroundColor: '',
            xMm: 3.5, yMm: 56.0, widthMm: 47, heightMm: 3.4,
            fontSizePt: 6.1, fontWeight: 'normal', color: '#091315', align: 'left', zIndex: 5,
          },
          {
            id: uid('id'), type: 'STUDENT_FIELD', fieldKey: 'admissionNumber', label: 'Student ID', showLabel: true,
            visible: true, autoFit: true, allowWrap: false, minFontSizePt: 4.5, backgroundColor: '',
            xMm: 3.5, yMm: 59.7, widthMm: 47, heightMm: 3.4,
            fontSizePt: 6.1, fontWeight: 'normal', color: '#091315', align: 'left', zIndex: 5,
          },
          {
            id: uid('dob'), type: 'STUDENT_FIELD', fieldKey: 'dateOfBirth', label: 'DOB', showLabel: true,
            visible: true, autoFit: true, allowWrap: false, minFontSizePt: 4.5, backgroundColor: '',
            xMm: 3.5, yMm: 63.4, widthMm: 47, heightMm: 3.4,
            fontSizePt: 6.1, fontWeight: 'normal', color: '#091315', align: 'left', zIndex: 5,
          },
          {
            id: uid('mob'), type: 'STUDENT_FIELD', fieldKey: 'mobileNumber', label: 'Phone', showLabel: true,
            visible: true, autoFit: true, allowWrap: false, minFontSizePt: 4.5, backgroundColor: '',
            xMm: 3.5, yMm: 67.1, widthMm: 47, heightMm: 3.4,
            fontSizePt: 6.1, fontWeight: 'normal', color: '#091315', align: 'left', zIndex: 5,
          },
          {
            id: uid('sig'), type: 'SCHOOL_SIGNATURE', label: 'Principal Signature', showLabel: false,
            visible: true, backgroundColor: '', strokeColor: '', strokeWidthMm: 0,
            xMm: 33, yMm: 71.2, widthMm: 17.5, heightMm: 4.5, zIndex: 5,
          },
          {
            id: uid('siglbl'), type: 'STATIC_TEXT', label: 'Signature Label', showLabel: false,
            text: 'Principal',
            visible: true, autoFit: true, allowWrap: false, minFontSizePt: 3.8, backgroundColor: '',
            xMm: 33, yMm: 75.9, widthMm: 17.5, heightMm: 2.6,
            fontSizePt: 4.6, fontWeight: 'bold', color: '#091315', align: 'center', zIndex: 5,
          }
        );
      }
      if (includeBack) {
        if (includeHeaderFooter) {
          back.push(
            {
              id: uid('bname'), type: 'SCHOOL_NAME', label: 'School Name', showLabel: false, text: '',
              visible: true, autoFit: true, allowWrap: true, minFontSizePt: 4.5, backgroundColor: '',
              xMm: 3.5, yMm: 3.5, widthMm: 47, heightMm: 6,
              fontSizePt: 7, fontWeight: 'bold', color: hfColor, align: 'center', zIndex: 3,
            },
            {
              id: uid('bsub'), type: 'STATIC_TEXT', label: 'Back Subtitle', showLabel: false,
              text: 'STUDENT DETAILS & EMERGENCY CONTACT',
              visible: true, autoFit: true, allowWrap: false, minFontSizePt: 3.8, backgroundColor: '',
              xMm: 3.5, yMm: 10.2, widthMm: 47, heightMm: 3.4,
              fontSizePt: 4.2, fontWeight: 'normal', color: hfColor, align: 'center', zIndex: 3,
            },
            {
              id: uid('bfoot'), type: 'SCHOOL_ADDRESS', label: 'Footer Address', showLabel: false, text: '',
              visible: true, autoFit: true, allowWrap: true, minFontSizePt: 3.8, backgroundColor: '',
              xMm: 3, yMm: 80.2, widthMm: 48, heightMm: 3.6,
              fontSizePt: 4.5, fontWeight: 'bold', color: hfColor, align: 'center', zIndex: 3,
            }
          );
        }
        back.push(
          {
            id: uid('bld'), type: 'STUDENT_FIELD', fieldKey: 'bloodGroup', label: 'Blood Group', showLabel: true,
            visible: true, autoFit: true, allowWrap: false, minFontSizePt: 4.5, backgroundColor: '',
            xMm: 3.5, yMm: 18, widthMm: 47, heightMm: 3.8,
            fontSizePt: 6.5, fontWeight: 'bold', color: '#091315', align: 'left', zIndex: 5,
          },
          {
            id: uid('addr'), type: 'STUDENT_FIELD', fieldKey: 'address', label: 'Address', showLabel: true,
            visible: true, autoFit: true, allowWrap: true, minFontSizePt: 4.5, backgroundColor: '',
            xMm: 3.5, yMm: 22.8, widthMm: 47, heightMm: 10.5,
            fontSizePt: 6.0, fontWeight: 'normal', color: '#091315', align: 'left', zIndex: 5,
          },
          {
            id: uid('bmob'), type: 'STUDENT_FIELD', fieldKey: 'mobileNumber', label: 'Contact', showLabel: true,
            visible: true, autoFit: true, allowWrap: false, minFontSizePt: 4.5, backgroundColor: '',
            xMm: 3.5, yMm: 34.2, widthMm: 47, heightMm: 3.8,
            fontSizePt: 6.4, fontWeight: 'bold', color: '#091315', align: 'left', zIndex: 5,
          }
        );
        if (includeHeaderFooter) {
          back.push(
            {
              id: uid('insthdr'), type: 'STATIC_TEXT', label: 'Instructions Heading', showLabel: false,
              text: 'INSTRUCTIONS / TERMS',
              visible: true, autoFit: true, allowWrap: false, minFontSizePt: 4, backgroundColor: '',
              xMm: 3.5, yMm: 40.0, widthMm: 47, heightMm: 3.2,
              fontSizePt: 5.2, fontWeight: 'bold', color: '#091315', align: 'left', zIndex: 5,
            },
            {
              id: uid('insttxt'), type: 'STATIC_TEXT', label: 'Instructions Body', showLabel: false,
              text: '1. Carry this card daily.\n2. Non-transferable.\n3. If found, return to school office.',
              visible: true, autoFit: true, allowWrap: true, minFontSizePt: 4, backgroundColor: '',
              xMm: 3.5, yMm: 43.6, widthMm: 47, heightMm: 10.5,
              fontSizePt: 4.7, fontWeight: 'normal', color: '#091315', align: 'left', zIndex: 5,
            },
            {
              id: uid('bphone'), type: 'SCHOOL_CONTACT', label: 'School Phone', showLabel: false, text: '',
              visible: true, autoFit: true, allowWrap: false, minFontSizePt: 3.8, backgroundColor: '',
              xMm: 19.5, yMm: 67.4, widthMm: 31, heightMm: 3.2,
              fontSizePt: 4.8, fontWeight: 'bold', color: '#091315', align: 'left', zIndex: 5,
            },
            {
              id: uid('bemail'), type: 'SCHOOL_EMAIL', label: 'School Email', showLabel: false, text: '',
              visible: true, autoFit: true, allowWrap: false, minFontSizePt: 3.8, backgroundColor: '',
              xMm: 19.5, yMm: 71.0, widthMm: 31, heightMm: 3.2,
              fontSizePt: 4.5, fontWeight: 'normal', color: '#091315', align: 'left', zIndex: 5,
            }
          );
        }
        back.push(
          {
            id: uid('qr'), type: 'QR_CODE', fieldKey: 'admissionNumber', label: 'Student QR Code', showLabel: false,
            qrPayloadMode: 'admissionNumber', visible: true, color: '#091315', backgroundColor: '#FFFFFF',
            xMm: 3.5, yMm: 58, widthMm: 13.5, heightMm: 13.5, zIndex: 6,
          },
          {
            id: uid('bc'), type: 'BARCODE', fieldKey: 'admissionNumber', label: 'Student Barcode', showLabel: true,
            barcodeFormat: 'CODE128', qrPayloadMode: 'admissionNumber', visible: true,
            color: '#091315', backgroundColor: '#FFFFFF',
            xMm: 19.5, yMm: 58, widthMm: 31, heightMm: 8, zIndex: 6,
          }
        );
      }
    } else {
      if (includeFront) {
        if (includeHeaderFooter) {
          front.push(
            {
              id: uid('logo'), type: 'SCHOOL_LOGO', label: 'School Logo', showLabel: false,
              visible: true, backgroundColor: '', strokeColor: '', strokeWidthMm: 0,
              xMm: 3.5, yMm: 2.5, widthMm: 9, heightMm: 9, borderRadiusMm: 1, zIndex: 3,
            },
            {
              id: uid('sname'), type: 'SCHOOL_NAME', label: 'School Name', showLabel: false, text: '',
              visible: true, autoFit: true, allowWrap: false, minFontSizePt: 4.5, backgroundColor: '',
              xMm: 14, yMm: 2.3, widthMm: 68, heightMm: 4.8,
              fontSizePt: 8.0, fontWeight: 'bold', color: hfColor, align: 'left', zIndex: 3,
            },
            {
              id: uid('saddr'), type: 'SCHOOL_ADDRESS', label: 'School Address', showLabel: false, text: '',
              visible: true, autoFit: true, allowWrap: false, minFontSizePt: 3.8, backgroundColor: '',
              xMm: 14, yMm: 7.2, widthMm: 68, heightMm: 3.0,
              fontSizePt: 4.7, fontWeight: 'normal', color: hfColor, align: 'left', zIndex: 3,
            },
            {
              id: uid('ftitle'), type: 'STATIC_TEXT', label: 'Card Title', showLabel: false,
              text: 'STUDENT IDENTITY CARD',
              visible: true, autoFit: true, allowWrap: false, minFontSizePt: 3.8, backgroundColor: '',
              xMm: 14, yMm: 10.4, widthMm: 68, heightMm: 2.6,
              fontSizePt: 4.4, fontWeight: 'bold', color: hfColor, align: 'left', zIndex: 3,
            },
            {
              id: uid('fweb'), type: 'SCHOOL_WEBSITE', label: 'School Website', showLabel: false, text: '',
              visible: true, autoFit: true, allowWrap: false, minFontSizePt: 3.8, backgroundColor: '',
              xMm: 4, yMm: 49.0, widthMm: 77.6, heightMm: 3.0,
              fontSizePt: 4.8, fontWeight: 'bold', color: hfColor, align: 'center', zIndex: 3,
            }
          );
        }
        front.push(
          {
            id: uid('photo'), type: 'STUDENT_PHOTO', label: 'Student Photo', showLabel: false,
            visible: true, photoShape: 'rounded', photoFit: 'cover',
            strokeColor: '', strokeWidthMm: 0, backgroundColor: '',
            xMm: 4.5, yMm: 16, widthMm: 19.5, heightMm: 24, borderRadiusMm: 1.5, zIndex: 4,
          },
          {
            id: uid('name'), type: 'STUDENT_FIELD', fieldKey: 'fullName', label: 'Name', showLabel: false,
            visible: true, autoFit: true, allowWrap: false, minFontSizePt: 5, backgroundColor: '',
            xMm: 27, yMm: 16, widthMm: 54, heightMm: 4.8,
            fontSizePt: 9.0, fontWeight: 'bold', color: '#091315', align: 'left', zIndex: 5,
          },
          {
            id: uid('id'), type: 'STUDENT_FIELD', fieldKey: 'admissionNumber', label: 'ID', showLabel: true,
            visible: true, autoFit: true, allowWrap: false, minFontSizePt: 4.5, backgroundColor: '',
            xMm: 27, yMm: 21.5, widthMm: 54, heightMm: 3.6,
            fontSizePt: 6.7, fontWeight: 'normal', color: '#091315', align: 'left', zIndex: 5,
          },
          {
            id: uid('cls'), type: 'STUDENT_FIELD', fieldKey: 'classDivision', label: 'Class', showLabel: true,
            valueFormat: 'short_dash',
            visible: true, autoFit: true, allowWrap: false, minFontSizePt: 4.5, backgroundColor: '',
            xMm: 27, yMm: 25.5, widthMm: 54, heightMm: 3.6,
            fontSizePt: 6.7, fontWeight: 'normal', color: '#091315', align: 'left', zIndex: 5,
          },
          {
            id: uid('roll'), type: 'STUDENT_FIELD', fieldKey: 'rollNumber', label: 'Roll', showLabel: true,
            visible: true, autoFit: true, allowWrap: false, minFontSizePt: 4.5, backgroundColor: '',
            xMm: 27, yMm: 29.5, widthMm: 54, heightMm: 3.6,
            fontSizePt: 6.7, fontWeight: 'normal', color: '#091315', align: 'left', zIndex: 5,
          },
          {
            id: uid('dob'), type: 'STUDENT_FIELD', fieldKey: 'dateOfBirth', label: 'DOB', showLabel: true,
            visible: true, autoFit: true, allowWrap: false, minFontSizePt: 4.5, backgroundColor: '',
            xMm: 27, yMm: 33.5, widthMm: 54, heightMm: 3.6,
            fontSizePt: 6.7, fontWeight: 'normal', color: '#091315', align: 'left', zIndex: 5,
          },
          {
            id: uid('mob'), type: 'STUDENT_FIELD', fieldKey: 'mobileNumber', label: 'Phone', showLabel: true,
            visible: true, autoFit: true, allowWrap: false, minFontSizePt: 4.5, backgroundColor: '',
            xMm: 27, yMm: 37.5, widthMm: 33, heightMm: 3.6,
            fontSizePt: 6.7, fontWeight: 'normal', color: '#091315', align: 'left', zIndex: 5,
          },
          {
            id: uid('sig'), type: 'SCHOOL_SIGNATURE', label: 'Principal Signature', showLabel: false,
            visible: true, backgroundColor: '', strokeColor: '', strokeWidthMm: 0,
            xMm: 62, yMm: 39.8, widthMm: 18, heightMm: 4.8, zIndex: 5,
          },
          {
            id: uid('siglbl'), type: 'STATIC_TEXT', label: 'Signature Label', showLabel: false,
            text: 'Principal',
            visible: true, autoFit: true, allowWrap: false, minFontSizePt: 3.8, backgroundColor: '',
            xMm: 62, yMm: 44.8, widthMm: 18, heightMm: 2.6,
            fontSizePt: 4.4, fontWeight: 'bold', color: '#091315', align: 'center', zIndex: 5,
          }
        );
      }
      if (includeBack) {
        if (includeHeaderFooter) {
          back.push(
            {
              id: uid('bname'), type: 'SCHOOL_NAME', label: 'School Name', showLabel: false, text: '',
              visible: true, autoFit: true, allowWrap: false, minFontSizePt: 4.5, backgroundColor: '',
              xMm: 4, yMm: 2.2, widthMm: 77.6, heightMm: 4.4,
              fontSizePt: 7.2, fontWeight: 'bold', color: hfColor, align: 'center', zIndex: 3,
            },
            {
              id: uid('bsub'), type: 'STATIC_TEXT', label: 'Back Subtitle', showLabel: false,
              text: 'STUDENT DETAILS & EMERGENCY CONTACT',
              visible: true, autoFit: true, allowWrap: false, minFontSizePt: 3.8, backgroundColor: '',
              xMm: 4, yMm: 6.7, widthMm: 77.6, heightMm: 2.8,
              fontSizePt: 4.4, fontWeight: 'normal', color: hfColor, align: 'center', zIndex: 3,
            },
            {
              id: uid('bfoot'), type: 'SCHOOL_ADDRESS', label: 'Footer Address', showLabel: false, text: '',
              visible: true, autoFit: true, allowWrap: false, minFontSizePt: 3.8, backgroundColor: '',
              xMm: 4, yMm: 49.0, widthMm: 77.6, heightMm: 3.0,
              fontSizePt: 4.6, fontWeight: 'bold', color: hfColor, align: 'center', zIndex: 3,
            }
          );
        }
        back.push(
          {
            id: uid('bld'), type: 'STUDENT_FIELD', fieldKey: 'bloodGroup', label: 'Blood Group', showLabel: true,
            visible: true, autoFit: true, allowWrap: false, minFontSizePt: 4.5, backgroundColor: '',
            xMm: 4.5, yMm: 12.5, widthMm: 54, heightMm: 3.6,
            fontSizePt: 7.0, fontWeight: 'bold', color: '#091315', align: 'left', zIndex: 5,
          },
          {
            id: uid('addr'), type: 'STUDENT_FIELD', fieldKey: 'address', label: 'Address', showLabel: true,
            visible: true, autoFit: true, allowWrap: true, minFontSizePt: 4.5, backgroundColor: '',
            xMm: 4.5, yMm: 16.5, widthMm: 54, heightMm: 8.8,
            fontSizePt: 6.4, fontWeight: 'normal', color: '#091315', align: 'left', zIndex: 5,
          },
          {
            id: uid('bmob'), type: 'STUDENT_FIELD', fieldKey: 'mobileNumber', label: 'Contact', showLabel: true,
            visible: true, autoFit: true, allowWrap: false, minFontSizePt: 4.5, backgroundColor: '',
            xMm: 4.5, yMm: 26.0, widthMm: 54, heightMm: 3.6,
            fontSizePt: 6.9, fontWeight: 'bold', color: '#091315', align: 'left', zIndex: 5,
          }
        );
        if (includeHeaderFooter) {
          back.push(
            {
              id: uid('insttxt'), type: 'STATIC_TEXT', label: 'Instructions', showLabel: false,
              text: '1. Carry this card daily. 2. Non-transferable. 3. If found, return to school office.',
              visible: true, autoFit: true, allowWrap: true, minFontSizePt: 4, backgroundColor: '',
              xMm: 4.5, yMm: 30.5, widthMm: 54, heightMm: 6.2,
              fontSizePt: 4.8, fontWeight: 'normal', color: '#091315', align: 'left', zIndex: 5,
            },
            {
              id: uid('bphone'), type: 'SCHOOL_CONTACT', label: 'School Phone', showLabel: false, text: '',
              visible: true, autoFit: true, allowWrap: false, minFontSizePt: 3.8, backgroundColor: '',
              xMm: 42, yMm: 37.8, widthMm: 39, heightMm: 3.4,
              fontSizePt: 5.0, fontWeight: 'bold', color: '#091315', align: 'left', zIndex: 5,
            },
            {
              id: uid('bemail'), type: 'SCHOOL_EMAIL', label: 'School Email', showLabel: false, text: '',
              visible: true, autoFit: true, allowWrap: false, minFontSizePt: 3.8, backgroundColor: '',
              xMm: 42, yMm: 41.6, widthMm: 39, heightMm: 3.4,
              fontSizePt: 4.7, fontWeight: 'normal', color: '#091315', align: 'left', zIndex: 5,
            }
          );
        }
        back.push(
          {
            id: uid('qr'), type: 'QR_CODE', fieldKey: 'admissionNumber', label: 'Student QR Code', showLabel: false,
            qrPayloadMode: 'admissionNumber', visible: true, color: '#091315', backgroundColor: '#FFFFFF',
            xMm: 63, yMm: 13, widthMm: 17.5, heightMm: 17.5, zIndex: 6,
          },
          {
            id: uid('bc'), type: 'BARCODE', fieldKey: 'admissionNumber', label: 'Student Barcode', showLabel: true,
            barcodeFormat: 'CODE128', qrPayloadMode: 'admissionNumber', visible: true,
            color: '#091315', backgroundColor: '#FFFFFF',
            xMm: 4.5, yMm: 37.8, widthMm: 34, heightMm: 7.5, zIndex: 6,
          }
        );
      }
    }

    return { front, back };
  };

  const handleUploadBlankTemplate = async (e) => {
    e.preventDefault();
    if (!frontFile) {
      setError('Upload your blank card design image (JPG, PNG, or WebP).');
      return;
    }
    const lower = frontFile.name.toLowerCase();
    if (lower.endsWith('.pdf') || lower.endsWith('.svg') || lower.endsWith('.json')) {
      setError('For Blank Template mode, upload a PNG, JPG, or WebP image (use the JSON / SVG tab for SVG or JSON files).');
      return;
    }

    const primarySide = page0Side === 'back' ? 'back' : 'front';
    const hasSecond = sidesMode === 'two' && Boolean(backFile);
    const secondarySide = page1Side === 'front' ? 'front' : 'back';
    if (hasSecond && primarySide === secondarySide) {
      setError('Please assign one file to Front and the other file to Back.');
      return;
    }

    setError('');
    setBusy(true);
    try {
      const isPortrait = heightMm > widthMm * 1.05;
      const includeFront = primarySide === 'front' || (hasSecond && secondarySide === 'front');
      const includeBack = primarySide === 'back' || (hasSecond && secondarySide === 'back');
      const { front, back } = addStarterFields
        ? buildStarterElements(isPortrait, addHeaderFooterSlots, includeFront, includeBack, headerFooterTextColor)
        : { front: [], back: [] };

      let latestTpl = null;

      // Single-side update onto current active template (e.g. Back-only upload keeps existing Front intact!)
      const isSingleSideMerge = !hasSecond && Boolean(activeTemplate?._id) && keepActiveOtherSide;
      if (isSingleSideMerge) {
        const draftRes = await apiRequest(`/api/templates/${activeTemplate._id}/ensure-draft`, {
          method: 'POST',
        });
        const base = draftRes.template;
        const payload = {
          name: base.name,
          description: base.description || '',
          cardSize: {
            preset: base.cardSize?.preset || (isPortrait ? 'CR80_PORTRAIT' : 'CR80_LANDSCAPE'),
            widthMm: Number(base.cardSize?.widthMm || widthMm),
            heightMm: Number(base.cardSize?.heightMm || heightMm),
            safeMarginMm: Number(base.cardSize?.safeMarginMm ?? (isPortrait ? 2.5 : 3.0)),
          },
          theme: base.theme || {
            primaryColor: '#091315',
            accentColor: '#091315',
            backgroundColor: '#FFFFFF',
            textColor: '#091315',
            fontFamily: 'Helvetica',
          },
          frontElements: (primarySide === 'front' ? front : base.frontElements || []).map((el) => {
            const clean = { ...el };
            delete clean.assetUrl;
            return clean;
          }),
          backElements: (primarySide === 'back' ? back : base.backElements || []).map((el) => {
            const clean = { ...el };
            delete clean.assetUrl;
            return clean;
          }),
        };
        const updRes = await apiRequest(`/api/templates/${base._id}`, {
          method: 'PUT',
          body: payload,
        });
        latestTpl = updRes.template || base;
      } else {
        const createRes = await apiRequest('/api/templates', {
          method: 'POST',
          body: {
            name: (name.trim() || frontFile.name.replace(/\.[^.]+$/, '') || 'School ID Card').slice(0, 100),
            description: 'Uploaded blank card background with editable dynamic fields',
            cardSize: {
              preset: isPortrait ? 'CR80_PORTRAIT' : 'CR80_LANDSCAPE',
              widthMm: Number(widthMm),
              heightMm: Number(heightMm),
              safeMarginMm: isPortrait ? 2.5 : 3.0,
            },
            theme: {
              primaryColor: '#091315',
              accentColor: '#091315',
              backgroundColor: '#FFFFFF',
              textColor: '#091315',
              fontFamily: 'Helvetica',
            },
            frontElements: front,
            backElements: back,
          },
        });
        latestTpl = createRes.template;
      }

      // Upload primary file strictly to its CHOSEN side (front OR back — never hardcoded to front!)
      const fdPrimary = new FormData();
      fdPrimary.append('background', frontFile);
      const primaryBgRes = await apiRequest(`/api/templates/${latestTpl._id}/background/${primarySide}`, {
        method: 'POST',
        body: fdPrimary,
      });
      latestTpl = primaryBgRes.template || latestTpl;

      // Upload optional secondary file strictly to its chosen side
      if (hasSecond && backFile) {
        const fdSecondary = new FormData();
        fdSecondary.append('background', backFile);
        const secondaryBgRes = await apiRequest(`/api/templates/${latestTpl._id}/background/${secondarySide}`, {
          method: 'POST',
          body: fdSecondary,
        });
        latestTpl = secondaryBgRes.template || latestTpl;
      }

      onConverted?.(latestTpl, primarySide);
    } catch (err) {
      setError(err.message || 'Could not upload blank template.');
    } finally {
      setBusy(false);
    }
  };

  const handleUploadAndAnalyze = async (e) => {
    e.preventDefault();
    if (uploadTab === 'blank') {
      await handleUploadBlankTemplate(e);
      return;
    }
    if (!frontFile) {
      setError('Select a card design file (JPG, PNG, WebP, PDF, SVG, or GuruTrack JSON).');
      return;
    }
    setError('');
    setStep('analyzing');
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append('name', name.trim() || 'Imported Card');
      fd.append(
        'cardSize',
        JSON.stringify({
          preset: heightMm > widthMm * 1.05 ? 'CR80_PORTRAIT' : 'CR80_LANDSCAPE',
          widthMm: Number(widthMm),
          heightMm: Number(heightMm),
          safeMarginMm: heightMm > widthMm * 1.05 ? 2.5 : 3.0,
        })
      );
      fd.append('pageSideMap', JSON.stringify({ page0: page0Side, page1: page1Side }));
      fd.append('importMode', importMode);
      fd.append('excludeLanyardHole', excludeLanyardHole ? 'true' : 'false');
      fd.append('frontFile', frontFile);
      if (sidesMode === 'two' && backFile && !frontFile.name.toLowerCase().endsWith('.pdf')) {
        fd.append('backFile', backFile);
      }

      const res = await apiRequest('/api/templates/smart-import', {
        method: 'POST',
        body: fd,
      });
      if (res.directTemplate && res.template) {
        onConverted?.(res.template);
        return;
      }
      setDraft(res.draft);
      setReviewSide('front');
      if (['QUEUED', 'ANALYZING'].includes(res.draft?.status)) {
        setStep('analyzing');
      } else {
        setStep('review');
      }
    } catch (err) {
      setError(err.message || 'Could not analyze uploaded design.');
      setStep('upload');
    } finally {
      setBusy(false);
    }
  };

  const handleCancelAnalysis = async () => {
    if (!draft?._id) return;
    try {
      const res = await apiRequest(`/api/templates/drafts/${draft._id}/cancel`, { method: 'POST' });
      setDraft(res.draft);
      setStep('upload');
    } catch (err) {
      setError(err.message || 'Could not cancel job.');
    }
  };

  const updateDetection = (id, patch) => {
    setDraft((prev) => ({
      ...prev,
      detections: (prev.detections || []).map((d) => (d.id === id ? { ...d, ...patch } : d)),
    }));
  };

  const handleRetry = async (modeOverride = null) => {
    if (!draft) return;
    const nextMode = modeOverride || draft.importMode || importMode || 'vector';
    setBusy(true);
    setError('');
    setStep('analyzing');
    try {
      const res = await apiRequest(`/api/templates/drafts/${draft._id}/retry`, {
        method: 'POST',
        body: { importMode: nextMode },
      });
      setDraft(res.draft);
      setImportMode(res.draft?.importMode || nextMode);
      setStep(['QUEUED', 'ANALYZING'].includes(res.draft?.status) ? 'analyzing' : 'review');
    } catch (err) {
      setError(err.message || 'Retry failed.');
      setStep('review');
    } finally {
      setBusy(false);
    }
  };

  const handleUploadCleanBg = async (side, file) => {
    if (!draft || !file) return;
    setBusy(true);
    setError('');
    try {
      const fd = new FormData();
      fd.append('side', side);
      fd.append('file', file);
      const res = await apiRequest(`/api/templates/drafts/${draft._id}/clean-bg`, {
        method: 'POST',
        body: fd,
      });
      if (res.draft) setDraft(res.draft);
    } catch (err) {
      setError(err.message || 'Could not upload background image.');
    } finally {
      setBusy(false);
    }
  };

  const handleConvertToEditor = async () => {
    if (!draft) return;
    setBusy(true);
    setError('');
    try {
      const nextBgMode = {
        front: draft.backgroundMode?.front === 'clean' && (draft.cleanBackgroundRefs?.front || draft.cleanBackgroundUrls?.front) ? 'clean' : 'hide',
        back: draft.backgroundMode?.back === 'clean' && (draft.cleanBackgroundRefs?.back || draft.cleanBackgroundUrls?.back) ? 'clean' : 'hide',
      };
      await apiRequest(`/api/templates/drafts/${draft._id}`, {
        method: 'PATCH',
        body: {
          name: draft.name,
          importMode: draft.importMode || importMode,
          excludeLanyardHole: draft.excludeLanyardHole !== false,
          backgroundMode: nextBgMode,
          detections: serializeDetections(draft.detections),
        },
      });
      const res = await apiRequest(`/api/templates/drafts/${draft._id}/convert`, {
        method: 'POST',
      });
      onConverted?.(res.template);
    } catch (err) {
      setError(err.message || 'Conversion failed.');
    } finally {
      setBusy(false);
    }
  };

  const sideDetections = (draft?.detections || []).filter((d) => d.side === reviewSide);
  const origPreviewUrl = draft?.previewUrls?.[reviewSide]
    ? resolveApiAssetUrl(draft.previewUrls[reviewSide])
    : '';
  const cardW = draft?.cardSize?.widthMm || widthMm;
  const cardH = draft?.cardSize?.heightMm || heightMm;
  const previewScale = Math.min(300 / cardW, 380 / cardH);

  const reviewTemplate = useMemo(() => buildReviewTemplatePreview(draft), [draft]);
  const engineReady = Boolean(workerStatus?.available || workerStatus?.online);

  return (
    <div className="fixed inset-0 z-50 bg-ink/60 flex items-center justify-center p-2 sm:p-4 overflow-y-auto">
      <div className="bg-cream border-2 border-ink rounded-xl w-full max-w-5xl max-h-[94vh] flex flex-col overflow-hidden">
        <div className="px-4 sm:px-5 py-3.5 border-b border-ink/20 flex items-center justify-between gap-2 shrink-0">
          <div>
            <h2 className="font-headline text-xl font-semibold text-ink">
              {uploadTab === 'blank' && step === 'upload'
                ? 'Import Card Template'
                : uploadTab === 'file' && step === 'upload'
                ? 'Import JSON / SVG Template'
                : 'GuruTrack Smart Design Engine'}
            </h2>
            <p className="text-xs text-ink/70">
              {step === 'upload' && uploadTab === 'blank'
                ? 'Upload your blank card background (PNG/JPG/WebP) and place only the dynamic fields you need.'
                : step === 'upload' && uploadTab === 'file'
                ? 'Import a GuruTrack JSON template or layered SVG file directly — no AI processing.'
                : step === 'upload'
                ? 'Optional AI auto-conversion (Beta) — for fastest results, upload a blank card background instead.'
                : step === 'analyzing'
                ? 'Analyzing layout, typography, shapes, and field bindings...'
                : 'Original vs converted preview — review and adjust mappings before opening in the editor.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close import dialog"
            className="p-2 rounded-lg border border-ink/25 hover:bg-ink/10 text-ink min-h-[40px] min-w-[40px] flex items-center justify-center"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-4 sm:p-5 overflow-y-auto space-y-4">
          {error && (
            <div className="border border-ink rounded-lg p-3 text-xs text-ink flex items-center gap-2 bg-ink/5">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {step === 'upload' && (
            <form onSubmit={handleUploadAndAnalyze} className="space-y-4">
              {/* Clear 3-option mode selector — Blank Template is #1 default (instant, zero AI!) */}
              <div className="flex flex-wrap gap-2 border-b border-ink/20 pb-3">
                {[
                  { id: 'blank', label: 'Blank Template (Recommended)' },
                  { id: 'file', label: 'JSON / SVG File' },
                  { id: 'ai', label: 'AI Auto-Convert (Beta)' },
                ].map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => {
                      setUploadTab(t.id);
                      setError('');
                    }}
                    className={`px-3.5 py-2 rounded-lg border text-xs font-semibold min-h-[40px] transition-colors ${
                      uploadTab === t.id
                        ? 'bg-ink text-cream border-ink'
                        : 'bg-cream text-ink border-ink/30 hover:bg-ink/5'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              {uploadTab === 'blank' && (
                <div className="border border-ink/25 rounded-lg p-3 bg-ink/5 text-xs text-ink space-y-1">
                  <p className="font-semibold">Instant &amp; exact print output — no AI required.</p>
                  <p className="text-ink/75">
                    Upload your blank front/back card artwork (exported from Canva, CorelDRAW, or your designer without student data). Drag, resize, and publish your fields right on top — exact artwork prints cleanly for 1,400+ students.
                  </p>
                </div>
              )}

              {uploadTab === 'file' && (
                <div className="border border-ink/25 rounded-lg p-3 bg-ink/5 text-xs text-ink">
                  Import a native <strong>GuruTrack JSON</strong> template or a sanitized layered <strong>SVG</strong> directly into the editor.
                </div>
              )}

              {uploadTab === 'ai' && (
                <>
                  <div className="border border-ink/30 rounded-lg p-3 bg-ink/5 text-xs text-ink flex items-start gap-2">
                    <Sparkles className="h-4 w-4 shrink-0 mt-0.5" />
                    <span>
                      {engineReady
                        ? 'Beta auto-detection can reconstruct filled sample cards (may take 25–60s and need minor adjustments). For delivery-grade accuracy, upload a blank template on the first tab.'
                        : 'Add GEMINI_API_KEY in server/.env to enable beta auto-detection. Blank Template upload and JSON / SVG import work without any API key.'}
                    </span>
                  </div>

                  <div className="space-y-1.5">
                    <label className="block text-xs font-semibold text-ink">Conversion mode</label>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setImportMode('clean_bg')}
                        className={`p-3 rounded-lg border text-left transition-colors ${
                          importMode === 'clean_bg'
                            ? 'bg-ink text-cream border-ink'
                            : 'bg-cream text-ink border-ink/30 hover:bg-ink/5'
                        }`}
                      >
                        <p className="text-xs font-semibold">Exact Artwork + Editable Fields (Recommended)</p>
                        <p className={`text-[11px] mt-0.5 ${importMode === 'clean_bg' ? 'text-cream/80' : 'text-ink/70'}`}>
                          Keeps original gradients, waves, rings, and pills; clears old student text/photo/codes and adds live fields on top.
                        </p>
                      </button>
                      <button
                        type="button"
                        onClick={() => setImportMode('vector')}
                        className={`p-3 rounded-lg border text-left transition-colors ${
                          importMode === 'vector'
                            ? 'bg-ink text-cream border-ink'
                            : 'bg-cream text-ink border-ink/30 hover:bg-ink/5'
                        }`}
                      >
                        <p className="text-xs font-semibold">Editable Vectors (Beta)</p>
                        <p className={`text-[11px] mt-0.5 ${importMode === 'vector' ? 'text-cream/80' : 'text-ink/70'}`}>
                          Rebuilds headers, curves, pill bars, borders, icons, and fields as independent editable vector layers.
                        </p>
                      </button>
                    </div>
                  </div>
                </>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-ink mb-1">Design name</label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. Annual Student ID Card"
                    className="w-full px-3 py-2 rounded-lg border border-ink/35 bg-cream text-sm text-ink min-h-[44px]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-ink mb-1">Card sides</label>
                  <div className="flex gap-2">
                    {[
                      { id: 'one', label: 'One-sided' },
                      { id: 'two', label: 'Two-sided' },
                    ].map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => setSidesMode(s.id)}
                        className={`flex-1 min-h-[44px] rounded-lg border text-xs font-semibold ${
                          sidesMode === s.id
                            ? 'bg-ink text-cream border-ink'
                            : 'bg-cream text-ink border-ink/30 hover:bg-ink/5'
                        }`}
                      >
                        {s.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="border border-dashed border-ink/45 rounded-lg p-4 space-y-2.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-ink">
                      {uploadTab === 'blank'
                        ? 'Front blank design (PNG / JPG / WebP)'
                        : uploadTab === 'file'
                        ? 'Template file (JSON / SVG)'
                        : 'Primary file (or composite PDF)'}
                    </span>
                    {uploadTab !== 'file' && (
                      <select
                        value={page0Side}
                        onChange={(e) => setPage0Side(e.target.value)}
                        className="px-2 py-1 rounded border border-ink/30 bg-cream text-[11px]"
                      >
                        <option value="front">Front</option>
                        <option value="back">Back</option>
                      </select>
                    )}
                  </div>
                  <label className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-ink text-xs font-semibold text-ink cursor-pointer hover:bg-ink/5 min-h-[40px]">
                    <Upload className="h-3.5 w-3.5" />
                    {frontFile ? frontFile.name : 'Choose file'}
                    <input
                      type="file"
                      accept={
                        uploadTab === 'blank'
                          ? '.jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp'
                          : uploadTab === 'file'
                          ? '.svg,.json,image/svg+xml,application/json'
                          : '.jpg,.jpeg,.png,.webp,.pdf,.svg,.json,image/jpeg,image/png,image/webp,application/pdf,image/svg+xml,application/json'
                      }
                      onChange={(e) => handleSelectFile('front', e.target.files?.[0] || null)}
                      className="hidden"
                    />
                  </label>
                  {frontLocalPreview && (
                    <img src={frontLocalPreview} alt="Front preview" className="max-h-36 rounded border border-ink/20 object-contain" />
                  )}
                </div>

                {sidesMode === 'two' && uploadTab !== 'file' && (
                  <div className="border border-dashed border-ink/45 rounded-lg p-4 space-y-2.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-ink">
                        {uploadTab === 'blank' ? 'Back blank design (optional)' : 'Back side (optional for PDF)'}
                      </span>
                      <select
                        value={page1Side}
                        onChange={(e) => setPage1Side(e.target.value)}
                        className="px-2 py-1 rounded border border-ink/30 bg-cream text-[11px]"
                      >
                        <option value="back">Back</option>
                        <option value="front">Front</option>
                      </select>
                    </div>
                    <label className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-ink text-xs font-semibold text-ink cursor-pointer hover:bg-ink/5 min-h-[40px]">
                      <Upload className="h-3.5 w-3.5" />
                      {backFile ? backFile.name : 'Choose back file'}
                      <input
                        type="file"
                        accept={
                          uploadTab === 'blank'
                            ? '.jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp'
                            : '.jpg,.jpeg,.png,.webp,.svg,image/jpeg,image/png,image/webp,image/svg+xml'
                        }
                        onChange={(e) => handleSelectFile('back', e.target.files?.[0] || null)}
                        className="hidden"
                      />
                    </label>
                    {backLocalPreview && (
                      <img src={backLocalPreview} alt="Back preview" className="max-h-36 rounded border border-ink/20 object-contain" />
                    )}
                  </div>
                )}
              </div>

              {uploadTab === 'blank' ? (
                <div className="space-y-2">
                  {sidesMode === 'one' && activeTemplate?._id && (
                    <label className="flex items-center gap-2 text-xs text-ink font-medium cursor-pointer">
                      <input
                        type="checkbox"
                        checked={keepActiveOtherSide}
                        onChange={(e) => setKeepActiveOtherSide(e.target.checked)}
                        className="accent-ink"
                      />
                      Keep my active card&apos;s {page0Side === 'back' ? 'Front' : 'Back'} design and update only the {page0Side === 'back' ? 'Back' : 'Front'} side
                    </label>
                  )}
                  <label className="flex items-center gap-2 text-xs text-ink cursor-pointer">
                    <input
                      type="checkbox"
                      checked={addStarterFields}
                      onChange={(e) => setAddStarterFields(e.target.checked)}
                      className="accent-ink"
                    />
                    {sidesMode === 'one' && page0Side === 'back'
                      ? 'Add starter Back fields automatically (Blood Group, Address, Contact, QR Code, Barcode)'
                      : 'Add starter student fields automatically (Photo, Name, Class, Roll, ID, DOB, Phone, Signature, QR/Barcode)'}
                  </label>
                  {addStarterFields && (
                    <div className="space-y-1.5 pl-5">
                      <label className="flex items-center gap-2 text-xs text-ink cursor-pointer">
                        <input
                          type="checkbox"
                          checked={addHeaderFooterSlots}
                          onChange={(e) => setAddHeaderFooterSlots(e.target.checked)}
                          className="accent-ink"
                        />
                        Include editable Header &amp; Footer text (School Name, Address, Title, Instructions, Contact, Website) — uncheck if already printed on your blank design
                      </label>
                      {addHeaderFooterSlots && (
                        <div className="flex flex-wrap items-center gap-2 pl-5 text-[11px] text-ink/80">
                          <span>Header/Footer text color:</span>
                          {[
                            { value: '#FFFFFF', label: 'White (dark banner)' },
                            { value: '#091315', label: 'Dark (light banner)' },
                          ].map((opt) => (
                            <button
                              key={opt.value}
                              type="button"
                              onClick={() => setHeaderFooterTextColor(opt.value)}
                              className={`px-2 py-0.5 rounded border font-semibold ${
                                headerFooterTextColor === opt.value
                                  ? 'bg-ink text-cream border-ink'
                                  : 'bg-cream text-ink border-ink/30 hover:bg-ink/5'
                              }`}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ) : uploadTab === 'ai' ? (
                <label className="inline-flex items-center gap-2 text-xs text-ink cursor-pointer">
                  <input
                    type="checkbox"
                    checked={excludeLanyardHole}
                    onChange={(e) => setExcludeLanyardHole(e.target.checked)}
                    className="accent-ink"
                  />
                  Exclude detected lanyard punch hole from reconstructed card artwork
                </label>
              ) : null}

              <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-ink/20 text-xs">
                <div className="flex flex-wrap items-center gap-3 text-ink/80">
                  <span>
                    Size: <strong className="capitalize">{detectedOri}</strong> ({widthMm} × {heightMm} mm)
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      const nextOri = detectedOri === 'portrait' ? 'landscape' : 'portrait';
                      setDetectedOri(nextOri);
                      setWidthMm(nextOri === 'portrait' ? 54.0 : 85.6);
                      setHeightMm(nextOri === 'portrait' ? 85.6 : 54.0);
                    }}
                    className="underline font-semibold text-ink"
                  >
                    Switch orientation
                  </button>
                </div>

                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-4 py-2 rounded-lg border border-ink/35 font-semibold text-ink min-h-[42px]"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={busy || !frontFile}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-ink text-cream font-semibold hover:opacity-90 disabled:opacity-45 min-h-[42px]"
                  >
                    {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                    {uploadTab === 'blank'
                      ? 'Upload & Place Fields'
                      : uploadTab === 'file'
                      ? 'Import into Editor'
                      : 'Analyze & Convert'}
                    <ArrowRight className="h-4 w-4" />
                  </button>
                </div>
              </div>
            </form>
          )}

          {step === 'analyzing' && (
            <div className="py-10 flex flex-col items-center justify-center gap-4 text-ink max-w-md mx-auto text-center">
              <Loader2 className="h-7 w-7 animate-spin" />
              <div className="w-full space-y-2">
                <p className="text-sm font-semibold">
                  {importMode === 'clean_bg'
                    ? 'Preserving card artwork and mapping dynamic fields...'
                    : draft?.progressStage || 'Analyzing card design and mapping editable layers...'}
                </p>
                <div className="w-full h-2 bg-ink/15 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-ink transition-all duration-300"
                    style={{ width: `${Math.max(20, Number(draft?.progressPct || 55))}%` }}
                  />
                </div>
                <p className="text-[11px] text-ink/70">
                  Usually takes 10–30 seconds depending on sides. Sample values are stripped automatically.
                </p>
              </div>
              {draft?._id && ['QUEUED', 'ANALYZING'].includes(draft.status) && (
                <button
                  type="button"
                  onClick={handleCancelAnalysis}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-ink/35 text-xs font-semibold hover:bg-ink/5"
                >
                  <Ban className="h-3.5 w-3.5" /> Cancel
                </button>
              )}
            </div>
          )}

          {step === 'review' && draft && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="px-2 py-0.5 rounded bg-ink text-cream font-semibold uppercase">
                    {draft.detectedOrientation || detectedOri} ({cardW} × {cardH} mm)
                  </span>
                  <span className="px-2 py-0.5 rounded border border-ink/35 font-medium">
                    Engine: {draft.analyzerMode}
                  </span>
                  {draft.runtimeMetrics?.elapsedMs && (
                    <span className="px-2 py-0.5 rounded border border-ink/25 text-ink/75">
                      {(draft.runtimeMetrics.elapsedMs / 1000).toFixed(1)}s · {draft.runtimeMetrics.peakRssMb} MB RAM
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {draft.analyzerMode === 'gemini-clean-bg' ? (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleRetry('vector')}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-ink/35 font-semibold text-ink hover:bg-ink/5"
                    >
                      Try Editable Vectors
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleRetry('clean_bg')}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-ink/35 font-semibold text-ink hover:bg-ink/5"
                    >
                      Try Exact Artwork
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleRetry()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-ink/35 font-semibold text-ink hover:bg-ink/5"
                  >
                    <RotateCcw className="h-3.5 w-3.5" /> Re-analyze
                  </button>
                </div>
              </div>

              {/* Real Detection Counts (zero fabricated accuracy percentages) */}
              {draft.stats && (
                <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 gap-2 text-xs">
                  {[
                    ['Total', draft.stats.totalComponents],
                    ['Shapes/Curves', draft.stats.shapesAndCurves],
                    ['Text', draft.stats.textComponents],
                    ['Student Fields', draft.stats.dynamicStudentFields],
                    ['QR / Barcode', draft.stats.codesDetected],
                    ['Needs Review', draft.stats.needsReviewCount],
                  ].map(([lbl, val]) => (
                    <div key={lbl} className="border border-ink/20 rounded-lg px-2.5 py-1.5 bg-ink/5">
                      <p className="text-[10px] text-ink/70 uppercase font-semibold">{lbl}</p>
                      <p className="text-sm font-bold text-ink">{val ?? 0}</p>
                    </div>
                  ))}
                </div>
              )}

              {/* Detected Palette Swatches */}
              {draft.detectedPalette?.colors?.length > 0 && (
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="font-semibold text-ink/80">Detected Palette:</span>
                  {draft.detectedPalette.colors.slice(0, 8).map((hex) => (
                    <span
                      key={hex}
                      className="inline-flex items-center gap-1 px-1.5 py-0.5 border border-ink/25 rounded bg-cream font-mono text-[10px]"
                    >
                      <span className="w-3 h-3 rounded-sm border border-ink/30" style={{ backgroundColor: hex }} />
                      {hex}
                    </span>
                  ))}
                </div>
              )}

              {(draft.warnings || []).length > 0 && (
                <div className="border border-ink/40 bg-ink/5 rounded-lg p-3 text-xs text-ink space-y-1">
                  {draft.warnings.map((w, i) => (
                    <p key={i}>• {w}</p>
                  ))}
                </div>
              )}

              <div className="flex items-center gap-2">
                {['front', 'back'].map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setReviewSide(s)}
                    className={`px-3 py-1.5 rounded text-xs font-semibold capitalize min-h-[38px] ${
                      reviewSide === s ? 'bg-ink text-cream' : 'border border-ink/30 text-ink'
                    }`}
                  >
                    {s} ({(draft.detections || []).filter((d) => d.side === s).length})
                  </button>
                ))}
              </div>

              {/* Side-by-Side Original vs Live Reconstructed Vector Preview */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="border border-ink/20 rounded-lg p-3 space-y-2">
                  <p className="text-xs font-semibold text-ink">Original Reference ({reviewSide}) — non-printing</p>
                  <div className="bg-ink/5 rounded min-h-[240px] flex items-center justify-center p-2">
                    {origPreviewUrl ? (
                      <img
                        src={origPreviewUrl}
                        alt={`Original ${reviewSide}`}
                        style={{ maxWidth: `${cardW * previewScale}px`, maxHeight: `${cardH * previewScale}px` }}
                        className="border border-ink/25 object-contain"
                      />
                    ) : (
                      <p className="text-xs text-ink/65">No raster preview stored for this side.</p>
                    )}
                  </div>
                </div>

                <div className="border border-ink/20 rounded-lg p-3 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-ink">
                      {draft.backgroundMode?.[reviewSide] === 'clean'
                        ? `Cleaned Artwork + Live Fields (${reviewSide})`
                        : `Reconstructed Editable Components (${reviewSide})`}
                    </p>
                    <label className="inline-flex items-center gap-1 px-2 py-1 rounded border border-ink/30 text-[11px] font-semibold text-ink cursor-pointer hover:bg-ink/5">
                      <ImagePlus className="h-3 w-3" />
                      Upload Blank Bg
                      <input
                        type="file"
                        accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
                        className="hidden"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) handleUploadCleanBg(reviewSide, f);
                          e.target.value = '';
                        }}
                      />
                    </label>
                  </div>
                  <div className="bg-ink/5 rounded min-h-[240px] flex items-center justify-center p-2 overflow-hidden">
                    {reviewTemplate && (
                      <CardPreviewCanvas
                        template={reviewTemplate}
                        side={reviewSide}
                        student={PREVIEW_SAMPLE_STUDENT}
                        school={{ name: 'Your School Name', address: 'School Address', phone: '0000-000000', email: 'info@school.edu', website: 'school.edu', code: 'ID' }}
                        pxPerMm={previewScale}
                        interactive={false}
                        isPreview={true}
                      />
                    )}
                  </div>
                </div>
              </div>

              {/* Editable Component Mapping Table */}
              {sideDetections.length > 0 && (
                <div className="border border-ink/20 rounded-lg overflow-x-auto max-h-64 overflow-y-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-ink/5 border-b border-ink/15 font-semibold text-ink/80 sticky top-0">
                      <tr>
                        <th className="px-3 py-2">Component</th>
                        <th className="px-3 py-2">Type</th>
                        <th className="px-3 py-2">Action</th>
                        <th className="px-3 py-2">Dynamic Binding</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-ink/10">
                      {sideDetections.map((det) => (
                        <tr
                          key={det.id}
                          className={
                            det.proposedAction === 'ignore'
                              ? 'opacity-50'
                              : det.needsReview
                              ? 'bg-ink/5'
                              : ''
                          }
                        >
                          <td className="px-3 py-2 max-w-[190px] truncate font-medium text-ink">
                            {det.rawText || det.name || det.label || det.kind}
                          </td>
                          <td className="px-3 py-2 whitespace-nowrap">
                            <span className="px-1.5 py-0.5 rounded border border-ink/30 text-[10px]">
                              {CATEGORY_NAMES[det.category] || det.kind}
                            </span>
                          </td>
                          <td className="px-3 py-2">
                            <select
                              value={det.proposedAction}
                              onChange={(e) =>
                                updateDetection(det.id, { proposedAction: e.target.value, needsReview: false })
                              }
                              className="px-1.5 py-1 rounded border border-ink/30 bg-cream text-[11px]"
                            >
                              {ACTION_LABELS.filter(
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
                                  updateDetection(det.id, { proposedFieldKey: e.target.value })
                                }
                                className="px-1.5 py-1 rounded border border-ink/30 bg-cream text-[11px]"
                              >
                                <option value="">Choose...</option>
                                {activeFields.map((f) => (
                                  <option key={f.key} value={f.key}>
                                    {f.label}
                                  </option>
                                ))}
                              </select>
                            ) : det.proposedAction === 'custom_field' ? (
                              <input
                                type="text"
                                value={det.label || ''}
                                onChange={(e) => {
                                  const lbl = e.target.value;
                                  const key = lbl
                                    .toLowerCase()
                                    .replace(/[^a-z0-9]+/g, '_')
                                    .replace(/^_+|_+$/g, '')
                                    .slice(0, 32);
                                  updateDetection(det.id, { label: lbl, proposedFieldKey: key || 'custom_field' });
                                }}
                                placeholder="Field name"
                                className="w-28 px-1.5 py-1 rounded border border-ink/30 bg-cream text-[11px]"
                              />
                            ) : (
                              <span className="text-ink/50">—</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              <div className="space-y-2 pt-3 border-t border-ink/20">
                {error && (
                  <div className="border border-ink rounded-lg p-2.5 text-xs text-ink flex items-center gap-2 bg-ink/5">
                    <AlertTriangle className="h-4 w-4 shrink-0" />
                    <span>{error}</span>
                  </div>
                )}
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <span className="text-xs text-ink/70">
                    {draft.backgroundMode?.front === 'clean' || draft.backgroundMode?.back === 'clean'
                      ? 'Saves cleaned artwork with dynamic live fields as a draft. Active template stays unchanged until Publish.'
                      : 'Saves editable vector layers as a draft. Active template stays unchanged until Publish.'}
                  </span>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleConvertToEditor}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-ink text-cream text-xs font-semibold hover:opacity-90 disabled:opacity-45 min-h-[42px]"
                  >
                    {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                    Open in Editor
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
