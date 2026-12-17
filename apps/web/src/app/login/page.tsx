'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { KeyRound, Lock, Send, ShieldCheck } from 'lucide-react';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';

export default function LoginPage() {
  const router = useRouter();
  const [initialized, setInitialized] = useState<boolean | null>(null);
  const [username, setUsername] = useState('owner');
  const [pin, setPin] = useState('');
  const [forgotMode, setForgotMode] = useState(false);
  const [resetSent, setResetSent] = useState(false);
  const [resetCode, setResetCode] = useState('');
  const [newPin, setNewPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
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
    setInfo(null);
    setSubmitting(true);
    try {
      const endpoint = initialized === false ? '/api/auth/setup' : '/api/auth/login';
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password: pin }),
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

  async function handleRequestReset() {
    setError(null);
    setInfo(null);
    setSubmitting(true);
    try {
      const res = await fetch('/api/auth/request-pin-reset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || json.error || 'Gagal mengirim kode reset.');
      setResetSent(true);
      setInfo('Kode reset 6-digit sudah dikirim ke Telegram Anda (berlaku 10 menit).');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal meminta reset PIN.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleConfirmReset(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setInfo(null);
    setSubmitting(true);
    try {
      const res = await fetch('/api/auth/reset-pin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, code: resetCode, newPin }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || json.error || 'Reset PIN gagal.');
      router.push('/');
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Reset PIN gagal.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-[var(--color-background)] p-4">
      <Card className="w-full max-w-md space-y-6">
        <div className="space-y-2 text-center">
          <div className="mx-auto h-12 w-12 rounded-2xl bg-[var(--color-brand-soft)] text-[var(--color-brand)] flex items-center justify-center">
            {forgotMode ? <KeyRound className="h-6 w-6" aria-hidden="true" /> : <Lock className="h-6 w-6" aria-hidden="true" />}
          </div>
          <h1 className="text-xl font-bold text-[var(--color-text-primary)]">
            Anggana Cita
          </h1>
          <p className="text-sm text-[var(--color-text-secondary)]">
            {forgotMode
              ? 'Reset PIN Owner melalui Telegram terverifikasi'
              : initialized === false
                ? 'Daftarkan PIN Owner lokal (sekali saja, di-hash scrypt)'
                : 'Masukkan PIN untuk mengakses Personal Operating System'}
          </p>
        </div>

        {!forgotMode ? (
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
              <label htmlFor="login-pin" className="block text-xs font-medium text-[var(--color-text-secondary)] mb-1">
                PIN {initialized === false ? '(minimal 4 digit/karakter)' : ''}
              </label>
              <input
                id="login-pin"
                type="password"
                inputMode="numeric"
                value={pin}
                onChange={(e) => setPin(e.target.value)}
                placeholder="Masukkan PIN (misal 6 digit)"
                required
                minLength={4}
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
                  ? 'Daftarkan PIN & Masuk'
                  : 'Masuk'}
            </Button>

            {initialized !== false && (
              <button
                type="button"
                onClick={() => {
                  setForgotMode(true);
                  setError(null);
                  setInfo(null);
                }}
                className="w-full min-h-10 text-xs font-medium text-[var(--color-brand)] hover:underline cursor-pointer"
              >
                Lupa PIN? Reset lewat Telegram
              </button>
            )}
          </form>
        ) : (
          <div className="space-y-4">
            {!resetSent ? (
              <div className="space-y-3">
                <p className="text-xs text-[var(--color-text-secondary)]">
                  Kode reset 6-digit akan dikirim langsung ke Telegram owner yang sudah masuk whitelist.
                </p>
                <Button type="button" variant="primary" size="md" disabled={submitting} onClick={handleRequestReset} className="w-full">
                  <Send className="h-4 w-4" aria-hidden="true" />
                  <span>{submitting ? 'Mengirim...' : 'Kirim Kode Reset ke Telegram'}</span>
                </Button>
              </div>
            ) : (
              <form onSubmit={handleConfirmReset} className="space-y-3">
                <div>
                  <label htmlFor="reset-code" className="block text-xs font-medium text-[var(--color-text-secondary)] mb-1">
                    Kode Reset dari Telegram
                  </label>
                  <input
                    id="reset-code"
                    type="text"
                    inputMode="numeric"
                    value={resetCode}
                    onChange={(e) => setResetCode(e.target.value)}
                    placeholder="6 digit kode dari Telegram"
                    required
                    className="w-full min-h-11 h-11 px-3.5 rounded-[var(--radius-small)] border border-[var(--color-border)] bg-[var(--color-surface)] text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="new-pin" className="block text-xs font-medium text-[var(--color-text-secondary)] mb-1">
                    PIN Baru (minimal 4 digit/karakter)
                  </label>
                  <input
                    id="new-pin"
                    type="password"
                    inputMode="numeric"
                    value={newPin}
                    onChange={(e) => setNewPin(e.target.value)}
                    placeholder="Masukkan PIN baru"
                    required
                    minLength={4}
                    className="w-full min-h-11 h-11 px-3.5 rounded-[var(--radius-small)] border border-[var(--color-border)] bg-[var(--color-surface)] text-sm"
                  />
                </div>
                <Button type="submit" variant="primary" size="md" disabled={submitting} className="w-full">
                  {submitting ? 'Menyimpan...' : 'Simpan PIN Baru & Masuk'}
                </Button>
              </form>
            )}

            {info && <p role="status" className="text-xs font-medium text-[var(--color-success)]">{info}</p>}
            {error && <p role="alert" className="text-xs font-medium text-[var(--color-danger)]">{error}</p>}

            <button
              type="button"
              onClick={() => {
                setForgotMode(false);
                setResetSent(false);
                setError(null);
                setInfo(null);
              }}
              className="w-full min-h-10 text-xs font-medium text-[var(--color-text-secondary)] hover:underline cursor-pointer"
            >
              Kembali ke Login
            </button>
          </div>
        )}

        <div className="pt-3 border-t border-[var(--color-border)] flex items-center justify-center gap-1.5 text-xs text-[var(--color-text-secondary)]">
          <ShieldCheck className="h-4 w-4 text-[var(--color-success)]" aria-hidden="true" />
          <span>HttpOnly Session • CSRF &amp; Rate Limit Aktif</span>
        </div>
      </Card>
    </div>
  );
}
