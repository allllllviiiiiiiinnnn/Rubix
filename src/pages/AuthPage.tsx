import { useState, type FormEvent } from 'react';
import {
  createAccount,
  isStandaloneMode,
  loginAccount,
} from '../rubix/store';
import type { RubixUser } from '../rubix/types';

interface AuthPageProps {
  initialMode?: 'login' | 'signup';
  onAuthSuccess: (user: RubixUser) => void;
}

export function AuthPage({ initialMode = 'login', onAuthSuccess }: AuthPageProps) {
  const [mode, setMode] = useState<'login' | 'signup'>(initialMode);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const standalone = isStandaloneMode();

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');

    if (mode === 'signup' && password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setSubmitting(true);
    try {
      const result =
        mode === 'signup'
          ? await createAccount(username, password)
          : await loginAccount(username, password);

      if (!result.ok || !result.user) {
        setError(result.error ?? 'Something went wrong.');
        return;
      }
      onAuthSuccess(result.user);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="min-h-screen w-full bg-[#f2f4f5] flex items-center justify-center px-5 py-10">
      <div className="w-full max-w-md bg-white border border-[#dfe3e6] rounded-md px-8 py-9">
        <div className="text-center mb-6">
          <h1 className="font-display text-3xl font-extrabold tracking-tight text-[#191b1d]">
            Rubix
          </h1>
          <p className="mt-1.5 text-sm text-[#5b636a]">
            {mode === 'login'
              ? 'Sign in with your username and password.'
              : 'Create an account — no email required.'}
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-[#f2f4f5] rounded-md mb-6">
          <button
            type="button"
            onClick={() => {
              setMode('login');
              setError('');
            }}
            className={`flex-1 py-2 text-sm font-semibold rounded transition-colors cursor-pointer ${
              mode === 'login'
                ? 'bg-white text-[#191b1d] border border-[#dfe3e6]'
                : 'text-[#5b636a] hover:text-[#191b1d]'
            }`}
          >
            Log In
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('signup');
              setError('');
            }}
            className={`flex-1 py-2 text-sm font-semibold rounded transition-colors cursor-pointer ${
              mode === 'signup'
                ? 'bg-white text-[#191b1d] border border-[#dfe3e6]'
                : 'text-[#5b636a] hover:text-[#191b1d]'
            }`}
          >
            Create Account
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="rubix-username"
              className="block text-xs font-semibold text-[#3c4248] mb-1.5"
            >
              Username
            </label>
            <input
              id="rubix-username"
              type="text"
              autoComplete="username"
              required
              minLength={3}
              maxLength={20}
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="e.g. BuilderMan"
              className="w-full px-3 py-2 text-sm text-[#191b1d] bg-white border border-[#cfd5da] rounded focus:outline-none focus:border-[#0074bd]"
            />
          </div>

          <div>
            <label
              htmlFor="rubix-password"
              className="block text-xs font-semibold text-[#3c4248] mb-1.5"
            >
              Password
            </label>
            <input
              id="rubix-password"
              type="password"
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              required
              minLength={4}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="At least 4 characters"
              className="w-full px-3 py-2 text-sm text-[#191b1d] bg-white border border-[#cfd5da] rounded focus:outline-none focus:border-[#0074bd]"
            />
          </div>

          {mode === 'signup' && (
            <div>
              <label
                htmlFor="rubix-confirm-password"
                className="block text-xs font-semibold text-[#3c4248] mb-1.5"
              >
                Confirm Password
              </label>
              <input
                id="rubix-confirm-password"
                type="password"
                autoComplete="new-password"
                required
                minLength={4}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Re-enter password"
                className="w-full px-3 py-2 text-sm text-[#191b1d] bg-white border border-[#cfd5da] rounded focus:outline-none focus:border-[#0074bd]"
              />
            </div>
          )}

          {error && (
            <p role="alert" className="text-xs font-medium text-[#c4281c]">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-[#0074bd] hover:bg-[#0063a1] disabled:opacity-60 rounded transition-colors cursor-pointer"
          >
            {submitting
              ? 'Please wait...'
              : mode === 'login'
                ? 'Log In'
                : 'Create Account'}
          </button>
        </form>

        <div className="mt-5 pt-4 border-t border-[#eceff2] text-center space-y-2">
          <p className="text-xs text-[#69727a]">
            Accounts, player IDs, friends, and avatars are saved directly on this website.
          </p>
          {!standalone && (
            <div className="flex items-center justify-center gap-3 text-xs">
              <a
                href="/download/rubix-edgeone.zip"
                download="rubix-edgeone.zip"
                className="font-medium text-[#0074bd] hover:underline"
              >
                Download EdgeOne bundle
              </a>
              <span aria-hidden="true" className="text-[#cfd5da]">·</span>
              <a
                href="/download/rubix.html"
                download="rubix.html"
                className="font-medium text-[#0074bd] hover:underline"
              >
                Single HTML
              </a>
            </div>
          )}
        </div>
      </div>
    </main>
  );
}
