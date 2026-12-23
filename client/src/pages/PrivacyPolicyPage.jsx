import { LegalLayout } from '../components/LegalLayout';

export function PrivacyPolicyPage() {
  return (
    <LegalLayout
      title="Privacy Policy (Draft)"
      subtitle="Draft privacy notice describing how the current Identicard application handles school, staff, and student personal data. Review with qualified legal counsel and replace all bracketed placeholders before production deployment."
    >
      <section className="space-y-2">
        <h2 className="text-lg font-bold text-zinc-900">1. Overview &amp; Regulatory Context</h2>
        <p>
          Identicard is a student ID-card management web application operated by{' '}
          <strong>[LEGAL ENTITY NAME]</strong>, located at{' '}
          <strong>[REGISTERED ADDRESS]</strong>. Because schools use Identicard to process
          information about students (many of whom are children under 18 years of age), access
          is restricted to authorized, invited staff accounts.
        </p>
        <p>
          This draft is written with reference to India&apos;s{' '}
          <strong>Digital Personal Data Protection (DPDP) Act, 2023</strong> and the{' '}
          <strong>Digital Personal Data Protection (DPDP) Rules, 2025</strong> (notified by
          MeitY on November 13, 2025, with phased commencement timelines extending through
          May 13, 2027 for core operational obligations). This draft does{' '}
          <strong>not</strong> certify or guarantee legal compliance; qualified legal review
          is required before relying on it.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-bold text-zinc-900">2. Personal Data Collected &amp; Purposes</h2>
        <p>The current implementation collects and stores only the categories below:</p>
        <ul className="list-disc pl-5 space-y-1.5">
          <li>
            <strong>Student records</strong> (entered or imported by authorized school staff):
            full name, admission number, date of birth, blood group, residential address,
            parent/guardian mobile number, class/standard, division, roll number, academic
            year, card readiness status, and archive status. <em>Purpose:</em> preparing,
            previewing, validating, and generating school ID cards and authorized school backups.
          </li>
          <li>
            <strong>Student portrait photos:</strong> original cropped portrait and optional
            background-removed white-background portrait (EXIF/GPS metadata is stripped on
            server-side image normalization). <em>Purpose:</em> printing student ID cards.
          </li>
          <li>
            <strong>School staff &amp; administrator accounts:</strong> full name, normalized
            email address, salted Argon2id password hash (plain-text passwords are never stored
            or logged), assigned role, assigned classes/divisions (for Class Teachers), account
            status, and last sign-in timestamp. <em>Purpose:</em> authenticating authorized
            staff and enforcing role and school access boundaries.
          </li>
          <li>
            <strong>Sessions &amp; security records:</strong> opaque session token hash (stored
            server-side in MongoDB; delivered via HttpOnly cookie), per-session CSRF token,
            short hash prefix of client IP address, truncated browser user agent, and
            rate-limit buckets. <em>Purpose:</em> maintaining secure sessions, preventing
            abuse, and enabling logout/revocation.
          </li>
          <li>
            <strong>Audit logs:</strong> action type, actor role, school scope, entity
            reference, masked identifier, summary text, and timestamp. Passwords, tokens, full
            student records, and photo bytes are excluded from audit logs.
          </li>
        </ul>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-bold text-zinc-900">3. Children&apos;s Personal Data</h2>
        <p>
          Under Section 9 of the DPDP Act, 2023, processing personal data of individuals under
          18 requires verifiable consent of a parent or lawful guardian, and tracking,
          behavioral monitoring, or targeted advertising directed at children is prohibited
          (subject to limited statutory exemptions such as the Fourth Schedule of the DPDP
          Rules, 2025 for educational institutions conducting educational activities or safety
          measures).
        </p>
        <p>
          Identicard does <strong>not</strong> run advertising, analytics, behavioral
          tracking, or profiling on students or staff. An automated parent-consent capture
          workflow is <strong>planned</strong> and not yet built into this application; schools
          must obtain and maintain any required parental/guardian consents offline or through
          approved school processes, as advised by legal counsel.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-bold text-zinc-900">4. Who Can Access Student Information</h2>
        <div className="overflow-x-auto border border-zinc-200 rounded-xl">
          <table className="min-w-full divide-y divide-zinc-200 text-xs sm:text-sm">
            <thead className="bg-stone-50 text-left font-semibold text-zinc-800">
              <tr>
                <th className="px-4 py-2.5">Role</th>
                <th className="px-4 py-2.5">Scope of Access</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              <tr>
                <td className="px-4 py-2.5 font-semibold text-zinc-900">Platform Super Admin</td>
                <td className="px-4 py-2.5">
                  Platform-level school creation, status management, Principal authorization/invites, and platform audit logs. Does not use student-record APIs for other schools without a valid school context.
                </td>
              </tr>
              <tr>
                <td className="px-4 py-2.5 font-semibold text-zinc-900">Principal</td>
                <td className="px-4 py-2.5">
                  Own school only: student records, photos, classes, templates, PDFs, staff management, school settings, ZIP backup export, and school-scoped audit logs.
                </td>
              </tr>
              <tr>
                <td className="px-4 py-2.5 font-semibold text-zinc-900">Clerk</td>
                <td className="px-4 py-2.5">
                  Own school only: student records, photos, bulk import, classes, card templates, preview, and PDF export. No access to staff management, ZIP backups, or audit logs.
                </td>
              </tr>
              <tr>
                <td className="px-4 py-2.5 font-semibold text-zinc-900">Class Teacher</td>
                <td className="px-4 py-2.5">
                  Own school and assigned class(es)/division(s) only: student records, photos, bulk import, preview, and PDF export for assigned classes.
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-bold text-zinc-900">5. Storage, Retention, Export, Correction &amp; Deletion</h2>
        <ul className="list-disc pl-5 space-y-1.5">
          <li>
            <strong>Storage:</strong> Structured records reside in MongoDB (local or MongoDB
            Atlas as configured). Student photos, school logos, and template backgrounds are
            stored in MongoDB GridFS by default or in a private Cloudflare R2 bucket when
            configured, accessed via short-lived signed URLs or authenticated session checks.
          </li>
          <li>
            <strong>Retention:</strong> Active retention schedule to be confirmed by the owner
            and participating schools: <strong>[DATA RETENTION PERIOD]</strong>. Note: under
            Rule 6 of the DPDP Rules, 2025 (effective May 13, 2027), relevant access logs are
            expected to be retained for at least one year for security investigations unless
            other law requires longer. No automatic hard-deletion TTL is currently applied to
            student records or audit logs.
          </li>
          <li>
            <strong>Export:</strong> Principals can export a point-in-time ZIP backup of their
            school&apos;s classes, students, templates, and photos (excluding password hashes
            and server secrets).
          </li>
          <li>
            <strong>Correction &amp; Deletion:</strong> Authorized staff can correct student
            fields, revert or replace photos, and archive/restore student records. Automated
            self-service hard deletion is not currently implemented; erasure requests must be
            submitted to the school or <strong>[PRIVACY CONTACT EMAIL]</strong>.
          </li>
        </ul>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-bold text-zinc-900">6. Hosting &amp; Service Providers</h2>
        <p>
          Final verified production providers and regions must be inserted here before launch:{' '}
          <strong>[HOSTING AND SUBPROCESSORS]</strong>.
        </p>
        <p>The codebase supports the following optional or deployment integrations:</p>
        <ul className="list-disc pl-5 space-y-1">
          <li>Database: MongoDB / MongoDB Atlas (as configured via <code>MONGODB_URI</code>).</li>
          <li>File storage: MongoDB GridFS (default) or Cloudflare R2 private bucket (optional).</li>
          <li>Email delivery: Operator-configured SMTP server (optional).</li>
          <li>
            Background removal: Browser-side <code>@imgly/background-removal</code> downloads
            ONNX/WASM model assets from <code>staticimgly.com</code> when invoked (photos are
            processed locally in the browser). Server-side <code>remove.bg</code> API is used
            only if the operator sets <code>REMOVE_BG_API_KEY</code>.
          </li>
          <li>Hosting platforms referenced in project docs: Render (API) and Vercel (frontend).</li>
        </ul>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-bold text-zinc-900">7. Security Safeguards &amp; Incident Reporting</h2>
        <p>
          The application implements technical controls including Argon2id password hashing,
          HttpOnly session cookies with idle/absolute expiration and revocation, CSRF checks,
          MongoDB-backed rate limits, server-side role/tenant isolation, upload signature
          validation, and security headers. No online system is immune from all risks; we do
          not claim the service is &ldquo;100% secure&rdquo;.
        </p>
        <p>
          Under Rule 7 of the DPDP Rules, 2025 (effective May 13, 2027), personal data breaches
          carry obligations to notify affected individuals and furnish details to the Data
          Protection Board of India within prescribed timelines (including 72 hours for the
          detailed intimation). Operational incident-response procedures must be established
          by <strong>[LEGAL ENTITY NAME]</strong> prior to production use.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-bold text-zinc-900">8. School &amp; Service-Provider Responsibilities</h2>
        <p>
          Participating schools and <strong>[LEGAL ENTITY NAME]</strong> must confirm their
          exact legal classifications (such as Data Fiduciary and Data Processor roles) and
          execute appropriate written data-processing agreements with qualified counsel. In
          operational terms:
        </p>
        <ul className="list-disc pl-5 space-y-1">
          <li>
            <strong>Participating Schools</strong> decide which students and staff are entered,
            verify data accuracy, manage class assignments and staff access promptly, provide
            required notices and obtain required parental consents, and handle institutional
            retention and deletion decisions.
          </li>
          <li>
            <strong>Identicard Operator</strong> maintains the application infrastructure,
            configures hosting, secrets, backups, and security updates, and supports schools
            with access, export, and verified erasure requests.
          </li>
        </ul>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-bold text-zinc-900">9. Contact, Grievances &amp; Policy Updates</h2>
        <p>
          For privacy questions, access/correction/erasure requests, or complaints, contact:
        </p>
        <ul className="list-disc pl-5 space-y-1">
          <li>Privacy Contact: <strong>[PRIVACY CONTACT EMAIL]</strong></li>
          <li>Grievance Officer / Contact: <strong>[GRIEVANCE CONTACT]</strong></li>
          <li>Registered Address: <strong>[REGISTERED ADDRESS]</strong></li>
        </ul>
        <p>
          Where a grievance remains unresolved, individuals may exercise any applicable right
          to escalate a complaint to the <strong>Data Protection Board of India</strong> in
          accordance with the DPDP Act, 2023 and Rules. Notices in Indian languages listed in
          the Eighth Schedule should be provided upon request as required by applicable rules.
        </p>
        <p>
          Material updates to this policy will be reflected by updating{' '}
          <strong>[POLICY EFFECTIVE DATE]</strong> on this page and notifying authorized school
          administrators via the contact channel registered for their school.
        </p>
      </section>
    </LegalLayout>
  );
}
