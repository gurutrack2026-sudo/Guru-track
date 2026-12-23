import { useState } from 'react';
import {
  FileSpreadsheet,
  FolderArchive,
  Download,
  CheckCircle2,
  AlertTriangle,
  ArrowRight,
  Loader2,
  UploadCloud,
} from 'lucide-react';
import { apiRequest, triggerBlobDownload } from '../lib/api';
import { AlertBanner } from '../components/StatusFeedback';

const FIELD_LABELS = {
  fullName: 'Full Name *',
  admissionNumber: 'Admission Number *',
  dateOfBirth: 'Date of Birth (YYYY-MM-DD) *',
  bloodGroup: 'Blood Group *',
  address: 'Address *',
  mobileNumber: 'Mobile Number *',
  className: 'Class *',
  division: 'Division *',
  rollNumber: 'Roll Number *',
  academicYear: 'Academic Year (Optional)',
};

export function BulkImportPage() {
  const [step, setStep] = useState(1); // 1: Upload, 2: Mapping, 3: Preview, 4: Done
  const [spreadsheetFile, setSpreadsheetFile] = useState(null);
  const [zipFile, setZipFile] = useState(null);

  const [inspectData, setInspectData] = useState(null);
  const [mapping, setMapping] = useState({});
  const [validationResult, setValidationResult] = useState(null);
  const [commitResult, setCommitResult] = useState(null);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const downloadSample = async (format) => {
    setError('');
    try {
      const { blob, filename } = await apiRequest(
        `/api/import/sample-template?format=${format}`,
        { responseType: 'blob' }
      );
      triggerBlobDownload(blob, filename);
    } catch (err) {
      setError(err.message || 'Failed to download sample template.');
    }
  };

  const handleInspect = async (e) => {
    e.preventDefault();
    if (!spreadsheetFile) {
      setError('Please select a .xlsx or .csv student data file.');
      return;
    }
    setLoading(true);
    setError('');
    try {
      const fd = new FormData();
      fd.append('spreadsheet', spreadsheetFile);
      if (zipFile) fd.append('photosZip', zipFile);

      const res = await apiRequest('/api/import/inspect', {
        method: 'POST',
        body: fd,
      });
      setInspectData(res);
      setMapping(res.suggestedMapping || {});
      setStep(2);
    } catch (err) {
      setError(err.message || 'Failed to inspect spreadsheet.');
    } finally {
      setLoading(false);
    }
  };

  const handleValidate = async () => {
    setLoading(true);
    setError('');
    try {
      const fd = new FormData();
      fd.append('spreadsheet', spreadsheetFile);
      if (zipFile) fd.append('photosZip', zipFile);
      fd.append('mapping', JSON.stringify(mapping));

      const res = await apiRequest('/api/import/validate', {
        method: 'POST',
        body: fd,
      });
      setValidationResult(res);
      setStep(3);
    } catch (err) {
      setError(err.message || 'Validation failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleCommit = async () => {
    if (!validationResult?.summary?.canCommit) return;
    setLoading(true);
    setError('');
    try {
      const fd = new FormData();
      fd.append('spreadsheet', spreadsheetFile);
      fd.append('photosZip', zipFile);
      fd.append('mapping', JSON.stringify(mapping));

      const res = await apiRequest('/api/import/commit', {
        method: 'POST',
        body: fd,
      });
      setCommitResult(res);
      setStep(4);
    } catch (err) {
      setError(err.message || 'Import commit failed.');
    } finally {
      setLoading(false);
    }
  };

  const downloadErrorReport = () => {
    if (!validationResult?.errorReport?.length) return;
    const lines = [
      'Row Number,Admission Number,Full Name,Validation Error',
      ...validationResult.errorReport.map((item) =>
        [
          item.rowNumber,
          `"${(item.admissionNumber || '').replace(/"/g, '""')}"`,
          `"${(item.fullName || '').replace(/"/g, '""')}"`,
          `"${(item.error || '').replace(/"/g, '""')}"`,
        ].join(',')
      ),
    ].join('\n');
    const blob = new Blob([lines], { type: 'text/csv;charset=utf-8' });
    triggerBlobDownload(blob, `identicard-import-errors-${Date.now()}.csv`);
  };

  const resetAll = () => {
    setStep(1);
    setSpreadsheetFile(null);
    setZipFile(null);
    setInspectData(null);
    setMapping({});
    setValidationResult(null);
    setCommitResult(null);
    setError('');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-zinc-900">Bulk Student Import</h1>
          <p className="text-sm text-zinc-600 mt-0.5">
            Upload `.xlsx` or `.csv` student data paired with a `.zip` archive of photos named by Admission Number (e.g. `HF-2001.jpg`).
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => downloadSample('xlsx')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-emerald-300 bg-emerald-50 text-emerald-900 text-xs font-semibold hover:bg-emerald-100"
          >
            <Download className="h-3.5 w-3.5" /> Sample .xlsx Template
          </button>
          <button
            type="button"
            onClick={() => downloadSample('csv')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-zinc-300 bg-white text-zinc-700 text-xs font-semibold hover:bg-stone-50"
          >
            <Download className="h-3.5 w-3.5" /> Sample .csv
          </button>
        </div>
      </div>

      {/* Stepper */}
      <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
        {[
          { num: 1, label: '1. Upload Files' },
          { num: 2, label: '2. Map Columns' },
          { num: 3, label: '3. Validate & Preview' },
          { num: 4, label: '4. Import Summary' },
        ].map((s) => (
          <span
            key={s.num}
            className={`px-3 py-1.5 rounded-full border ${
              step === s.num
                ? 'bg-emerald-600 text-white border-emerald-600'
                : step > s.num
                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                : 'bg-white text-zinc-500 border-zinc-200'
            }`}
          >
            {s.label}
          </span>
        ))}
      </div>

      {error && <AlertBanner type="error" message={error} onClose={() => setError('')} />}

      {/* Step 1: Upload */}
      {step === 1 && (
        <form
          onSubmit={handleInspect}
          className="bg-white border border-zinc-200 rounded-2xl p-6 space-y-5"
        >
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <label className="border-2 border-dashed border-zinc-300 hover:border-emerald-500 rounded-xl p-6 flex flex-col items-center text-center cursor-pointer transition-colors">
              <FileSpreadsheet className="h-8 w-8 text-emerald-600 mb-2" />
              <p className="text-sm font-bold text-zinc-900">
                Student Spreadsheet (.xlsx or .csv) *
              </p>
              <p className="text-xs text-zinc-500 mt-1">
                {spreadsheetFile ? spreadsheetFile.name : 'Click to select .xlsx or .csv file'}
              </p>
              <input
                type="file"
                accept=".xlsx,.csv"
                onChange={(e) => setSpreadsheetFile(e.target.files?.[0] || null)}
                className="hidden"
              />
            </label>

            <label className="border-2 border-dashed border-zinc-300 hover:border-amber-500 rounded-xl p-6 flex flex-col items-center text-center cursor-pointer transition-colors">
              <FolderArchive className="h-8 w-8 text-amber-600 mb-2" />
              <p className="text-sm font-bold text-zinc-900">
                Student Photos Archive (.zip) *
              </p>
              <p className="text-xs text-zinc-500 mt-1">
                {zipFile
                  ? zipFile.name
                  : 'JPG, JPEG, or PNG files named by Admission Number (e.g. HF-2001.jpg)'}
              </p>
              <input
                type="file"
                accept=".zip"
                onChange={(e) => setZipFile(e.target.files?.[0] || null)}
                className="hidden"
              />
            </label>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={!spreadsheetFile || loading}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-600 text-white text-sm font-semibold hover:bg-emerald-700 disabled:opacity-50"
            >
              {loading ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <UploadCloud className="h-4 w-4" />
              )}
              Inspect Columns & Continue
            </button>
          </div>
        </form>
      )}

      {/* Step 2: Column Mapping */}
      {step === 2 && inspectData && (
        <div className="bg-white border border-zinc-200 rounded-2xl p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-100 pb-3">
            <div>
              <h2 className="text-base font-bold text-zinc-900">
                Map Spreadsheet Columns ({inspectData.totalRows} rows detected)
              </h2>
              <p className="text-xs text-zinc-500">
                ZIP Archive: {inspectData.zipSummary?.validPhotoCount || 0} valid image(s) detected
              </p>
            </div>
            <button
              type="button"
              onClick={() => setStep(1)}
              className="text-xs font-medium text-zinc-600 hover:underline"
            >
              ← Change Files
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {Object.entries(FIELD_LABELS).map(([fieldKey, label]) => (
              <div key={fieldKey}>
                <label className="block text-xs font-semibold text-zinc-700 mb-1">
                  {label}
                </label>
                <select
                  value={mapping[fieldKey] || ''}
                  onChange={(e) =>
                    setMapping({ ...mapping, [fieldKey]: e.target.value })
                  }
                  className="w-full px-3 py-2 rounded-lg border border-zinc-300 text-sm bg-white"
                >
                  <option value="">-- Not Mapped --</option>
                  {inspectData.headers.map((h) => (
                    <option key={h} value={h}>
                      {h}
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>

          <div className="flex justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={handleValidate}
              disabled={loading}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-600 text-white text-sm font-semibold hover:bg-emerald-700 disabled:opacity-50"
            >
              {loading ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <ArrowRight className="h-4 w-4" />
              )}
              Validate Rows & Preview
            </button>
          </div>
        </div>
      )}

      {/* Step 3: Validation & Preview */}
      {step === 3 && validationResult && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            <div className="bg-white border border-zinc-200 rounded-xl p-3">
              <p className="text-[11px] text-zinc-500">Total Rows</p>
              <p className="text-xl font-bold">{validationResult.summary.totalRows}</p>
            </div>
            <div className="bg-white border border-zinc-200 rounded-xl p-3">
              <p className="text-[11px] text-zinc-500">Valid Rows</p>
              <p className="text-xl font-bold text-emerald-700">
                {validationResult.summary.validRows}
              </p>
            </div>
            <div className="bg-white border border-zinc-200 rounded-xl p-3">
              <p className="text-[11px] text-zinc-500">Invalid Rows</p>
              <p className="text-xl font-bold text-red-600">
                {validationResult.summary.invalidRows}
              </p>
            </div>
            <div className="bg-white border border-zinc-200 rounded-xl p-3">
              <p className="text-[11px] text-zinc-500">Duplicates</p>
              <p className="text-xl font-bold text-amber-600">
                {validationResult.summary.duplicateCount}
              </p>
            </div>
            <div className="bg-white border border-zinc-200 rounded-xl p-3">
              <p className="text-[11px] text-zinc-500">Missing Photos</p>
              <p className="text-xl font-bold text-red-600">
                {validationResult.summary.missingPhotoCount}
              </p>
            </div>
            <div className="bg-white border border-zinc-200 rounded-xl p-3">
              <p className="text-[11px] text-zinc-500">Extra ZIP Photos</p>
              <p className="text-xl font-bold text-amber-700">
                {validationResult.summary.extraUnmatchedPhotosCount}
              </p>
            </div>
          </div>

          {!validationResult.summary.canCommit && (
            <AlertBanner
              type="warning"
              title="Final Import Blocked Until Errors Are Fixed"
              message="All required student fields must be valid, admission numbers must be unique, and every student row must have a matching JPG/JPEG/PNG photo in the ZIP archive. Download the error report, fix the source files, and re-upload."
            />
          )}

          {validationResult.extraUnmatchedPhotos?.length > 0 && (
            <AlertBanner
              type="info"
              title={`Extra Unmatched Photos in ZIP (${validationResult.extraUnmatchedPhotos.length})`}
              message={validationResult.extraUnmatchedPhotos.slice(0, 15).join(', ')}
            />
          )}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setStep(2)}
                className="px-3.5 py-2 rounded-lg border border-zinc-300 bg-white text-xs font-semibold hover:bg-stone-50"
              >
                ← Back to Mapping
              </button>
              <button
                type="button"
                onClick={resetAll}
                className="px-3.5 py-2 rounded-lg border border-zinc-300 bg-white text-xs font-semibold hover:bg-stone-50"
              >
                Re-upload Corrected Files
              </button>
              {validationResult.errorReport?.length > 0 && (
                <button
                  type="button"
                  onClick={downloadErrorReport}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-amber-50 border border-amber-300 text-amber-900 text-xs font-semibold hover:bg-amber-100"
                >
                  <Download className="h-3.5 w-3.5" /> Download Error Report (.csv)
                </button>
              )}
            </div>

            <button
              type="button"
              disabled={!validationResult.summary.canCommit || loading}
              onClick={handleCommit}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-600 text-white text-sm font-semibold hover:bg-emerald-700 disabled:opacity-40"
            >
              {loading ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <CheckCircle2 className="h-4 w-4" />
              )}
              Confirm & Import {validationResult.summary.validRows} Students
            </button>
          </div>

          <div className="bg-white border border-zinc-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto max-h-[460px]">
              <table className="min-w-full divide-y divide-zinc-200 text-xs">
                <thead className="bg-stone-50 sticky top-0 text-left font-semibold text-zinc-600 uppercase">
                  <tr>
                    <th className="px-3 py-2.5">Row</th>
                    <th className="px-3 py-2.5">Adm No</th>
                    <th className="px-3 py-2.5">Full Name</th>
                    <th className="px-3 py-2.5">Class / Div</th>
                    <th className="px-3 py-2.5">DOB / Blood</th>
                    <th className="px-3 py-2.5">Photo Match</th>
                    <th className="px-3 py-2.5">Status / Issues</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100">
                  {validationResult.previewRows.map((row) => (
                    <tr
                      key={row.rowNumber}
                      className={row.valid ? 'bg-white' : 'bg-red-50/40'}
                    >
                      <td className="px-3 py-2 font-mono">{row.rowNumber}</td>
                      <td className="px-3 py-2 font-mono font-semibold">
                        {row.mapped.admissionNumber || '—'}
                      </td>
                      <td className="px-3 py-2 font-medium">{row.mapped.fullName || '—'}</td>
                      <td className="px-3 py-2">
                        {row.mapped.className} {row.mapped.division} (#{row.mapped.rollNumber})
                      </td>
                      <td className="px-3 py-2">
                        {row.mapped.dateOfBirth} • {row.mapped.bloodGroup}
                      </td>
                      <td className="px-3 py-2">
                        {row.photoMatched ? (
                          <span className="text-emerald-700 font-semibold">
                            {row.photoFilename}
                          </span>
                        ) : (
                          <span className="text-red-600 font-semibold">Missing</span>
                        )}
                      </td>
                      <td className="px-3 py-2">
                        {row.valid ? (
                          <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                            <CheckCircle2 className="h-3.5 w-3.5" /> Valid
                          </span>
                        ) : (
                          <ul className="space-y-0.5 text-red-700">
                            {row.errors.map((errMsg, idx) => (
                              <li key={idx} className="flex items-start gap-1">
                                <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                                <span>{errMsg}</span>
                              </li>
                            ))}
                          </ul>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Step 4: Summary */}
      {step === 4 && commitResult && (
        <div className="bg-white border border-emerald-200 rounded-2xl p-8 text-center space-y-4">
          <div className="mx-auto h-12 w-12 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center">
            <CheckCircle2 className="h-6 w-6" />
          </div>
          <h2 className="text-xl font-bold text-zinc-900">Import Completed Successfully</h2>
          <p className="text-sm text-zinc-600 max-w-md mx-auto">
            {commitResult.message} (Batch ID:{' '}
            <code className="text-xs bg-stone-100 px-1.5 py-0.5 rounded">
              {commitResult.importBatchId}
            </code>
            )
          </p>
          <button
            type="button"
            onClick={resetAll}
            className="px-5 py-2.5 rounded-xl bg-emerald-600 text-white text-sm font-semibold hover:bg-emerald-700"
          >
            Start Another Import
          </button>
        </div>
      )}
    </div>
  );
}
