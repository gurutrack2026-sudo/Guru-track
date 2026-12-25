import { useState } from 'react';
import { X, Plus, ChevronDown, ChevronUp, Lock, Archive, RotateCcw } from 'lucide-react';

const TYPE_OPTIONS = [
  { value: 'text', label: 'Text' },
  { value: 'multiline', label: 'Long text / Address' },
  { value: 'number', label: 'Number' },
  { value: 'date', label: 'Date' },
  { value: 'phone', label: 'Phone number' },
  { value: 'select', label: 'Dropdown choices' },
];

const QUICK_ADD_FIELDS = [
  { label: "Father's Name", type: 'text', key: 'fatherName' },
  { label: "Mother's Name", type: 'text', key: 'motherName' },
  { label: 'Guardian Name', type: 'text', key: 'guardianName' },
  { label: 'Emergency Contact', type: 'phone', key: 'emergencyContact' },
  { label: 'Bus Route', type: 'text', key: 'busRoute' },
  { label: 'House', type: 'text', key: 'house' },
  { label: 'Valid Until', type: 'date', key: 'validUntil' },
  { label: 'Date of Issue', type: 'date', key: 'dateOfIssue' },
];

function generateInternalKey(label, existingKeys) {
  let base = String(label || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  if (!base || !/^[a-z]/.test(base)) base = `field_${base || 'custom'}`;
  base = base.slice(0, 32);
  let candidate = base;
  let counter = 2;
  while (existingKeys.has(candidate)) {
    candidate = `${base}_${counter}`;
    counter += 1;
  }
  return candidate;
}

/**
 * Simple Principal-friendly Manage Fields drawer.
 * - Never exposes technical field keys, schema names, DB identifiers, or JSON.
 * - Independently toggles: Show in admission form | Required | Show on card.
 * - Changes are staged in the draft and committed atomically when clicking Publish.
 */
export function ManageFieldsDrawer({
  fields,
  template,
  saveHint = 'Changes apply when you Publish your card design.',
  onChangeFields,
  onToggleFieldOnCard,
  onClose,
}) {
  const [expandedKey, setExpandedKey] = useState(null);
  const [adding, setAdding] = useState(false);
  const [newLabel, setNewLabel] = useState('');
  const [newType, setNewType] = useState('text');
  const [newOptions, setNewOptions] = useState('');
  const [newHelp, setNewHelp] = useState('');
  const [error, setError] = useState('');

  const cardFieldSide = (key) => {
    const inFront = (template?.frontElements || []).some(
      (el) => ['FIELD', 'STUDENT_FIELD'].includes(el.type) && el.visible !== false && el.fieldKey === key
    );
    if (inFront) return 'front';
    const inBack = (template?.backElements || []).some(
      (el) => ['FIELD', 'STUDENT_FIELD'].includes(el.type) && el.visible !== false && el.fieldKey === key
    );
    if (inBack) return 'back';
    return 'off';
  };

  const updateField = (key, patch) => {
    const next = (fields || []).map((f) => {
      if (f.key !== key) return f;
      const updated = { ...f, ...patch };
      if (updated.archived) {
        updated.collected = false;
        updated.required = false;
      } else if (!updated.collected && !updated.systemLocked) {
        updated.required = false;
      }
      return updated;
    });
    onChangeFields(next);
  };

  const addFieldObject = ({ label, type, options = [], helpText = '', preferredKey = '' }) => {
    const cleanLabel = String(label || '').trim();
    if (!cleanLabel) {
      setError('Enter a field name.');
      return;
    }
    const existingKeys = new Set((fields || []).map((f) => f.key));
    const key =
      preferredKey && !existingKeys.has(preferredKey)
        ? preferredKey
        : generateInternalKey(cleanLabel, existingKeys);

    onChangeFields([
      ...(fields || []),
      {
        key,
        label: cleanLabel,
        helpText: String(helpText || '').trim(),
        type,
        options,
        collected: true,
        required: false,
        builtIn: false,
        systemLocked: false,
        archived: false,
        order: (fields || []).length + 1,
      },
    ]);
    setNewLabel('');
    setNewType('text');
    setNewOptions('');
    setNewHelp('');
    setAdding(false);
    setError('');
  };

  const handleAddSubmit = (e) => {
    e.preventDefault();
    const opts =
      newType === 'select'
        ? [...new Set(newOptions.split(',').map((s) => s.trim()).filter(Boolean))]
        : [];
    if (newType === 'select' && opts.length === 0) {
      setError('Add at least one choice separated by commas.');
      return;
    }
    addFieldObject({ label: newLabel, type: newType, options: opts, helpText: newHelp });
  };

  const existingLabelsLower = new Set((fields || []).map((f) => f.label.toLowerCase()));
  const availableQuickAdds = QUICK_ADD_FIELDS.filter(
    (q) => !existingLabelsLower.has(q.label.toLowerCase()) && !(fields || []).some((f) => f.key === q.key)
  );

  return (
    <div className="fixed inset-0 z-50 bg-ink/50 flex justify-end items-end lg:items-stretch">
      <div className="bg-cream w-full lg:w-[460px] max-h-[88vh] lg:max-h-full lg:h-full border-t-2 lg:border-t-0 lg:border-l-2 border-ink flex flex-col">
        <div className="px-5 py-4 border-b border-ink/20 flex items-center justify-between gap-2 shrink-0">
          <div>
            <h2 className="font-headline text-xl font-semibold text-ink">Manage Fields</h2>
            <p className="text-xs text-ink/70">{saveHint}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close manage fields"
            className="p-2 rounded-lg border border-ink/25 text-ink hover:bg-ink/10 min-h-[40px] min-w-[40px] flex items-center justify-center"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-4 overflow-y-auto flex-1 space-y-4">
          {/* Header Row */}
          <div className="grid grid-cols-12 gap-1.5 text-[11px] font-semibold text-ink/65 px-2 pb-1 border-b border-ink/15">
            <span className="col-span-5">Field name</span>
            <span className="col-span-2 text-center">Form</span>
            <span className="col-span-1 text-center">Req</span>
            <span className="col-span-3 text-center">Card Side</span>
            <span className="col-span-1" />
          </div>

          <div className="divide-y divide-ink/15">
            {(fields || []).map((f) => {
              const sideVal = cardFieldSide(f.key);
              const isExpanded = expandedKey === f.key;
              return (
                <div key={f.key} className={`py-2 px-2 ${f.archived ? 'opacity-55' : ''}`}>
                  <div className="grid grid-cols-12 gap-1.5 items-center">
                    <div className="col-span-5 min-w-0 flex items-center gap-1.5">
                      <span className="text-sm font-medium text-ink truncate" title={f.label}>
                        {f.label}
                      </span>
                      {f.systemLocked && <Lock className="h-3 w-3 text-ink/50 shrink-0" />}
                    </div>

                    <div className="col-span-2 flex justify-center">
                      <input
                        type="checkbox"
                        aria-label={`Show ${f.label} in admission form`}
                        checked={Boolean(f.collected)}
                        disabled={f.systemLocked || f.archived}
                        onChange={(e) => updateField(f.key, { collected: e.target.checked })}
                        className="h-4 w-4 accent-ink"
                      />
                    </div>

                    <div className="col-span-1 flex justify-center">
                      <input
                        type="checkbox"
                        aria-label={`Require ${f.label}`}
                        checked={Boolean(f.required)}
                        disabled={f.systemLocked || f.archived || !f.collected}
                        onChange={(e) => updateField(f.key, { required: e.target.checked })}
                        className="h-4 w-4 accent-ink"
                      />
                    </div>

                    <div className="col-span-3 flex justify-center">
                      <select
                        aria-label={`Card side for ${f.label}`}
                        value={sideVal}
                        disabled={f.archived}
                        onChange={(e) => onToggleFieldOnCard?.(f, e.target.value)}
                        className="px-1.5 py-1 rounded border border-ink/30 bg-cream text-[11px] text-ink"
                      >
                        <option value="off">Off</option>
                        <option value="front">Front</option>
                        <option value="back">Back</option>
                      </select>
                    </div>

                    <div className="col-span-1 flex justify-end">
                      <button
                        type="button"
                        onClick={() => setExpandedKey(isExpanded ? null : f.key)}
                        aria-label={`Edit ${f.label}`}
                        className="p-1 text-ink/60 hover:text-ink"
                      >
                        {isExpanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                      </button>
                    </div>
                  </div>

                  {isExpanded && (
                    <div className="mt-2.5 pt-2.5 border-t border-ink/10 space-y-2.5 text-xs pl-1">
                      <div>
                        <label className="block text-ink/75 font-medium mb-1">Display label</label>
                        <input
                          type="text"
                          value={f.label}
                          disabled={f.archived}
                          onChange={(e) => updateField(f.key, { label: e.target.value })}
                          className="w-full px-2.5 py-1.5 rounded border border-ink/35 bg-cream text-ink"
                        />
                      </div>
                      <div>
                        <label className="block text-ink/75 font-medium mb-1">Helper tip for teachers</label>
                        <input
                          type="text"
                          value={f.helpText || ''}
                          disabled={f.archived}
                          onChange={(e) => updateField(f.key, { helpText: e.target.value })}
                          placeholder="Optional hint shown on form"
                          className="w-full px-2.5 py-1.5 rounded border border-ink/35 bg-cream text-ink"
                        />
                      </div>
                      {f.type === 'select' && f.key !== 'bloodGroup' && !f.archived && (
                        <div>
                          <label className="block text-ink/75 font-medium mb-1">Choices (comma-separated)</label>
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
                            className="w-full px-2.5 py-1.5 rounded border border-ink/35 bg-cream text-ink"
                          />
                        </div>
                      )}
                      {!f.systemLocked && (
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
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded border border-ink/35 text-ink hover:bg-ink/5 font-medium"
                        >
                          {f.archived ? (
                            <>
                              <RotateCcw className="h-3.5 w-3.5" /> Restore field
                            </>
                          ) : (
                            <>
                              <Archive className="h-3.5 w-3.5" /> Hide field (keeps saved data)
                            </>
                          )}
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Quick Add Common School Fields */}
          {availableQuickAdds.length > 0 && (
            <div className="pt-2 space-y-2">
              <p className="text-[11px] font-semibold text-ink/65">Quick add</p>
              <div className="flex flex-wrap gap-1.5">
                {availableQuickAdds.map((q) => (
                  <button
                    key={q.key}
                    type="button"
                    onClick={() =>
                      addFieldObject({ label: q.label, type: q.type, preferredKey: q.key })
                    }
                    className="px-2.5 py-1 rounded border border-ink/30 text-xs text-ink hover:bg-ink/10"
                  >
                    + {q.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Add Custom Field */}
          {adding ? (
            <form onSubmit={handleAddSubmit} className="border border-ink/35 rounded-lg p-3 space-y-2.5 text-xs">
              {error && <p className="text-ink font-semibold">{error}</p>}
              <div>
                <label className="block font-medium text-ink/80 mb-1">Field name</label>
                <input
                  type="text"
                  required
                  value={newLabel}
                  onChange={(e) => setNewLabel(e.target.value)}
                  placeholder="e.g. Father's Name"
                  className="w-full px-2.5 py-1.5 rounded border border-ink/35 bg-cream"
                />
              </div>
              <div>
                <label className="block font-medium text-ink/80 mb-1">Answer type</label>
                <select
                  value={newType}
                  onChange={(e) => setNewType(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded border border-ink/35 bg-cream"
                >
                  {TYPE_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </div>
              {newType === 'select' && (
                <div>
                  <label className="block font-medium text-ink/80 mb-1">Choices (comma-separated)</label>
                  <input
                    type="text"
                    value={newOptions}
                    onChange={(e) => setNewOptions(e.target.value)}
                    placeholder="Red, Blue, Green"
                    className="w-full px-2.5 py-1.5 rounded border border-ink/35 bg-cream"
                  />
                </div>
              )}
              <div>
                <label className="block font-medium text-ink/80 mb-1">Helper tip (optional)</label>
                <input
                  type="text"
                  value={newHelp}
                  onChange={(e) => setNewHelp(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded border border-ink/35 bg-cream"
                />
              </div>
              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setAdding(false);
                    setError('');
                  }}
                  className="px-3 py-1.5 rounded border border-ink/30 text-ink"
                >
                  Cancel
                </button>
                <button type="submit" className="px-3 py-1.5 rounded bg-ink text-cream font-semibold">
                  Add Field
                </button>
              </div>
            </form>
          ) : (
            <button
              type="button"
              onClick={() => setAdding(true)}
              className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-lg border border-ink text-sm font-semibold text-ink hover:bg-ink/5"
            >
              <Plus className="h-4 w-4" /> Add Field
            </button>
          )}
        </div>

        <div className="p-4 border-t border-ink/20 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="w-full min-h-[44px] rounded-lg bg-ink text-cream text-sm font-semibold hover:opacity-90"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
