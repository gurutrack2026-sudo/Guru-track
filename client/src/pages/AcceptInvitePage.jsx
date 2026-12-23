import { useEffect, useState } from 'react';
import { Link, useSearchParams, useNavigate } from 'react-router-dom';
import { IdCard, CheckCircle2, Loader2 } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { AlertBanner, LoadingState } from '../components/StatusFeedback';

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
    <div className="min-h-screen bg-stone-50 flex flex-col justify-center py-10 px-4">
      <div className="sm:mx-auto sm:w-full sm:max-w-md text-center">
        <div className="mx-auto h-12 w-12 rounded-xl bg-emerald-600 text-white flex items-center justify-center">
          <IdCard className="h-7 w-7" />
        </div>
        <h1 className="mt-4 text-2xl font-bold text-zinc-900">
          Accept Staff Invitation
        </h1>
        <p className="mt-1 text-sm text-zinc-600">
          Complete your Identicard account setup
        </p>
      </div>

      <div className="mt-7 sm:mx-auto sm:w-full sm:max-w-md">
        <div className="bg-white py-8 px-6 shadow-sm border border-zinc-200 rounded-2xl sm:px-8">
          {loading ? (
            <LoadingState message="Verifying invitation..." />
          ) : !invite ? (
            <div className="space-y-4">
              <AlertBanner type="error" message={error} />
              <Link
                to="/login"
                className="block text-center text-sm font-medium text-emerald-700 hover:underline"
              >
                Return to Sign In
              </Link>
            </div>
          ) : (
            <form onSubmit={handleAccept} className="space-y-4">
              <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-4 text-sm space-y-1">
                <p className="font-semibold text-emerald-950">{invite.schoolName}</p>
                <p className="text-emerald-800 text-xs">
                  Role: <span className="font-semibold">{invite.role}</span> • Email:{' '}
                  <span className="font-semibold">{invite.email}</span>
                </p>
              </div>

              {error && <AlertBanner type="error" message={error} onClose={() => setError('')} />}

              <div>
                <label className="block text-sm font-medium text-zinc-800 mb-1">
                  Full Name
                </label>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-lg border border-zinc-300 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-zinc-800 mb-1">
                  Create Password (min 8 characters)
                </label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-lg border border-zinc-300 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-zinc-800 mb-1">
                  Confirm Password
                </label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-lg border border-zinc-300 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg bg-emerald-600 text-white text-sm font-semibold hover:bg-emerald-700 disabled:opacity-60"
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
