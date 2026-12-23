import { Link } from 'react-router-dom';
import {
  Users,
  Camera,
  Palette,
  Printer,
  Upload,
  ArchiveRestore,
  Shield,
  Lock,
  ArrowRight,
  CheckCircle2,
  Clock,
  Mail,
  Building2,
} from 'lucide-react';
import { PublicSiteHeader, PublicSiteFooter } from '../components/LegalLayout';
import { useAuth } from '../context/AuthContext';

const IMPLEMENTED_FEATURES = [
  {
    icon: Users,
    title: 'Student Records Management',
    desc: 'Add, edit, search, filter by class, division, academic year, or readiness status, and archive or restore student records with duplicate admission-number checks.',
  },
  {
    icon: Camera,
    title: 'Passport Photo Studio',
    desc: 'Capture portraits via camera or upload JPG/PNG/WebP images, frame with a 35 × 45 mm passport crop guide, run optional background removal, and revert to the original photo anytime.',
  },
  {
    icon: Upload,
    title: 'Bulk Spreadsheet & Photo ZIP Import',
    desc: 'Upload .xlsx or .csv student lists with column mapping alongside a matched photo ZIP. Validation checks required fields, duplicates, class permissions, and missing photos before import.',
  },
  {
    icon: Palette,
    title: 'Card Templates & Designer',
    desc: 'Start with 3 built-in templates or customize element positions, fonts, colors, CR80 Landscape/Portrait/Badge sizes, safe margins, and custom front/back backgrounds.',
  },
  {
    icon: Printer,
    title: 'Live Preview & PDF Printing',
    desc: 'Preview front and back sides before printing. Download individual student front/back PDFs or class-wise grid PDFs. Incomplete records are automatically blocked until fixed.',
  },
  {
    icon: ArchiveRestore,
    title: 'Principal ZIP Backups & Audit Logs',
    desc: 'Authorized Principals can download point-in-time school ZIP archives (excluding password hashes and server secrets) and inspect school-scoped audit activity logs.',
  },
];

const PLANNED_ITEMS = [
  'Multi-factor authentication (MFA) for privileged accounts.',
  'Automated verifiable parental consent workflow and parent notice records.',
  'Scheduled retention, automated erasure, and self-service deletion requests.',
  'In-app breach notification tracking and grievance ticket portal.',
  'Automated cloud backup scheduling and restore tools.',
];

const HOW_IT_WORKS = [
  {
    step: '1',
    title: 'Authorized School Setup',
    desc: 'A platform administrator provisions the school workspace and invites the Principal. The Principal configures classes, divisions, school logo, and invites Clerks and Class Teachers.',
  },
  {
    step: '2',
    title: 'Add Records & Photos',
    desc: 'Staff add students individually or via validated spreadsheet + ZIP import, and crop or capture passport-style portraits with optional white-background processing.',
  },
  {
    step: '3',
    title: 'Design, Preview & Print',
    desc: 'Customize the active card template, verify every student card is complete in live preview, and export print-ready single or class-wise grid PDFs.',
  },
];

export function LandingPage() {
  const { user } = useAuth();
  const loginDestination = user
    ? user.role === 'SUPER_ADMIN'
      ? '/super-admin'
      : '/dashboard'
    : '/login';

  return (
    <div className="min-h-screen flex flex-col bg-stone-50 text-zinc-900">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:px-4 focus:py-2 focus:rounded-lg focus:bg-emerald-700 focus:text-white focus:text-sm focus:font-semibold"
      >
        Skip to main content
      </a>

      <PublicSiteHeader />

      <main id="main-content" className="flex-1">
        {/* Hero */}
        <section className="bg-white border-b border-zinc-200">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 py-16 sm:py-24 grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
            <div className="lg:col-span-7 space-y-6">
              <p className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-semibold">
                <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                Invite-only workspace for authorized school staff
              </p>

              <h1 className="text-3xl sm:text-5xl font-bold tracking-tight text-zinc-900 leading-tight">
                Organize student records and print-ready ID cards in one workspace.
              </h1>

              <p className="text-base sm:text-lg text-zinc-600 leading-relaxed max-w-2xl">
                Identicard helps schools collect student information, prepare passport-sized
                photos, customize front-and-back card templates, verify completeness, and
                export single or class-wise PDFs — with role-based access limited to each
                authorized school and assigned class.
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <Link
                  to={loginDestination}
                  className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-emerald-600 text-white text-sm font-semibold hover:bg-emerald-700 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2"
                >
                  {user ? 'Open Workspace' : 'Staff Login'}
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
                <a
                  href="#features"
                  className="inline-flex items-center gap-2 px-5 py-3 rounded-xl border border-zinc-300 bg-white text-zinc-800 text-sm font-semibold hover:bg-stone-50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2"
                >
                  Explore Features
                </a>
              </div>

              <p className="text-xs text-zinc-500">
                Public self-registration is disabled. Student records, photos, and school details are never shown publicly.
              </p>
            </div>

            <div className="lg:col-span-5">
              <div className="bg-stone-50 border border-zinc-200 rounded-2xl p-6 space-y-4 shadow-xs">
                <div className="flex items-center justify-between border-b border-zinc-200 pb-3">
                  <span className="text-xs font-bold uppercase tracking-wider text-zinc-600">
                    Illustrative Card Preview
                  </span>
                  <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-amber-100 text-amber-900">
                    Sample Only
                  </span>
                </div>

                <div className="bg-white border border-zinc-200 rounded-xl p-4 shadow-xs space-y-3">
                  <div className="h-9 rounded-lg bg-emerald-600 px-3 flex items-center justify-between text-white">
                    <span className="text-xs font-bold tracking-wide">[YOUR SCHOOL NAME]</span>
                    <span className="text-[10px] font-medium opacity-90">ID Card</span>
                  </div>
                  <div className="flex items-center gap-4">
                    <div
                      className="h-24 w-20 rounded-lg border-2 border-dashed border-zinc-300 bg-stone-100 flex items-center justify-center text-[10px] font-medium text-zinc-500 text-center px-1 shrink-0"
                      aria-hidden="true"
                    >
                      Passport Photo
                    </div>
                    <div className="space-y-1.5 text-xs text-zinc-600 flex-1">
                      <p className="font-bold text-zinc-900 text-sm">[Student Name]</p>
                      <p>Class / Div: Standard — Div</p>
                      <p>Admission No: [ADM-000]</p>
                      <p>Blood Group: [O+]</p>
                      <p>Contact: [Parent Mobile]</p>
                    </div>
                  </div>
                </div>

                <p className="text-[11px] text-zinc-500 leading-relaxed">
                  No real student or school data is shown on this landing page. Actual cards render only inside authenticated school sessions.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Benefits for Schools and Staff */}
        <section className="max-w-6xl mx-auto px-4 sm:px-6 py-14 sm:py-16">
          <div className="max-w-2xl mb-8">
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-zinc-900">
              Built for school teams managing student records responsibly
            </h2>
            <p className="text-sm sm:text-base text-zinc-600 mt-2">
              Separate permissions keep everyday ID-card preparation practical while limiting access to student information.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            <div className="bg-white border border-zinc-200 rounded-xl p-5 space-y-2">
              <Shield className="h-5 w-5 text-emerald-700" aria-hidden="true" />
              <h3 className="text-base font-bold text-zinc-900">Role-Scoped Access</h3>
              <p className="text-sm text-zinc-600 leading-relaxed">
                Principals oversee their own school, Clerks handle school-wide records and card setup, and Class Teachers only see their assigned classes and divisions.
              </p>
            </div>
            <div className="bg-white border border-zinc-200 rounded-xl p-5 space-y-2">
              <CheckCircle2 className="h-5 w-5 text-emerald-700" aria-hidden="true" />
              <h3 className="text-base font-bold text-zinc-900">Fewer Print Errors</h3>
              <p className="text-sm text-zinc-600 leading-relaxed">
                Required fields and student photos are validated before bulk import commit and before individual or class-wise PDF exports are generated.
              </p>
            </div>
            <div className="bg-white border border-zinc-200 rounded-xl p-5 space-y-2">
              <Lock className="h-5 w-5 text-emerald-700" aria-hidden="true" />
              <h3 className="text-base font-bold text-zinc-900">Private Photo Storage</h3>
              <p className="text-sm text-zinc-600 leading-relaxed">
                Student photos are stored privately (MongoDB GridFS or private Cloudflare R2 bucket when configured) and served only through short-lived signed URLs or authenticated school checks.
              </p>
            </div>
          </div>
        </section>

        {/* How It Works */}
        <section id="how-it-works" className="bg-white border-y border-zinc-200 scroll-mt-20">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 py-14 sm:py-16">
            <div className="max-w-2xl mb-10">
              <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-zinc-900">
                How it works
              </h2>
              <p className="text-sm sm:text-base text-zinc-600 mt-2">
                Three steps from authorized school onboarding to print-ready PDF sheets.
              </p>
            </div>

            <ol className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {HOW_IT_WORKS.map((item) => (
                <li
                  key={item.step}
                  className="bg-stone-50 border border-zinc-200 rounded-xl p-6 space-y-3"
                >
                  <div className="h-9 w-9 rounded-lg bg-emerald-600 text-white font-bold text-sm flex items-center justify-center">
                    {item.step}
                  </div>
                  <h3 className="text-base font-bold text-zinc-900">{item.title}</h3>
                  <p className="text-sm text-zinc-600 leading-relaxed">{item.desc}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* Implemented Features & Planned Items */}
        <section id="features" className="max-w-6xl mx-auto px-4 sm:px-6 py-14 sm:py-16 scroll-mt-20">
          <div className="max-w-2xl mb-10">
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-zinc-900">
              Available features
            </h2>
            <p className="text-sm sm:text-base text-zinc-600 mt-2">
              Features currently implemented in this Identicard application.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {IMPLEMENTED_FEATURES.map((feat) => {
              const Icon = feat.icon;
              return (
                <div
                  key={feat.title}
                  className="bg-white border border-zinc-200 rounded-xl p-5 space-y-2.5"
                >
                  <div className="h-10 w-10 rounded-lg bg-emerald-50 text-emerald-700 flex items-center justify-center">
                    <Icon className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <h3 className="text-base font-bold text-zinc-900">{feat.title}</h3>
                  <p className="text-sm text-zinc-600 leading-relaxed">{feat.desc}</p>
                </div>
              );
            })}
          </div>

          <div className="mt-10 bg-amber-50/70 border border-amber-200 rounded-2xl p-6 space-y-3">
            <div className="flex items-center gap-2 text-amber-950 font-bold text-base">
              <Clock className="h-5 w-5 text-amber-700 shrink-0" aria-hidden="true" />
              Planned (Not Yet Implemented)
            </div>
            <p className="text-xs text-amber-900">
              The items below are not available in the current version and should not be assumed active until completed and verified:
            </p>
            <ul className="grid grid-cols-1 md:grid-cols-2 gap-2 text-sm text-amber-950 list-disc pl-5">
              {PLANNED_ITEMS.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </div>
        </section>

        {/* Contact Section */}
        <section id="contact" className="bg-white border-t border-zinc-200 scroll-mt-20">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 py-14 sm:py-16 grid grid-cols-1 md:grid-cols-2 gap-8 items-start">
            <div className="space-y-3">
              <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-zinc-900">
                Contact &amp; onboarding inquiries
              </h2>
              <p className="text-sm sm:text-base text-zinc-600 leading-relaxed">
                Identicard does not offer public self-signup for school administrator or staff
                accounts. Authorized onboarding and privacy inquiries can be directed to the
                contacts listed once finalized by the operator.
              </p>
            </div>

            <div className="bg-stone-50 border border-zinc-200 rounded-2xl p-6 space-y-4 text-sm">
              <div className="flex items-start gap-3">
                <Building2 className="h-4 w-4 text-emerald-700 mt-0.5 shrink-0" aria-hidden="true" />
                <div>
                  <p className="font-semibold text-zinc-900">Operator / Legal Entity</p>
                  <p className="text-zinc-600">[LEGAL ENTITY NAME]</p>
                  <p className="text-zinc-600">[REGISTERED ADDRESS]</p>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <Mail className="h-4 w-4 text-emerald-700 mt-0.5 shrink-0" aria-hidden="true" />
                <div>
                  <p className="font-semibold text-zinc-900">Privacy &amp; Support Contact</p>
                  <p className="text-zinc-600">Support / Onboarding: [SUPPORT CONTACT EMAIL]</p>
                  <p className="text-zinc-600">Privacy: [PRIVACY CONTACT EMAIL]</p>
                  <p className="text-zinc-600">Grievance Officer: [GRIEVANCE CONTACT]</p>
                </div>
              </div>
            </div>
          </div>
        </section>
      </main>

      <PublicSiteFooter />
    </div>
  );
}
