import { Link } from 'react-router-dom';
import { IdCard, ArrowLeft, ShieldAlert } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export function PublicSiteHeader() {
  const { user } = useAuth();
  return (
    <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-zinc-200">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
        <Link
          to="/"
          className="flex items-center gap-2.5 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2"
        >
          <div className="h-9 w-9 rounded-lg bg-emerald-600 text-white flex items-center justify-center shrink-0">
            <IdCard className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <p className="text-base font-bold tracking-tight text-zinc-900 leading-none">
              Identicard
            </p>
            <p className="text-[11px] font-medium text-amber-700 leading-tight mt-0.5">
              Student ID Card Management
            </p>
          </div>
        </Link>

        <nav aria-label="Primary navigation" className="flex items-center gap-2 sm:gap-5">
          <a
            href="/#features"
            className="hidden md:inline-block text-sm font-medium text-zinc-700 hover:text-emerald-700 rounded-md px-1.5 py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
          >
            Features
          </a>
          <a
            href="/#how-it-works"
            className="hidden md:inline-block text-sm font-medium text-zinc-700 hover:text-emerald-700 rounded-md px-1.5 py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
          >
            How It Works
          </a>
          <a
            href="/#contact"
            className="hidden sm:inline-block text-sm font-medium text-zinc-700 hover:text-emerald-700 rounded-md px-1.5 py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
          >
            Contact
          </a>
          <Link
            to={user ? (user.role === 'SUPER_ADMIN' ? '/super-admin' : '/dashboard') : '/login'}
            className="inline-flex items-center justify-center px-4 py-2 rounded-lg bg-emerald-600 text-white text-sm font-semibold hover:bg-emerald-700 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2"
          >
            {user ? 'Open Workspace' : 'Staff Login'}
          </Link>
        </nav>
      </div>
    </header>
  );
}

export function PublicSiteFooter() {
  return (
    <footer className="bg-white border-t border-zinc-200">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-10 flex flex-col md:flex-row md:items-center justify-between gap-6">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2">
            <div className="h-7 w-7 rounded-md bg-emerald-600 text-white flex items-center justify-center">
              <IdCard className="h-4 w-4" aria-hidden="true" />
            </div>
            <span className="font-bold text-zinc-900">Identicard</span>
          </div>
          <p className="text-xs text-zinc-500">
            Operated by <span className="font-medium text-zinc-700">[LEGAL ENTITY NAME]</span> ·{' '}
            <span className="text-zinc-600">[REGISTERED ADDRESS]</span>
          </p>
          <p className="text-xs text-zinc-500">
            No public student records are displayed on this page. Access is invite-only for authorized school staff.
          </p>
        </div>

        <nav aria-label="Legal and footer links" className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
          <Link
            to="/privacy"
            className="font-medium text-zinc-700 hover:text-emerald-700 underline-offset-4 hover:underline rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
          >
            Privacy Policy
          </Link>
          <Link
            to="/terms"
            className="font-medium text-zinc-700 hover:text-emerald-700 underline-offset-4 hover:underline rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
          >
            Terms &amp; Conditions
          </Link>
          <Link
            to="/cookies"
            className="font-medium text-zinc-700 hover:text-emerald-700 underline-offset-4 hover:underline rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
          >
            Cookie Policy
          </Link>
          <Link
            to="/login"
            className="font-medium text-emerald-700 hover:text-emerald-800 underline-offset-4 hover:underline rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
          >
            Login
          </Link>
        </nav>
      </div>
    </footer>
  );
}

export function LegalLayout({ title, subtitle, children }) {
  const { user } = useAuth();
  return (
    <div className="min-h-screen flex flex-col bg-stone-50 text-zinc-900">
      <a
        href="#legal-main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:px-4 focus:py-2 focus:rounded-lg focus:bg-emerald-700 focus:text-white focus:text-sm focus:font-semibold"
      >
        Skip to main content
      </a>

      <PublicSiteHeader />

      <main id="legal-main" className="flex-1 max-w-4xl w-full mx-auto px-4 sm:px-6 py-10">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <Link
            to={user ? (user.role === 'SUPER_ADMIN' ? '/super-admin' : '/dashboard') : '/'}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-emerald-700 hover:text-emerald-800 hover:underline rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            {user ? 'Back to Workspace' : 'Back to Home'}
          </Link>

          <div className="flex flex-wrap items-center gap-3 text-xs font-medium text-zinc-600">
            <Link to="/privacy" className="hover:text-emerald-700 hover:underline">
              Privacy Policy
            </Link>
            <span aria-hidden="true">·</span>
            <Link to="/terms" className="hover:text-emerald-700 hover:underline">
              Terms &amp; Conditions
            </Link>
            <span aria-hidden="true">·</span>
            <Link to="/cookies" className="hover:text-emerald-700 hover:underline">
              Cookie Policy
            </Link>
          </div>
        </div>

        <article className="bg-white border border-zinc-200 rounded-2xl p-6 sm:p-10 shadow-xs space-y-8">
          <header className="space-y-3 border-b border-zinc-200 pb-6">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-amber-50 border border-amber-200 text-amber-900 text-xs font-semibold">
              <ShieldAlert className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              Draft Policy — Legal Review Required Before Production Launch
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-zinc-900">
              {title}
            </h1>
            <p className="text-sm text-zinc-600">{subtitle}</p>
            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2 pt-2 text-xs text-zinc-600 bg-stone-50 border border-zinc-200 rounded-xl p-4">
              <div>
                <dt className="font-semibold text-zinc-800">Effective Date</dt>
                <dd>[POLICY EFFECTIVE DATE]</dd>
              </div>
              <div>
                <dt className="font-semibold text-zinc-800">Legal Entity</dt>
                <dd>[LEGAL ENTITY NAME]</dd>
              </div>
              <div>
                <dt className="font-semibold text-zinc-800">Privacy Contact</dt>
                <dd>[PRIVACY CONTACT EMAIL]</dd>
              </div>
              <div>
                <dt className="font-semibold text-zinc-800">Grievance Contact</dt>
                <dd>[GRIEVANCE CONTACT]</dd>
              </div>
            </dl>
          </header>

          <div className="space-y-7 text-sm leading-relaxed text-zinc-700">
            {children}
          </div>
        </article>
      </main>

      <PublicSiteFooter />
    </div>
  );
}
