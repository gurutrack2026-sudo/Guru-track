import { useEffect, useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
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
import { CardPreviewCanvas } from '../components/CardPreviewCanvas';
import { useAuth } from '../context/AuthContext';

const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];

const EMPTY_FORM = {
  fullName: '',
  admissionNumber: '',
  dateOfBirth: '',
  bloodGroup: '',
  address: '',
  mobileNumber: '',
  classId: '',
  division: 'A',
  rollNumber: '',
  academicYear: '2026-27',
  customFields: {},
};

const BUILT_IN_KEYS = new Set([
  'fullName',
  'admissionNumber',
  'classDivision',
  'rollNumber',
  'dateOfBirth',
  'bloodGroup',
  'mobileNumber',
  'address',
  'academicYear',
]);

export function StudentsPage() {
  const { user, school } = useAuth();
  const [classes, setClasses] = useState([]);
  const [fieldSchema, setFieldSchema] = useState([]);
  const [activeTemplate, setActiveTemplate] = useState(null);
  const [previewStudentCard, setPreviewStudentCard] = useState(null);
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
  const [seedingClasses, setSeedingClasses] = useState(false);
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
    apiRequest('/api/school/student-fields')
      .then((res) => setFieldSchema(res.fields || []))
      .catch(() => {});
    apiRequest('/api/templates/active')
      .then((res) => setActiveTemplate(res.template || null))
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
    apiRequest('/api/school/student-fields')
      .then((res) => setFieldSchema(res.fields || []))
      .catch(() => {});
    const defaultClass = classes[0];
    setForm({
      ...EMPTY_FORM,
      classId: defaultClass?._id || '',
      division: defaultClass?.divisions?.[0] || 'A',
      academicYear: defaultClass?.academicYear || school?.currentAcademicYear || '2026-27',
    });
    setFormError('');
    setModalOpen(true);
  };

  const openEditModal = (student) => {
    setEditingStudent(student);
    apiRequest('/api/school/student-fields')
      .then((res) => setFieldSchema(res.fields || []))
      .catch(() => {});
    setForm({
      fullName: student.fullName || '',
      admissionNumber: student.admissionNumber || '',
      dateOfBirth: student.dateOfBirth || '',
      bloodGroup: student.bloodGroup || '',
      address: student.address || '',
      mobileNumber: student.mobileNumber || '',
      classId: student.classId || '',
      division: student.division || 'A',
      rollNumber: student.rollNumber || '',
      academicYear: student.academicYear || '2026-27',
      customFields: { ...(student.customFields || {}) },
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
        const res = await apiRequest(`/api/students/${editingStudent._id}`, {
          method: 'PUT',
          body: form,
        });
        setSuccess(`Updated ${form.fullName} (${form.admissionNumber}).`);
        if (activeTemplate && res.student) setPreviewStudentCard(res.student);
      } else {
        const res = await apiRequest('/api/students', {
          method: 'POST',
          body: form,
        });
        setSuccess(`Added student ${form.fullName} (${form.admissionNumber}).`);
        if (activeTemplate && res.student) setPreviewStudentCard(res.student);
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

  const getFieldDef = (key) => fieldSchema.find((f) => f.key === key);
  const isCollected = (key) => {
    const def = getFieldDef(key);
    return def ? !def.archived && def.collected : true;
  };
  const isRequired = (key) => {
    const def = getFieldDef(key);
    return def ? !def.archived && def.collected && def.required : key !== 'academicYear';
  };
  const labelFor = (key, fallback) => getFieldDef(key)?.label || fallback;
  const helpFor = (key) => getFieldDef(key)?.helpText || '';
  const activeCustomFields = fieldSchema.filter(
    (f) => !BUILT_IN_KEYS.has(f.key) && !f.archived && f.collected
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-ink">Student Management</h1>
          <p className="text-sm text-ink/75 mt-0.5">
            {pagination.total} student record(s) found
          </p>
        </div>
        <button
          type="button"
          onClick={openAddModal}
          disabled={classes.length === 0}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-ink text-cream text-sm font-semibold hover:bg-ink disabled:opacity-50"
        >
          <Plus className="h-4 w-4" /> Add Student
        </button>
      </div>

      {error && <AlertBanner type="error" message={error} onClose={() => setError('')} />}
      {success && <AlertBanner type="success" message={success} onClose={() => setSuccess('')} />}

      {!loading && classes.length === 0 && (
        <div className="border border-ink/40 bg-ink/5 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-ink">
          <span>
            {['PRINCIPAL', 'CLERK'].includes(user?.role) ? (
              <>
                <strong>No classes configured yet.</strong> Create classes before adding students (Add Student stays disabled until a class exists).
              </>
            ) : (
              <>
                <strong>No class assigned yet.</strong> Ask your school Principal to assign a class and division to your account.
              </>
            )}
          </span>
          {['PRINCIPAL', 'CLERK'].includes(user?.role) && (
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={seedingClasses}
                onClick={async () => {
                  setSeedingClasses(true);
                  setError('');
                  try {
                    const res = await apiRequest('/api/classes/seed-defaults', { method: 'POST' });
                    setClasses(res.classes || []);
                    setSuccess(
                      res.createdCount > 0
                        ? `Created ${res.createdCount} default classes (Standard 1–10, Divisions A & B).`
                        : 'Classes loaded.'
                    );
                  } catch (err) {
                    setError(err.message || 'Could not create default classes.');
                  } finally {
                    setSeedingClasses(false);
                  }
                }}
                className="px-3 py-1.5 rounded-lg bg-ink text-cream font-semibold hover:opacity-90 disabled:opacity-50"
              >
                {seedingClasses ? 'Creating...' : 'Create Standard 1–10'}
              </button>
              <Link
                to="/classes"
                className="px-3 py-1.5 rounded-lg border border-ink/40 bg-cream text-ink font-semibold hover:bg-ink/5"
              >
                Manage Classes
              </Link>
            </div>
          )}
        </div>
      )}

      {/* Search & Filters */}
      <div className="bg-cream border border-ink/20 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
        <div className="lg:col-span-2 relative">
          <Search className="h-4 w-4 text-ink/50 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={filters.q}
            onChange={(e) => setFilters({ ...filters, q: e.target.value, page: 1 })}
            placeholder="Search name, admission no, mobile..."
            className="w-full pl-9 pr-3 py-2 rounded-lg border border-ink/35 text-sm focus:outline-none focus:ring-2 focus:ring-ink"
          />
        </div>

        <select
          value={filters.classId}
          onChange={(e) =>
            setFilters({ ...filters, classId: e.target.value, division: '', page: 1 })
          }
          className="px-3 py-2 rounded-lg border border-ink/35 text-sm bg-cream"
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
          className="px-3 py-2 rounded-lg border border-ink/35 text-sm bg-cream"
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
          className="px-3 py-2 rounded-lg border border-ink/35 text-sm bg-cream"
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
          className="px-3 py-2 rounded-lg border border-ink/35 text-sm bg-cream"
        >
          <option value="active">Active Students</option>
          <option value="archived">Archived Students</option>
        </select>
      </div>

      {/* Students Table */}
      <div className="bg-cream border border-ink/20 rounded-xl overflow-hidden">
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
              <table className="min-w-full divide-y divide-ink/20 text-sm">
                <thead className="bg-cream text-left text-xs font-semibold text-ink/75 uppercase">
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
                <tbody className="divide-y divide-ink/15">
                  {students.map((s) => (
                    <tr key={s._id} className="hover:bg-ink/5">
                      <td className="px-4 py-3">
                        <button
                          type="button"
                          onClick={() => setPhotoStudent(s)}
                          title="Open Passport Photo Studio"
                          className="relative h-14 w-11 rounded-md overflow-hidden border border-ink/35 bg-ink/5 flex items-center justify-center group"
                        >
                          {s.displayPhotoUrl ? (
                            <img
                              src={resolveApiAssetUrl(s.displayPhotoUrl)}
                              alt={s.fullName}
                              loading="lazy"
                              decoding="async"
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <Camera className="h-4 w-4 text-ink/50" />
                          )}
                          <span className="absolute inset-0 bg-ink/50 text-cream opacity-0 group-hover:opacity-100 flex items-center justify-center text-[10px] font-semibold transition-opacity">
                            Photo
                          </span>
                        </button>
                      </td>

                      <td className="px-4 py-3">
                        <p className="font-semibold text-ink">{s.fullName}</p>
                        <p className="text-xs font-mono text-ink">{s.admissionNumber}</p>
                      </td>

                      <td className="px-4 py-3">
                        <p className="font-medium text-ink/90">
                          {s.className} - {s.division}
                        </p>
                        <p className="text-xs text-ink/65">
                          Roll #{s.rollNumber} • {s.academicYear}
                        </p>
                      </td>

                      <td className="px-4 py-3 text-xs">
                        <p>{s.dateOfBirth}</p>
                        <p className="font-semibold text-ink">Blood: {s.bloodGroup}</p>
                      </td>

                      <td className="px-4 py-3 text-xs max-w-[200px]">
                        <p className="font-medium text-ink/90">{s.mobileNumber}</p>
                        <p className="text-ink/65 truncate" title={s.address}>
                          {s.address}
                        </p>
                      </td>

                      <td className="px-4 py-3">
                        <div className="space-y-1">
                          <span
                            className={`inline-block px-2 py-0.5 rounded-full text-xs font-semibold border ${
                              s.cardStatus === 'READY'
                                ? 'bg-ink text-cream border-ink'
                                : 'bg-cream text-ink border-ink/60'
                            }`}
                          >
                            {s.cardStatus}
                          </span>
                          <p className="text-[11px] text-ink/65">
                            Photo: {s.photoStatus}
                          </p>
                        </div>
                      </td>

                      <td className="px-4 py-3 text-right whitespace-nowrap space-x-1.5">
                        <button
                          type="button"
                          onClick={() => setPhotoStudent(s)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-ink/5 border border-ink/35 text-ink text-xs font-semibold hover:bg-ink/10"
                        >
                          <Camera className="h-3.5 w-3.5" /> Photo
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditModal(s)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-ink/20 text-xs font-medium hover:bg-ink/5"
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
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-ink/30 bg-ink/5 text-ink text-xs font-semibold hover:bg-ink/10"
                          >
                            <FileDown className="h-3.5 w-3.5" /> PDF
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleArchiveToggle(s)}
                          className="inline-flex items-center gap-1 px-2 py-1.5 rounded-md border border-ink/20 text-ink/75 text-xs hover:bg-ink/10"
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
            <div className="px-4 py-3 border-t border-ink/20 flex items-center justify-between text-xs text-ink/75">
              <span>
                Page {pagination.page} of {pagination.totalPages} ({pagination.total} total)
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={pagination.page <= 1}
                  onClick={() => setFilters({ ...filters, page: filters.page - 1 })}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-ink/35 disabled:opacity-40"
                >
                  <ChevronLeft className="h-3.5 w-3.5" /> Prev
                </button>
                <button
                  type="button"
                  disabled={pagination.page >= pagination.totalPages}
                  onClick={() => setFilters({ ...filters, page: filters.page + 1 })}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-ink/35 disabled:opacity-40"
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
        <div className="fixed inset-0 z-50 bg-ink/50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-cream rounded-2xl border border-ink/20 max-w-2xl w-full shadow-xl overflow-hidden my-auto">
            <div className="px-5 py-4 border-b border-ink/20 flex items-center justify-between bg-ink/5">
              <h2 className="text-lg font-bold text-ink">
                {editingStudent ? 'Edit Student Record' : 'Add New Student'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1.5 rounded-lg text-ink/65 hover:bg-ink/10"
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
                  <label className="block text-xs font-medium text-ink/80 mb-1">
                    Full Name *
                  </label>
                  <input
                    type="text"
                    required
                    value={form.fullName}
                    onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-ink/35 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-ink/80 mb-1">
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
                    className="w-full px-3 py-2 rounded-lg border border-ink/35 text-sm uppercase"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-ink/80 mb-1">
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
                    className="w-full px-3 py-2 rounded-lg border border-ink/35 text-sm bg-cream"
                  >
                    {classes.map((c) => (
                      <option key={c._id} value={c._id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-ink/80 mb-1">
                    Division *
                  </label>
                  <select
                    required
                    value={form.division}
                    onChange={(e) => setForm({ ...form, division: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-ink/35 text-sm bg-cream"
                  >
                    {(formSelectedClass?.divisions || ['A']).map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-ink/80 mb-1">
                    Roll Number *
                  </label>
                  <input
                    type="text"
                    required
                    value={form.rollNumber}
                    onChange={(e) => setForm({ ...form, rollNumber: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-ink/35 text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {isCollected('dateOfBirth') && (
                  <div>
                    <label className="block text-xs font-medium text-ink/80 mb-1">
                      {labelFor('dateOfBirth', 'Date of Birth')} {isRequired('dateOfBirth') ? '*' : '(Optional)'}
                    </label>
                    <input
                      type="date"
                      required={isRequired('dateOfBirth')}
                      value={form.dateOfBirth}
                      onChange={(e) => setForm({ ...form, dateOfBirth: e.target.value })}
                      className="w-full px-3 py-2 rounded-lg border border-ink/35 text-sm bg-cream"
                    />
                    {isRequired('dateOfBirth') && (
                      <p className="text-[10px] text-ink/65 mt-0.5">Required by your Principal</p>
                    )}
                    {helpFor('dateOfBirth') && (
                      <p className="text-[10px] text-ink/60">{helpFor('dateOfBirth')}</p>
                    )}
                  </div>
                )}

                {isCollected('bloodGroup') && (
                  <div>
                    <label className="block text-xs font-medium text-ink/80 mb-1">
                      {labelFor('bloodGroup', 'Blood Group')} {isRequired('bloodGroup') ? '*' : '(Optional)'}
                    </label>
                    <select
                      required={isRequired('bloodGroup')}
                      value={form.bloodGroup}
                      onChange={(e) => setForm({ ...form, bloodGroup: e.target.value })}
                      className="w-full px-3 py-2 rounded-lg border border-ink/35 text-sm bg-cream"
                    >
                      <option value="">-- Select --</option>
                      {BLOOD_GROUPS.map((bg) => (
                        <option key={bg} value={bg}>
                          {bg}
                        </option>
                      ))}
                    </select>
                    {isRequired('bloodGroup') && (
                      <p className="text-[10px] text-ink/65 mt-0.5">Required by your Principal</p>
                    )}
                  </div>
                )}

                {isCollected('mobileNumber') && (
                  <div>
                    <label className="block text-xs font-medium text-ink/80 mb-1">
                      {labelFor('mobileNumber', 'Mobile Number')} {isRequired('mobileNumber') ? '*' : '(Optional)'}
                    </label>
                    <input
                      type="tel"
                      required={isRequired('mobileNumber')}
                      value={form.mobileNumber}
                      onChange={(e) => setForm({ ...form, mobileNumber: e.target.value })}
                      placeholder="9876543210"
                      className="w-full px-3 py-2 rounded-lg border border-ink/35 text-sm bg-cream"
                    />
                    {isRequired('mobileNumber') && (
                      <p className="text-[10px] text-ink/65 mt-0.5">Required by your Principal</p>
                    )}
                  </div>
                )}
              </div>

              {isCollected('address') && (
                <div>
                  <label className="block text-xs font-medium text-ink/80 mb-1">
                    {labelFor('address', 'Residential Address')} {isRequired('address') ? '*' : '(Optional)'}
                  </label>
                  <textarea
                    required={isRequired('address')}
                    rows={2}
                    value={form.address}
                    onChange={(e) => setForm({ ...form, address: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-ink/35 text-sm bg-cream"
                  />
                  {isRequired('address') && (
                    <p className="text-[10px] text-ink/65 mt-0.5">Required by your Principal</p>
                  )}
                </div>
              )}

              {activeCustomFields.length > 0 && (
                <div className="pt-3 border-t border-ink/15 space-y-3">
                  <p className="text-xs font-bold text-ink">School-Configured Additional Fields</p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {activeCustomFields.map((cf) => {
                      const val = form.customFields?.[cf.key] ?? '';
                      const setVal = (next) =>
                        setForm((prev) => ({
                          ...prev,
                          customFields: { ...(prev.customFields || {}), [cf.key]: next },
                        }));
                      return (
                        <div key={cf.key} className={cf.type === 'multiline' ? 'sm:col-span-2' : ''}>
                          <label className="block text-xs font-medium text-ink/80 mb-1">
                            {cf.label} {cf.required ? '*' : '(Optional)'}
                          </label>
                          {cf.type === 'select' ? (
                            <select
                              required={cf.required}
                              value={val}
                              onChange={(e) => setVal(e.target.value)}
                              className="w-full px-3 py-2 rounded-lg border border-ink/35 text-sm bg-cream"
                            >
                              <option value="">-- Select --</option>
                              {(cf.options || []).map((opt) => (
                                <option key={opt} value={opt}>
                                  {opt}
                                </option>
                              ))}
                            </select>
                          ) : cf.type === 'multiline' ? (
                            <textarea
                              rows={2}
                              required={cf.required}
                              value={val}
                              onChange={(e) => setVal(e.target.value)}
                              className="w-full px-3 py-2 rounded-lg border border-ink/35 text-sm bg-cream"
                            />
                          ) : (
                            <input
                              type={
                                cf.type === 'date'
                                  ? 'date'
                                  : cf.type === 'number'
                                  ? 'number'
                                  : cf.type === 'phone'
                                  ? 'tel'
                                  : 'text'
                              }
                              required={cf.required}
                              value={val}
                              onChange={(e) => setVal(e.target.value)}
                              className="w-full px-3 py-2 rounded-lg border border-ink/35 text-sm bg-cream"
                            />
                          )}
                          {cf.required && (
                            <p className="text-[10px] text-ink/65 mt-0.5">Required by your Principal</p>
                          )}
                          {cf.helpText && (
                            <p className="text-[10px] text-ink/60">{cf.helpText}</p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2 border-t border-ink/15">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-ink/35 text-sm font-medium"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingForm}
                  className="px-5 py-2 rounded-lg bg-ink text-cream text-sm font-semibold hover:bg-ink disabled:opacity-60"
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

      {/* Auto-Generated Card Preview Modal after Save (Zero Template Selection) */}
      {previewStudentCard && activeTemplate && (
        <div className="fixed inset-0 z-50 bg-ink/60 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-cream border-2 border-ink rounded-xl max-w-2xl w-full p-5 space-y-4">
            <div className="flex items-center justify-between gap-2 border-b border-ink/15 pb-3">
              <div>
                <h2 className="font-headline text-xl font-semibold text-ink">
                  Card Preview Ready — {previewStudentCard.fullName}
                </h2>
                <p className="text-xs text-ink/70">
                  Auto-bound to {activeTemplate.name} (v{activeTemplate.version || 1}) · Status: {previewStudentCard.cardStatus}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewStudentCard(null)}
                aria-label="Close card preview"
                className="p-1.5 rounded border border-ink/25 hover:bg-ink/10"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {previewStudentCard.missingRequirements?.length > 0 && (
              <p className="text-xs text-ink border border-ink/40 bg-ink/5 rounded-lg px-3 py-2">
                Missing before print: {previewStudentCard.missingRequirements.join(', ')}.
              </p>
            )}

            <div className="flex flex-wrap items-center justify-center gap-6 py-3 bg-ink/[0.04] rounded-lg">
              <div className="space-y-1.5 text-center">
                <span className="text-[11px] font-semibold uppercase text-ink/65">Front</span>
                <CardPreviewCanvas
                  template={activeTemplate}
                  side="front"
                  student={previewStudentCard}
                  school={school}
                  pxPerMm={3.0}
                  isPreview
                />
              </div>
              {activeTemplate.hasUsableBackSide && (
                <div className="space-y-1.5 text-center">
                  <span className="text-[11px] font-semibold uppercase text-ink/65">Back</span>
                  <CardPreviewCanvas
                    template={activeTemplate}
                    side="back"
                    student={previewStudentCard}
                    school={school}
                    pxPerMm={3.0}
                    isPreview
                  />
                </div>
              )}
            </div>

            <div className="flex flex-wrap justify-end gap-2 pt-2 border-t border-ink/15">
              <button
                type="button"
                onClick={() => {
                  const s = previewStudentCard;
                  setPreviewStudentCard(null);
                  setPhotoStudent(s);
                }}
                className="px-3.5 py-2 rounded-lg border border-ink text-xs font-semibold text-ink hover:bg-ink/5"
              >
                Upload / Edit Photo
              </button>
              <button
                type="button"
                disabled={previewStudentCard.cardStatus !== 'READY'}
                onClick={() => handleSinglePdf(previewStudentCard)}
                className="px-4 py-2 rounded-lg bg-ink text-cream text-xs font-semibold disabled:opacity-45"
              >
                Download PDF
              </button>
              <button
                type="button"
                onClick={() => setPreviewStudentCard(null)}
                className="px-3.5 py-2 rounded-lg border border-ink/35 text-xs font-semibold text-ink"
              >
                Done
              </button>
            </div>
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
