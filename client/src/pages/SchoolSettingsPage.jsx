import { useEffect, useState } from 'react';
import { Upload, Trash2, Save, Loader2, PenTool } from 'lucide-react';
import { apiRequest, resolveApiAssetUrl } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { AlertBanner, LoadingState } from '../components/StatusFeedback';
import { SchoolLogoBadge } from '../components/SchoolLogoBadge';
import { SignaturePadModal } from '../components/SignaturePadModal';

export function SchoolSettingsPage() {
  const { setSchool } = useAuth();
  const [form, setForm] = useState(null);
  const [schoolObj, setSchoolObj] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [sigPadOpen, setSigPadOpen] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  useEffect(() => {
    apiRequest('/api/school/current')
      .then((res) => {
        const s = res.school;
        setSchoolObj(s);
        setForm({
          name: s.name || '',
          address: s.address || '',
          phone: s.phone || '',
          email: s.email || '',
          website: s.website || '',
          principalName: s.principalName || '',
          currentAcademicYear: s.currentAcademicYear || '2026-27',
        });
      })
      .catch((err) => setError(err.message || 'Failed to load school settings.'))
      .finally(() => setLoading(false));
  }, []);

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    setSuccess('');
    try {
      const res = await apiRequest('/api/school/settings', {
        method: 'PATCH',
        body: form,
      });
      setSchoolObj(res.school);
      setSchool(res.school);
      setSuccess('School settings saved successfully.');
    } catch (err) {
      setError(err.message || 'Could not update settings.');
    } finally {
      setSaving(false);
    }
  };

  const handleLogoUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingLogo(true);
    setError('');
    setSuccess('');
    try {
      const fd = new FormData();
      fd.append('logo', file);
      const res = await apiRequest('/api/school/logo', {
        method: 'POST',
        body: fd,
      });
      const updated = { ...schoolObj, logoUrl: res.logoUrl, logoFileRef: res.logoFileRef };
      setSchoolObj(updated);
      setSchool(updated);
      setSuccess('School logo uploaded persistently.');
    } catch (err) {
      setError(err.message || 'Logo upload failed.');
    } finally {
      setUploadingLogo(false);
    }
  };

  const handleRemoveLogo = async () => {
    setUploadingLogo(true);
    setError('');
    setSuccess('');
    try {
      await apiRequest('/api/school/logo', { method: 'DELETE' });
      const updated = { ...schoolObj, logoUrl: null, logoFileRef: null };
      setSchoolObj(updated);
      setSchool(updated);
      setSuccess('Logo removed; reverted to replaceable placeholder.');
    } catch (err) {
      setError(err.message || 'Failed to remove logo.');
    } finally {
      setUploadingLogo(false);
    }
  };

  const handleSchoolAssetUpload = async (kind, e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingLogo(true);
    setError('');
    setSuccess('');
    try {
      const fd = new FormData();
      fd.append('image', file);
      const res = await apiRequest(`/api/school/assets/${kind}`, {
        method: 'POST',
        body: fd,
      });
      setSchoolObj(res.school);
      setSchool(res.school);
      setSuccess(`Updated school ${kind} (transparent PNG supported).`);
    } catch (err) {
      setError(err.message || `Failed to upload ${kind}.`);
    } finally {
      setUploadingLogo(false);
    }
  };

  const handleSchoolAssetRemove = async (kind) => {
    setUploadingLogo(true);
    setError('');
    setSuccess('');
    try {
      const res = await apiRequest(`/api/school/assets/${kind}`, { method: 'DELETE' });
      setSchoolObj(res.school);
      setSchool(res.school);
      setSuccess(`Removed school ${kind}.`);
    } catch (err) {
      setError(err.message || `Failed to remove ${kind}.`);
    } finally {
      setUploadingLogo(false);
    }
  };

  if (loading || !form) return <LoadingState message="Loading school settings..." />;

  return (
    <div className="space-y-6 max-w-3xl">
      <div>
        <h1 className="text-2xl font-bold text-ink">School Settings</h1>
        <p className="text-sm text-ink/75 mt-1">
          Update the school name, contact details, active academic year, and replaceable school logo.
        </p>
      </div>

      {error && <AlertBanner type="error" message={error} onClose={() => setError('')} />}
      {success && <AlertBanner type="success" message={success} onClose={() => setSuccess('')} />}

      {/* Logo Card */}
      <div className="bg-cream border border-ink/20 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <SchoolLogoBadge school={schoolObj} size="lg" />
          <div>
            <h2 className="text-sm font-bold text-ink">School Logo</h2>
            <p className="text-xs text-ink/65 mt-0.5">
              {schoolObj?.logoUrl
                ? 'Custom school logo active on ID cards.'
                : 'Using clean replaceable placeholder. Upload PNG/JPG to replace.'}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-ink text-cream text-xs font-semibold hover:bg-ink cursor-pointer">
            {uploadingLogo ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
            Upload Logo
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={handleLogoUpload}
              className="hidden"
            />
          </label>
          {schoolObj?.logoUrl && (
            <button
              type="button"
              disabled={uploadingLogo}
              onClick={handleRemoveLogo}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-ink/50 text-ink text-xs font-semibold hover:bg-ink/5"
            >
              <Trash2 className="h-3.5 w-3.5" /> Remove
            </button>
          )}
        </div>
      </div>

      {/* Signature & Stamp Transparent PNG Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {[
          { kind: 'signature', label: 'Principal Signature', url: schoolObj?.signatureUrl },
          { kind: 'stamp', label: 'School Stamp', url: schoolObj?.stampUrl },
        ].map((item) => (
          <div
            key={item.kind}
            className="bg-cream border border-ink/20 rounded-xl p-4 flex flex-col justify-between gap-3"
          >
            <div className="flex items-center gap-3">
              <div className="h-14 w-24 rounded border border-dashed border-ink/35 bg-ink/[0.03] flex items-center justify-center overflow-hidden shrink-0">
                {item.url ? (
                  <img
                    src={resolveApiAssetUrl(item.url)}
                    alt={item.label}
                    className="max-h-full max-w-full object-contain"
                  />
                ) : (
                  <span className="text-[11px] text-ink/55">Not set</span>
                )}
              </div>
              <div className="min-w-0">
                <h2 className="text-sm font-bold text-ink">{item.label}</h2>
                <p className="text-[11px] text-ink/65">Transparent PNG recommended.</p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-ink text-cream text-xs font-semibold cursor-pointer hover:opacity-90">
                <Upload className="h-3.5 w-3.5" />
                {item.url ? 'Replace' : 'Upload'}
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={(e) => handleSchoolAssetUpload(item.kind, e)}
                  className="hidden"
                />
              </label>
              {item.kind === 'signature' && (
                <button
                  type="button"
                  disabled={uploadingLogo}
                  onClick={() => setSigPadOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-ink text-ink text-xs font-semibold hover:bg-ink/5"
                >
                  <PenTool className="h-3.5 w-3.5" /> Draw
                </button>
              )}
              {item.url && (
                <button
                  type="button"
                  disabled={uploadingLogo}
                  onClick={() => handleSchoolAssetRemove(item.kind)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-ink/40 text-ink text-xs font-semibold hover:bg-ink/5"
                >
                  <Trash2 className="h-3.5 w-3.5" /> Remove
                </button>
              )}
            </div>
          </div>
        ))}
      </div>

      {/* Details Form */}
      <form
        onSubmit={handleSave}
        className="bg-cream border border-ink/20 rounded-xl p-5 space-y-4"
      >
        <div>
          <label className="block text-xs font-medium text-ink/80 mb-1">
            Editable School Name *
          </label>
          <input
            type="text"
            required
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
            className="w-full px-3 py-2 rounded-lg border border-ink/35 text-sm"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-ink/80 mb-1">
              Current Academic Year *
            </label>
            <input
              type="text"
              required
              value={form.currentAcademicYear}
              onChange={(e) => setForm({ ...form, currentAcademicYear: e.target.value })}
              className="w-full px-3 py-2 rounded-lg border border-ink/35 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-ink/80 mb-1">
              Principal Name
            </label>
            <input
              type="text"
              value={form.principalName}
              onChange={(e) => setForm({ ...form, principalName: e.target.value })}
              className="w-full px-3 py-2 rounded-lg border border-ink/35 text-sm"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-ink/80 mb-1">
              Phone
            </label>
            <input
              type="text"
              value={form.phone}
              onChange={(e) => setForm({ ...form, phone: e.target.value })}
              className="w-full px-3 py-2 rounded-lg border border-ink/35 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-ink/80 mb-1">
              Official Email
            </label>
            <input
              type="email"
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
              className="w-full px-3 py-2 rounded-lg border border-ink/35 text-sm"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-ink/80 mb-1">
            Official Website (used on card footer)
          </label>
          <input
            type="url"
            placeholder="https://yourschool.edu"
            value={form.website}
            onChange={(e) => setForm({ ...form, website: e.target.value })}
            className="w-full px-3 py-2 rounded-lg border border-ink/35 text-sm"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-ink/80 mb-1">
            Address
          </label>
          <textarea
            rows={2}
            value={form.address}
            onChange={(e) => setForm({ ...form, address: e.target.value })}
            className="w-full px-3 py-2 rounded-lg border border-ink/35 text-sm"
          />
        </div>

        <button
          type="submit"
          disabled={saving}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-ink text-cream text-sm font-semibold hover:bg-ink disabled:opacity-60"
        >
          {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
          Save School Settings
        </button>
      </form>

      <SignaturePadModal
        isOpen={sigPadOpen}
        onClose={() => setSigPadOpen(false)}
        onSaved={(updatedSchool) => {
          setSchoolObj(updatedSchool);
          setSchool(updatedSchool);
          setSuccess('Principal signature drawn and saved.');
        }}
      />
    </div>
  );
}
