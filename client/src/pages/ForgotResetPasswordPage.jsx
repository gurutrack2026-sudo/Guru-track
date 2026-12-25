import { useState } from 'react';
import { Link, useSearchParams, useNavigate } from 'react-router-dom';
import { KeyRound, Mail, ArrowLeft, Loader2 } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { AlertBanner } from '../components/StatusFeedback';
import { GuruTrackLogo } from '../components/GuruTrackLogo';

export function ForgotResetPasswordPage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const urlToken = searchParams.get('token') || '';

  const [email, setEmail] = useState('');
  const [token, setToken] = useState(urlToken);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [demoResetInfo, setDemoResetInfo] = useState(null);

  const isResetMode = Boolean(urlToken);

  const handleRequestReset = async (e) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    setDemoResetInfo(null);
    setLoading(true);
    try {
      const data = await apiRequest('/api/auth/forgot-password', {
        method: 'POST',
        body: { email },
      });
      setSuccess(data.message);
      if (data.demoMode && data.demoResetPath) {
        setDemoResetInfo({
          path: data.demoResetPath,
          token: data.demoResetToken,
        });
      }
    } catch (err) {
      setError(err.message || 'Unable to process password reset request.');
    } finally {
      setLoading(false);
    }
  };

  const handleCompleteReset = async (e) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    if (newPassword !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    setLoading(true);
    try {
      const data = await apiRequest('/api/auth/reset-password', {
        method: 'POST',
        body: { token, password: newPassword },
      });
      setSuccess(data.message);
      setTimeout(() => navigate('/login'), 1800);
    } catch (err) {
      setError(err.message || 'Unable to reset password.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-cream flex flex-col justify-center py-10 px-4 sm:px-6 lg:px-8">
      <div className="sm:mx-auto sm:w-full sm:max-w-md text-center">
        <div className="mx-auto flex justify-center">
          <GuruTrackLogo size={44} />
        </div>
        <h1 className="mt-4 text-2xl font-bold text-ink">
          {isResetMode ? 'Set New Password' : 'Reset Password'}
        </h1>
        <p className="mt-1 text-sm text-ink/75">GuruTrack Account Recovery</p>
      </div>

      <div className="mt-7 sm:mx-auto sm:w-full sm:max-w-md">
        <div className="bg-cream py-8 px-6 shadow-sm border border-ink/20 rounded-2xl sm:px-8 space-y-5">
          {error && <AlertBanner type="error" message={error} onClose={() => setError('')} />}
          {success && <AlertBanner type="success" message={success} />}

          {demoResetInfo && (
            <div className="bg-ink/5 border border-ink/35 rounded-lg p-4 text-xs text-ink space-y-2">
              <p className="font-semibold">Demo-Only Password Reset Link</p>
              <p>
                SMTP email is not configured on this server. Click below to open the
                password reset screen directly:
              </p>
              <Link
                to={demoResetInfo.path}
                onClick={() => setToken(demoResetInfo.token)}
                className="inline-block font-semibold text-ink underline break-all"
              >
                Continue to Reset Password
              </Link>
            </div>
          )}

          {!isResetMode ? (
            <form onSubmit={handleRequestReset} className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-ink/90 mb-1.5">
                  Registered Email Address
                </label>
                <div className="relative">
                  <Mail className="h-4 w-4 text-ink/50 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@school.org"
                    className="w-full pl-9 pr-3 py-2.5 rounded-lg border border-ink/35 text-sm focus:outline-none focus:ring-2 focus:ring-ink"
                  />
                </div>
              </div>
              <button
                type="submit"
                disabled={loading}
                className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg bg-ink text-cream text-sm font-semibold hover:bg-ink disabled:opacity-60"
              >
                {loading && <Loader2 className="h-4 w-4 animate-spin" />}
                Request Password Reset
              </button>
            </form>
          ) : (
            <form onSubmit={handleCompleteReset} className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-ink/90 mb-1.5">
                  New Password (min 8 characters)
                </label>
                <div className="relative">
                  <KeyRound className="h-4 w-4 text-ink/50 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    className="w-full pl-9 pr-3 py-2.5 rounded-lg border border-ink/35 text-sm focus:outline-none focus:ring-2 focus:ring-ink"
                  />
                </div>
              </div>
              <div>
                <label className="block text-sm font-medium text-ink/90 mb-1.5">
                  Confirm New Password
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
                disabled={loading}
                className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg bg-ink text-cream text-sm font-semibold hover:bg-ink disabled:opacity-60"
              >
                {loading && <Loader2 className="h-4 w-4 animate-spin" />}
                Update Password
              </button>
            </form>
          )}

          <div className="pt-2 border-t border-ink/15">
            <Link
              to="/login"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-ink/75 hover:text-ink"
            >
              <ArrowLeft className="h-3.5 w-3.5" /> Back to Sign In
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
