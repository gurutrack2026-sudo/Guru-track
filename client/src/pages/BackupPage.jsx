import { useEffect, useState } from 'react';
import { ArchiveRestore, Download, Loader2, ShieldCheck } from 'lucide-react';
import { apiRequest, triggerBlobDownload } from '../lib/api';
import { AlertBanner, EmptyState, LoadingState } from '../components/StatusFeedback';

export function BackupPage() {
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(true);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const loadHistory = async () => {
    setLoading(true);
    try {
      const res = await apiRequest('/api/backup/history');
      setHistory(res.exports || []);
    } catch (err) {
      setError(err.message || 'Failed to load backup history.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadHistory();
  }, []);

  const handleExport = async () => {
    setDownloading(true);
    setError('');
    setSuccess('');
    try {
      const { blob, filename } = await apiRequest('/api/backup/export', {
        method: 'POST',
        responseType: 'blob',
      });
      triggerBlobDownload(blob, filename);
      setSuccess(
        `Snapshot "${filename}" downloaded. Note: each ZIP is a current snapshot and will not update itself if future edits are made.`
      );
      await loadHistory();
    } catch (err) {
      setError(err.message || 'Failed to generate backup ZIP.');
    } finally {
      setDownloading(false);
    }
  };

  if (loading) return <LoadingState message="Loading backup archive history..." />;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-zinc-900">Principal ZIP Backup</h1>
        <p className="text-sm text-zinc-600 mt-1">
          Export a complete point-in-time snapshot of your school profile, classes, students, card templates, and photos.
        </p>
      </div>

      {error && <AlertBanner type="error" message={error} onClose={() => setError('')} />}
      {success && <AlertBanner type="success" message={success} onClose={() => setSuccess('')} />}

      <div className="bg-white border border-zinc-200 rounded-2xl p-6 flex flex-col md:flex-row md:items-center justify-between gap-5">
        <div className="space-y-2 max-w-2xl">
          <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-800 bg-emerald-50 px-2.5 py-1 rounded-full border border-emerald-200">
            <ShieldCheck className="h-3.5 w-3.5" /> Excludes passwords, JWT tokens, and API secrets
          </div>
          <h2 className="text-lg font-bold text-zinc-900">
            Download Current School Snapshot
          </h2>
          <p className="text-sm text-zinc-600">
            Includes <code className="text-xs bg-stone-100 px-1.5 py-0.5 rounded">manifest.json</code>,{' '}
            <code className="text-xs bg-stone-100 px-1.5 py-0.5 rounded">school.json</code>,{' '}
            <code className="text-xs bg-stone-100 px-1.5 py-0.5 rounded">classes.json</code>,{' '}
            <code className="text-xs bg-stone-100 px-1.5 py-0.5 rounded">students.json</code>,{' '}
            <code className="text-xs bg-stone-100 px-1.5 py-0.5 rounded">templates.json</code>, and all persisted photos.
            Each download creates a fresh timestamped ZIP snapshot.
          </p>
        </div>

        <button
          type="button"
          disabled={downloading}
          onClick={handleExport}
          className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-emerald-600 text-white text-sm font-semibold hover:bg-emerald-700 disabled:opacity-60 shrink-0 shadow-xs"
        >
          {downloading ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" /> Creating ZIP Snapshot...
            </>
          ) : (
            <>
              <Download className="h-4 w-4" /> Create and Download Backup ZIP
            </>
          )}
        </button>
      </div>

      <div className="bg-white border border-zinc-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-zinc-200">
          <h3 className="text-base font-bold text-zinc-900">Recent Backup Snapshots</h3>
        </div>
        {history.length === 0 ? (
          <div className="p-6">
            <EmptyState
              icon={ArchiveRestore}
              title="No backups exported yet"
              description="Click 'Create and Download Backup ZIP' above to generate your first school archive."
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-zinc-200 text-sm">
              <thead className="bg-stone-50 text-left text-xs font-semibold text-zinc-600 uppercase">
                <tr>
                  <th className="px-4 py-3">Filename</th>
                  <th className="px-4 py-3">Exported At</th>
                  <th className="px-4 py-3">Academic Year</th>
                  <th className="px-4 py-3">Records</th>
                  <th className="px-4 py-3">Photos</th>
                  <th className="px-4 py-3">Size</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {history.map((exp) => (
                  <tr key={exp._id}>
                    <td className="px-4 py-3 font-mono text-xs text-zinc-900">
                      {exp.filename}
                    </td>
                    <td className="px-4 py-3 text-xs text-zinc-600">
                      {new Date(exp.createdAt).toLocaleString()}
                    </td>
                    <td className="px-4 py-3">{exp.academicYear}</td>
                    <td className="px-4 py-3 text-xs text-zinc-700">
                      {exp.recordCounts?.students || 0} active /{' '}
                      {exp.recordCounts?.classes || 0} classes
                    </td>
                    <td className="px-4 py-3">{exp.recordCounts?.photosIncluded || 0}</td>
                    <td className="px-4 py-3 text-xs text-zinc-600">
                      {((exp.fileSizeBytes || 0) / 1024).toFixed(1)} KB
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
