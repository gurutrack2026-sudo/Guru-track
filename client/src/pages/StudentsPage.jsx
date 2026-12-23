import { useEffect, useState, useCallback } from 'react';
import {
  Plus,
  Search,
  Camera,
  Edit3,
  Archive,
  RotateCcw,
  FileDown,
  Users,
  X,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import { apiRequest, resolveApiAssetUrl, triggerBlobDownload } from '../lib/api';
import { AlertBanner, EmptyState, LoadingState } from '../components/StatusFeedback';
import { PassportPhotoStudio } from '../components/PassportPhotoStudio';

const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];

const EMPTY_FORM = {
  fullName: '',
  admissionNumber: '',
  dateOfBirth: '',
  bloodGroup: 'O+',
  address: '',
  mobileNumber: '',
  classId: '',
  division: 'A',
  rollNumber: '',
  academicYear: '2026-27',
};

export function StudentsPage() {
  const [classes, setClasses] = useState([]);
  const [students, setStudents] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, totalPages: 1, total: 0 });
  const [serverRemoveBgConfigured, setServerRemoveBgConfigured] = useState(false);

  const [filters, setFilters] = useState({
    q: '',
    classId: '',
    division: '',
    academicYear: '',
    cardStatus: '',
    archived: false,
    page: 1,
  });

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  // Add / Edit modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editingStudent, setEditingStudent] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [formError, setFormError] = useState('');
  const [savingForm, setSavingForm] = useState(false);

  // Photo Studio modal
  const [photoStudent, setPhotoStudent] = useState(null);

  useEffect(() => {
    apiRequest('/api/classes')
      .then((res) => setClasses(res.classes || []))
      .catch(() => {});
  }, []);

  const fetchStudents = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams();
      params.set('page', String(filters.page));
      params.set('limit', '15');
      params.set('archived', String(filters.archived));
      if (filters.q.trim()) params.set('q', filters.q.trim());
      if (filters.classId) params.set('classId', filters.classId);
      if (filters.division) params.set('division', filters.division);
      if (filters.academicYear.trim()) params.set('academicYear', filters.academicYear.trim());
      if (filters.cardStatus) params.set('cardStatus', filters.cardStatus);

      const res = await apiRequest(`/api/students?${params.toString()}`);
      setStudents(res.students || []);
      setPagination(res.pagination || { page: 1, totalPages: 1, total: 0 });
      setServerRemoveBgConfigured(Boolean(res.serverRemoveBgConfigured));
    } catch (err) {
      setError(err.message || 'Failed to load students.');
    } finally {
      setLoading(false);
    }
  }, [filters]);

  useEffect(() => {
    fetchStudents();
  }, [fetchStudents]);

  const openAddModal = () => {
    setEditingStudent(null);
    const defaultClass = classes[0];
    setForm({
      ...EMPTY_FORM,
      classId: defaultClass?._id || '',
      division: defaultClass?.divisions?.[0] || 'A',
      academicYear: defaultClass?.academicYear || '2026-27',
    });
    setFormError('');
    setModalOpen(true);
  };

  const openEditModal = (student) => {
    setEditingStudent(student);
    setForm({
      fullName: student.fullName || '',
      admissionNumber: student.admissionNumber || '',
      dateOfBirth: student.dateOfBirth || '',
      bloodGroup: student.bloodGroup || 'O+',
      address: student.address || '',
      mobileNumber: student.mobileNumber || '',
      classId: student.classId || '',
      division: student.division || 'A',
      rollNumber: student.rollNumber || '',
      academicYear: student.academicYear || '2026-27',
    });
    setFormError('');
    setModalOpen(true);
  };

  const handleSaveStudent = async (e) => {
    e.preventDefault();
    setSavingForm(true);
    setFormError('');
    setSuccess('');
    try {
      if (editingStudent) {
        await apiRequest(`/api/students/${editingStudent._id}`, {
          method: 'PUT',
          body: form,
        });
        setSuccess(`Updated ${form.fullName} (${form.admissionNumber}).`);
      } else {
        await apiRequest('/api/students', {
          method: 'POST',
          body: form,
        });
        setSuccess(`Added student ${form.fullName} (${form.admissionNumber}).`);
      }
      setModalOpen(false);
      await fetchStudents();
    } catch (err) {
      setFormError(err.message || 'Failed to save student record.');
    } finally {
      setSavingForm(false);
    }
  };

  const handleArchiveToggle = async (student) => {
    setError('');
    setSuccess('');
    try {
      const nextArchived = !student.isArchived;
      await apiRequest(`/api/students/${student._id}/archive`, {
        method: 'PATCH',
        body: { archived: nextArchived },
      });
      setSuccess(
        `${nextArchived ? 'Archived' : 'Restored'} ${student.fullName} (${student.admissionNumber}).`
      );
      await fetchStudents();
    } catch (err) {
      setError(err.message || 'Failed to update archive status.');
    }
  };

  const handleSinglePdf = async (student) => {
    setError('');
    try {
      const { blob, filename } = await apiRequest(`/api/pdf/student/${student._id}`, {
        responseType: 'blob',
      });
      triggerBlobDownload(blob, filename);
    } catch (err) {
      setError(err.message || 'Unable to generate PDF.');
    }
  };

  const formSelectedClass = classes.find((c) => c._id === form.classId);
  const filterSelectedClass = classes.find((c) => c._id === filters.classId);
  const allDivisions = filterSelectedClass
    ? filterSelectedClass.divisions
    : [...new Set(classes.flatMap((c) => c.divisions || []))];

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-zinc-900">Student Management</h1>
          <p className="text-sm text-zinc-600 mt-0.5">
            {pagination.total} student record(s) found
          </p>
        </div>
        <button
          type="button"
          onClick={openAddModal}
          disabled={classes.length === 0}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 text-white text-sm font-semibold hover:bg-emerald-700 disabled:opacity-50"
        >
          <Plus className="h-4 w-4" /> Add Student
        </button>
      </div>

      {error && <AlertBanner type="error" message={error} onClose={() => setError('')} />}
      {success && <AlertBanner type="success" message={success} onClose={() => setSuccess('')} />}

      {/* Search & Filters */}
      <div className="bg-white border border-zinc-200 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
        <div className="lg:col-span-2 relative">
          <Search className="h-4 w-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={filters.q}
            onChange={(e) => setFilters({ ...filters, q: e.target.value, page: 1 })}
            placeholder="Search name, admission no, mobile..."
            className="w-full pl-9 pr-3 py-2 rounded-lg border border-zinc-300 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
          />
        </div>

        <select
          value={filters.classId}
          onChange={(e) =>
            setFilters({ ...filters, classId: e.target.value, division: '', page: 1 })
          }
          className="px-3 py-2 rounded-lg border border-zinc-300 text-sm bg-white"
        >
          <option value="">All Classes</option>
          {classes.map((c) => (
            <option key={c._id} value={c._id}>
              {c.name}
            </option>
          ))}
        </select>

        <select
          value={filters.division}
          onChange={(e) => setFilters({ ...filters, division: e.target.value, page: 1 })}
          className="px-3 py-2 rounded-lg border border-zinc-300 text-sm bg-white"
        >
          <option value="">All Divisions</option>
          {allDivisions.map((d) => (
            <option key={d} value={d}>
              Div {d}
            </option>
          ))}
        </select>

        <select
          value={filters.cardStatus}
          onChange={(e) => setFilters({ ...filters, cardStatus: e.target.value, page: 1 })}
          className="px-3 py-2 rounded-lg border border-zinc-300 text-sm bg-white"
        >
          <option value="">All Card Statuses</option>
          <option value="READY">Ready to Print</option>
          <option value="INCOMPLETE">Incomplete</option>
        </select>

        <select
          value={filters.archived ? 'archived' : 'active'}
          onChange={(e) =>
            setFilters({ ...filters, archived: e.target.value === 'archived', page: 1 })
          }
          className="px-3 py-2 rounded-lg border border-zinc-300 text-sm bg-white"
        >
          <option value="active">Active Students</option>
          <option value="archived">Archived Students</option>
        </select>
      </div>

      {/* Students Table */}
      <div className="bg-white border border-zinc-200 rounded-xl overflow-hidden">
        {loading ? (
          <LoadingState message="Loading student records..." />
        ) : students.length === 0 ? (
          <div className="p-6">
            <EmptyState
              icon={Users}
              title="No students match your filters"
              description="Try clearing search filters or add a new student record."
            />
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-zinc-200 text-sm">
                <thead className="bg-stone-50 text-left text-xs font-semibold text-zinc-600 uppercase">
                  <tr>
                    <th className="px-4 py-3">Photo</th>
                    <th className="px-4 py-3">Student & Adm. No</th>
                    <th className="px-4 py-3">Class / Roll</th>
                    <th className="px-4 py-3">DOB & Blood</th>
                    <th className="px-4 py-3">Contact</th>
                    <th className="px-4 py-3">Card Status</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100">
                  {students.map((s) => (
                    <tr key={s._id} className="hover:bg-stone-50/70">
                      <td className="px-4 py-3">
                        <button
                          type="button"
                          onClick={() => setPhotoStudent(s)}
                          title="Open Passport Photo Studio"
                          className="relative h-14 w-11 rounded-md overflow-hidden border border-zinc-300 bg-stone-100 flex items-center justify-center group"
                        >
                          {s.displayPhotoUrl ? (
                            <img
                              src={resolveApiAssetUrl(s.displayPhotoUrl)}
                              alt={s.fullName}
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <Camera className="h-4 w-4 text-zinc-400" />
                          )}
                          <span className="absolute inset-0 bg-black/40 text-white opacity-0 group-hover:opacity-100 flex items-center justify-center text-[10px] font-semibold transition-opacity">
                            Photo
                          </span>
                        </button>
                      </td>

                      <td className="px-4 py-3">
                        <p className="font-semibold text-zinc-900">{s.fullName}</p>
                        <p className="text-xs font-mono text-emerald-800">{s.admissionNumber}</p>
                      </td>

                      <td className="px-4 py-3">
                        <p className="font-medium text-zinc-800">
                          {s.className} - {s.division}
                        </p>
                        <p className="text-xs text-zinc-500">
                          Roll #{s.rollNumber} • {s.academicYear}
                        </p>
                      </td>

                      <td className="px-4 py-3 text-xs">
                        <p>{s.dateOfBirth}</p>
                        <p className="font-semibold text-amber-800">Blood: {s.bloodGroup}</p>
                      </td>

                      <td className="px-4 py-3 text-xs max-w-[200px]">
                        <p className="font-medium text-zinc-800">{s.mobileNumber}</p>
                        <p className="text-zinc-500 truncate" title={s.address}>
                          {s.address}
                        </p>
                      </td>

                      <td className="px-4 py-3">
                        <div className="space-y-1">
                          <span
                            className={`inline-block px-2 py-0.5 rounded-full text-xs font-semibold ${
                              s.cardStatus === 'READY'
                                ? 'bg-emerald-50 text-emerald-800'
                                : 'bg-amber-50 text-amber-800'
                            }`}
                          >
                            {s.cardStatus}
                          </span>
                          <p className="text-[11px] text-zinc-500">
                            Photo: {s.photoStatus}
                          </p>
                        </div>
                      </td>

                      <td className="px-4 py-3 text-right whitespace-nowrap space-x-1.5">
                        <button
                          type="button"
                          onClick={() => setPhotoStudent(s)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-amber-50 border border-amber-200 text-amber-900 text-xs font-semibold hover:bg-amber-100"
                        >
                          <Camera className="h-3.5 w-3.5" /> Photo
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditModal(s)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-zinc-200 text-xs font-medium hover:bg-zinc-50"
                        >
                          <Edit3 className="h-3.5 w-3.5" /> Edit
                        </button>
                        {!s.isArchived && (
                          <button
                            type="button"
                            onClick={() => handleSinglePdf(s)}
                            title={
                              s.cardStatus === 'READY'
                                ? 'Download Front/Back PDF'
                                : `Missing: ${s.missingRequirements?.join(', ')}`
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-emerald-200 bg-emerald-50 text-emerald-800 text-xs font-semibold hover:bg-emerald-100"
                          >
                            <FileDown className="h-3.5 w-3.5" /> PDF
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleArchiveToggle(s)}
                          className="inline-flex items-center gap-1 px-2 py-1.5 rounded-md border border-zinc-200 text-zinc-600 text-xs hover:bg-zinc-100"
                          title={s.isArchived ? 'Restore student' : 'Archive student'}
                        >
                          {s.isArchived ? (
                            <RotateCcw className="h-3.5 w-3.5" />
                          ) : (
                            <Archive className="h-3.5 w-3.5" />
                          )}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Pagination */}
            <div className="px-4 py-3 border-t border-zinc-200 flex items-center justify-between text-xs text-zinc-600">
              <span>
                Page {pagination.page} of {pagination.totalPages} ({pagination.total} total)
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={pagination.page <= 1}
                  onClick={() => setFilters({ ...filters, page: filters.page - 1 })}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-zinc-300 disabled:opacity-40"
                >
                  <ChevronLeft className="h-3.5 w-3.5" /> Prev
                </button>
                <button
                  type="button"
                  disabled={pagination.page >= pagination.totalPages}
                  onClick={() => setFilters({ ...filters, page: filters.page + 1 })}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-zinc-300 disabled:opacity-40"
                >
                  Next <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </>
        )}
      </div>

      {/* Add / Edit Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl border border-zinc-200 max-w-2xl w-full shadow-xl overflow-hidden my-auto">
            <div className="px-5 py-4 border-b border-zinc-200 flex items-center justify-between bg-emerald-50/50">
              <h2 className="text-lg font-bold text-zinc-900">
                {editingStudent ? 'Edit Student Record' : 'Add New Student'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1.5 rounded-lg text-zinc-500 hover:bg-zinc-200/60"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSaveStudent} className="p-5 space-y-4">
              {formError && (
                <AlertBanner
                  type="error"
                  message={formError}
                  onClose={() => setFormError('')}
                />
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-zinc-700 mb-1">
                    Full Name *
                  </label>
                  <input
                    type="text"
                    required
                    value={form.fullName}
                    onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-zinc-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 mb-1">
                    Admission Number *
                  </label>
                  <input
                    type="text"
                    required
                    value={form.admissionNumber}
                    onChange={(e) =>
                      setForm({ ...form, admissionNumber: e.target.value.toUpperCase() })
                    }
                    placeholder="HF-1021"
                    className="w-full px-3 py-2 rounded-lg border border-zinc-300 text-sm uppercase"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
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
                        academicYear: cls?.academicYear || form.academicYear,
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
                    Division *
                  </label>
                  <select
                    required
                    value={form.division}
                    onChange={(e) => setForm({ ...form, division: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-zinc-300 text-sm bg-white"
                  >
                    {(formSelectedClass?.divisions || ['A']).map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-zinc-700 mb-1">
                    Roll Number *
                  </label>
                  <input
                    type="text"
                    required
                    value={form.rollNumber}
                    onChange={(e) => setForm({ ...form, rollNumber: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-zinc-300 text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-zinc-700 mb-1">
                    Date of Birth *
                  </label>
                  <input
                    type="date"
                    required
                    value={form.dateOfBirth}
                    onChange={(e) => setForm({ ...form, dateOfBirth: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-zinc-300 text-sm"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-zinc-700 mb-1">
                    Blood Group *
                  </label>
                  <select
                    required
                    value={form.bloodGroup}
                    onChange={(e) => setForm({ ...form, bloodGroup: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-zinc-300 text-sm bg-white"
                  >
                    {BLOOD_GROUPS.map((bg) => (
                      <option key={bg} value={bg}>
                        {bg}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-zinc-700 mb-1">
                    Mobile Number *
                  </label>
                  <input
                    type="tel"
                    required
                    value={form.mobileNumber}
                    onChange={(e) => setForm({ ...form, mobileNumber: e.target.value })}
                    placeholder="9876543210"
                    className="w-full px-3 py-2 rounded-lg border border-zinc-300 text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-700 mb-1">
                  Residential Address *
                </label>
                <textarea
                  required
                  rows={2}
                  value={form.address}
                  onChange={(e) => setForm({ ...form, address: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-zinc-300 text-sm"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-zinc-100">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-zinc-300 text-sm font-medium"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingForm}
                  className="px-5 py-2 rounded-lg bg-emerald-600 text-white text-sm font-semibold hover:bg-emerald-700 disabled:opacity-60"
                >
                  {savingForm
                    ? 'Saving...'
                    : editingStudent
                    ? 'Update Student'
                    : 'Create Student'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Passport Photo Studio */}
      {photoStudent && (
        <PassportPhotoStudio
          student={photoStudent}
          serverRemoveBgConfigured={serverRemoveBgConfigured}
          onClose={() => setPhotoStudent(null)}
          onUpdated={(updated) => {
            setPhotoStudent(updated);
            setStudents((prev) =>
              prev.map((item) => (item._id === updated._id ? updated : item))
            );
          }}
        />
      )}
    </div>
  );
}
