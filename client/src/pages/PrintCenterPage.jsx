import { useEffect, useState, useCallback, useRef } from 'react';
import {
  Printer,
  FileDown,
  AlertTriangle,
  CheckCircle2,
  Loader2,
  Eye,
  FolderArchive,
  RotateCcw,
} from 'lucide-react';
import { apiRequest, triggerBlobDownload } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { AlertBanner, EmptyState, LoadingState } from '../components/StatusFeedback';
import { CardPreviewCanvas } from '../components/CardPreviewCanvas';

export function PrintCenterPage() {
  const { user, school } = useAuth();
  const [classes, setClasses] = useState([]);
  const [activeTemplate, setActiveTemplate] = useState(null);
  const [students, setStudents] = useState([]);
  const [selectedIds, setSelectedIds] = useState(new Set());
  const [previewStudent, setPreviewStudent] = useState(null);
  const [jobs, setJobs] = useState([]);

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
  const [success, setSuccess] = useState('');
  const [incompleteDetails, setIncompleteDetails] = useState([]);

  const pollTimerRef = useRef(null);

  const loadJobs = useCallback(async () => {
    try {
      const res = await apiRequest('/api/pdf/jobs');
      setJobs(res.jobs || []);
    } catch {
      // Non-fatal
    }
  }, []);

  useEffect(() => {
    Promise.all([
      apiRequest('/api/classes'),
      apiRequest('/api/templates/active'),
      apiRequest('/api/pdf/jobs').catch(() => ({ jobs: [] })),
    ])
      .then(([clsRes, tplRes, jobRes]) => {
        setClasses(clsRes.classes || []);
        const tpl = tplRes.template || null;
        setActiveTemplate(tpl);
        if (tpl && tpl.hasUsableBackSide === false) {
          setIncludeSide('front');
        }
        setJobs(jobRes.jobs || []);
      })
      .catch((err) => setError(err.message || 'Failed to load print setup.'));
  }, []);

  // Poll active background export jobs cleanly (stops automatically when all complete)
  useEffect(() => {
    const hasRunning = jobs.some((j) => j.status === 'QUEUED' || j.status === 'RUNNING');
    if (hasRunning) {
      pollTimerRef.current = setTimeout(() => {
        loadJobs();
      }, 1500);
    }
    return () => {
      if (pollTimerRef.current) clearTimeout(pollTimerRef.current);
    };
  }, [jobs, loadJobs]);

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
      setSelectedIds(new Set());
      setPreviewStudent((prev) => list.find((s) => s._id === prev?._id) || list[0] || null);
    } catch (err) {
      setError(err.message || 'Failed to load students.');
    } finally {
      setLoading(false);
    }
  }, [filters]);

  useEffect(() => {
    loadStudents();
  }, [loadStudents]);

  const selectedClass = classes.find((c) => c._id === filters.classId);
  const divisionOptions = selectedClass
    ? selectedClass.divisions
    : [...new Set(classes.flatMap((c) => c.divisions || []))];

  const handleSinglePdf = async (student) => {
    setError('');
    setIncompleteDetails([]);
    setGenerating(true);
    try {
      const qs = new URLSearchParams({ includeSide });
      const { blob, filename } = await apiRequest(
        `/api/pdf/student/${student._id}?${qs.toString()}`,
        { responseType: 'blob' }
      );
      triggerBlobDownload(blob, filename);
    } catch (err) {
      setError(err.message || 'Failed to generate student PDF.');
    } finally {
      setGenerating(false);
    }
  };

  const handleStartBackgroundJob = async ({ format, allSchool = false }) => {
    setError('');
    setSuccess('');
    setIncompleteDetails([]);
    setGenerating(true);
    try {
      const body = {
        format,
        includeSide,
        allSchool,
        classId: allSchool ? '' : filters.classId || '',
        division: allSchool ? '' : filters.division || '',
        academicYear: allSchool ? '' : filters.academicYear || '',
        studentIds: allSchool ? [] : [...selectedIds],
      };
      const res = await apiRequest('/api/pdf/jobs', {
        method: 'POST',
        body,
      });
      setJobs((prev) => [res.job, ...prev]);
      setSuccess(
        `Queued ${format === 'zip_individual_pdfs' ? 'ZIP of individual PDFs' : 'Print-Ready PDF'} for ${res.job.total} student(s). Progress updates live below.`
      );
    } catch (err) {
      setError(err.message || 'Failed to start export job.');
    } finally {
      setGenerating(false);
    }
  };

  const handleDownloadJob = async (job) => {
    try {
      const { blob, filename } = await apiRequest(`/api/pdf/jobs/${job._id}/download`, {
        responseType: 'blob',
      });
      triggerBlobDownload(blob, filename || job.outputFilename);
    } catch (err) {
      setError(err.message || 'Failed to download export.');
    }
  };

  const handleDownloadErrors = async (job) => {
    try {
      const { blob, filename } = await apiRequest(`/api/pdf/jobs/${job._id}/errors.csv`, {
        responseType: 'blob',
      });
      triggerBlobDownload(blob, filename);
    } catch (err) {
      setError(err.message || 'Failed to download error report.');
    }
  };

  const handleRetryJob = async (job) => {
    try {
      const res = await apiRequest(`/api/pdf/jobs/${job._id}/retry`, { method: 'POST' });
      setJobs((prev) => prev.map((j) => (j._id === job._id ? res.job : j)));
    } catch (err) {
      setError(err.message || 'Retry failed.');
    }
  };

  const toggleAllVisible = () => {
    if (selectedIds.size === students.length) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(students.map((s) => s._id)));
    }
  };

  const toggleOne = (id) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const readyCount = students.filter((s) => s.cardStatus === 'READY').length;
  const incompleteCount = students.length - readyCount;

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <h1 className="font-headline text-2xl sm:text-3xl font-semibold text-ink">
            Preview, Printing &amp; Bulk Exports
          </h1>
          <p className="text-sm text-ink/75 mt-0.5">
            {activeTemplate
              ? `Using active school design: ${activeTemplate.name} (v${activeTemplate.version || 1})`
              : 'No active template published yet.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={includeSide}
            onChange={(e) => setIncludeSide(e.target.value)}
            className="px-3 py-2 rounded-lg border border-ink/35 text-xs font-medium bg-cream"
          >
            {activeTemplate?.hasUsableBackSide !== false && (
              <option value="both">Front + Back</option>
            )}
            <option value="front">Front Only</option>
            {activeTemplate?.hasUsableBackSide !== false && (
              <option value="back">Back Only</option>
            )}
          </select>

          <button
            type="button"
            disabled={generating || students.length === 0 || !activeTemplate}
            onClick={() => handleStartBackgroundJob({ format: 'grid_pdf' })}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-ink text-cream text-xs font-semibold hover:opacity-90 disabled:opacity-50"
          >
            {generating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Printer className="h-3.5 w-3.5" />}
            Print-Ready PDF ({selectedIds.size || students.length})
          </button>

          <button
            type="button"
            disabled={generating || students.length === 0 || !activeTemplate}
            onClick={() => handleStartBackgroundJob({ format: 'zip_individual_pdfs' })}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-ink bg-cream text-ink text-xs font-semibold hover:bg-ink/5 disabled:opacity-50"
          >
            <FolderArchive className="h-3.5 w-3.5" />
            Individual PDFs (ZIP)
          </button>

          {user?.role === 'PRINCIPAL' && (
            <button
              type="button"
              disabled={generating || !activeTemplate}
              onClick={() => handleStartBackgroundJob({ format: 'grid_pdf', allSchool: true })}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-ink/40 bg-cream text-ink text-xs font-semibold hover:bg-ink/5 disabled:opacity-50"
            >
              All School PDF
            </button>
          )}
        </div>
      </div>

      {error && <AlertBanner type="error" message={error} onClose={() => setError('')} />}
      {success && <AlertBanner type="success" message={success} onClose={() => setSuccess('')} />}

      {activeTemplate && activeTemplate.hasUsableBackSide === false && (
        <AlertBanner
          type="warning"
          title="Front-Only Active Design"
          message={`"${activeTemplate.name}" has no back-side design yet, so only Front-Only export is enabled to avoid blank second pages.`}
        />
      )}

      {/* Background Export Jobs Progress (1,400+ student ready!) */}
      {jobs.length > 0 && (
        <div className="bg-cream border border-ink/25 rounded-xl p-4 space-y-3">
          <h2 className="text-sm font-bold text-ink">Export Jobs</h2>
          <div className="space-y-2">
            {jobs.slice(0, 5).map((job) => {
              const pct = job.total > 0 ? Math.round(((job.succeeded + job.failed) / job.total) * 100) : 0;
              return (
                <div
                  key={job._id}
                  className="border border-ink/20 rounded-lg p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                >
                  <div className="space-y-1 flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="px-2 py-0.5 rounded bg-ink text-cream font-bold text-[10px]">
                        {job.status}
                      </span>
                      <span className="font-semibold text-ink">
                        {job.format === 'zip_individual_pdfs' ? 'Individual PDFs ZIP' : 'Print-Ready Grid PDF'} ({job.includeSide})
                      </span>
                      <span className="text-ink/65">
                        v{job.templateVersion}
                      </span>
                    </div>
                    <p className="text-ink/75">
                      Total: {job.total} · Succeeded: {job.succeeded} · Pending: {job.pending} · Failed: {job.failed}
                      {job.missingInfoCount > 0 ? ` · Missing info: ${job.missingInfoCount}` : ''}
                    </p>
                    <div className="w-full h-1.5 bg-ink/10 rounded overflow-hidden">
                      <div className="h-full bg-ink transition-all" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    {job.hasDownload && (
                      <button
                        type="button"
                        onClick={() => handleDownloadJob(job)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-ink text-cream font-semibold"
                      >
                        <FileDown className="h-3.5 w-3.5" /> Download
                      </button>
                    )}
                    {job.failed > 0 && (
                      <>
                        <button
                          type="button"
                          onClick={() => handleDownloadErrors(job)}
                          className="px-2.5 py-1.5 rounded border border-ink/35 font-medium text-ink"
                        >
                          Error CSV
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRetryJob(job)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-ink font-semibold text-ink"
                        >
                          <RotateCcw className="h-3 w-3" /> Retry Failed
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {incompleteDetails.length > 0 && (
        <div className="bg-ink/5 border border-ink/35 rounded-xl p-4 space-y-2">
          <p className="text-sm font-bold text-ink">Fix incomplete records before exporting:</p>
          <ul className="text-xs text-ink space-y-1 list-disc pl-5">
            {incompleteDetails.map((item) => (
              <li key={item.id}>
                <strong>{item.fullName} ({item.admissionNumber}):</strong> Missing {item.missing.join(', ')}
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Filters (No template selector!) */}
      <div className="bg-cream border border-ink/20 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <select
          value={filters.classId}
          onChange={(e) => setFilters({ ...filters, classId: e.target.value, division: '' })}
          className="px-3 py-2 rounded-lg border border-ink/35 text-sm bg-cream"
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
          className="px-3 py-2 rounded-lg border border-ink/35 text-sm bg-cream"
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
          className="px-3 py-2 rounded-lg border border-ink/35 text-sm bg-cream"
        />

        <select
          value={filters.cardStatus}
          onChange={(e) => setFilters({ ...filters, cardStatus: e.target.value })}
          className="px-3 py-2 rounded-lg border border-ink/35 text-sm bg-cream"
        >
          <option value="">All Status ({students.length})</option>
          <option value="READY">Ready Only ({readyCount})</option>
          <option value="INCOMPLETE">Incomplete Only ({incompleteCount})</option>
        </select>
      </div>

      {/* Live Front & Back Card Preview */}
      {previewStudent && activeTemplate && (
        <div className="bg-cream border border-ink/20 rounded-xl p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-ink/15 pb-3">
            <div>
              <h2 className="text-base font-bold text-ink">
                Preview — {previewStudent.fullName} ({previewStudent.admissionNumber})
              </h2>
              <p className="text-xs text-ink/65">
                {activeTemplate.cardSize.widthMm} × {activeTemplate.cardSize.heightMm} mm · Status: {previewStudent.cardStatus}
              </p>
            </div>
            <button
              type="button"
              disabled={generating || previewStudent.cardStatus !== 'READY'}
              onClick={() => handleSinglePdf(previewStudent)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-ink text-cream text-xs font-semibold disabled:opacity-45"
            >
              <FileDown className="h-4 w-4" />
              {previewStudent.cardStatus === 'READY' ? 'Download Individual PDF' : 'Fix Missing Items'}
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-8 py-4 bg-ink/[0.03] rounded-lg">
            <div className="text-center space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wide text-ink/65">Front</p>
              <CardPreviewCanvas
                template={activeTemplate}
                side="front"
                student={previewStudent}
                school={school}
                pxPerMm={3.8}
                isPreview
              />
            </div>
            {activeTemplate.hasUsableBackSide && (
              <div className="text-center space-y-2">
                <p className="text-xs font-semibold uppercase tracking-wide text-ink/65">Back</p>
                <CardPreviewCanvas
                  template={activeTemplate}
                  side="back"
                  student={previewStudent}
                  school={school}
                  pxPerMm={3.8}
                  isPreview
                />
              </div>
            )}
          </div>
        </div>
      )}

      {/* Student Selection Table */}
      <div className="bg-cream border border-ink/20 rounded-xl overflow-hidden">
        {loading ? (
          <LoadingState message="Loading print queue..." />
        ) : students.length === 0 ? (
          <div className="p-6">
            <EmptyState
              icon={Printer}
              title="No students match your filters"
              description="Adjust class, division, or status filters above."
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-ink/20 text-sm">
              <thead className="bg-cream text-left text-xs font-semibold text-ink/75 uppercase">
                <tr>
                  <th className="px-4 py-3 w-10">
                    <input
                      type="checkbox"
                      aria-label="Select all visible students"
                      checked={selectedIds.size === students.length && students.length > 0}
                      onChange={toggleAllVisible}
                      className="accent-ink"
                    />
                  </th>
                  <th className="px-4 py-3">Adm No</th>
                  <th className="px-4 py-3">Student</th>
                  <th className="px-4 py-3">Class / Div</th>
                  <th className="px-4 py-3">Readiness</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink/15">
                {students.map((s) => (
                  <tr
                    key={s._id}
                    className={previewStudent?._id === s._id ? 'bg-ink/5' : 'hover:bg-ink/5'}
                  >
                    <td className="px-4 py-2.5">
                      <input
                        type="checkbox"
                        aria-label={`Select ${s.fullName}`}
                        checked={selectedIds.has(s._id)}
                        onChange={() => toggleOne(s._id)}
                        className="accent-ink"
                      />
                    </td>
                    <td className="px-4 py-2.5 font-mono text-xs font-semibold">{s.admissionNumber}</td>
                    <td className="px-4 py-2.5 font-medium text-ink">{s.fullName}</td>
                    <td className="px-4 py-2.5 text-xs">
                      {s.className} - {s.division} (Roll #{s.rollNumber})
                    </td>
                    <td className="px-4 py-2.5">
                      {s.cardStatus === 'READY' ? (
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-ink">
                          <CheckCircle2 className="h-3.5 w-3.5" /> Ready
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-ink">
                          <AlertTriangle className="h-3.5 w-3.5" /> Missing: {s.missingRequirements?.join(', ')}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-right space-x-2 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => setPreviewStudent(s)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-ink/20 text-xs font-medium hover:bg-ink/5"
                      >
                        <Eye className="h-3.5 w-3.5" /> Preview
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSinglePdf(s)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-ink/5 border border-ink/30 text-ink text-xs font-semibold hover:bg-ink/10"
                      >
                        <FileDown className="h-3.5 w-3.5" /> PDF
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
