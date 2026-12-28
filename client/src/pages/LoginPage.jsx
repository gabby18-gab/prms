import { useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Mail,
  ScrollText,
  ShieldCheck,
  Smartphone,
  Users,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { errorMessage, fieldError } from '../lib/api.js';
import { Alert, Button, Field, Input } from '../components/ui.jsx';

const DEMO_EMAIL = 'admin@prms.local';
const DEMO_PASSWORD = 'Admin@12345!';
const SHOW_DEMO_HINT = import.meta.env.VITE_SHOW_DEMO_HINT === 'true';

const FEATURES = [
  { icon: Smartphone, title: 'Device inventory', text: 'Track every rental phone, its enrollment, and live connection state.' },
  { icon: ShieldCheck, title: 'App restrictions', text: 'Block games and limit distractions with reusable app policies.' },
  { icon: Users, title: 'Groups & rentals', text: 'Assign policies by group and keep customer rentals organised.' },
  { icon: ScrollText, title: 'Audit trail', text: 'Every administrative action is recorded and reviewable.' },
];

export default function LoginPage() {
  const { admin, login, sessionNotice, loading: authLoading } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);
  const [fieldErrors, setFieldErrors] = useState({});

  if (!authLoading && admin) {
    const from = typeof location.state?.from === 'string' && location.state.from.startsWith('/') ? location.state.from : '/';
    return <Navigate to={from === '/login' ? '/' : from} replace />;
  }

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (submitting) return;
    setError(null);

    const nextFieldErrors = {};
    if (!email.trim()) nextFieldErrors.email = 'Email is required.';
    if (!password) nextFieldErrors.password = 'Password is required.';
    setFieldErrors(nextFieldErrors);
    if (Object.keys(nextFieldErrors).length > 0) return;

    setSubmitting(true);
    try {
      await login(email.trim(), password);
      const from = typeof location.state?.from === 'string' && location.state.from.startsWith('/') ? location.state.from : '/';
      navigate(from === '/login' ? '/' : from, { replace: true });
    } catch (err) {
      setError(errorMessage(err, 'Sign-in failed. Please try again.'));
      setFieldErrors({
        email: fieldError(err, 'email'),
        password: fieldError(err, 'password'),
      });
    } finally {
      setSubmitting(false);
    }
  };

  const fillDemo = () => {
    setEmail(DEMO_EMAIL);
    setPassword(DEMO_PASSWORD);
    setFieldErrors({});
    setError(null);
  };

  return (
    <div className="grid min-h-screen bg-slate-50 lg:grid-cols-[1.05fr_1fr]">
      {/* Brand panel */}
      <section className="relative hidden overflow-hidden bg-slate-950 px-10 py-12 text-white lg:flex lg:flex-col lg:justify-between xl:px-16">
        <div
          className="pointer-events-none absolute -left-24 -top-24 h-96 w-96 rounded-full bg-brand-600/30 blur-3xl"
          aria-hidden="true"
        />
        <div
          className="pointer-events-none absolute -bottom-32 -right-20 h-[28rem] w-[28rem] rounded-full bg-violet-600/20 blur-3xl"
          aria-hidden="true"
        />

        <div className="relative">
          <div className="flex items-center gap-3">
            <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-brand-400 to-brand-600 shadow-lg shadow-brand-950/50">
              <Smartphone className="h-5 w-5" aria-hidden="true" />
            </span>
            <div className="leading-tight">
              <p className="text-lg font-bold tracking-wide">PRMS</p>
              <p className="text-xs font-medium text-slate-400">Phone Rental Management System</p>
            </div>
          </div>

          <div className="mt-16 max-w-lg">
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-brand-300">Shop control panel</p>
            <h1 className="mt-3 text-balance text-4xl font-bold leading-tight tracking-tight xl:text-[44px]">
              Rent phones with confidence. Keep distractions blocked.
            </h1>
            <p className="mt-4 text-[15px] leading-relaxed text-slate-400">
              One workspace for your rental fleet: device inventory, app restrictions, customer rentals, and an
              honest, auditable record of what was actually applied.
            </p>
          </div>
        </div>

        <ul className="relative mt-12 grid gap-5 sm:grid-cols-2">
          {FEATURES.map((feature) => (
            <li key={feature.title} className="flex gap-3">
              <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/[0.06] text-brand-300 ring-1 ring-inset ring-white/10">
                <feature.icon className="h-[18px] w-[18px]" aria-hidden="true" />
              </span>
              <div>
                <p className="text-sm font-semibold text-slate-100">{feature.title}</p>
                <p className="mt-0.5 text-[13px] leading-relaxed text-slate-400">{feature.text}</p>
              </div>
            </li>
          ))}
        </ul>

        <p className="relative mt-12 flex items-start gap-2 text-xs leading-relaxed text-slate-500">
          <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          Legitimate company-owned device management only. PRMS never hides tracking, reads private messages, collects
          passwords, or accesses cameras and microphones.
        </p>
      </section>

      {/* Sign-in form */}
      <section className="flex flex-col items-center justify-center px-5 py-10 sm:px-8">
        <div className="w-full max-w-[420px]">
          <div className="mb-8 flex items-center gap-3 lg:hidden">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-brand-400 to-brand-600 text-white shadow-md">
              <Smartphone className="h-5 w-5" aria-hidden="true" />
            </span>
            <div className="leading-tight">
              <p className="text-base font-bold tracking-wide text-slate-900">PRMS</p>
              <p className="text-xs text-slate-500">Phone Rental Management System</p>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-card sm:p-8">
            <div className="mb-6">
              <h2 className="text-2xl font-bold tracking-tight text-slate-900">Administrator sign in</h2>
              <p className="mt-1 text-sm text-slate-500">Use your PRMS administrator account to continue.</p>
            </div>

            {sessionNotice && !error && (
              <Alert tone="warning" className="mb-5" icon={AlertTriangle}>
                {sessionNotice}
              </Alert>
            )}

            {error && (
              <Alert tone="danger" className="mb-5" icon={AlertTriangle}>
                {error}
              </Alert>
            )}

            <form onSubmit={handleSubmit} noValidate className="space-y-4">
              <Field label="Email address" htmlFor="login-email" error={fieldErrors.email}>
                <div className="relative">
                  <Mail
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                    aria-hidden="true"
                  />
                  <Input
                    id="login-email"
                    name="email"
                    type="email"
                    autoComplete="username"
                    placeholder="admin@your-shop.com"
                    className="pl-9"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    error={fieldErrors.email}
                    disabled={submitting}
                    autoFocus
                  />
                </div>
              </Field>

              <Field label="Password" htmlFor="login-password" error={fieldErrors.password}>
                <div className="relative">
                  <KeyRound
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                    aria-hidden="true"
                  />
                  <Input
                    id="login-password"
                    name="password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    placeholder="Enter your password"
                    className="pl-9 pr-11"
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    error={fieldErrors.password}
                    disabled={submitting}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((current) => !current)}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded-md p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    tabIndex={-1}
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </Field>

              <Button type="submit" size="lg" loading={submitting} iconRight={ArrowRight} className="mt-2 w-full">
                {submitting ? 'Signing in…' : 'Sign in'}
              </Button>
            </form>

            {SHOW_DEMO_HINT && (
              <div className="mt-6 rounded-xl border border-violet-200 bg-violet-50 p-4">
                <div className="flex items-center justify-between gap-3">
                  <p className="text-xs font-semibold uppercase tracking-wider text-violet-800">Local demo seed</p>
                  <button
                    type="button"
                    onClick={fillDemo}
                    className="text-xs font-semibold text-violet-700 underline underline-offset-2 hover:text-violet-900"
                  >
                    Fill credentials
                  </button>
                </div>
                <p className="mt-2 font-mono text-xs leading-relaxed text-violet-950">
                  {DEMO_EMAIL}
                  <br />
                  {DEMO_PASSWORD}
                </p>
                <p className="mt-2 text-[11px] leading-relaxed text-violet-800/80">
                  Only valid when the local database was seeded with these values. This hint is controlled by
                  VITE_SHOW_DEMO_HINT and should be disabled in production.
                </p>
              </div>
            )}
          </div>

          <p className="mt-6 flex items-center justify-center gap-2 text-center text-xs text-slate-400">
            <Lock className="h-3.5 w-3.5" aria-hidden="true" />
            Protected by an HttpOnly session cookie and rate-limited sign-in.
          </p>
        </div>
      </section>
    </div>
  );
}
