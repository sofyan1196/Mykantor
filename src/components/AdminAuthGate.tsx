import { useState, type FormEvent } from 'react';
import { Eye, EyeOff, KeyRound, Laptop, Lock, ShieldCheck } from 'lucide-react';

interface AdminAuthGateProps {
  configured: boolean;
  envOverride: boolean;
  onAuthenticated: (token: string) => void;
  onOpenEmployeeAgent: () => void;
}

export function AdminAuthGate({
  configured,
  envOverride,
  onAuthenticated,
  onOpenEmployeeAgent,
}: AdminAuthGateProps) {
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const isSetupMode = !configured;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setErrorMsg(null);

    if (isSetupMode) {
      if (password.length < 6) {
        setErrorMsg('Password admin minimal 6 karakter.');
        return;
      }
      if (password !== confirmPassword) {
        setErrorMsg('Konfirmasi password tidak sama.');
        return;
      }
    } else if (!password) {
      setErrorMsg('Masukkan password admin terlebih dahulu.');
      return;
    }

    setSubmitting(true);
    try {
      const endpoint = isSetupMode ? '/api/auth/setup' : '/api/auth/login';
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      });
      const data = (await res.json().catch(() => ({}))) as { token?: string; error?: string };
      if (!res.ok || !data.token) {
        throw new Error(data.error || 'Gagal memverifikasi akses admin.');
      }
      setPassword('');
      setConfirmPassword('');
      onAuthenticated(data.token);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Terjadi kesalahan saat masuk.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col justify-between px-4 py-8 sm:px-6">
      <header className="mx-auto flex w-full max-w-md items-center justify-between">
        <span className="font-display text-xl font-bold tracking-tight text-slate-900">
          KantorRelay
        </span>
        <button
          type="button"
          onClick={onOpenEmployeeAgent}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap"
        >
          <Laptop className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
          Mode Agen Karyawan
        </button>
      </header>

      <main className="mx-auto my-auto w-full max-w-md py-8">
        <section
          aria-label={isSetupMode ? 'Pengaturan Password Admin Pertama' : 'Masuk Konsol Admin'}
          className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs sm:p-8"
        >
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-slate-900 text-white shrink-0">
              {isSetupMode ? (
                <ShieldCheck className="h-5 w-5" aria-hidden="true" />
              ) : (
                <Lock className="h-5 w-5" aria-hidden="true" />
              )}
            </div>
            <div>
              <h1 className="font-display text-lg font-bold text-slate-900">
                {isSetupMode ? 'Buat Password Admin Pertama' : 'Masuk Konsol Admin'}
              </h1>
              <p className="text-xs text-slate-500">
                {isSetupMode
                  ? 'Lindungi akses komputer dan file desain studio Anda'
                  : 'Masukkan password untuk mengelola perangkat & file desain'}
              </p>
            </div>
          </div>

          {isSetupMode && (
            <div className="mt-4 rounded-lg border border-blue-200 bg-blue-50 px-3.5 py-2.5 text-xs text-blue-900">
              Pengaturan awal satu kali: password disimpan terenkripsi di server dan langsung mengunci konsol dari akses tanpa izin.
            </div>
          )}

          {envOverride && !isSetupMode && (
            <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-600">
              Password dikelola melalui konfigurasi server (<span className="font-mono">ADMIN_PASSCODE</span>).
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-5 space-y-4">
            <div>
              <label htmlFor="admin-password-input" className="block text-xs font-semibold text-slate-700">
                {isSetupMode ? 'Password Admin Baru (min. 6 karakter)' : 'Password Admin'}
              </label>
              <div className="relative mt-1.5">
                <input
                  id="admin-password-input"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete={isSetupMode ? 'new-password' : 'current-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full rounded-lg border border-slate-200 bg-white py-2.5 pl-3.5 pr-10 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? 'Sembunyikan password' : 'Tampilkan password'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-slate-600"
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Eye className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>

            {isSetupMode && (
              <div>
                <label htmlFor="admin-password-confirm" className="block text-xs font-semibold text-slate-700">
                  Ulangi Password Admin
                </label>
                <input
                  id="admin-password-confirm"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="••••••••"
                  className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
                />
              </div>
            )}

            {errorMsg && (
              <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                {errorMsg}
              </p>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-60"
            >
              <KeyRound className="h-4 w-4" aria-hidden="true" />
              {submitting
                ? 'Memverifikasi...'
                : isSetupMode
                  ? 'Simpan Password & Buka Konsol'
                  : 'Masuk ke Konsol Admin'}
            </button>
          </form>

          <div className="mt-6 border-t border-slate-100 pt-4 text-xs text-slate-500 flex items-center justify-between gap-2">
            <span>Anda karyawan yang ingin menghubungkan komputer?</span>
            <button
              type="button"
              onClick={onOpenEmployeeAgent}
              className="font-semibold text-blue-700 hover:underline whitespace-nowrap shrink-0"
            >
              Buka Mode Agen
            </button>
          </div>
        </section>
      </main>

      <footer className="mx-auto w-full max-w-md text-center text-xs text-slate-400">
        KantorRelay · Kendali Komputer &amp; Pengambilan File Desain Lintas Jaringan
      </footer>
    </div>
  );
}
