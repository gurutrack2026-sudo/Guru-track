import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronDown, Menu, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { GuruTrackLogo } from '../components/GuruTrackLogo';

const WORKFLOW_STEPS = [
  {
    step: 'Step 1',
    title: 'Add or import student details',
    desktopDesc:
      'Enter records individually or upload a spreadsheet with a matched photo ZIP and row-by-row validation.',
    mobileDesc:
      'Enter records or upload a spreadsheet and matched photo ZIP with validation.',
  },
  {
    step: 'Step 2',
    title: 'Capture photo and review card sides',
    desktopDesc:
      'Crop passport photos with alignment guides, apply optional white-background processing, and verify front and back layouts.',
    mobileDesc:
      'Crop passport photos, apply optional white background, and check front and back sides.',
  },
  {
    step: 'Step 3',
    title: 'Preview and print a card or class set',
    desktopDesc:
      'Generate front-only, back-only, or combined front-and-back PDF grids for one student or an entire class.',
    mobileDesc:
      'Export front-only, back-only, or combined front-and-back PDF grids.',
  },
];

const DESKTOP_FEATURES = [
  {
    title: 'Student records',
    desc: 'Search, filter by class, division, academic year, and card status, and archive or restore records.',
  },
  {
    title: 'Passport photo studio',
    desc: 'Capture or upload photos, crop with face alignment guides, and preview optional white-background output.',
  },
  {
    title: 'Bulk import & validation',
    desc: 'Import spreadsheets alongside a matched photo ZIP, map columns, and fix flagged rows before saving.',
  },
  {
    title: 'Front & back templates',
    desc: 'Edit portrait or landscape templates, toggle fields, upload backgrounds, and inspect safe print margins.',
  },
  {
    title: 'Individual & class-wise PDFs',
    desc: 'Preview ready cards and export front-only, back-only, or duplex grid PDFs for printing.',
  },
  {
    title: 'Principal ZIP backup & audit logs',
    desc: 'Download a Principal-triggered school snapshot ZIP and review scoped school audit activity.',
  },
];

const MOBILE_FEATURES = [
  {
    title: 'Student records & photo studio',
    desc: 'Directory filters, passport crop guide, and optional white-background preview.',
  },
  {
    title: 'Bulk import & template designer',
    desc: 'Spreadsheet plus photo-ZIP validation, portrait/landscape templates, and safe margins.',
  },
  {
    title: 'PDF printing, ZIP backup & audit logs',
    desc: 'Class-wise or individual PDFs, Principal ZIP snapshots, and scoped audit logs.',
  },
];

const ROLES = [
  {
    title: 'Platform Owner',
    desc: 'Creates school workspaces, authorizes Principals, and reviews platform audit logs.',
  },
  {
    title: 'Principal',
    desc: 'Manages school settings, staff access, templates, ZIP backups, and school audit logs.',
  },
  {
    title: 'Clerk',
    desc: 'Handles student entry, bulk imports, class setup, card layouts, and print batches.',
  },
  {
    title: 'Class Teacher',
    desc: 'Works only with assigned classes and divisions for student details, imports, and printing.',
  },
];

const FAQS = [
  {
    q: 'Do schools share student data across workspaces?',
    a: 'No. Each school has its own separate workspace, staff roster, templates, and student records.',
  },
  {
    q: 'How do school staff get access?',
    a: 'GuruTrack is invite-only. The Platform Owner authorizes Principals, and Principals invite Clerks and Class Teachers.',
  },
  {
    q: 'Can we print both sides or a full class at once?',
    a: 'Yes. Print individual cards or class-wise batches as front-only, back-only, or combined front-and-back PDFs.',
  },
];

export function LandingPage() {
  const { user } = useAuth();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const authDestination = user
    ? user.role === 'SUPER_ADMIN'
      ? '/super-admin'
      : '/dashboard'
    : '/login';
  const authLabel = user ? 'Open workspace' : 'Login';

  return (
    <div className="min-h-screen bg-cream text-ink font-body antialiased flex flex-col">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:px-4 focus:py-2 focus:rounded focus:bg-ink focus:text-cream focus:text-sm focus:font-semibold"
      >
        Skip to main content
      </a>

      <header className="border-b border-ink/20 bg-cream sticky top-0 z-20">
        <div className="max-w-[1200px] mx-auto px-4 lg:px-6 h-16 md:h-[68px] flex items-center justify-between gap-4">
          <a
            href="#top"
            className="inline-flex items-center gap-2 shrink-0 rounded focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
          >
            <GuruTrackLogo size={28} />
            <span className="font-headline text-[20px] leading-[28px] tracking-[-0.1px] font-semibold text-ink">
              GuruTrack
            </span>
          </a>

          <nav className="hidden md:flex items-center gap-8" aria-label="Primary">
            <a
              href="#product"
              className="font-label text-[13px] leading-[18px] font-semibold text-ink hover:underline rounded px-1 py-1"
            >
              Product
            </a>
            <a
              href="#how-it-works"
              className="font-label text-[13px] leading-[18px] font-semibold text-ink hover:underline rounded px-1 py-1"
            >
              How it works
            </a>
            <a
              href="#for-schools"
              className="font-label text-[13px] leading-[18px] font-semibold text-ink hover:underline rounded px-1 py-1"
            >
              For schools
            </a>
          </nav>

          <div className="flex items-center gap-2">
            <Link
              to={authDestination}
              className="hidden md:inline-flex items-center justify-center min-h-[44px] px-6 py-2 rounded-[6px] border border-ink text-ink font-label text-[13px] font-semibold hover:bg-ink hover:text-cream transition-colors duration-[120ms] ease-out"
            >
              {authLabel}
            </Link>
            <button
              type="button"
              aria-expanded={mobileMenuOpen}
              aria-controls="gurutrack-mobile-menu"
              aria-label="Toggle navigation"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              className="md:hidden w-11 h-11 rounded-[6px] border border-ink flex items-center justify-center text-ink"
            >
              {mobileMenuOpen ? (
                <X className="h-5 w-5" aria-hidden="true" />
              ) : (
                <Menu className="h-5 w-5" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>

        {mobileMenuOpen && (
          <nav
            id="gurutrack-mobile-menu"
            className="md:hidden border-t border-ink/20 px-4 py-4 flex flex-col gap-2 bg-cream"
            aria-label="Mobile navigation"
          >
            <a
              href="#product"
              onClick={() => setMobileMenuOpen(false)}
              className="py-2 font-label text-[15px] font-semibold text-ink min-h-[44px] flex items-center"
            >
              Product
            </a>
            <a
              href="#how-it-works"
              onClick={() => setMobileMenuOpen(false)}
              className="py-2 font-label text-[15px] font-semibold text-ink min-h-[44px] flex items-center"
            >
              How it works
            </a>
            <a
              href="#for-schools"
              onClick={() => setMobileMenuOpen(false)}
              className="py-2 font-label text-[15px] font-semibold text-ink min-h-[44px] flex items-center"
            >
              For schools
            </a>
            <Link
              to={authDestination}
              onClick={() => setMobileMenuOpen(false)}
              className="mt-1 min-h-[44px] px-4 py-2 rounded-[6px] bg-ink text-cream font-label text-[15px] font-semibold inline-flex items-center justify-center"
            >
              {authLabel}
            </Link>
          </nav>
        )}
      </header>

      <main id="main-content" className="flex-1">
        {/* Hero */}
        <section
          id="top"
          className="max-w-[1200px] mx-auto px-4 lg:px-6 py-10 lg:py-[72px] grid grid-cols-1 lg:grid-cols-12 gap-8 items-center"
        >
          <div className="lg:col-span-6 space-y-6">
            <h1 className="font-display text-[32px] leading-[38px] tracking-[-0.4px] lg:text-[52px] lg:leading-[58px] lg:tracking-[-0.75px] font-semibold text-ink text-balance">
              Make school ID cards{' '}
              <span className="inline-block bg-ink text-teal px-2 rounded-[4px]">
                ready
              </span>{' '}
              to print.
            </h1>
            <p className="font-body text-[16px] leading-[24px] lg:text-[18px] lg:leading-[28px] text-ink/85 max-w-prose text-pretty">
              Keep student records, passport photos, card layouts and class-wise printing in one authorized school workspace.
            </p>
            <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2 sm:gap-4 pt-1">
              <Link
                to={authDestination}
                className="min-h-[48px] px-8 py-3.5 rounded-[6px] bg-teal text-ink font-label text-[15px] font-semibold inline-flex items-center justify-center hover:opacity-95 transition-opacity duration-[120ms] ease-out"
              >
                {authLabel}
              </Link>
              <a
                href="#how-it-works"
                className="min-h-[44px] sm:min-h-[48px] px-6 py-2 sm:py-3.5 rounded-[6px] border border-ink text-ink font-label text-[15px] font-semibold inline-flex items-center justify-center hover:bg-ink hover:text-cream transition-colors duration-[120ms] ease-out"
              >
                See how it works
              </a>
            </div>
          </div>

          {/* Product Preview — soft teal glow permitted strictly here */}
          <div className="lg:col-span-6 relative pt-2 lg:pt-0">
            <div
              aria-hidden="true"
              className="absolute -inset-2 lg:-inset-3 rounded-[12px] bg-teal/25 pointer-events-none"
            />
            <div className="relative rounded-[8px] border border-ink bg-cream p-4 lg:p-6 space-y-4">
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-ink/20">
                <span className="font-label text-[12px] lg:text-[13px] font-semibold text-ink truncate">
                  582 HOLLY FAITH ENG PRI SCH BHARADI
                </span>
                <span className="font-label text-[12px] font-medium border border-ink px-2 py-0.5 rounded-[4px] text-ink shrink-0">
                  Sample data
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-start">
                {/* Student list — shown on sm+ matching desktop Stitch reference */}
                <div className="hidden sm:block sm:col-span-6 rounded-[6px] border border-ink/30 bg-cream p-2.5 space-y-1">
                  <p className="font-label text-[12px] font-medium text-ink/75 pb-1.5 border-b border-ink/15">
                    Class 7 — A · Records
                  </p>
                  <div className="flex items-center justify-between py-1.5 border-b border-ink/10 font-body text-[14px]">
                    <span className="text-ink font-medium">Student 01</span>
                    <span className="font-label text-[12px] font-medium text-ink">
                      Card ready
                    </span>
                  </div>
                  <div className="flex items-center justify-between py-1.5 border-b border-ink/10 font-body text-[14px]">
                    <span className="text-ink font-medium">Student 02</span>
                    <span className="font-label text-[12px] font-medium text-ink">
                      Card ready
                    </span>
                  </div>
                  <div className="flex items-center justify-between py-1.5 font-body text-[14px]">
                    <span className="text-ink font-medium">Student 03</span>
                    <span className="font-label text-[12px] font-medium text-ink/75">
                      Photo pending
                    </span>
                  </div>
                </div>

                {/* Front / Back Card Preview */}
                <div className="sm:col-span-6 space-y-2.5">
                  <div className="rounded-[6px] border border-ink bg-ink text-cream p-3 space-y-2">
                    <div className="flex items-center justify-between gap-2 sm:border-b sm:border-cream/20 sm:pb-1.5">
                      <span className="font-label text-[12px] font-medium text-cream/90">
                        Front preview
                      </span>
                      <span className="font-label text-[12px] font-medium text-cream/80">
                        2026–27
                      </span>
                    </div>
                    <div className="flex items-center gap-3">
                      <div className="w-11 h-12 sm:w-12 sm:h-14 rounded-[4px] border border-cream/40 flex items-center justify-center shrink-0">
                        <span className="font-label text-[11px] font-medium text-cream/75">
                          Logo
                        </span>
                      </div>
                      <div className="min-w-0">
                        <p className="font-title text-[16px] leading-[22px] font-semibold text-cream truncate">
                          Sample Student
                        </p>
                        <p className="font-body text-[13px] text-cream/80">
                          Class 7 — A · Roll 01
                        </p>
                        <p className="hidden sm:block font-label text-[12px] font-medium text-cream/75 mt-0.5">
                          Adm. No: HF-001
                        </p>
                      </div>
                    </div>
                  </div>

                  <div className="hidden sm:block rounded-[6px] border border-ink bg-cream p-3">
                    <div className="flex items-center justify-between gap-2 border-b border-ink/20 pb-1 mb-1.5">
                      <span className="font-label text-[12px] font-medium text-ink">
                        Back preview
                      </span>
                      <span className="font-label text-[12px] font-medium text-ink/75">
                        School office
                      </span>
                    </div>
                    <p className="font-body text-[13px] leading-[18px] text-ink/85">
                      School address, guardian contact, and Principal signature line.
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Three-step Workflow */}
        <section id="how-it-works" className="border-t border-ink/20 scroll-mt-16">
          <div className="max-w-[1200px] mx-auto px-4 lg:px-6 py-10 lg:py-[72px]">
            <div className="max-w-prose mb-5 lg:mb-8">
              <h2 className="font-headline text-[26px] leading-[32px] tracking-[-0.25px] lg:text-[36px] lg:leading-[44px] lg:tracking-[-0.5px] font-semibold text-ink">
                How it works
              </h2>
              <p className="hidden sm:block font-body text-[16px] text-ink/80 mt-1.5">
                From student entry to a print-ready PDF batch in three steps.
              </p>
            </div>

            <ol className="grid grid-cols-1 md:grid-cols-3 gap-4 lg:gap-6">
              {WORKFLOW_STEPS.map((item) => (
                <li
                  key={item.step}
                  className="rounded-[8px] border border-ink p-4 lg:p-6 bg-cream flex flex-col gap-1.5 lg:gap-2"
                >
                  <span className="font-label text-[12px] lg:text-[13px] font-semibold text-ink/75">
                    {item.step}
                  </span>
                  <h3 className="font-headline text-[20px] leading-[28px] tracking-[-0.1px] font-semibold text-ink">
                    {item.title}
                  </h3>
                  <p className="sm:hidden font-body text-[14px] leading-[20px] text-ink/85">
                    {item.mobileDesc}
                  </p>
                  <p className="hidden sm:block font-body text-[16px] leading-[24px] text-ink/85">
                    {item.desktopDesc}
                  </p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* Feature Section — Dark Band */}
        <section
          id="product"
          className="border-t border-ink/20 bg-ink text-cream scroll-mt-16"
        >
          <div className="max-w-[1200px] mx-auto px-4 lg:px-6 py-10 lg:py-[72px]">
            <div className="max-w-prose mb-5 lg:mb-8">
              <h2 className="font-headline text-[26px] leading-[32px] tracking-[-0.25px] lg:text-[36px] lg:leading-[44px] lg:tracking-[-0.5px] font-semibold text-cream">
                Built for school ID-card operations
              </h2>
              <p className="hidden sm:block font-body text-[16px] text-cream/80 mt-1.5">
                Focused tools for student records, photos, layouts, and printing—nothing unrelated.
              </p>
            </div>

            {/* Desktop 6-card grid */}
            <div className="hidden sm:grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
              {DESKTOP_FEATURES.map((feat) => (
                <article
                  key={feat.title}
                  className="rounded-[8px] border border-cream/25 p-6 space-y-1.5"
                >
                  <h3 className="font-headline text-[20px] leading-[28px] tracking-[-0.1px] font-semibold text-cream">
                    {feat.title}
                  </h3>
                  <p className="font-body text-[14px] leading-[20px] text-cream/80">
                    {feat.desc}
                  </p>
                </article>
              ))}
            </div>

            {/* Mobile 3-card compact stack matching Stitch mobile screenshot */}
            <div className="sm:hidden space-y-3">
              {MOBILE_FEATURES.map((feat) => (
                <article
                  key={feat.title}
                  className="rounded-[6px] border border-cream/25 p-4 space-y-1"
                >
                  <h3 className="font-headline text-[20px] leading-[26px] font-semibold text-cream">
                    {feat.title}
                  </h3>
                  <p className="font-body text-[14px] leading-[20px] text-cream/80">
                    {feat.desc}
                  </p>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* Authorized Roles */}
        <section id="for-schools" className="border-t border-ink/20 scroll-mt-16">
          <div className="max-w-[1200px] mx-auto px-4 lg:px-6 py-10 lg:py-[72px]">
            <div className="max-w-prose mb-5 lg:mb-8">
              <h2 className="font-headline text-[26px] leading-[32px] tracking-[-0.25px] lg:text-[36px] lg:leading-[44px] lg:tracking-[-0.5px] font-semibold text-ink">
                Authorized roles per school
              </h2>
              <p className="hidden sm:block font-body text-[16px] text-ink/80 mt-1.5">
                Invite-only access keeps each school’s workspace, staff, and student records separate.
              </p>
            </div>

            <div className="hidden sm:grid sm:grid-cols-2 lg:grid-cols-4 gap-6">
              {ROLES.map((role) => (
                <article
                  key={role.title}
                  className="rounded-[8px] border border-ink p-6 space-y-1.5 bg-cream"
                >
                  <h3 className="font-headline text-[20px] leading-[28px] tracking-[-0.1px] font-semibold text-ink">
                    {role.title}
                  </h3>
                  <p className="font-body text-[14px] leading-[20px] text-ink/85">
                    {role.desc}
                  </p>
                </article>
              ))}
            </div>

            <div className="sm:hidden space-y-3">
              <article className="rounded-[6px] border border-ink p-4 space-y-1">
                <h3 className="font-headline text-[20px] leading-[26px] font-semibold text-ink">
                  Platform Owner
                </h3>
                <p className="font-body text-[14px] leading-[20px] text-ink/85">
                  Creates schools, authorizes Principals, and reviews platform audit logs.
                </p>
              </article>
              <article className="rounded-[6px] border border-ink p-4 space-y-1">
                <h3 className="font-headline text-[20px] leading-[26px] font-semibold text-ink">
                  Principal
                </h3>
                <p className="font-body text-[14px] leading-[20px] text-ink/85">
                  Manages school settings, staff access, templates, ZIP backups, and audit logs.
                </p>
              </article>
              <article className="rounded-[6px] border border-ink p-4 space-y-1">
                <h3 className="font-headline text-[20px] leading-[26px] font-semibold text-ink">
                  Clerk &amp; Class Teacher
                </h3>
                <p className="font-body text-[14px] leading-[20px] text-ink/85">
                  Clerks manage records and printing; Class Teachers work with assigned classes and divisions.
                </p>
              </article>
            </div>
          </div>
        </section>

        {/* FAQ */}
        <section className="border-t border-ink/20">
          <div className="max-w-[1200px] mx-auto px-4 lg:px-6 py-10 lg:py-[72px] grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-8">
            <div className="lg:col-span-4">
              <h2 className="font-headline text-[26px] leading-[32px] tracking-[-0.25px] lg:text-[36px] lg:leading-[44px] lg:tracking-[-0.5px] font-semibold text-ink">
                Common questions
              </h2>
            </div>
            <div className="lg:col-span-8 divide-y divide-ink border-y border-ink">
              {FAQS.map((item) => (
                <details key={item.q} className="group py-1.5">
                  <summary className="py-2 min-h-[44px] flex items-center justify-between gap-4 cursor-pointer list-none font-title text-[16px] leading-[24px] font-semibold text-ink [&::-webkit-details-marker]:hidden">
                    <span>{item.q}</span>
                    <ChevronDown
                      className="h-4 w-4 shrink-0 text-ink transition-transform duration-[120ms] group-open:rotate-180"
                      aria-hidden="true"
                    />
                  </summary>
                  <p className="pb-3 font-body text-[14px] sm:text-[16px] leading-[22px] sm:leading-[24px] text-ink/85">
                    {item.a}
                  </p>
                </details>
              ))}
            </div>
          </div>
        </section>

        {/* Quiet Final CTA */}
        <section className="border-t border-ink/20">
          <div className="max-w-[1200px] mx-auto px-4 lg:px-6 py-8 lg:py-12 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-4">
            <div>
              <h2 className="font-headline text-[24px] leading-[32px] tracking-[-0.2px] font-semibold text-ink">
                <span className="sm:hidden">Open your school workspace</span>
                <span className="hidden sm:inline">Ready to open your school workspace?</span>
              </h2>
              <p className="hidden sm:block font-body text-[16px] text-ink/80 mt-1">
                Sign in with your authorized school account.
              </p>
            </div>
            <Link
              to={authDestination}
              className="min-h-[44px] px-8 py-2.5 rounded-[6px] bg-ink text-cream font-label text-[15px] font-semibold inline-flex items-center justify-center hover:opacity-90 transition-opacity duration-[120ms] ease-out shrink-0"
            >
              {authLabel}
            </Link>
          </div>
        </section>
      </main>

      <footer className="border-t border-ink/20">
        <div className="max-w-[1200px] mx-auto px-4 lg:px-6 py-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <span className="font-headline text-[16px] font-semibold text-ink">
            GuruTrack
          </span>
          <nav
            className="flex flex-wrap items-center gap-4 sm:gap-6 font-label text-[13px] font-semibold text-ink"
            aria-label="Legal"
          >
            <Link to="/privacy" className="hover:underline rounded">
              Privacy Policy
            </Link>
            <Link to="/terms" className="hover:underline rounded">
              Terms
            </Link>
            <Link to="/cookies" className="hover:underline rounded">
              Cookie Policy
            </Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}
