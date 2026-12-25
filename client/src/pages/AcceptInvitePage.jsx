import { useEffect, useState } from 'react';
import { Link, useSearchParams, useNavigate } from 'react-router-dom';
import { CheckCircle2, Loader2 } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { AlertBanner, LoadingState } from '../components/StatusFeedback';
import { GuruTrackLogo } from '../components/GuruTrackLogo';

export function AcceptInvitePage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { acceptInviteSession } = useAuth();
  const token = searchParams.get('token') || '';

  const [invite, setInvite] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [fullName, setFullName] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!token) {
      setError('Missing invitation token.');
      setLoading(false);
      return;
    }
    apiRequest(`/api/auth/invites/verify?token=${encodeURIComponent(token)}`)
      .then((data) => {
        setInvite(data.invitation);
        setFullName(data.invitation.fullName || '');
      })
      .catch((err) => setError(err.message || 'Invalid or expired invitation.'))
      .finally(() => setLoading(false));
  }, [token]);

  const handleAccept = async (e) => {
    e.preventDefault();
    setError('');
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    setSubmitting(true);
    try {
      const data = await apiRequest('/api/auth/invites/accept', {
        method: 'POST',
        body: { token, fullName, password },
      });
      acceptInviteSession(data);
      navigate(data.user?.role === 'SUPER_ADMIN' ? '/super-admin' : '/dashboard');
    } catch (err) {
      setError(err.message || 'Could not accept invitation.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-cream flex flex-col justify-center py-10 px-4">
      <div className="sm:mx-auto sm:w-full sm:max-w-md text-center">
        <div className="mx-auto flex justify-center">
          <GuruTrackLogo size={44} />
        </div>
        <h1 className="mt-4 text-2xl font-bold text-ink">
          Accept Staff Invitation
        </h1>
        <p className="mt-1 text-sm text-ink/75">
          Complete your GuruTrack account setup
        </p>
      </div>

      <div className="mt-7 sm:mx-auto sm:w-full sm:max-w-md">
        <div className="bg-cream py-8 px-6 shadow-sm border border-ink/20 rounded-2xl sm:px-8">
          {loading ? (
            <LoadingState message="Verifying invitation..." />
          ) : !invite ? (
            <div className="space-y-4">
              <AlertBanner type="error" message={error} />
              <Link
                to="/login"
                className="block text-center text-sm font-medium text-ink hover:underline"
              >
                Return to Sign In
              </Link>
            </div>
          ) : (
            <form onSubmit={handleAccept} className="space-y-4">
              <div className="bg-ink/5 border border-ink/30 rounded-xl p-4 text-sm space-y-1">
                <p className="font-semibold text-ink">{invite.schoolName}</p>
                <p className="text-ink text-xs">
                  Role: <span className="font-semibold">{invite.role}</span> • Email:{' '}
                  <span className="font-semibold">{invite.email}</span>
                </p>
              </div>

              {error && <AlertBanner type="error" message={error} onClose={() => setError('')} />}

              <div>
                <label className="block text-sm font-medium text-ink/90 mb-1">
                  Full Name
                </label>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-lg border border-ink/35 text-sm focus:outline-none focus:ring-2 focus:ring-ink"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-ink/90 mb-1">
                  Create Password (min 8 characters)
                </label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-lg border border-ink/35 text-sm focus:outline-none focus:ring-2 focus:ring-ink"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-ink/90 mb-1">
                  Confirm Password
                </label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-lg border border-ink/35 text-sm focus:outline-none focus:ring-2 focus:ring-ink"
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg bg-ink text-cream text-sm font-semibold hover:bg-ink disabled:opacity-60"
              >
                {submitting ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <CheckCircle2 className="h-4 w-4" />
                )}
                Activate Account & Sign In
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
