import { useEffect, useState } from 'react';
import { ShieldCheck, ChevronLeft, ChevronRight } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { AlertBanner, EmptyState, LoadingState } from '../components/StatusFeedback';

export function AuditLogsPage() {
  const [logs, setLogs] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, totalPages: 1, total: 0 });
  const [retentionNotice, setRetentionNotice] = useState('');
  const [page, setPage] = useState(1);
  const [actionFilter, setActionFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    setLoading(true);
    setError('');
    const params = new URLSearchParams({ page: String(page), limit: '25' });
    if (actionFilter) params.set('action', actionFilter);

    apiRequest(`/api/audit-logs?${params.toString()}`)
      .then((res) => {
        setLogs(res.logs || []);
        setPagination(res.pagination || { page: 1, totalPages: 1, total: 0 });
        setRetentionNotice(res.retentionNotice || '');
      })
      .catch((err) => setError(err.message || 'Failed to load audit logs.'))
      .finally(() => setLoading(false));
  }, [page, actionFilter]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-zinc-900">Audit Logs</h1>
          <p className="text-sm text-zinc-600 mt-1">
            Read-only record of security and administrative actions (passwords, tokens, full student records, and photos are excluded).
          </p>
        </div>
        <select
          aria-label="Filter by audit action"
          value={actionFilter}
          onChange={(e) => {
            setPage(1);
            setActionFilter(e.target.value);
          }}
          className="px-3 py-2 rounded-lg border border-zinc-300 bg-white text-sm"
        >
          <option value="">All Actions</option>
          <option value="LOGIN_SUCCESS">Login Success</option>
          <option value="LOGIN_FAILED">Login Failed</option>
          <option value="LOGOUT">Logout</option>
          <option value="PASSWORD_RESET_COMPLETED">Password Reset</option>
          <option value="STAFF_INVITED">Staff Invited</option>
          <option value="STAFF_STATUS_UPDATED">Staff Status Changed</option>
          <option value="STUDENT_CREATE">Student Created</option>
          <option value="STUDENT_UPDATE">Student Updated</option>
          <option value="STUDENT_ARCHIVE">Student Archived</option>
          <option value="BULK_IMPORT_COMMIT">Bulk Import Commit</option>
          <option value="PDF_SINGLE_GENERATE">Single PDF Export</option>
          <option value="PDF_CLASS_GRID_GENERATE">Class Grid PDF Export</option>
          <option value="BACKUP_ZIP_EXPORT">ZIP Backup Export</option>
          <option value="SCHOOL_SETTINGS_UPDATED">School Settings Updated</option>
          <option value="TEMPLATE_UPDATE">Template Updated</option>
        </select>
      </div>

      {retentionNotice && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 text-xs text-amber-900">
          {retentionNotice}
        </div>
      )}

      {error && <AlertBanner type="error" message={error} onClose={() => setError('')} />}

      <div className="bg-white border border-zinc-200 rounded-xl overflow-hidden">
        {loading ? (
          <LoadingState message="Loading audit log entries..." />
        ) : logs.length === 0 ? (
          <div className="p-6">
            <EmptyState
              icon={ShieldCheck}
              title="No audit events found"
              description="Try clearing the action filter or check back after activity occurs."
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-zinc-200 text-xs sm:text-sm">
              <thead className="bg-stone-50 text-left text-xs font-semibold text-zinc-600 uppercase">
                <tr>
                  <th className="px-4 py-3">Time</th>
                  <th className="px-4 py-3">Action</th>
                  <th className="px-4 py-3">Role</th>
                  <th className="px-4 py-3">Summary</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {logs.map((entry) => (
                  <tr key={entry._id} className="hover:bg-stone-50/70">
                    <td className="px-4 py-2.5 whitespace-nowrap text-xs text-zinc-500">
                      {new Date(entry.createdAt).toLocaleString()}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-xs font-semibold text-zinc-800 whitespace-nowrap">
                      {entry.action}
                    </td>
                    <td className="px-4 py-2.5 whitespace-nowrap">
                      <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-zinc-100 text-zinc-700">
                        {entry.actorRole}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-zinc-700">{entry.summary}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {pagination.totalPages > 1 && (
          <div className="px-4 py-3 border-t border-zinc-200 flex items-center justify-between text-xs text-zinc-600">
            <span>
              Page {pagination.page} of {pagination.totalPages} ({pagination.total} events)
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-zinc-200 bg-white disabled:opacity-40 hover:bg-stone-50"
              >
                <ChevronLeft className="h-3.5 w-3.5" /> Prev
              </button>
              <button
                type="button"
                disabled={page >= pagination.totalPages}
                onClick={() => setPage((p) => p + 1)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-zinc-200 bg-white disabled:opacity-40 hover:bg-stone-50"
              >
                Next <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
