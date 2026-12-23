import { useEffect, useState } from 'react';
import { UserPlus, Copy, Trash2, Edit3, Users } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { AlertBanner, EmptyState, LoadingState } from '../components/StatusFeedback';

export function StaffPage() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [inviteUrl, setInviteUrl] = useState('');

  const [form, setForm] = useState({
    fullName: '',
    email: '',
    role: 'TEACHER',
    classId: '',
    division: 'A',
    mode: 'invite',
    initialPassword: '',
  });

  const [editingMember, setEditingMember] = useState(null);
  const [editForm, setEditForm] = useState({
    fullName: '',
    status: 'ACTIVE',
    classId: '',
    division: 'A',
  });

  const loadStaff = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await apiRequest('/api/staff');
      setData(res);
      if (!form.classId && res.classes?.length > 0) {
        setForm((prev) => ({
          ...prev,
          classId: res.classes[0]._id,
          division: res.classes[0].divisions?.[0] || 'A',
        }));
      }
    } catch (err) {
      setError(err.message || 'Failed to load staff accounts.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadStaff();
  }, []);

  const handleCreate = async (e) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    setInviteUrl('');
    try {
      const payload = {
        fullName: form.fullName,
        email: form.email,
        role: form.role,
        assignedClasses:
          form.role === 'TEACHER'
            ? [{ classId: form.classId, division: form.division }]
            : [],
      };
      if (form.mode === 'direct') {
        payload.initialPassword = form.initialPassword;
      }

      const res = await apiRequest('/api/staff', { method: 'POST', body: payload });
      if (res.mode === 'DIRECT_ACCOUNT') {
        setSuccess(`Created active ${form.role} account for ${res.staff.email}.`);
      } else {
        setSuccess(`Invitation generated for ${res.invitation.email}.`);
        setInviteUrl(res.inviteUrl);
      }
      setForm((prev) => ({
        ...prev,
        fullName: '',
        email: '',
        initialPassword: '',
      }));
      await loadStaff();
    } catch (err) {
      setError(err.message || 'Failed to create staff member.');
    }
  };

  const handleSaveEdit = async (e) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    try {
      const payload = {
        fullName: editForm.fullName,
        status: editForm.status,
      };
      if (editingMember.role === 'TEACHER') {
        payload.assignedClasses = [
          { classId: editForm.classId, division: editForm.division },
        ];
      }
      await apiRequest(`/api/staff/${editingMember._id}`, {
        method: 'PATCH',
        body: payload,
      });
      setSuccess(`Updated ${editingMember.email}.`);
      setEditingMember(null);
      await loadStaff();
    } catch (err) {
      setError(err.message || 'Failed to update staff member.');
    }
  };

  const revokeInvite = async (id) => {
    try {
      await apiRequest(`/api/staff/invitations/${id}`, { method: 'DELETE' });
      setSuccess('Staff invitation revoked.');
      await loadStaff();
    } catch (err) {
      setError(err.message);
    }
  };

  if (loading) return <LoadingState message="Loading staff directory..." />;

  const staff = data?.staff || [];
  const pendingInvites = data?.pendingInvites || [];
  const classes = data?.classes || [];

  const selectedFormClass = classes.find((c) => c._id === form.classId);
  const selectedEditClass = classes.find((c) => c._id === editForm.classId);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-zinc-900">Staff Management</h1>
        <p className="text-sm text-zinc-600 mt-1">
          Create Clerk and Class Teacher accounts for your school. Class Teachers can only access students in their assigned class/division.
        </p>
      </div>

      {error && <AlertBanner type="error" message={error} onClose={() => setError('')} />}
      {success && <AlertBanner type="success" message={success} onClose={() => setSuccess('')} />}

      {inviteUrl && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase text-amber-900">
              Staff Invitation Link
            </p>
            <p className="text-xs text-amber-900 break-all mt-1">{inviteUrl}</p>
          </div>
          <button
            type="button"
            onClick={() => navigator.clipboard.writeText(inviteUrl)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-amber-600 text-white text-xs font-semibold hover:bg-amber-700 shrink-0"
          >
            <Copy className="h-3.5 w-3.5" /> Copy Link
          </button>
        </div>
      )}

      {/* Create Staff Form */}
      <div className="bg-white border border-zinc-200 rounded-xl p-5">
        <div className="flex items-center gap-2 mb-4">
          <UserPlus className="h-5 w-5 text-emerald-700" />
          <h2 className="text-base font-bold text-zinc-900">
            Add or Invite Clerk / Class Teacher
          </h2>
        </div>

        <form onSubmit={handleCreate} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div>
            <label className="block text-xs font-medium text-zinc-700 mb-1">
              Full Name *
            </label>
            <input
              type="text"
              required
              value={form.fullName}
              onChange={(e) => setForm({ ...form, fullName: e.target.value })}
              placeholder="Staff full name"
              className="w-full px-3 py-2 rounded-lg border border-zinc-300 text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-zinc-700 mb-1">
              Email *
            </label>
            <input
              type="email"
              required
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
              placeholder="teacher@school.demo"
              className="w-full px-3 py-2 rounded-lg border border-zinc-300 text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-zinc-700 mb-1">
              Role *
            </label>
            <select
              value={form.role}
              onChange={(e) => setForm({ ...form, role: e.target.value })}
              className="w-full px-3 py-2 rounded-lg border border-zinc-300 text-sm bg-white"
            >
              <option value="TEACHER">Class Teacher</option>
              <option value="CLERK">Clerk</option>
            </select>
          </div>

          {form.role === 'TEACHER' && (
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-xs font-medium text-zinc-700 mb-1">
                  Class *
                </label>
                <select
                  required
                  value={form.classId}
                  onChange={(e) => {
                    const cls = classes.find((c) => c._id === e.target.value);
                    setForm({
                      ...form,
                      classId: e.target.value,
                      division: cls?.divisions?.[0] || 'A',
                    });
                  }}
                  className="w-full px-2.5 py-2 rounded-lg border border-zinc-300 text-sm bg-white"
                >
                  {classes.map((c) => (
                    <option key={c._id} value={c._id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-zinc-700 mb-1">
                  Division
                </label>
                <select
                  value={form.division}
                  onChange={(e) => setForm({ ...form, division: e.target.value })}
                  className="w-full px-2.5 py-2 rounded-lg border border-zinc-300 text-sm bg-white"
                >
                  {(selectedFormClass?.divisions || ['A']).map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}

          <div className="sm:col-span-2 lg:col-span-4 flex flex-wrap items-center gap-4 pt-1">
            <label className="inline-flex items-center gap-1.5 text-xs text-zinc-700 cursor-pointer">
              <input
                type="radio"
                name="staffMode"
                checked={form.mode === 'invite'}
                onChange={() => setForm({ ...form, mode: 'invite' })}
              />
              Send Invitation Link
            </label>
            <label className="inline-flex items-center gap-1.5 text-xs text-zinc-700 cursor-pointer">
              <input
                type="radio"
                name="staffMode"
                checked={form.mode === 'direct'}
                onChange={() => setForm({ ...form, mode: 'direct' })}
              />
              Create Immediately with Password
            </label>

            {form.mode === 'direct' && (
              <input
                type="password"
                required
                minLength={8}
                placeholder="Initial password (min 8 chars)"
                value={form.initialPassword}
                onChange={(e) => setForm({ ...form, initialPassword: e.target.value })}
                className="px-3 py-1.5 rounded-lg border border-zinc-300 text-sm"
              />
            )}

            <button
              type="submit"
              className="ml-auto px-4 py-2 rounded-lg bg-emerald-600 text-white text-sm font-semibold hover:bg-emerald-700"
            >
              {form.mode === 'direct' ? 'Create Staff Account' : 'Create Staff Invite'}
            </button>
          </div>
        </form>
      </div>

      {/* Edit Modal */}
      {editingMember && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveEdit}
            className="bg-white rounded-2xl border border-zinc-200 max-w-md w-full p-6 space-y-4 shadow-xl"
          >
            <h3 className="text-lg font-bold text-zinc-900">
              Edit Staff — {editingMember.email}
            </h3>
            <div>
              <label className="block text-xs font-medium text-zinc-700 mb-1">
                Full Name
              </label>
              <input
                type="text"
                required
                value={editForm.fullName}
                onChange={(e) => setEditForm({ ...editForm, fullName: e.target.value })}
                className="w-full px-3 py-2 rounded-lg border border-zinc-300 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-700 mb-1">
                Status
              </label>
              <select
                value={editForm.status}
                onChange={(e) => setEditForm({ ...editForm, status: e.target.value })}
                className="w-full px-3 py-2 rounded-lg border border-zinc-300 text-sm bg-white"
              >
                <option value="ACTIVE">ACTIVE</option>
                <option value="INACTIVE">INACTIVE</option>
              </select>
            </div>

            {editingMember.role === 'TEACHER' && (
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-zinc-700 mb-1">
                    Assigned Class
                  </label>
                  <select
                    value={editForm.classId}
                    onChange={(e) => {
                      const cls = classes.find((c) => c._id === e.target.value);
                      setEditForm({
                        ...editForm,
                        classId: e.target.value,
                        division: cls?.divisions?.[0] || 'A',
                      });
                    }}
                    className="w-full px-3 py-2 rounded-lg border border-zinc-300 text-sm bg-white"
                  >
                    {classes.map((c) => (
                      <option key={c._id} value={c._id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 mb-1">
                    Division
                  </label>
                  <select
                    value={editForm.division}
                    onChange={(e) => setEditForm({ ...editForm, division: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-zinc-300 text-sm bg-white"
                  >
                    {(selectedEditClass?.divisions || ['A']).map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingMember(null)}
                className="px-4 py-2 rounded-lg border border-zinc-300 text-sm"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-sm font-semibold hover:bg-emerald-700"
              >
                Save Changes
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Staff Directory Table */}
      <div className="bg-white border border-zinc-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-zinc-200 flex items-center justify-between">
          <h2 className="text-base font-bold text-zinc-900">
            Clerks & Class Teachers ({staff.length})
          </h2>
        </div>

        {staff.length === 0 ? (
          <div className="p-6">
            <EmptyState
              icon={Users}
              title="No staff accounts yet"
              description="Use the form above to add Clerks or Class Teachers."
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-zinc-200 text-sm">
              <thead className="bg-stone-50 text-left text-xs font-semibold text-zinc-600 uppercase">
                <tr>
                  <th className="px-4 py-3">Name</th>
                  <th className="px-4 py-3">Email</th>
                  <th className="px-4 py-3">Role</th>
                  <th className="px-4 py-3">Assigned Class / Division</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {staff.map((m) => (
                  <tr key={m._id} className="hover:bg-stone-50/60">
                    <td className="px-4 py-3 font-semibold text-zinc-900">{m.fullName}</td>
                    <td className="px-4 py-3 text-zinc-600">{m.email}</td>
                    <td className="px-4 py-3">
                      <span
                        className={`px-2 py-0.5 rounded-full text-xs font-semibold ${
                          m.role === 'CLERK'
                            ? 'bg-amber-50 text-amber-800'
                            : 'bg-emerald-50 text-emerald-800'
                        }`}
                      >
                        {m.role === 'TEACHER' ? 'Class Teacher' : 'Clerk'}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      {m.role === 'TEACHER'
                        ? (m.assignedClasses || [])
                            .map((a) => `${a.className}${a.division ? ` (${a.division})` : ''}`)
                            .join(', ') || 'Unassigned'
                        : 'All School Classes'}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`px-2 py-0.5 rounded-full text-xs font-semibold ${
                          m.status === 'ACTIVE'
                            ? 'bg-emerald-50 text-emerald-800'
                            : 'bg-zinc-100 text-zinc-600'
                        }`}
                      >
                        {m.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingMember(m);
                          const first = m.assignedClasses?.[0];
                          setEditForm({
                            fullName: m.fullName,
                            status: m.status,
                            classId: first?.classId || classes[0]?._id || '',
                            division: first?.division || 'A',
                          });
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-zinc-200 text-xs font-medium hover:bg-zinc-50"
                      >
                        <Edit3 className="h-3.5 w-3.5" /> Edit
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Pending Invitations */}
      {pendingInvites.length > 0 && (
        <div className="bg-white border border-zinc-200 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-zinc-200">
            <h3 className="text-sm font-bold text-zinc-900">
              Pending Staff Invitations ({pendingInvites.length})
            </h3>
          </div>
          <div className="divide-y divide-zinc-100">
            {pendingInvites.map((inv) => (
              <div key={inv._id} className="px-5 py-3 flex items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold text-zinc-900">{inv.fullName}</p>
                  <p className="text-xs text-zinc-500">
                    {inv.email} • {inv.role}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => revokeInvite(inv._id)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-red-200 text-red-700 text-xs font-medium hover:bg-red-50"
                >
                  <Trash2 className="h-3.5 w-3.5" /> Revoke
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
