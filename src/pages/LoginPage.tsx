import { useState } from 'react';
import { Lock, Mail } from 'lucide-react';
import { supabase } from '../services/supabaseClient';

interface LoginPageProps {
  externalError?: string | null;
  onSignedIn: () => void;
}

export function LoginPage({ externalError, onSignedIn }: LoginPageProps) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!supabase) return;

    if (!email.trim() || !password) {
      setError('Enter your email and password.');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const { error: authError } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });

      if (authError) {
        setError(authError.message);
        return;
      }
      onSignedIn();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to sign in right now.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-dvh creamies-canvas flex flex-col items-center justify-center p-5">
      <div className="w-full max-w-sm space-y-5">
        <div className="flex flex-col items-center text-center space-y-2.5">
          <div className="px-5 py-3 rounded-2xl bg-white border border-[#DCEEFB] shadow-sm">
            <img
              src="/creamies-logo.png"
              alt="Creamies — Fresh & Tasty"
              className="h-12 w-auto object-contain"
            />
          </div>
          <div>
            <h1 className="text-lg font-extrabold text-slate-900">Sign in to Creamies</h1>
            <p className="text-xs text-slate-500 mt-0.5">
              1 Owner + 2 Staff · Offline-first cloud sync
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="creamies-card rounded-3xl p-5 space-y-3.5 shadow-sm">
          {error || externalError ? (
            <div className="rounded-xl outflow-soft px-3 py-2 text-xs font-bold break-words">
              {error || externalError}
            </div>
          ) : null}

          <div>
            <label htmlFor="login-email" className="text-xs font-bold text-slate-700 block mb-1">
              Email Address
            </label>
            <div className="relative">
              <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                id="login-email"
                type="email"
                autoComplete="email"
                placeholder="owner@creamies.ng"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full pl-9 pr-3 py-2.5 text-xs font-semibold creamies-canvas border border-[#DCEEFB] rounded-xl text-slate-900 focus:outline-none focus:border-[#1698E8]"
              />
            </div>
          </div>

          <div>
            <label htmlFor="login-password" className="text-xs font-bold text-slate-700 block mb-1">
              Password
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                id="login-password"
                type="password"
                autoComplete="current-password"
                placeholder="••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full pl-9 pr-3 py-2.5 text-xs font-semibold creamies-canvas border border-[#DCEEFB] rounded-xl text-slate-900 focus:outline-none focus:border-[#1698E8]"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full py-3 rounded-xl creamies-primary-deep text-white text-xs font-extrabold shadow-sm hover:opacity-95 disabled:opacity-60 transition cursor-pointer"
          >
            {submitting ? 'Signing in…' : 'Sign In'}
          </button>
        </form>

        <p className="text-center text-[11px] text-slate-400">
          Your session stays cached on this device so you can keep logging sales even when offline.
        </p>
      </div>
    </div>
  );
}
