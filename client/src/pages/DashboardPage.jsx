import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Users,
  Layers,
  UserCog,
  CheckCircle2,
  AlertTriangle,
  Palette,
  Printer,
  ArchiveRestore,
  Upload,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { AlertBanner, LoadingState } from '../components/StatusFeedback';
import { SchoolLogoBadge } from '../components/SchoolLogoBadge';

export function DashboardPage() {
  const { user } = useAuth();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    apiRequest('/api/school/dashboard')
      .then(setData)
      .catch((err) => setError(err.message || 'Failed to load dashboard.'))
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <LoadingState message="Loading school dashboard..." />;
  if (error) return <AlertBanner type="error" message={error} />;

  const { school, summary, classBreakdown } = data;

  const quickLinks = [
    {
      to: '/students',
      title: 'Manage Students',
      desc: 'Add, edit, search, and process student portraits',
      icon: Users,
      roles: ['PRINCIPAL', 'CLERK', 'TEACHER'],
    },
    {
      to: '/import',
      title: 'Bulk Import',
      desc: 'Import .xlsx/.csv student sheets & matched photo ZIP',
      icon: Upload,
      roles: ['PRINCIPAL', 'CLERK', 'TEACHER'],
    },
    {
      to: '/staff',
      title: 'Staff Management',
      desc: 'Manage Clerks and Class Teachers (Standards 1–10)',
      icon: UserCog,
      roles: ['PRINCIPAL'],
    },
    {
      to: '/templates',
      title: 'Card Designer',
      desc: 'Customize templates, safe margins, and card sizes',
      icon: Palette,
      roles: ['PRINCIPAL'],
    },
    {
      to: '/print',
      title: 'Preview & PDFs',
      desc: 'Generate individual and class-wise grid PDFs',
      icon: Printer,
      roles: ['PRINCIPAL', 'CLERK', 'TEACHER'],
    },
    {
      to: '/backup',
      title: 'ZIP Backup',
      desc: 'Download complete school data & photo archive',
      icon: ArchiveRestore,
      roles: ['PRINCIPAL'],
    },
  ].filter((q) => q.roles.includes(user.role));

  return (
    <div className="space-y-6">
      {/* School Header Card */}
      <div className="bg-cream border border-ink/20 rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-4 min-w-0">
          <SchoolLogoBadge school={school} size="lg" />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl sm:text-2xl font-bold text-ink truncate">
                {school?.name}
              </h1>
              <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-ink/5 text-ink border border-ink/30">
                Session {school?.currentAcademicYear}
              </span>
            </div>
            <p className="text-xs text-ink/65 mt-1">
              {school?.address || 'School address not set'} • Photo Storage:{' '}
              <span className="font-semibold text-ink/80 uppercase">
                {summary.storageMode}
              </span>
            </p>
          </div>
        </div>
        {user.role === 'PRINCIPAL' && (
          <Link
            to="/settings"
            className="px-3.5 py-2 rounded-lg border border-ink/35 text-xs font-semibold text-ink/80 hover:bg-cream shrink-0 self-start sm:self-center"
          >
            Edit School Settings
          </Link>
        )}
      </div>

      {/* Quick onboarding notice if brand-new school has zero classes */}
      {summary.totalClasses === 0 && ['PRINCIPAL', 'CLERK'].includes(user.role) && (
        <div className="border border-ink/40 bg-ink/5 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-sm text-ink">
          <span>
            <strong>Setup step:</strong> No classes configured yet. Create Standard 1–10 (or custom classes) so you can assign Class Teachers and add students.
          </span>
          <Link
            to="/classes"
            className="px-3.5 py-2 rounded-lg bg-ink text-cream text-xs font-semibold hover:opacity-90 shrink-0 self-start sm:self-center"
          >
            Set Up Classes
          </Link>
        </div>
      )}

      {/* KPI Metrics */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="bg-cream border border-ink/20 rounded-xl p-4">
          <div className="flex items-center justify-between text-ink/65 text-xs font-medium">
            <span>Active Students</span>
            <Users className="h-4 w-4 text-ink" />
          </div>
          <p className="text-2xl font-bold text-ink mt-2">{summary.totalStudents}</p>
        </div>

        <div className="bg-cream border border-ink/20 rounded-xl p-4">
          <div className="flex items-center justify-between text-ink/65 text-xs font-medium">
            <span>Cards Ready</span>
            <CheckCircle2 className="h-4 w-4 text-ink" />
          </div>
          <p className="text-2xl font-bold text-ink mt-2">{summary.readyCards}</p>
        </div>

        <div className="bg-cream border border-ink/20 rounded-xl p-4">
          <div className="flex items-center justify-between text-ink/65 text-xs font-medium">
            <span>Incomplete Cards</span>
            <AlertTriangle className="h-4 w-4 text-ink" />
          </div>
          <p className="text-2xl font-bold text-ink mt-2">{summary.incompleteCards}</p>
        </div>

        <div className="bg-cream border border-ink/20 rounded-xl p-4">
          <div className="flex items-center justify-between text-ink/65 text-xs font-medium">
            <span>Classes</span>
            <Layers className="h-4 w-4 text-ink" />
          </div>
          <p className="text-2xl font-bold text-ink mt-2">{summary.totalClasses}</p>
        </div>

        <div className="bg-cream border border-ink/20 rounded-xl p-4 col-span-2 lg:col-span-1">
          <div className="flex items-center justify-between text-ink/65 text-xs font-medium">
            <span>{user.role === 'PRINCIPAL' ? 'Active Staff' : 'Templates'}</span>
            <UserCog className="h-4 w-4 text-ink" />
          </div>
          <p className="text-2xl font-bold text-ink mt-2">
            {user.role === 'PRINCIPAL' ? summary.staffCount ?? 0 : summary.templateCount}
          </p>
        </div>
      </div>

      {/* Quick Actions */}
      <div>
        <h2 className="text-sm font-bold uppercase tracking-wider text-ink/65 mb-3">
          Quick Workspace Actions
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {quickLinks.map((q) => {
            const Icon = q.icon;
            return (
              <Link
                key={q.to}
                to={q.to}
                className="group bg-cream border border-ink/20 rounded-xl p-4 hover:border-ink hover:shadow-sm transition-all flex items-start gap-3.5"
              >
                <div className="h-10 w-10 rounded-lg bg-ink/5 text-ink group-hover:bg-ink group-hover:text-cream flex items-center justify-center shrink-0 transition-colors">
                  <Icon className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-ink group-hover:text-ink">
                    {q.title}
                  </h3>
                  <p className="text-xs text-ink/65 mt-0.5">{q.desc}</p>
                </div>
              </Link>
            );
          })}
        </div>
      </div>

      {/* Class-wise Readiness Breakdown */}
      <div className="bg-cream border border-ink/20 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-ink/20 flex items-center justify-between">
          <h2 className="text-base font-bold text-ink">
            Class-wise ID Card Readiness
          </h2>
          <Link
            to="/print"
            className="text-xs font-semibold text-ink hover:underline"
          >
            Open Print Center →
          </Link>
        </div>
        {classBreakdown.length === 0 ? (
          <p className="p-6 text-sm text-ink/65">No active student records yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-ink/20 text-sm">
              <thead className="bg-cream text-left text-xs font-semibold text-ink/75 uppercase">
                <tr>
                  <th className="px-4 py-3">Class</th>
                  <th className="px-4 py-3">Division</th>
                  <th className="px-4 py-3">Students</th>
                  <th className="px-4 py-3">Ready</th>
                  <th className="px-4 py-3">Incomplete</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink/15">
                {classBreakdown.map((row) => (
                  <tr key={`${row.className}-${row.division}`} className="hover:bg-ink/5">
                    <td className="px-4 py-2.5 font-semibold text-ink">{row.className}</td>
                    <td className="px-4 py-2.5">{row.division}</td>
                    <td className="px-4 py-2.5">{row.total}</td>
                    <td className="px-4 py-2.5 text-ink font-semibold">{row.ready}</td>
                    <td className="px-4 py-2.5">
                      {row.incomplete > 0 ? (
                        <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-ink/5 text-ink">
                          {row.incomplete} needs fix
                        </span>
                      ) : (
                        <span className="text-xs text-ink/50">0</span>
                      )}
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
