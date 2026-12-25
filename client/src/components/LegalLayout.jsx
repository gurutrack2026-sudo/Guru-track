import { Link } from 'react-router-dom';
import { ArrowLeft, ShieldAlert } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { GuruTrackLogo } from './GuruTrackLogo';

export function PublicSiteHeader() {
  const { user } = useAuth();
  return (
    <header className="sticky top-0 z-30 bg-cream border-b border-ink/20">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
        <Link
          to="/"
          className="flex items-center gap-2.5 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink focus-visible:ring-offset-2 focus-visible:ring-offset-cream"
        >
          <GuruTrackLogo size={32} />
          <div>
            <p className="font-headline text-base font-semibold tracking-tight text-ink leading-none">
              GuruTrack
            </p>
            <p className="text-[11px] font-medium text-ink/70 leading-tight mt-0.5">
              Student ID Card Management
            </p>
          </div>
        </Link>

        <nav aria-label="Primary navigation" className="flex items-center gap-2 sm:gap-5">
          <Link
            to="/#product"
            className="hidden md:inline-block text-sm font-medium text-ink/80 hover:text-ink rounded-md px-1.5 py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink"
          >
            Features
          </Link>
          <Link
            to="/#how-it-works"
            className="hidden md:inline-block text-sm font-medium text-ink/80 hover:text-ink rounded-md px-1.5 py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink"
          >
            How It Works
          </Link>
          <Link
            to={user ? (user.role === 'SUPER_ADMIN' ? '/super-admin' : '/dashboard') : '/login'}
            className="inline-flex items-center justify-center px-4 py-2 rounded-lg bg-ink text-cream text-sm font-semibold hover:opacity-90 transition-opacity focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink focus-visible:ring-offset-2 focus-visible:ring-offset-cream"
          >
            {user ? 'Open Workspace' : 'Login'}
          </Link>
        </nav>
      </div>
    </header>
  );
}

export function PublicSiteFooter() {
  return (
    <footer className="bg-cream border-t border-ink/20">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-10 flex flex-col md:flex-row md:items-center justify-between gap-6">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2">
            <GuruTrackLogo size={26} />
            <span className="font-headline font-semibold text-ink">GuruTrack</span>
          </div>
          <p className="text-xs text-ink/70">
            Operated by <span className="font-medium text-ink">[LEGAL ENTITY NAME]</span> ·{' '}
            <span className="text-ink/80">[REGISTERED ADDRESS]</span>
          </p>
          <p className="text-xs text-ink/70">
            No public student records are displayed on this page. Access is invite-only for authorized school staff.
          </p>
        </div>

        <nav aria-label="Legal and footer links" className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
          <Link
            to="/privacy"
            className="font-medium text-ink/85 hover:text-ink underline-offset-4 hover:underline rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink"
          >
            Privacy Policy
          </Link>
          <Link
            to="/terms"
            className="font-medium text-ink/85 hover:text-ink underline-offset-4 hover:underline rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink"
          >
            Terms &amp; Conditions
          </Link>
          <Link
            to="/cookies"
            className="font-medium text-ink/85 hover:text-ink underline-offset-4 hover:underline rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink"
          >
            Cookie Policy
          </Link>
          <Link
            to="/login"
            className="font-medium text-ink hover:opacity-80 underline-offset-4 hover:underline rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink"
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
    <div className="min-h-screen flex flex-col bg-cream text-ink">
      <a
        href="#legal-main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:px-4 focus:py-2 focus:rounded-lg focus:bg-ink focus:text-cream focus:text-sm focus:font-semibold"
      >
        Skip to main content
      </a>

      <PublicSiteHeader />

      <main id="legal-main" className="flex-1 max-w-4xl w-full mx-auto px-4 sm:px-6 py-10">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <Link
            to={user ? (user.role === 'SUPER_ADMIN' ? '/super-admin' : '/dashboard') : '/'}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-ink hover:underline rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            {user ? 'Back to Workspace' : 'Back to Home'}
          </Link>

          <div className="flex flex-wrap items-center gap-3 text-xs font-medium text-ink/75">
            <Link to="/privacy" className="hover:text-ink hover:underline">
              Privacy Policy
            </Link>
            <span aria-hidden="true">·</span>
            <Link to="/terms" className="hover:text-ink hover:underline">
              Terms &amp; Conditions
            </Link>
            <span aria-hidden="true">·</span>
            <Link to="/cookies" className="hover:text-ink hover:underline">
              Cookie Policy
            </Link>
          </div>
        </div>

        <article className="bg-cream border border-ink rounded-2xl p-6 sm:p-10 space-y-8">
          <header className="space-y-3 border-b border-ink/20 pb-6">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-ink/5 border border-ink/40 text-ink text-xs font-semibold">
              <ShieldAlert className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              Draft Policy — Legal Review Required Before Production Launch
            </div>
            <h1 className="font-headline text-2xl sm:text-3xl font-semibold tracking-tight text-ink">
              {title}
            </h1>
            <p className="text-sm text-ink/75">{subtitle}</p>
            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2 pt-2 text-xs text-ink/80 bg-ink/5 border border-ink/20 rounded-xl p-4">
              <div>
                <dt className="font-semibold text-ink">Effective Date</dt>
                <dd>[POLICY EFFECTIVE DATE]</dd>
              </div>
              <div>
                <dt className="font-semibold text-ink">Legal Entity</dt>
                <dd>[LEGAL ENTITY NAME]</dd>
              </div>
              <div>
                <dt className="font-semibold text-ink">Privacy Contact</dt>
                <dd>[PRIVACY CONTACT EMAIL]</dd>
              </div>
              <div>
                <dt className="font-semibold text-ink">Grievance Contact</dt>
                <dd>[GRIEVANCE CONTACT]</dd>
              </div>
            </dl>
          </header>

          <div className="space-y-7 text-sm leading-relaxed text-ink/85">
            {children}
          </div>
        </article>
      </main>

      <PublicSiteFooter />
    </div>
  );
}
