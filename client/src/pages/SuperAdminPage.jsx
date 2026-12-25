import { useEffect, useState } from 'react';
import {
  Building2,
  UserPlus,
  ShieldCheck,
  CheckCircle2,
  Copy,
  Check,
  Edit3,
  Power,
  Trash2,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { AlertBanner, EmptyState, LoadingState } from '../components/StatusFeedback';

export function SuperAdminPage() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [createdInviteUrl, setCreatedInviteUrl] = useState('');
  const [copiedInvite, setCopiedInvite] = useState(false);

  // School form
  const [editingSchoolId, setEditingSchoolId] = useState(null);
  const [schoolForm, setSchoolForm] = useState({
    name: '',
    code: '',
    address: '',
    phone: '',
    email: '',
    currentAcademicYear: '2026-27',
  });

  // Principal invite form
  const [principalForm, setPrincipalForm] = useState({
    schoolId: '',
    fullName: '',
    email: '',
    mode: 'invite', // 'invite' | 'direct'
    initialPassword: '',
  });

  const fetchOverview = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await apiRequest('/api/super-admin/overview');
      setData(res);
      if (!principalForm.schoolId && res.schools?.length > 0) {
        setPrincipalForm((prev) => ({ ...prev, schoolId: res.schools[0]._id }));
      }
    } catch (err) {
      setError(err.message || 'Failed to load platform overview.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchOverview();
  }, []);

  const handleSchoolSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    try {
      if (editingSchoolId) {
        await apiRequest(`/api/super-admin/schools/${editingSchoolId}`, {
          method: 'PATCH',
          body: schoolForm,
        });
        setSuccess('School updated successfully.');
      } else {
        const res = await apiRequest('/api/super-admin/schools', {
          method: 'POST',
          body: schoolForm,
        });
        setSuccess('School created with default ID card templates and Standards 1–10 (A, B).');
        if (res.school?._id) {
          setPrincipalForm((prev) => ({
            ...prev,
            schoolId: prev.schoolId || res.school._id,
          }));
        }
      }
      setEditingSchoolId(null);
      setSchoolForm({
        name: '',
        code: '',
        address: '',
        phone: '',
        email: '',
        currentAcademicYear: '2026-27',
      });
      await fetchOverview();
    } catch (err) {
      setError(err.message || 'Failed to save school.');
    }
  };

  const toggleSchoolStatus = async (school) => {
    setError('');
    setSuccess('');
    const nextStatus = school.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE';
    try {
      await apiRequest(`/api/super-admin/schools/${school._id}`, {
        method: 'PATCH',
        body: { status: nextStatus },
      });
      setSuccess(`School "${school.name}" marked ${nextStatus}.`);
      await fetchOverview();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleInvitePrincipal = async (e) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    setCreatedInviteUrl('');
    try {
      const payload = {
        schoolId: principalForm.schoolId,
        fullName: principalForm.fullName,
        email: principalForm.email,
      };
      if (principalForm.mode === 'direct') {
        payload.initialPassword = principalForm.initialPassword;
      }
      const res = await apiRequest('/api/super-admin/principals/invite', {
        method: 'POST',
        body: payload,
      });
      if (res.mode === 'DIRECT_ACCOUNT') {
        setSuccess(`Principal account created and activated for ${res.principal.email}.`);
      } else {
        setSuccess(
          `Principal invitation created for ${res.invitation.email}. Share the link below:`
        );
        setCreatedInviteUrl(res.inviteUrl);
      }
      setPrincipalForm((prev) => ({
        ...prev,
        fullName: '',
        email: '',
        initialPassword: '',
      }));
      await fetchOverview();
    } catch (err) {
      setError(err.message || 'Failed to authorize Principal.');
    }
  };

  const togglePrincipalStatus = async (user) => {
    setError('');
    setSuccess('');
    const nextStatus = user.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE';
    try {
      await apiRequest(`/api/super-admin/users/${user._id}/status`, {
        method: 'PATCH',
        body: { status: nextStatus },
      });
      setSuccess(`Principal ${user.email} is now ${nextStatus}.`);
      await fetchOverview();
    } catch (err) {
      setError(err.message);
    }
  };

  const revokeInvite = async (inviteId) => {
    try {
      await apiRequest(`/api/super-admin/invitations/${inviteId}`, {
        method: 'DELETE',
      });
      setSuccess('Pending Principal invitation revoked.');
      await fetchOverview();
    } catch (err) {
      setError(err.message);
    }
  };

  if (loading) return <LoadingState message="Loading Super Admin console..." />;

  const stats = data?.stats || {};
  const schools = data?.schools || [];
  const principals = data?.principals || [];
  const pendingInvites = data?.pendingInvites || [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-ink">
          Super Admin Platform Console
        </h1>
        <p className="text-sm text-ink/75 mt-1">
          Manage registered schools and authorize Principal accounts. Student data remains strictly isolated within each school.
        </p>
      </div>

      {error && <AlertBanner type="error" message={error} onClose={() => setError('')} />}
      {success && <AlertBanner type="success" message={success} onClose={() => setSuccess('')} />}

      {createdInviteUrl && (
        <div className="bg-ink/5 border border-ink/35 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-wide text-ink">
              Principal Invite Link
            </p>
            <p className="text-xs text-ink break-all mt-1">{createdInviteUrl}</p>
          </div>
          <button
            type="button"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(createdInviteUrl);
                setCopiedInvite(true);
                setTimeout(() => setCopiedInvite(false), 2000);
              } catch {
                setError('Could not copy automatically — please select and copy the link manually.');
              }
            }}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-ink text-cream text-xs font-semibold hover:opacity-90 shrink-0"
          >
            {copiedInvite ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
            {copiedInvite ? 'Copied!' : 'Copy Link'}
          </button>
        </div>
      )}

      {/* Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-cream border border-ink/20 rounded-xl p-4">
          <p className="text-xs font-medium text-ink/65">Total Schools</p>
          <p className="text-2xl font-bold text-ink mt-1">{stats.totalSchools || 0}</p>
        </div>
        <div className="bg-cream border border-ink/20 rounded-xl p-4">
          <p className="text-xs font-medium text-ink/65">Active Schools</p>
          <p className="text-2xl font-bold text-ink mt-1">{stats.activeSchools || 0}</p>
        </div>
        <div className="bg-cream border border-ink/20 rounded-xl p-4">
          <p className="text-xs font-medium text-ink/65">Authorized Principals</p>
          <p className="text-2xl font-bold text-ink mt-1">{stats.authorizedPrincipals || 0}</p>
        </div>
        <div className="bg-cream border border-ink/20 rounded-xl p-4">
          <p className="text-xs font-medium text-ink/65">Pending Invites</p>
          <p className="text-2xl font-bold text-ink mt-1">{stats.pendingPrincipalInvites || 0}</p>
        </div>
      </div>

      {/* Create/Edit School & Authorize Principal */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-cream border border-ink/20 rounded-xl p-5">
          <div className="flex items-center gap-2 mb-4">
            <Building2 className="h-5 w-5 text-ink" />
            <h2 className="text-base font-bold text-ink">
              {editingSchoolId ? 'Edit School' : 'Add New School'}
            </h2>
          </div>
          <form onSubmit={handleSchoolSubmit} className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-ink/80 mb-1">
                  School Name *
                </label>
                <input
                  type="text"
                  required
                  value={schoolForm.name}
                  onChange={(e) => setSchoolForm({ ...schoolForm, name: e.target.value })}
                  placeholder="HOLLY FAITH ENG PRI SCH BHARADI"
                  className="w-full px-3 py-2 rounded-lg border border-ink/35 text-sm focus:outline-none focus:ring-2 focus:ring-ink"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-ink/80 mb-1">
                  School Code *
                </label>
                <input
                  type="text"
                  required
                  value={schoolForm.code}
                  onChange={(e) => setSchoolForm({ ...schoolForm, code: e.target.value.toUpperCase() })}
                  placeholder="HFEPSB"
                  className="w-full px-3 py-2 rounded-lg border border-ink/35 text-sm uppercase focus:outline-none focus:ring-2 focus:ring-ink"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-ink/80 mb-1">
                  Academic Year
                </label>
                <input
                  type="text"
                  required
                  value={schoolForm.currentAcademicYear}
                  onChange={(e) =>
                    setSchoolForm({ ...schoolForm, currentAcademicYear: e.target.value })
                  }
                  className="w-full px-3 py-2 rounded-lg border border-ink/35 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-ink/80 mb-1">
                  School Email
                </label>
                <input
                  type="email"
                  value={schoolForm.email}
                  onChange={(e) => setSchoolForm({ ...schoolForm, email: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-ink/35 text-sm"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-ink/80 mb-1">
                Address
              </label>
              <input
                type="text"
                value={schoolForm.address}
                onChange={(e) => setSchoolForm({ ...schoolForm, address: e.target.value })}
                className="w-full px-3 py-2 rounded-lg border border-ink/35 text-sm"
              />
            </div>

            <div className="flex items-center gap-2 pt-1">
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-ink text-cream text-sm font-semibold hover:bg-ink"
              >
                {editingSchoolId ? 'Update School' : 'Create School'}
              </button>
              {editingSchoolId && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingSchoolId(null);
                    setSchoolForm({
                      name: '',
                      code: '',
                      address: '',
                      phone: '',
                      email: '',
                      currentAcademicYear: '2026-27',
                    });
                  }}
                  className="px-4 py-2 rounded-lg border border-ink/35 text-sm text-ink/80 hover:bg-ink/5"
                >
                  Cancel
                </button>
              )}
            </div>
          </form>
        </div>

        <div className="bg-cream border border-ink/20 rounded-xl p-5">
          <div className="flex items-center gap-2 mb-4">
            <UserPlus className="h-5 w-5 text-ink" />
            <h2 className="text-base font-bold text-ink">
              Authorize & Invite Principal
            </h2>
          </div>
          <form onSubmit={handleInvitePrincipal} className="space-y-3">
            <div>
              <label className="block text-xs font-medium text-ink/80 mb-1">
                School *
              </label>
              <select
                required
                value={principalForm.schoolId}
                onChange={(e) =>
                  setPrincipalForm({ ...principalForm, schoolId: e.target.value })
                }
                className="w-full px-3 py-2 rounded-lg border border-ink/35 text-sm bg-cream"
              >
                <option value="">Select school...</option>
                {schools.map((s) => (
                  <option key={s._id} value={s._id}>
                    {s.name} ({s.code})
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-ink/80 mb-1">
                  Principal Full Name *
                </label>
                <input
                  type="text"
                  required
                  value={principalForm.fullName}
                  onChange={(e) =>
                    setPrincipalForm({ ...principalForm, fullName: e.target.value })
                  }
                  placeholder="Dr. Madhuri Deshmukh"
                  className="w-full px-3 py-2 rounded-lg border border-ink/35 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-ink/80 mb-1">
                  Authorized Email *
                </label>
                <input
                  type="email"
                  required
                  value={principalForm.email}
                  onChange={(e) =>
                    setPrincipalForm({ ...principalForm, email: e.target.value })
                  }
                  placeholder="principal@school.edu"
                  className="w-full px-3 py-2 rounded-lg border border-ink/35 text-sm"
                />
              </div>
            </div>

            <div className="flex items-center gap-4 text-xs text-ink/80 pt-1">
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="radio"
                  name="principalMode"
                  checked={principalForm.mode === 'invite'}
                  onChange={() => setPrincipalForm({ ...principalForm, mode: 'invite' })}
                />
                Generate Invitation Link
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="radio"
                  name="principalMode"
                  checked={principalForm.mode === 'direct'}
                  onChange={() => setPrincipalForm({ ...principalForm, mode: 'direct' })}
                />
                Create with Initial Password
              </label>
            </div>

            {principalForm.mode === 'direct' && (
              <div>
                <label className="block text-xs font-medium text-ink/80 mb-1">
                  Initial Password (min 8 chars) *
                </label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={principalForm.initialPassword}
                  onChange={(e) =>
                    setPrincipalForm({
                      ...principalForm,
                      initialPassword: e.target.value,
                    })
                  }
                  className="w-full px-3 py-2 rounded-lg border border-ink/35 text-sm"
                />
              </div>
            )}

            <button
              type="submit"
              disabled={!principalForm.schoolId}
              className="px-4 py-2 rounded-lg bg-ink text-cream text-sm font-semibold hover:opacity-90 disabled:opacity-50"
            >
              {principalForm.mode === 'direct'
                ? 'Authorize & Create Principal'
                : 'Send Principal Invitation'}
            </button>
          </form>
        </div>
      </div>

      {/* Schools Table */}
      <div className="bg-cream border border-ink/20 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-ink/20 flex items-center justify-between">
          <h2 className="text-base font-bold text-ink">Schools</h2>
          <span className="text-xs text-ink/65">{schools.length} registered</span>
        </div>
        {schools.length === 0 ? (
          <div className="p-6">
            <EmptyState
              icon={Building2}
              title="No schools registered"
              description="Add a school above to start authorizing its Principal."
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-ink/20 text-sm">
              <thead className="bg-cream text-left text-xs font-semibold text-ink/75 uppercase">
                <tr>
                  <th className="px-4 py-3">School</th>
                  <th className="px-4 py-3">Code</th>
                  <th className="px-4 py-3">Academic Year</th>
                  <th className="px-4 py-3">Staff Users</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink/15">
                {schools.map((s) => (
                  <tr key={s._id} className="hover:bg-ink/5">
                    <td className="px-4 py-3">
                      <p className="font-semibold text-ink">{s.name}</p>
                      <p className="text-xs text-ink/65">{s.address || '—'}</p>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs">{s.code}</td>
                    <td className="px-4 py-3">{s.currentAcademicYear}</td>
                    <td className="px-4 py-3">{s.userCount}</td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold border ${
                          s.status === 'ACTIVE'
                            ? 'bg-ink text-cream border-ink'
                            : 'bg-ink/10 text-ink/75 border-ink/30'
                        }`}
                      >
                        {s.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right space-x-2 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingSchoolId(s._id);
                          setSchoolForm({
                            name: s.name,
                            code: s.code,
                            address: s.address || '',
                            phone: s.phone || '',
                            email: s.email || '',
                            currentAcademicYear: s.currentAcademicYear || '2026-27',
                          });
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-ink/20 text-xs font-medium hover:bg-ink/5"
                      >
                        <Edit3 className="h-3.5 w-3.5" /> Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => toggleSchoolStatus(s)}
                        className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-medium ${
                          s.status === 'ACTIVE'
                            ? 'border border-ink/35 bg-ink/5 text-ink hover:bg-ink/10'
                            : 'border border-ink/30 bg-ink/5 text-ink hover:bg-ink/10'
                        }`}
                      >
                        <Power className="h-3.5 w-3.5" />
                        {s.status === 'ACTIVE' ? 'Deactivate' : 'Activate'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Authorized Principals & Pending Invites */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-cream border border-ink/20 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-ink/20 flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-ink" />
            <h2 className="text-base font-bold text-ink">
              Authorized Principals
            </h2>
          </div>
          <div className="divide-y divide-ink/15">
            {principals.length === 0 ? (
              <p className="p-5 text-sm text-ink/65">No Principals authorized yet.</p>
            ) : (
              principals.map((p) => (
                <div key={p._id} className="px-5 py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-ink truncate">
                      {p.fullName}
                    </p>
                    <p className="text-xs text-ink/65 truncate">
                      {p.email} • {p.schoolId?.name || 'School'}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span
                      className={`px-2 py-0.5 rounded-full text-xs font-semibold border ${
                        p.status === 'ACTIVE'
                          ? 'bg-ink text-cream border-ink'
                          : 'bg-ink/10 text-ink/75 border-ink/30'
                      }`}
                    >
                      {p.status}
                    </span>
                    <button
                      type="button"
                      onClick={() => togglePrincipalStatus(p)}
                      className="px-2.5 py-1 rounded-md border border-ink/20 text-xs font-medium hover:bg-ink/5"
                    >
                      {p.status === 'ACTIVE' ? 'Disable' : 'Enable'}
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="bg-cream border border-ink/20 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-ink/20 flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-ink" />
            <h2 className="text-base font-bold text-ink">
              Pending Principal Invitations
            </h2>
          </div>
          <div className="divide-y divide-ink/15">
            {pendingInvites.length === 0 ? (
              <p className="p-5 text-sm text-ink/65">No pending invitations.</p>
            ) : (
              pendingInvites.map((inv) => (
                <div key={inv._id} className="px-5 py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-ink truncate">
                      {inv.fullName}
                    </p>
                    <p className="text-xs text-ink/65 truncate">
                      {inv.email} • {inv.schoolId?.name}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => revokeInvite(inv._id)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-ink/50 text-ink text-xs font-medium hover:bg-ink/5"
                  >
                    <Trash2 className="h-3.5 w-3.5" /> Revoke
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
