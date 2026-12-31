import { useState } from 'react';
import { User, Lock, Eye, EyeOff, LogIn, Loader2, ShieldCheck } from 'lucide-react';
import { login, type SessionUser } from '@/lib/auth';

interface LoginProps {
  onSuccess: (user: SessionUser) => void;
}

export function Login({ onSuccess }: LoginProps) {
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('dashboard');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [shake, setShake] = useState(false);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (busy) return;
    if (!username.trim() || !password) {
      setError('Enter your username and password.');
      return;
    }
    setBusy(true);
    const res = await login(username, password);
    setBusy(false);
    if (res.user) {
      setError('');
            onSuccess(res.user);
    } else {
      setError(res.error ?? 'Incorrect username or password.');
      setShake(true);
      setTimeout(() => setShake(false), 500);
    }
  };

  return (
    <div className="min-h-screen w-full flex items-center justify-center relative overflow-hidden bg-slate-950">
      <div
        className="absolute -top-40 -left-40 h-[500px] w-[500px] rounded-full blur-3xl"
        style={{ background: 'radial-gradient(circle, #6d28d9, transparent 70%)', opacity: 0.35 }}
      />
      <div
        className="absolute -bottom-40 -right-40 h-[560px] w-[560px] rounded-full blur-3xl"
        style={{ background: 'radial-gradient(circle, #0e7490, transparent 70%)', opacity: 0.3 }}
      />

      <div
        className={`relative z-10 w-[380px] max-w-[calc(100vw-2rem)] rounded-2xl border border-white/10 bg-slate-900/90 p-8 shadow-2xl ${
          shake ? 'animate-shake' : ''
        }`}
      >
        <div className="flex flex-col items-center mb-7">
          <img
            src={`${import.meta.env.BASE_URL}logo.png`}
            alt="Logo"
            className="max-h-16 max-w-[200px] object-contain mb-3"
            onError={(e) => {
              e.currentTarget.style.display = 'none';
              const fallback = e.currentTarget.nextElementSibling as HTMLElement | null;
              if (fallback) fallback.style.display = 'block';
            }}
          />
          <span className="hidden font-display text-2xl font-bold gradient-text" style={{ display: 'none' }}>
            Ritvaa
          </span>
          <p className="text-xs text-white/50 uppercase tracking-widest mt-1">Analytics Suite</p>
        </div>

        <h2 className="text-lg font-semibold text-white text-center mb-1">Welcome back</h2>
        <p className="text-xs text-white/50 text-center mb-6">Sign in to view your dashboard</p>

        <label className="block text-xs font-medium text-white/60 mb-1.5">Username</label>
        <div className="relative mb-4">
          <User className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-white/40" />
          <input
            type="text"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && submit()}
            placeholder="Username"
            autoComplete="username"
            className="w-full rounded-lg border border-white/10 bg-white/5 pl-10 pr-3 py-2.5 text-sm text-white placeholder-white/30 focus:outline-none focus:ring-2 focus:ring-brand-500/50 focus:border-brand-500/50"
            autoFocus
          />
        </div>

        <label className="block text-xs font-medium text-white/60 mb-1.5">Password</label>
        <div className="relative mb-2">
          <Lock className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-white/40" />
          <input
            type={showPassword ? 'text' : 'password'}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && submit()}
            placeholder="••••••••"
            autoComplete="current-password"
            className="w-full rounded-lg border border-white/10 bg-white/5 pl-10 pr-10 py-2.5 text-sm text-white placeholder-white/30 focus:outline-none focus:ring-2 focus:ring-brand-500/50 focus:border-brand-500/50"
          />
          <button
            type="button"
            onClick={() => setShowPassword((v) => !v)}
            className="absolute right-3 top-1/2 -translate-y-1/2 text-white/40 hover:text-white/70"
            aria-label={showPassword ? 'Hide password' : 'Show password'}
          >
            {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </button>
        </div>

        {error && <p className="text-xs text-rose-400 mb-3">{error}</p>}
        {!error && <div className="mb-3" />}

        <button
          onClick={submit}
          disabled={busy}
          className="w-full flex items-center justify-center gap-2 rounded-lg bg-gradient-to-r from-brand-500 to-accent-500 py-2.5 text-sm font-semibold text-white shadow-glow hover:opacity-95 active:scale-[0.99] transition-all disabled:opacity-70"
        >
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <LogIn className="h-4 w-4" />}
          {busy ? 'Signing in…' : 'Sign in'}
        </button>
        <p className="mt-4 flex items-center justify-center gap-1.5 text-[11px] text-white/35">
          <ShieldCheck className="h-3.5 w-3.5" />
          Secure login · activity on this dashboard is recorded
        </p>
      </div>
    </div>
  );
}
