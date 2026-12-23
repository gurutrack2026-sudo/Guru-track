import { LegalLayout } from '../components/LegalLayout';

export function CookiePolicyPage() {
  return (
    <LegalLayout
      title="Cookie Policy (Draft)"
      subtitle="Inventory of cookies and browser storage technologies actually used by the current Identicard application. No analytics or advertising trackers are installed."
    >
      <section className="space-y-2">
        <h2 className="text-lg font-bold text-zinc-900">1. Summary</h2>
        <p>
          Identicard uses <strong>only strictly necessary authentication technology</strong> to
          maintain a signed-in session for authorized staff. We do <strong>not</strong> use
          advertising cookies, analytics trackers, session-replay scripts, social media pixels,
          or behavioral monitoring tools.
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-bold text-zinc-900">2. Cookies &amp; Browser Technologies Used</h2>
        <div className="overflow-x-auto border border-zinc-200 rounded-xl">
          <table className="min-w-full divide-y divide-zinc-200 text-xs sm:text-sm">
            <thead className="bg-stone-50 text-left font-semibold text-zinc-800">
              <tr>
                <th className="px-4 py-2.5">Name / Technology</th>
                <th className="px-4 py-2.5">Category</th>
                <th className="px-4 py-2.5">Purpose</th>
                <th className="px-4 py-2.5">Storage &amp; Duration</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              <tr>
                <td className="px-4 py-2.5 font-mono text-xs font-semibold text-zinc-900">
                  identicard_sid
                </td>
                <td className="px-4 py-2.5">Strictly Necessary (HTTP Cookie)</td>
                <td className="px-4 py-2.5">
                  Authenticates signed-in staff sessions securely. Contains an opaque random
                  identifier (hashed server-side). Configured as <code>HttpOnly</code>,{' '}
                  <code>Secure</code> over HTTPS/production, and <code>SameSite</code> (default{' '}
                  <code>Lax</code>; operator-configurable).
                </td>
                <td className="px-4 py-2.5">
                  Cleared on logout, account disable, password reset, idle expiry (default 30 min),
                  or absolute session limit (default 12 hours).
                </td>
              </tr>
              <tr>
                <td className="px-4 py-2.5 font-medium text-zinc-900">
                  CSRF Token (React Memory)
                </td>
                <td className="px-4 py-2.5">Strictly Necessary (In-Memory)</td>
                <td className="px-4 py-2.5">
                  Protects state-changing API requests against cross-site request forgery. Not
                  stored in cookies or <code>localStorage</code>.
                </td>
                <td className="px-4 py-2.5">Cleared when the page reloads, tab closes, or user logs out.</td>
              </tr>
              <tr>
                <td className="px-4 py-2.5 font-medium text-zinc-900">
                  Temporary Object URLs (<code>blob:</code>)
                </td>
                <td className="px-4 py-2.5">Functional (In-Memory)</td>
                <td className="px-4 py-2.5">
                  Previews cropped student photos and triggers PDF/ZIP/template downloads in the
                  browser without sending extra server copies.
                </td>
                <td className="px-4 py-2.5">Revoked shortly after use or when closing the tab.</td>
              </tr>
              <tr>
                <td className="px-4 py-2.5 font-medium text-zinc-900">
                  ONNX Model Cache (optional, browser cache)
                </td>
                <td className="px-4 py-2.5">Functional (Only if AI BG Removal is used)</td>
                <td className="px-4 py-2.5">
                  When a staff member triggers client-side background removal in Passport Photo
                  Studio, the browser fetches open model assets from{' '}
                  <code>staticimgly.com</code> and may cache them locally for performance. No
                  student personal data or photos are placed in this cache.
                </td>
                <td className="px-4 py-2.5">Controlled by your browser cache settings; clearable anytime.</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-bold text-zinc-900">3. No Optional / Tracking Cookies</h2>
        <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-4 text-xs sm:text-sm text-emerald-950">
          <strong>Current preference status:</strong> Only strictly necessary authentication
          cookies are active. There are <strong>zero optional analytics or advertising cookies</strong>{' '}
          to opt out of. Long-lived authentication tokens are <strong>not</strong> stored in{' '}
          <code>localStorage</code>.
        </div>
        <p>
          If optional analytics, performance telemetry, or third-party cookies are ever added
          in the future, this policy will be updated and appropriate consent/preference
          controls required by applicable law will be implemented prior to loading them.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-bold text-zinc-900">4. Managing Cookies in Your Browser</h2>
        <p>
          You can clear or block cookies through your browser settings. Blocking the{' '}
          <code>identicard_sid</code> cookie will prevent signing in to the staff portal. Note
          that public pages (Home, Privacy Policy, Terms &amp; Conditions, Cookie Policy) remain
          accessible without cookies.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-bold text-zinc-900">5. Contact</h2>
        <p>
          Questions regarding this Cookie Policy can be sent to{' '}
          <strong>[PRIVACY CONTACT EMAIL]</strong> or <strong>[GRIEVANCE CONTACT]</strong> at{' '}
          <strong>[LEGAL ENTITY NAME]</strong>, <strong>[REGISTERED ADDRESS]</strong>.
        </p>
      </section>
    </LegalLayout>
  );
}
