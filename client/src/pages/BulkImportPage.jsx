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
      if (zipFile) fd.append('photosZip', zipFile);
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
          <h1 className="text-2xl font-bold text-ink">Bulk Student Import</h1>
          <p className="text-sm text-ink/75 mt-0.5">
            Upload `.xlsx` or `.csv` student data paired with a `.zip` archive of photos named by Admission Number (e.g. `HF-2001.jpg`).
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => downloadSample('xlsx')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-ink/40 bg-ink/5 text-ink text-xs font-semibold hover:bg-ink/10"
          >
            <Download className="h-3.5 w-3.5" /> Sample .xlsx Template
          </button>
          <button
            type="button"
            onClick={() => downloadSample('csv')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-ink/35 bg-cream text-ink/80 text-xs font-semibold hover:bg-cream"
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
                ? 'bg-ink text-cream border-ink'
                : step > s.num
                ? 'bg-ink/10 text-ink border-ink/40'
                : 'bg-cream text-ink/60 border-ink/25'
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
          className="bg-cream border border-ink/20 rounded-2xl p-6 space-y-5"
        >
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <label className="border-2 border-dashed border-ink/35 hover:border-ink rounded-xl p-6 flex flex-col items-center text-center cursor-pointer transition-colors">
              <FileSpreadsheet className="h-8 w-8 text-ink mb-2" />
              <p className="text-sm font-bold text-ink">
                Student Spreadsheet (.xlsx or .csv) *
              </p>
              <p className="text-xs text-ink/65 mt-1">
                {spreadsheetFile ? spreadsheetFile.name : 'Click to select .xlsx or .csv file'}
              </p>
              <input
                type="file"
                accept=".xlsx,.csv"
                onChange={(e) => setSpreadsheetFile(e.target.files?.[0] || null)}
                className="hidden"
              />
            </label>

            <label className="border-2 border-dashed border-ink/35 hover:border-ink rounded-xl p-6 flex flex-col items-center text-center cursor-pointer transition-colors">
              <FolderArchive className="h-8 w-8 text-ink mb-2" />
              <p className="text-sm font-bold text-ink">
                Student Photos Archive (.zip) *
              </p>
              <p className="text-xs text-ink/65 mt-1">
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
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-ink text-cream text-sm font-semibold hover:bg-ink disabled:opacity-50"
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
        <div className="bg-cream border border-ink/20 rounded-2xl p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ink/15 pb-3">
            <div>
              <h2 className="text-base font-bold text-ink">
                Map Spreadsheet Columns ({inspectData.totalRows} rows detected)
              </h2>
              <p className="text-xs text-ink/65">
                ZIP Archive: {inspectData.zipSummary?.validPhotoCount || 0} valid image(s) detected
                {Array.isArray(inspectData.fieldDefinitions) &&
                inspectData.fieldDefinitions.some((f) => f.builtIn === false)
                  ? ` · ${inspectData.fieldDefinitions.filter((f) => f.builtIn === false).length} custom field(s) synced`
                  : ''}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setStep(1)}
              className="text-xs font-medium text-ink/75 hover:underline"
            >
              ← Change Files
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {(inspectData.fieldDefinitions && inspectData.fieldDefinitions.length > 0
              ? inspectData.fieldDefinitions
              : Object.entries(FIELD_LABELS).map(([key, label]) => ({
                  key,
                  label: label.replace(/\s*\*\s*$/, ''),
                  required: label.includes('*'),
                }))
            ).map((def) => (
              <div key={def.key}>
                <label className="block text-xs font-semibold text-ink/80 mb-1">
                  {def.label} {def.required ? '*' : '(Optional)'}
                </label>
                <select
                  value={mapping[def.key] || ''}
                  onChange={(e) =>
                    setMapping({ ...mapping, [def.key]: e.target.value })
                  }
                  className="w-full px-3 py-2 rounded-lg border border-ink/35 text-sm bg-cream"
                >
                  <option value="">-- Not Mapped --</option>
                  {inspectData.headers.map((h) => (
                    <option key={h} value={h}>
                      {h}
                    </option>
                  ))}
                </select>
                {def.required && !['fullName', 'admissionNumber', 'className', 'division', 'rollNumber'].includes(def.key) && (
                  <p className="text-[10px] text-ink/65 mt-0.5">Required by your Principal</p>
                )}
                {def.helpText && (
                  <p className="text-[10px] text-ink/60">{def.helpText}</p>
                )}
              </div>
            ))}
          </div>

          <div className="flex justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={handleValidate}
              disabled={loading}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-ink text-cream text-sm font-semibold hover:bg-ink disabled:opacity-50"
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
            <div className="bg-cream border border-ink/20 rounded-xl p-3">
              <p className="text-[11px] text-ink/65">Total Rows</p>
              <p className="text-xl font-bold">{validationResult.summary.totalRows}</p>
            </div>
            <div className="bg-cream border border-ink/20 rounded-xl p-3">
              <p className="text-[11px] text-ink/65">Valid Rows</p>
              <p className="text-xl font-bold text-ink">
                {validationResult.summary.validRows}
              </p>
            </div>
            <div className="bg-cream border border-ink/20 rounded-xl p-3">
              <p className="text-[11px] text-ink/65">Invalid Rows</p>
              <p className="text-xl font-bold text-ink">
                {validationResult.summary.invalidRows}
              </p>
            </div>
            <div className="bg-cream border border-ink/20 rounded-xl p-3">
              <p className="text-[11px] text-ink/65">Duplicates</p>
              <p className="text-xl font-bold text-ink">
                {validationResult.summary.duplicateCount}
              </p>
            </div>
            <div className="bg-cream border border-ink/20 rounded-xl p-3">
              <p className="text-[11px] text-ink/65">Missing Photos</p>
              <p className="text-xl font-bold text-ink">
                {validationResult.summary.missingPhotoCount}
              </p>
            </div>
            <div className="bg-cream border border-ink/20 rounded-xl p-3">
              <p className="text-[11px] text-ink/65">Extra ZIP Photos</p>
              <p className="text-xl font-bold text-ink">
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
                className="px-3.5 py-2 rounded-lg border border-ink/35 bg-cream text-xs font-semibold hover:bg-cream"
              >
                ← Back to Mapping
              </button>
              <button
                type="button"
                onClick={resetAll}
                className="px-3.5 py-2 rounded-lg border border-ink/35 bg-cream text-xs font-semibold hover:bg-cream"
              >
                Re-upload Corrected Files
              </button>
              {validationResult.errorReport?.length > 0 && (
                <button
                  type="button"
                  onClick={downloadErrorReport}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-ink/5 border border-ink/45 text-ink text-xs font-semibold hover:bg-ink/10"
                >
                  <Download className="h-3.5 w-3.5" /> Download Error Report (.csv)
                </button>
              )}
            </div>

            <button
              type="button"
              disabled={!validationResult.summary.canCommit || loading}
              onClick={handleCommit}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-ink text-cream text-sm font-semibold hover:bg-ink disabled:opacity-40"
            >
              {loading ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <CheckCircle2 className="h-4 w-4" />
              )}
              Confirm & Import {validationResult.summary.validRows} Students
            </button>
          </div>

          {(() => {
            const customSpecs = (validationResult.fieldSpecs || []).filter((s) => s.builtIn === false);
            return (
              <div className="bg-cream border border-ink/20 rounded-xl overflow-hidden">
                <div className="overflow-x-auto max-h-[460px]">
                  <table className="min-w-full divide-y divide-ink/20 text-xs">
                    <thead className="bg-cream sticky top-0 text-left font-semibold text-ink/75 uppercase">
                      <tr>
                        <th className="px-3 py-2.5">Row</th>
                        <th className="px-3 py-2.5">Adm No</th>
                        <th className="px-3 py-2.5">Full Name</th>
                        <th className="px-3 py-2.5">Class / Div</th>
                        <th className="px-3 py-2.5">DOB / Blood</th>
                        {customSpecs.length > 0 && (
                          <th className="px-3 py-2.5">Custom Fields</th>
                        )}
                        <th className="px-3 py-2.5">Photo Match</th>
                        <th className="px-3 py-2.5">Status / Issues</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-ink/15">
                      {validationResult.previewRows.map((row) => (
                        <tr
                          key={row.rowNumber}
                          className={row.valid ? 'bg-cream' : 'bg-ink/5'}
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
                            {row.mapped.dateOfBirth || '—'}
                            {row.mapped.bloodGroup ? ` • ${row.mapped.bloodGroup}` : ''}
                          </td>
                          {customSpecs.length > 0 && (
                            <td className="px-3 py-2 space-y-0.5 max-w-[200px]">
                              {customSpecs.map((cs) => {
                                const val = row.customFields?.[cs.key] ?? row.mapped?.[cs.key];
                                return (
                                  <div key={cs.key} className="truncate">
                                    <span className="font-semibold text-ink/75">{cs.label}:</span>{' '}
                                    <span>{val || '—'}</span>
                                  </div>
                                );
                              })}
                            </td>
                          )}
                          <td className="px-3 py-2">
                            {row.photoMatched ? (
                              <span className="text-ink font-semibold">
                                {row.photoFilename}
                              </span>
                            ) : (
                              <span className="text-ink font-semibold">Missing</span>
                            )}
                          </td>
                          <td className="px-3 py-2">
                            {row.valid ? (
                              <span className="inline-flex items-center gap-1 text-ink font-semibold">
                                <CheckCircle2 className="h-3.5 w-3.5" /> Valid
                              </span>
                            ) : (
                              <ul className="space-y-0.5 text-ink">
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
            );
          })()}
        </div>
      )}

      {/* Step 4: Summary */}
      {step === 4 && commitResult && (
        <div className="bg-cream border border-ink/30 rounded-2xl p-8 text-center space-y-4">
          <div className="mx-auto h-12 w-12 rounded-full bg-ink/10 text-ink flex items-center justify-center">
            <CheckCircle2 className="h-6 w-6" />
          </div>
          <h2 className="text-xl font-bold text-ink">Import Completed Successfully</h2>
          <p className="text-sm text-ink/75 max-w-md mx-auto">
            {commitResult.message} (Batch ID:{' '}
            <code className="text-xs bg-ink/5 px-1.5 py-0.5 rounded">
              {commitResult.importBatchId}
            </code>
            )
          </p>
          <button
            type="button"
            onClick={resetAll}
            className="px-5 py-2.5 rounded-xl bg-ink text-cream text-sm font-semibold hover:bg-ink"
          >
            Start Another Import
          </button>
        </div>
      )}
    </div>
  );
}
