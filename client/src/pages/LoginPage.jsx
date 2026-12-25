import { useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { Eye, EyeOff, Loader2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { GuruTrackLogo } from '../components/GuruTrackLogo';

export function LoginPage() {
  const { user, login } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  if (user) {
    return (
      <Navigate
        to={user.role === 'SUPER_ADMIN' ? '/super-admin' : '/dashboard'}
        replace
      />
    );
  }

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const data = await login(email, password);
      if (data.user.role === 'SUPER_ADMIN') {
        navigate('/super-admin');
      } else {
        navigate('/dashboard');
      }
    } catch (err) {
      setError(err.message || 'Unable to sign in. Check your credentials.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-cream text-ink font-body flex flex-col antialiased">
      <header className="border-b border-ink/20 bg-cream">
        <div className="max-w-[1200px] mx-auto px-4 lg:px-6 h-16 flex items-center justify-between">
          <Link
            to="/"
            className="inline-flex items-center gap-2 rounded focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
          >
            <GuruTrackLogo size={28} />
            <span className="font-headline text-[20px] leading-[28px] tracking-[-0.1px] font-semibold text-ink">
              GuruTrack
            </span>
          </Link>
          <Link
            to="/"
            className="font-label text-[13px] font-semibold text-ink hover:underline min-h-[44px] inline-flex items-center px-1 rounded"
          >
            Home
          </Link>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center px-4 py-8">
        <section className="w-full max-w-[440px] rounded-[8px] border border-ink bg-cream p-6 lg:p-8">
          <div className="mb-6">
            <h1 className="font-headline text-[26px] leading-[32px] tracking-[-0.25px] lg:text-[36px] lg:leading-[44px] lg:tracking-[-0.5px] font-semibold text-ink">
              Login
            </h1>
            <p className="font-body text-[16px] leading-[24px] text-ink/80 mt-1">
              Sign in with your authorized school or platform account.
            </p>
          </div>

          {error && (
            <div
              role="alert"
              className="mb-4 p-3 rounded-[6px] border border-ink bg-ink text-cream font-body text-[14px] leading-[20px]"
            >
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label
                htmlFor="login-email"
                className="block font-label text-[13px] font-semibold text-ink mb-1"
              >
                Email address
              </label>
              <input
                id="login-email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@school.edu"
                className="w-full min-h-[44px] rounded-[6px] border border-ink bg-cream px-3 font-body text-[16px] text-ink placeholder:text-ink/50 focus:outline-none focus:ring-2 focus:ring-ink"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label
                  htmlFor="login-password"
                  className="font-label text-[13px] font-semibold text-ink"
                >
                  Password
                </label>
                <Link
                  to="/forgot-password"
                  className="font-label text-[12px] font-medium text-ink underline hover:opacity-80 rounded"
                >
                  Forgot password?
                </Link>
              </div>
              <div className="relative">
                <input
                  id="login-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  className="w-full min-h-[44px] rounded-[6px] border border-ink bg-cream pl-3 pr-12 font-body text-[16px] text-ink placeholder:text-ink/50 focus:outline-none focus:ring-2 focus:ring-ink"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  aria-pressed={showPassword}
                  className="absolute right-1 top-1/2 -translate-y-1/2 w-10 h-10 rounded-[6px] flex items-center justify-center text-ink hover:bg-ink/10 transition-colors"
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Eye className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full min-h-[48px] px-6 py-2.5 rounded-[6px] bg-ink text-cream font-label text-[15px] font-semibold inline-flex items-center justify-center gap-2 hover:opacity-90 disabled:opacity-60 transition-opacity duration-[120ms] ease-out"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  Signing in...
                </>
              ) : (
                'Sign in'
              )}
            </button>
          </form>

          <p className="mt-6 pt-4 border-t border-ink/20 font-body text-[14px] leading-[20px] text-ink/80">
            Access is invite-only through your school Principal or the Platform Owner.
          </p>
        </section>
      </main>

      <footer className="border-t border-ink/20">
        <div className="max-w-[1200px] mx-auto px-4 lg:px-6 py-4 flex flex-wrap items-center justify-between gap-4 font-label text-[12px] font-medium text-ink">
          <span>GuruTrack</span>
          <nav className="flex flex-wrap gap-4" aria-label="Legal">
            <Link to="/privacy" className="hover:underline">
              Privacy Policy
            </Link>
            <Link to="/terms" className="hover:underline">
              Terms
            </Link>
            <Link to="/cookies" className="hover:underline">
              Cookie Policy
            </Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}
