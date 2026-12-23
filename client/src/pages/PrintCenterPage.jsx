import { useEffect, useState, useCallback } from 'react';
import {
  Printer,
  FileDown,
  AlertTriangle,
  CheckCircle2,
  Loader2,
  Eye,
} from 'lucide-react';
import { apiRequest, triggerBlobDownload } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { AlertBanner, EmptyState, LoadingState } from '../components/StatusFeedback';
import { CardPreviewCanvas } from '../components/CardPreviewCanvas';

export function PrintCenterPage() {
  const { school } = useAuth();
  const [classes, setClasses] = useState([]);
  const [templates, setTemplates] = useState([]);
  const [selectedTemplateId, setSelectedTemplateId] = useState('');
  const [students, setStudents] = useState([]);
  const [previewStudent, setPreviewStudent] = useState(null);

  const [filters, setFilters] = useState({
    classId: '',
    division: '',
    academicYear: '',
    cardStatus: '',
  });
  const [includeSide, setIncludeSide] = useState('both');

  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState('');
  const [incompleteDetails, setIncompleteDetails] = useState([]);

  useEffect(() => {
    Promise.all([apiRequest('/api/classes'), apiRequest('/api/templates')])
      .then(([clsRes, tplRes]) => {
        setClasses(clsRes.classes || []);
        const list = tplRes.templates || [];
        setTemplates(list);
        setSelectedTemplateId(tplRes.activeTemplateId || list[0]?._id || '');
      })
      .catch((err) => setError(err.message || 'Failed to load print setup.'));
  }, []);

  const loadStudents = useCallback(async () => {
    setLoading(true);
    setError('');
    setIncompleteDetails([]);
    try {
      const params = new URLSearchParams({ limit: '100', archived: 'false' });
      if (filters.classId) params.set('classId', filters.classId);
      if (filters.division) params.set('division', filters.division);
      if (filters.academicYear.trim()) params.set('academicYear', filters.academicYear.trim());
      if (filters.cardStatus) params.set('cardStatus', filters.cardStatus);

      const res = await apiRequest(`/api/students?${params.toString()}`);
      const list = res.students || [];
      setStudents(list);
      setPreviewStudent((prev) =>
        list.find((s) => s._id === prev?._id) || list[0] || null
      );
    } catch (err) {
      setError(err.message || 'Failed to load students.');
    } finally {
      setLoading(false);
    }
  }, [filters]);

  useEffect(() => {
    loadStudents();
  }, [loadStudents]);

  const selectedTemplate =
    templates.find((t) => t._id === selectedTemplateId) || templates[0] || null;

  const selectedClass = classes.find((c) => c._id === filters.classId);
  const divisionOptions = selectedClass
    ? selectedClass.divisions
    : [...new Set(classes.flatMap((c) => c.divisions || []))];

  const handleSinglePdf = async (student) => {
    setError('');
    setIncompleteDetails([]);
    setGenerating(true);
    try {
      const q = selectedTemplateId ? `?templateId=${encodeURIComponent(selectedTemplateId)}` : '';
      const { blob, filename } = await apiRequest(`/api/pdf/student/${student._id}${q}`, {
        responseType: 'blob',
      });
      triggerBlobDownload(blob, filename);
    } catch (err) {
      setError(err.message || 'Failed to generate student PDF.');
    } finally {
      setGenerating(false);
    }
  };

  const handleClassGridPdf = async () => {
    setError('');
    setIncompleteDetails([]);
    setGenerating(true);
    try {
      const { blob, filename } = await apiRequest('/api/pdf/class-grid', {
        method: 'POST',
        body: {
          classId: filters.classId || undefined,
          division: filters.division || undefined,
          academicYear: filters.academicYear || undefined,
          templateId: selectedTemplateId || undefined,
          includeSide,
        },
        responseType: 'blob',
      });
      triggerBlobDownload(blob, filename);
    } catch (err) {
      setError(err.message || 'Unable to generate class grid PDF.');
      if (err.details?.incompleteStudents) {
        setIncompleteDetails(err.details.incompleteStudents);
      }
    } finally {
      setGenerating(false);
    }
  };

  const readyCount = students.filter((s) => s.cardStatus === 'READY').length;
  const incompleteCount = students.length - readyCount;

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-zinc-900">
            Preview, Printing & PDFs
          </h1>
          <p className="text-sm text-zinc-600 mt-0.5">
            Preview exact front/back ID cards before printing. Incomplete records are automatically blocked until fixed.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={includeSide}
            onChange={(e) => setIncludeSide(e.target.value)}
            className="px-3 py-2 rounded-lg border border-zinc-300 text-xs font-medium bg-white"
          >
            <option value="both">Front + Back Grid PDF</option>
            <option value="front">Front Only Grid PDF</option>
            <option value="back">Back Only Grid PDF</option>
          </select>

          <button
            type="button"
            disabled={generating || students.length === 0}
            onClick={handleClassGridPdf}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-600 text-white text-sm font-semibold hover:bg-emerald-700 disabled:opacity-50"
          >
            {generating ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Printer className="h-4 w-4" />
            )}
            Download Class Grid PDF ({students.length})
          </button>
        </div>
      </div>

      {error && <AlertBanner type="error" message={error} onClose={() => setError('')} />}

      {incompleteDetails.length > 0 && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 space-y-2">
          <p className="text-sm font-bold text-amber-950">
            Fix the following incomplete student cards before generating a class PDF:
          </p>
          <ul className="text-xs text-amber-900 space-y-1 list-disc pl-5">
            {incompleteDetails.map((item) => (
              <li key={item.id}>
                <span className="font-semibold">
                  {item.fullName} ({item.admissionNumber}, {item.classDivision}):
                </span>{' '}
                Missing {item.missing.join(', ')}
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Filters & Template Selector */}
      <div className="bg-white border border-zinc-200 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
        <select
          value={selectedTemplateId}
          onChange={(e) => setSelectedTemplateId(e.target.value)}
          className="px-3 py-2 rounded-lg border border-zinc-300 text-sm bg-white font-medium"
        >
          {templates.map((t) => (
            <option key={t._id} value={t._id}>
              Template: {t.name}
            </option>
          ))}
        </select>

        <select
          value={filters.classId}
          onChange={(e) => setFilters({ ...filters, classId: e.target.value, division: '' })}
          className="px-3 py-2 rounded-lg border border-zinc-300 text-sm bg-white"
        >
          <option value="">All Classes</option>
          {classes.map((c) => (
            <option key={c._id} value={c._id}>
              {c.name}
            </option>
          ))}
        </select>

        <select
          value={filters.division}
          onChange={(e) => setFilters({ ...filters, division: e.target.value })}
          className="px-3 py-2 rounded-lg border border-zinc-300 text-sm bg-white"
        >
          <option value="">All Divisions</option>
          {divisionOptions.map((d) => (
            <option key={d} value={d}>
              Division {d}
            </option>
          ))}
        </select>

        <input
          type="text"
          value={filters.academicYear}
          onChange={(e) => setFilters({ ...filters, academicYear: e.target.value })}
          placeholder="Academic Year (e.g. 2026-27)"
          className="px-3 py-2 rounded-lg border border-zinc-300 text-sm"
        />

        <select
          value={filters.cardStatus}
          onChange={(e) => setFilters({ ...filters, cardStatus: e.target.value })}
          className="px-3 py-2 rounded-lg border border-zinc-300 text-sm bg-white"
        >
          <option value="">All Status ({students.length})</option>
          <option value="READY">Ready Only ({readyCount})</option>
          <option value="INCOMPLETE">Incomplete Only ({incompleteCount})</option>
        </select>
      </div>

      {/* Live Front & Back Card Preview */}
      {previewStudent && selectedTemplate && (
        <div className="bg-white border border-zinc-200 rounded-2xl p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-zinc-100 pb-3">
            <div>
              <h2 className="text-base font-bold text-zinc-900">
                Print Preview — {previewStudent.fullName} ({previewStudent.admissionNumber})
              </h2>
              <p className="text-xs text-zinc-500">
                Physical Card Size: {selectedTemplate.cardSize.widthMm} ×{' '}
                {selectedTemplate.cardSize.heightMm} mm • Status:{' '}
                <span
                  className={
                    previewStudent.cardStatus === 'READY'
                      ? 'text-emerald-700 font-semibold'
                      : 'text-amber-700 font-semibold'
                  }
                >
                  {previewStudent.cardStatus}
                </span>
              </p>
            </div>
            <button
              type="button"
              disabled={generating || previewStudent.cardStatus !== 'READY'}
              onClick={() => handleSinglePdf(previewStudent)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-amber-500 text-white text-xs font-semibold hover:bg-amber-600 disabled:opacity-45"
            >
              <FileDown className="h-4 w-4" />
              {previewStudent.cardStatus === 'READY'
                ? 'Download Front/Back PDF'
                : 'Fix Missing Items to Print'}
            </button>
          </div>

          {previewStudent.missingRequirements?.length > 0 && (
            <AlertBanner
              type="warning"
              title="Printing Blocked for This Card"
              message={`Missing required items: ${previewStudent.missingRequirements.join(', ')}. Update the student record or upload a photo in Student Management.`}
            />
          )}

          <div className="flex flex-wrap items-center justify-center gap-8 py-4 bg-stone-50 rounded-xl border border-zinc-200">
            <div className="text-center space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wide text-zinc-500">
                Front Side
              </p>
              <CardPreviewCanvas
                template={selectedTemplate}
                side="front"
                student={previewStudent}
                school={school}
                pxPerMm={4.0}
              />
            </div>
            <div className="text-center space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wide text-zinc-500">
                Back Side
              </p>
              <CardPreviewCanvas
                template={selectedTemplate}
                side="back"
                student={previewStudent}
                school={school}
                pxPerMm={4.0}
              />
            </div>
          </div>
        </div>
      )}

      {/* Filtered Student Selection Table */}
      <div className="bg-white border border-zinc-200 rounded-xl overflow-hidden">
        {loading ? (
          <LoadingState message="Loading print queue..." />
        ) : students.length === 0 ? (
          <div className="p-6">
            <EmptyState
              icon={Printer}
              title="No students match the selected filters"
              description="Adjust class, division, or card status filters above."
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-zinc-200 text-sm">
              <thead className="bg-stone-50 text-left text-xs font-semibold text-zinc-600 uppercase">
                <tr>
                  <th className="px-4 py-3">Adm No</th>
                  <th className="px-4 py-3">Student</th>
                  <th className="px-4 py-3">Class / Div</th>
                  <th className="px-4 py-3">Card Readiness</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {students.map((s) => (
                  <tr
                    key={s._id}
                    className={
                      previewStudent?._id === s._id ? 'bg-emerald-50/50' : 'hover:bg-stone-50/60'
                    }
                  >
                    <td className="px-4 py-2.5 font-mono text-xs font-semibold">
                      {s.admissionNumber}
                    </td>
                    <td className="px-4 py-2.5 font-medium text-zinc-900">{s.fullName}</td>
                    <td className="px-4 py-2.5 text-xs">
                      {s.className} - {s.division} (Roll #{s.rollNumber})
                    </td>
                    <td className="px-4 py-2.5">
                      {s.cardStatus === 'READY' ? (
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
                          <CheckCircle2 className="h-3.5 w-3.5" /> Ready
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-800">
                          <AlertTriangle className="h-3.5 w-3.5" /> Missing:{' '}
                          {s.missingRequirements?.join(', ')}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-right space-x-2 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => setPreviewStudent(s)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-zinc-200 text-xs font-medium hover:bg-zinc-50"
                      >
                        <Eye className="h-3.5 w-3.5" /> Preview
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSinglePdf(s)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold hover:bg-emerald-100"
                      >
                        <FileDown className="h-3.5 w-3.5" /> Single PDF
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
