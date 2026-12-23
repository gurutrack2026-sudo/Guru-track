import { LegalLayout } from '../components/LegalLayout';

export function TermsPage() {
  return (
    <LegalLayout
      title="Terms and Conditions (Draft)"
      subtitle="Draft terms governing authorized use of the Identicard school ID-card management portal. Review with qualified legal counsel and replace bracketed placeholders before production deployment."
    >
      <section className="space-y-2">
        <h2 className="text-lg font-bold text-zinc-900">1. Acceptance &amp; Scope</h2>
        <p>
          These draft Terms govern access to and use of the Identicard application operated by{' '}
          <strong>[LEGAL ENTITY NAME]</strong> (<strong>[REGISTERED ADDRESS]</strong>). By
          accessing an authorized account, the participating school and its authorized staff
          agree to follow these Terms and applicable laws.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-bold text-zinc-900">2. Account Access &amp; Invitations</h2>
        <ul className="list-disc pl-5 space-y-1.5">
          <li>Public self-registration for school or administrator accounts is disabled.</li>
          <li>
            Accounts are provisioned exclusively through administrator creation or single-use,
            expiring invitation links issued by an authorized Platform Super Admin (for
            Principals) or Principal (for Clerks and Class Teachers).
          </li>
          <li>
            Users must keep passwords confidential, never share login credentials, and sign out
            after using shared devices. Sessions automatically expire after idle and maximum
            duration limits configured on the server.
          </li>
        </ul>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-bold text-zinc-900">3. Authorized Use &amp; Restrictions</h2>
        <p>Users may access Identicard only within their assigned school and role permissions. Users must not:</p>
        <ul className="list-disc pl-5 space-y-1.5">
          <li>Attempt to view, alter, export, or download records belonging to another school or unassigned class.</li>
          <li>Bypass authentication, CSRF protections, rate limits, file validation, or incomplete-card print checks.</li>
          <li>Upload malicious files, executable payloads, unlawful content, or images they are not authorized to process.</li>
          <li>Assign themselves elevated privileges or create accounts outside authorized workflows.</li>
          <li>Scrape, resell, reverse-engineer, or disrupt service availability.</li>
        </ul>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-bold text-zinc-900">4. Responsibility for Uploaded Information</h2>
        <p>
          Each participating school is responsible for the accuracy, completeness, and
          lawfulness of student records, contact details, school logos, template assets, and
          student photos uploaded by its staff. Schools must confirm they have the necessary
          authority, privacy notices, and verifiable parental/guardian consents required under
          applicable Indian law before uploading children&apos;s data.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-bold text-zinc-900">5. Data Export &amp; Account Closure</h2>
        <ul className="list-disc pl-5 space-y-1.5">
          <li>
            Authorized Principals may export a point-in-time ZIP backup containing their
            school&apos;s profile, classes, student records, templates, and stored photos
            (excluding password hashes and server secrets). Each ZIP is a snapshot and must be
            safeguarded securely after download.
          </li>
          <li>
            To request school account closure or post-closure erasure of stored records, the
            authorized school representative must contact <strong>[PRIVACY CONTACT EMAIL]</strong>.
            Retention following closure is subject to <strong>[DATA RETENTION PERIOD]</strong>{' '}
            and applicable legal obligations.
          </li>
        </ul>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-bold text-zinc-900">6. Suspension &amp; Deactivation</h2>
        <p>
          Access for a user account or school workspace may be disabled or suspended where:
          requested by the school&apos;s Principal or authorized administrator; credentials are
          suspected of compromise; unauthorized access, abuse, or repeated violations of these
          Terms are detected; or required to comply with applicable law. Disabling an account
          or deactivating a school revokes active server-side sessions.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-bold text-zinc-900">7. Disclaimers &amp; Liability</h2>
        <p>
          This software is provided as-is pending formal commercial and legal review. We do not
          guarantee uninterrupted uptime or error-free background removal output; staff must
          review card previews and processed photos before printing. Liability limits,
          governing law, and dispute-resolution clauses must be added by legal counsel before
          commercial deployment.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-bold text-zinc-900">8. Contact Details</h2>
        <ul className="list-disc pl-5 space-y-1">
          <li>Operator: <strong>[LEGAL ENTITY NAME]</strong></li>
          <li>Address: <strong>[REGISTERED ADDRESS]</strong></li>
          <li>Privacy / Account Requests: <strong>[PRIVACY CONTACT EMAIL]</strong></li>
          <li>Grievance Contact: <strong>[GRIEVANCE CONTACT]</strong></li>
          <li>Subprocessors / Hosting: <strong>[HOSTING AND SUBPROCESSORS]</strong></li>
        </ul>
      </section>
    </LegalLayout>
  );
}
