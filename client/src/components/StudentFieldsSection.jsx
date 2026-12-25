import { useEffect, useState } from 'react';
import { Plus, Save, Archive, RotateCcw, Trash2, Lock, Loader2, AlertTriangle } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { AlertBanner } from './StatusFeedback';

const TYPE_OPTIONS = [
  { value: 'text', label: 'Single-line text' },
  { value: 'multiline', label: 'Multiline text' },
  { value: 'number', label: 'Number' },
  { value: 'date', label: 'Date (YYYY-MM-DD)' },
  { value: 'phone', label: 'Phone number' },
  { value: 'select', label: 'Dropdown (select)' },
];

function slugifyFieldKey(label) {
  let slug = String(label || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  if (!slug || !/^[a-z]/.test(slug)) slug = `field_${slug || 'custom'}`;
  return slug.slice(0, 38);
}

export function StudentFieldsSection({ onSchemaPublished }) {
  const [fields, setFields] = useState([]);
  const [version, setVersion] = useState(1);
  const [publishedAt, setPublishedAt] = useState(null);
  const [usageCounts, setUsageCounts] = useState({});
  const [incompleteCount, setIncompleteCount] = useState(0);

  const [dirty, setDirty] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [confirmRemove, setConfirmRemove] = useState(null);

  const [newField, setNewField] = useState({
    label: '',
    key: '',
    keyEdited: false,
    type: 'text',
    optionsText: '',
    helpText: '',
    collected: true,
    required: false,
  });

  const loadSchema = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await apiRequest('/api/school/student-fields');
      setFields(res.fields || []);
      setVersion(res.version || 1);
      setPublishedAt(res.publishedAt || null);
      setUsageCounts(res.fieldUsageCounts || {});
      setIncompleteCount(res.incompleteStudentCount || 0);
      setDirty(false);
      onSchemaPublished?.(res.fields || []);
    } catch (err) {
      setError(err.message || 'Failed to load student field schema.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadSchema();
  }, []);

  const updateField = (key, patch) => {
    setFields((prev) =>
      prev.map((f) => {
        if (f.key !== key) return f;
        const next = { ...f, ...patch };
        if (next.archived) {
          next.collected = false;
          next.required = false;
        } else if (!next.collected && !next.systemLocked) {
          next.required = false;
        }
        return next;
      })
    );
    setDirty(true);
    setSuccess('');
  };

  const handleAddCustomField = (e) => {
    e.preventDefault();
    setError('');
    const label = newField.label.trim();
    const key = (newField.key || slugifyFieldKey(label)).trim();
    if (!label) {
      setError('Enter a label for the new field.');
      return;
    }
    if (!/^[a-zA-Z][a-zA-Z0-9_]{1,39}$/.test(key)) {
      setError('Field key must start with a letter and use only letters, numbers, or underscores (2–40 chars).');
      return;
    }
    if (fields.some((f) => f.key.toLowerCase() === key.toLowerCase())) {
      setError(`A field with key "${key}" already exists.`);
      return;
    }
    const options =
      newField.type === 'select'
        ? [...new Set(newField.optionsText.split(',').map((s) => s.trim()).filter(Boolean))]
        : [];
    if (newField.type === 'select' && options.length === 0) {
      setError('Enter at least one comma-separated option for a Dropdown field.');
      return;
    }

    setFields((prev) => [
      ...prev,
      {
        key,
        label,
        helpText: newField.helpText.trim(),
        type: newField.type,
        options,
        collected: Boolean(newField.collected),
        required: newField.collected ? Boolean(newField.required) : false,
        builtIn: false,
        systemLocked: false,
        archived: false,
        order: prev.length + 1,
      },
    ]);
    setNewField({
      label: '',
      key: '',
      keyEdited: false,
      type: 'text',
      optionsText: '',
      helpText: '',
      collected: true,
      required: false,
    });
    setDirty(true);
    setSuccess('');
  };

  const requestRemoveField = (field) => {
    const savedCount = usageCounts[field.key] || 0;
    if (savedCount > 0) {
      setConfirmRemove({ field, savedCount });
      return;
    }
    setFields((prev) => prev.filter((f) => f.key !== field.key));
    setDirty(true);
  };

  const publishSchema = async ({ confirmDeleteWithData = false } = {}) => {
    setSaving(true);
    setError('');
    setSuccess('');
    try {
      const payload = {
        fields: fields.map((f, idx) => ({
          key: f.key,
          label: f.label,
          helpText: f.helpText || '',
          type: f.type,
          options: f.options || [],
          collected: Boolean(f.collected),
          required: Boolean(f.required),
          builtIn: Boolean(f.builtIn),
          systemLocked: Boolean(f.systemLocked),
          archived: Boolean(f.archived),
          order: idx + 1,
        })),
        confirmDeleteWithData,
      };
      const res = await apiRequest('/api/school/student-fields', {
        method: 'PUT',
        body: payload,
      });
      setFields(res.fields || []);
      setVersion(res.version);
      setPublishedAt(res.publishedAt);
      setIncompleteCount(res.incompleteStudentCount || 0);
      setDirty(false);
      setConfirmRemove(null);
      setSuccess(
        `Published student field rules (v${res.version}). Existing student records were preserved; ${res.incompleteStudentCount || 0} active student(s) currently have incomplete required data.`
      );
      onSchemaPublished?.(res.fields || []);
    } catch (err) {
      if (err.code === 'FIELD_HAS_SAVED_DATA' && err.details?.fieldsWithData?.length) {
        const list = err.details.fieldsWithData
          .map((d) => `${d.key} (${d.studentCount} record(s))`)
          .join(', ');
        setError(`${err.message} Affected: ${list}`);
      } else {
        setError(err.message || 'Failed to publish field schema.');
      }
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <section className="bg-cream border border-ink/20 rounded-xl p-6 text-sm text-ink/70">
        Loading student field configuration...
      </section>
    );
  }

  return (
    <section className="bg-cream border border-ink rounded-2xl p-5 sm:p-6 space-y-5">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-ink/20 pb-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-headline text-xl font-semibold text-ink">
              Student fields &amp; admission form
            </h2>
            <span
              className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border ${
                dirty
                  ? 'bg-ink text-cream border-ink'
                  : 'bg-ink/5 text-ink border-ink/30'
              }`}
            >
              {dirty ? 'Unsaved changes' : `Active v${version}`}
            </span>
          </div>
          <p className="text-xs text-ink/75 mt-1">
            One school-scoped schema controls which fields appear on the student admission form, bulk import, and required validation.
            Card printing visibility is controlled separately in the template element layers above.
            {publishedAt && (
              <> · Last published {new Date(publishedAt).toLocaleString()}</>
            )}
          </p>
        </div>

        <button
          type="button"
          disabled={saving || !dirty}
          onClick={() => publishSchema({ confirmDeleteWithData: false })}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-ink text-cream text-xs font-semibold hover:opacity-90 disabled:opacity-45 shrink-0"
        >
          {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
          Save &amp; Publish Field Rules
        </button>
      </div>

      {incompleteCount > 0 && (
        <div className="border border-ink/40 bg-ink/5 rounded-xl px-4 py-3 text-xs text-ink flex items-start gap-2">
          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
          <span>
            <strong>{incompleteCount}</strong> active student record(s) are currently missing one or more required fields or a photo. Existing records are preserved and marked INCOMPLETE until corrected.
          </span>
        </div>
      )}

      {error && <AlertBanner type="error" message={error} onClose={() => setError('')} />}
      {success && <AlertBanner type="success" message={success} onClose={() => setSuccess('')} />}

      {confirmRemove && (
        <div className="border-2 border-ink bg-cream rounded-xl p-4 space-y-3 text-xs">
          <p className="font-bold text-ink">
            Confirm removal of “{confirmRemove.field.label}” ({confirmRemove.savedCount} student record(s) have saved values)
          </p>
          <p className="text-ink/80">
            Archiving is safer because it hides the field from future forms while keeping historic data visible.
            Removing the definition removes it from the form schema; historic values inside student records remain stored in the database.
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => {
                updateField(confirmRemove.field.key, { archived: true, collected: false, required: false });
                setConfirmRemove(null);
              }}
              className="px-3 py-1.5 rounded-lg bg-ink text-cream font-semibold"
            >
              Archive Instead (Recommended)
            </button>
            <button
              type="button"
              onClick={() => {
                setFields((prev) => prev.filter((f) => f.key !== confirmRemove.field.key));
                setDirty(true);
                setConfirmRemove(null);
              }}
              className="px-3 py-1.5 rounded-lg border border-ink text-ink font-semibold hover:bg-ink/10"
            >
              Remove Definition Anyway
            </button>
            <button
              type="button"
              onClick={() => setConfirmRemove(null)}
              className="px-3 py-1.5 rounded-lg border border-ink/30 text-ink/80"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Existing & Configured Fields Table */}
      <div className="overflow-x-auto border border-ink/20 rounded-xl">
        <table className="min-w-full divide-y divide-ink/15 text-xs">
          <thead className="bg-ink/5 text-left font-semibold text-ink uppercase">
            <tr>
              <th className="px-3 py-2.5">Field / Key</th>
              <th className="px-3 py-2.5">Type / Options</th>
              <th className="px-3 py-2.5">Help Text</th>
              <th className="px-3 py-2.5 text-center">Collect on Form</th>
              <th className="px-3 py-2.5 text-center">Required</th>
              <th className="px-3 py-2.5 text-right">Status / Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-ink/15">
            {fields.map((f) => (
              <tr key={f.key} className={f.archived ? 'bg-ink/5 opacity-75' : 'bg-cream'}>
                <td className="px-3 py-2.5 min-w-[180px] space-y-1">
                  <input
                    type="text"
                    value={f.label}
                    disabled={f.archived}
                    onChange={(e) => updateField(f.key, { label: e.target.value })}
                    className="w-full px-2 py-1 rounded border border-ink/30 bg-cream text-ink font-semibold text-xs disabled:opacity-60"
                  />
                  <div className="flex items-center gap-1.5 text-[11px] text-ink/65">
                    <code>{f.key}</code>
                    {f.systemLocked && (
                      <span className="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded bg-ink text-cream text-[10px] font-semibold">
                        <Lock className="h-2.5 w-2.5" /> Core ID
                      </span>
                    )}
                    {!f.builtIn && usageCounts[f.key] > 0 && (
                      <span>· {usageCounts[f.key]} saved</span>
                    )}
                  </div>
                </td>

                <td className="px-3 py-2.5 min-w-[150px] space-y-1">
                  <span className="inline-block px-2 py-0.5 rounded border border-ink/25 bg-ink/5 font-medium">
                    {f.type}
                  </span>
                  {f.type === 'select' && f.key !== 'bloodGroup' && !f.archived && (
                    <input
                      type="text"
                      value={(f.options || []).join(', ')}
                      onChange={(e) =>
                        updateField(f.key, {
                          options: e.target.value
                            .split(',')
                            .map((s) => s.trim())
                            .filter(Boolean),
                        })
                      }
                      placeholder="Option 1, Option 2"
                      className="w-full px-2 py-1 rounded border border-ink/30 bg-cream text-[11px]"
                    />
                  )}
                </td>

                <td className="px-3 py-2.5 min-w-[170px]">
                  <input
                    type="text"
                    value={f.helpText || ''}
                    disabled={f.archived}
                    onChange={(e) => updateField(f.key, { helpText: e.target.value })}
                    placeholder="Optional guidance..."
                    className="w-full px-2 py-1 rounded border border-ink/30 bg-cream text-[11px] disabled:opacity-60"
                  />
                </td>

                <td className="px-3 py-2.5 text-center">
                  <input
                    type="checkbox"
                    aria-label={`Collect ${f.label} on admission form`}
                    checked={Boolean(f.collected)}
                    disabled={f.systemLocked || f.archived}
                    onChange={(e) => updateField(f.key, { collected: e.target.checked })}
                    className="h-4 w-4 accent-ink"
                  />
                </td>

                <td className="px-3 py-2.5 text-center">
                  <input
                    type="checkbox"
                    aria-label={`Require ${f.label}`}
                    checked={Boolean(f.required)}
                    disabled={f.systemLocked || f.archived || !f.collected}
                    onChange={(e) => updateField(f.key, { required: e.target.checked })}
                    className="h-4 w-4 accent-ink"
                  />
                </td>

                <td className="px-3 py-2.5 text-right whitespace-nowrap space-x-1.5">
                  {f.systemLocked ? (
                    <span className="text-[11px] text-ink/60">Always required</span>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() =>
                          updateField(
                            f.key,
                            f.archived
                              ? { archived: false, collected: true }
                              : { archived: true, collected: false, required: false }
                          )
                        }
                        className="inline-flex items-center gap-1 px-2 py-1 rounded border border-ink/35 text-[11px] font-medium hover:bg-ink/10"
                      >
                        {f.archived ? (
                          <>
                            <RotateCcw className="h-3 w-3" /> Restore
                          </>
                        ) : (
                          <>
                            <Archive className="h-3 w-3" /> Archive
                          </>
                        )}
                      </button>
                      {!f.builtIn && (
                        <button
                          type="button"
                          onClick={() => requestRemoveField(f)}
                          title="Remove custom field"
                          className="inline-flex items-center gap-1 px-2 py-1 rounded border border-ink/40 text-[11px] font-medium hover:bg-ink/10"
                        >
                          <Trash2 className="h-3 w-3" /> Remove
                        </button>
                      )}
                    </>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Add Custom Field Form */}
      <form
        onSubmit={handleAddCustomField}
        className="border border-dashed border-ink/40 rounded-xl p-4 bg-ink/5 space-y-3"
      >
        <p className="text-xs font-bold text-ink flex items-center gap-1.5">
          <Plus className="h-4 w-4" /> Add Custom Student Field
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div>
            <label className="block text-[11px] font-medium text-ink/80 mb-1">
              Label *
            </label>
            <input
              type="text"
              value={newField.label}
              onChange={(e) => {
                const label = e.target.value;
                setNewField((prev) => ({
                  ...prev,
                  label,
                  key: prev.keyEdited ? prev.key : slugifyFieldKey(label),
                }));
              }}
              placeholder="e.g. House Color"
              className="w-full px-2.5 py-1.5 rounded border border-ink/35 bg-cream text-xs"
            />
          </div>

          <div>
            <label className="block text-[11px] font-medium text-ink/80 mb-1">
              Stable Key *
            </label>
            <input
              type="text"
              value={newField.key}
              onChange={(e) =>
                setNewField((prev) => ({
                  ...prev,
                  key: e.target.value.replace(/[^a-zA-Z0-9_]/g, ''),
                  keyEdited: true,
                }))
              }
              placeholder="e.g. house_color"
              className="w-full px-2.5 py-1.5 rounded border border-ink/35 bg-cream text-xs font-mono"
            />
          </div>

          <div>
            <label className="block text-[11px] font-medium text-ink/80 mb-1">Type</label>
            <select
              value={newField.type}
              onChange={(e) => setNewField((prev) => ({ ...prev, type: e.target.value }))}
              className="w-full px-2.5 py-1.5 rounded border border-ink/35 bg-cream text-xs"
            >
              {TYPE_OPTIONS.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-medium text-ink/80 mb-1">
              Help Text
            </label>
            <input
              type="text"
              value={newField.helpText}
              onChange={(e) => setNewField((prev) => ({ ...prev, helpText: e.target.value }))}
              placeholder="Guidance shown to staff"
              className="w-full px-2.5 py-1.5 rounded border border-ink/35 bg-cream text-xs"
            />
          </div>
        </div>

        {newField.type === 'select' && (
          <div>
            <label className="block text-[11px] font-medium text-ink/80 mb-1">
              Dropdown Options (comma-separated) *
            </label>
            <input
              type="text"
              value={newField.optionsText}
              onChange={(e) => setNewField((prev) => ({ ...prev, optionsText: e.target.value }))}
              placeholder="e.g. North, South, East, West"
              className="w-full px-2.5 py-1.5 rounded border border-ink/35 bg-cream text-xs"
            />
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex items-center gap-4 text-xs text-ink">
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={newField.collected}
                onChange={(e) =>
                  setNewField((prev) => ({
                    ...prev,
                    collected: e.target.checked,
                    required: e.target.checked ? prev.required : false,
                  }))
                }
                className="accent-ink"
              />
              Collect in admission form
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={newField.required}
                disabled={!newField.collected}
                onChange={(e) => setNewField((prev) => ({ ...prev, required: e.target.checked }))}
                className="accent-ink"
              />
              Required
            </label>
          </div>

          <button
            type="submit"
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg border border-ink bg-cream text-ink text-xs font-semibold hover:bg-ink hover:text-cream transition-colors"
          >
            <Plus className="h-3.5 w-3.5" /> Add Field (Click Save &amp; Publish After)
          </button>
        </div>
      </form>
    </section>
  );
}
