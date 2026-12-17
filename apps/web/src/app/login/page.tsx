'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Lock, ShieldCheck } from 'lucide-react';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';

export default function LoginPage() {
  const router = useRouter();
  const [initialized, setInitialized] = useState<boolean | null>(null);
  const [username, setUsername] = useState('owner');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    let active = true;
    fetch('/api/auth/status', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : { initialized: true }))
      .then((data) => {
        if (active) setInitialized(Boolean(data.initialized));
      })
      .catch(() => {
        if (active) setInitialized(true);
      });
    return () => {
      active = false;
    };
  }, []);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const endpoint = initialized === false ? '/api/auth/setup' : '/api/auth/login';
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json.message || json.error || 'Autentikasi gagal.');
      }
      router.push('/');
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal masuk.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-[var(--color-background)] p-4">
      <Card className="w-full max-w-md space-y-6">
        <div className="space-y-2 text-center">
          <div className="mx-auto h-12 w-12 rounded-2xl bg-[var(--color-brand-soft)] text-[var(--color-brand)] flex items-center justify-center">
            <Lock className="h-6 w-6" aria-hidden="true" />
          </div>
          <h1 className="text-xl font-bold text-[var(--color-text-primary)]">
            Anggana Cita
          </h1>
          <p className="text-sm text-[var(--color-text-secondary)]">
            {initialized === false
              ? 'Setup akun Owner lokal (sekali saja, password di-hash scrypt)'
              : 'Masuk ke Personal Operating System (127.0.0.1)'}
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="login-username" className="block text-xs font-medium text-[var(--color-text-secondary)] mb-1">
              Username
            </label>
            <input
              id="login-username"
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              required
              autoComplete="username"
              className="w-full min-h-11 h-11 px-3.5 rounded-[var(--radius-small)] border border-[var(--color-border)] bg-[var(--color-surface)] text-sm"
            />
          </div>

          <div>
            <label htmlFor="login-password" className="block text-xs font-medium text-[var(--color-text-secondary)] mb-1">
              Password {initialized === false ? '(minimal 8 karakter)' : ''}
            </label>
            <input
              id="login-password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              minLength={8}
              autoComplete={initialized === false ? 'new-password' : 'current-password'}
              className="w-full min-h-11 h-11 px-3.5 rounded-[var(--radius-small)] border border-[var(--color-border)] bg-[var(--color-surface)] text-sm"
            />
          </div>

          {error && (
            <p role="alert" className="text-xs font-medium text-[var(--color-danger)]">
              {error}
            </p>
          )}

          <Button type="submit" variant="primary" size="md" disabled={submitting} className="w-full">
            {submitting
              ? 'Memproses...'
              : initialized === false
                ? 'Buat Akun Owner & Masuk'
                : 'Masuk'}
          </Button>
        </form>

        <div className="pt-3 border-t border-[var(--color-border)] flex items-center justify-center gap-1.5 text-xs text-[var(--color-text-secondary)]">
          <ShieldCheck className="h-4 w-4 text-[var(--color-success)]" aria-hidden="true" />
          <span>HttpOnly Session • CSRF &amp; Rate Limit Aktif</span>
        </div>
      </Card>
    </div>
  );
}
