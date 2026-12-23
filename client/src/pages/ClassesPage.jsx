import { useEffect, useState } from 'react';
import { Layers, Plus, Edit3 } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { AlertBanner, EmptyState, LoadingState } from '../components/StatusFeedback';

export function ClassesPage() {
  const { school } = useAuth();
  const [classes, setClasses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState({
    name: '',
    divisionsText: 'A',
    academicYear: school?.currentAcademicYear || '2026-27',
    numericOrder: 11,
  });

  const loadClasses = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await apiRequest('/api/classes');
      setClasses(res.classes || []);
    } catch (err) {
      setError(err.message || 'Failed to load classes.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadClasses();
  }, []);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    const divisions = form.divisionsText
      .split(',')
      .map((s) => s.trim().toUpperCase())
      .filter(Boolean);

    try {
      if (editingId) {
        await apiRequest(`/api/classes/${editingId}`, {
          method: 'PATCH',
          body: {
            name: form.name,
            divisions,
            academicYear: form.academicYear,
            numericOrder: Number(form.numericOrder),
          },
        });
        setSuccess(`Updated class "${form.name}".`);
      } else {
        await apiRequest('/api/classes', {
          method: 'POST',
          body: {
            name: form.name,
            divisions,
            academicYear: form.academicYear,
            numericOrder: Number(form.numericOrder),
          },
        });
        setSuccess(`Created class "${form.name}".`);
      }
      setEditingId(null);
      setForm({
        name: '',
        divisionsText: 'A',
        academicYear: school?.currentAcademicYear || '2026-27',
        numericOrder: classes.length + 1,
      });
      await loadClasses();
    } catch (err) {
      setError(err.message || 'Could not save class.');
    }
  };

  if (loading) return <LoadingState message="Loading classes and divisions..." />;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-zinc-900">Classes & Divisions</h1>
        <p className="text-sm text-zinc-600 mt-1">
          Configure Standards/Classes, divisions (comma-separated, e.g. A, B), and academic session.
        </p>
      </div>

      {error && <AlertBanner type="error" message={error} onClose={() => setError('')} />}
      {success && <AlertBanner type="success" message={success} onClose={() => setSuccess('')} />}

      <div className="bg-white border border-zinc-200 rounded-xl p-5">
        <h2 className="text-base font-bold text-zinc-900 mb-3 flex items-center gap-2">
          <Plus className="h-4 w-4 text-emerald-700" />
          {editingId ? 'Edit Class' : 'Add New Class'}
        </h2>
        <form onSubmit={handleSubmit} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
          <div>
            <label className="block text-xs font-medium text-zinc-700 mb-1">
              Class Name *
            </label>
            <input
              type="text"
              required
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="e.g. Standard 11"
              className="w-full px-3 py-2 rounded-lg border border-zinc-300 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-zinc-700 mb-1">
              Divisions (comma-separated) *
            </label>
            <input
              type="text"
              required
              value={form.divisionsText}
              onChange={(e) => setForm({ ...form, divisionsText: e.target.value })}
              placeholder="A, B"
              className="w-full px-3 py-2 rounded-lg border border-zinc-300 text-sm uppercase"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-zinc-700 mb-1">
              Academic Year *
            </label>
            <input
              type="text"
              required
              value={form.academicYear}
              onChange={(e) => setForm({ ...form, academicYear: e.target.value })}
              className="w-full px-3 py-2 rounded-lg border border-zinc-300 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-zinc-700 mb-1">
              Display Order
            </label>
            <input
              type="number"
              value={form.numericOrder}
              onChange={(e) => setForm({ ...form, numericOrder: e.target.value })}
              className="w-full px-3 py-2 rounded-lg border border-zinc-300 text-sm"
            />
          </div>
          <div className="flex gap-2">
            <button
              type="submit"
              className="flex-1 px-4 py-2 rounded-lg bg-emerald-600 text-white text-sm font-semibold hover:bg-emerald-700"
            >
              {editingId ? 'Save' : 'Add Class'}
            </button>
            {editingId && (
              <button
                type="button"
                onClick={() => {
                  setEditingId(null);
                  setForm({
                    name: '',
                    divisionsText: 'A',
                    academicYear: school?.currentAcademicYear || '2026-27',
                    numericOrder: classes.length + 1,
                  });
                }}
                className="px-3 py-2 rounded-lg border border-zinc-300 text-sm"
              >
                Cancel
              </button>
            )}
          </div>
        </form>
      </div>

      <div className="bg-white border border-zinc-200 rounded-xl overflow-hidden">
        {classes.length === 0 ? (
          <div className="p-6">
            <EmptyState
              icon={Layers}
              title="No classes configured"
              description="Add your school classes above."
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-zinc-200 text-sm">
              <thead className="bg-stone-50 text-left text-xs font-semibold text-zinc-600 uppercase">
                <tr>
                  <th className="px-4 py-3">Class</th>
                  <th className="px-4 py-3">Divisions</th>
                  <th className="px-4 py-3">Academic Year</th>
                  <th className="px-4 py-3">Active Students</th>
                  <th className="px-4 py-3">Cards Ready</th>
                  <th className="px-4 py-3 text-right">Edit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {classes.map((c) => (
                  <tr key={c._id} className="hover:bg-stone-50/60">
                    <td className="px-4 py-3 font-semibold text-zinc-900">{c.name}</td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-1">
                        {c.divisions.map((d) => (
                          <span
                            key={d}
                            className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 text-xs font-semibold"
                          >
                            {d}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className="px-4 py-3">{c.academicYear}</td>
                    <td className="px-4 py-3">{c.studentCount}</td>
                    <td className="px-4 py-3 text-emerald-700 font-semibold">{c.readyCount}</td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingId(c._id);
                          setForm({
                            name: c.name,
                            divisionsText: c.divisions.join(', '),
                            academicYear: c.academicYear,
                            numericOrder: c.numericOrder || 1,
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
    </div>
  );
}
