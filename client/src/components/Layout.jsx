import { useState } from 'react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  Users,
  Upload,
  Layers,
  UserCog,
  Palette,
  Printer,
  ArchiveRestore,
  Settings,
  ShieldCheck,
  FileText,
  LogOut,
  Menu,
  X,
  IdCard,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { SchoolLogoBadge } from './SchoolLogoBadge';

const ROLE_LABELS = {
  SUPER_ADMIN: 'Super Admin',
  PRINCIPAL: 'Principal',
  CLERK: 'Clerk',
  TEACHER: 'Class Teacher',
};

export function Layout() {
  const { user, school, logout } = useAuth();
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);

  if (!user) return null;

  const navItems = [];
  if (user.role === 'SUPER_ADMIN') {
    navItems.push({ to: '/super-admin', label: 'Platform Console', icon: ShieldCheck });
    navItems.push({ to: '/audit-logs', label: 'Audit Logs', icon: FileText });
  } else {
    navItems.push({ to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard, end: true });
    navItems.push({ to: '/students', label: 'Students', icon: Users });
    navItems.push({ to: '/import', label: 'Bulk Import', icon: Upload });
    if (user.role === 'PRINCIPAL' || user.role === 'CLERK') {
      navItems.push({ to: '/classes', label: 'Classes & Divisions', icon: Layers });
      navItems.push({ to: '/templates', label: 'Card Designer', icon: Palette });
    }
    navItems.push({ to: '/print', label: 'Preview & PDFs', icon: Printer });
    if (user.role === 'PRINCIPAL') {
      navItems.push({ to: '/staff', label: 'Staff Management', icon: UserCog });
      navItems.push({ to: '/backup', label: 'ZIP Backup', icon: ArchiveRestore });
      navItems.push({ to: '/settings', label: 'School Settings', icon: Settings });
      navItems.push({ to: '/audit-logs', label: 'Audit Logs', icon: FileText });
    }
  }

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  const teacherScope =
    user.role === 'TEACHER' && user.assignedClasses?.length
      ? user.assignedClasses
          .map((a) => `${a.className}${a.division ? ` (${a.division})` : ''}`)
          .join(', ')
      : null;

  const sidebarContent = (
    <div className="flex flex-col h-full bg-white border-r border-zinc-200">
      <div className="px-4 py-4 border-b border-zinc-200 flex items-center justify-between gap-2">
        <Link to="/" className="flex items-center gap-2.5 min-w-0 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600">
          <div className="h-9 w-9 rounded-lg bg-emerald-600 text-white flex items-center justify-center shrink-0">
            <IdCard className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <p className="text-base font-bold tracking-tight text-zinc-900">
              Identicard
            </p>
            <p className="text-[11px] font-medium text-amber-700">
              Student ID Management
            </p>
          </div>
        </Link>
        <button
          type="button"
          className="lg:hidden p-1.5 rounded-md text-zinc-500 hover:bg-zinc-100"
          onClick={() => setMobileOpen(false)}
          aria-label="Close menu"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {school && (
        <div className="px-4 py-3 bg-emerald-50/60 border-b border-emerald-100 flex items-center gap-3">
          <SchoolLogoBadge school={school} size="sm" />
          <div className="min-w-0">
            <p className="text-xs font-bold text-emerald-950 truncate" title={school.name}>
              {school.name}
            </p>
            <p className="text-[11px] text-emerald-700">
              Session {school.currentAcademicYear}
            </p>
          </div>
        </div>
      )}

      <nav aria-label="Workspace navigation" className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
        {navItems.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              onClick={() => setMobileOpen(false)}
              className={({ isActive }) =>
                `flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 ${
                  isActive
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'text-zinc-700 hover:bg-emerald-50 hover:text-emerald-900'
                }`
              }
            >
              <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="truncate">{item.label}</span>
            </NavLink>
          );
        })}
      </nav>

      <div className="p-3 border-t border-zinc-200 bg-stone-50 space-y-2">
        <div className="px-2 py-1.5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm font-semibold text-zinc-900 truncate">
              {user.fullName}
            </p>
            <span className="text-[10px] font-semibold uppercase px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 shrink-0">
              {ROLE_LABELS[user.role] || user.role}
            </span>
          </div>
          <p className="text-xs text-zinc-500 truncate">{user.email}</p>
          {teacherScope && (
            <p className="text-[11px] text-emerald-700 font-medium mt-1 truncate">
              Assigned: {teacherScope}
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={handleLogout}
          className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-sm font-medium text-zinc-700 bg-white border border-zinc-200 hover:bg-red-50 hover:text-red-700 hover:border-red-200 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
        >
          <LogOut className="h-4 w-4" aria-hidden="true" />
          Sign Out
        </button>
        <div className="flex items-center justify-center gap-2 text-[11px] text-zinc-500 pt-1">
          <Link to="/privacy" className="hover:text-emerald-700 hover:underline">
            Privacy
          </Link>
          <span aria-hidden="true">·</span>
          <Link to="/terms" className="hover:text-emerald-700 hover:underline">
            Terms
          </Link>
          <span aria-hidden="true">·</span>
          <Link to="/cookies" className="hover:text-emerald-700 hover:underline">
            Cookies
          </Link>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-stone-50">
      <aside className="hidden lg:block w-64 shrink-0 sticky top-0 h-screen">
        {sidebarContent}
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/40"
            onClick={() => setMobileOpen(false)}
          />
          <div className="relative w-72 max-w-[85vw] h-full z-10">
            {sidebarContent}
          </div>
        </div>
      )}

      <div className="flex-1 min-w-0 flex flex-col">
        <header className="lg:hidden sticky top-0 z-30 bg-white border-b border-zinc-200 px-4 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="p-2 -ml-2 rounded-lg text-zinc-700 hover:bg-zinc-100"
              aria-label="Open menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="min-w-0">
              <p className="text-sm font-bold text-zinc-900 truncate">
                {school?.name || 'Identicard'}
              </p>
              <p className="text-[11px] text-emerald-700 font-medium">
                {ROLE_LABELS[user.role]}
              </p>
            </div>
          </div>
          {school && <SchoolLogoBadge school={school} size="sm" />}
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
