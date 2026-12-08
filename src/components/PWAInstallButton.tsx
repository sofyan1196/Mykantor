import { useState } from 'react';
import { Download, Monitor, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'sidebar' | 'card';
}

export function PWAInstallButton({ variant = 'sidebar' }: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  async function handleClick() {
    if (isInstallable) {
      await install();
      return;
    }
    setShowGuide(true);
  }

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        className={
          variant === 'sidebar'
            ? 'inline-flex w-full items-center justify-center gap-2 rounded-lg bg-blue-700 px-3 py-2 text-xs font-medium text-white hover:bg-blue-800 whitespace-nowrap'
            : 'inline-flex items-center justify-center gap-2 rounded-lg bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800 whitespace-nowrap shrink-0'
        }
      >
        {isInstallable ? (
          <Download className="h-3.5 w-3.5" aria-hidden="true" />
        ) : (
          <Monitor className="h-3.5 w-3.5" aria-hidden="true" />
        )}
        <span>Pasang Aplikasi Desktop</span>
      </button>

      {showGuide && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="pwa-guide-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
        >
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 space-y-4">
            <div className="flex items-start justify-between gap-4">
              <h3 id="pwa-guide-title" className="font-display text-base font-semibold text-slate-900">
                Pasang KantorRelay sebagai Aplikasi Desktop
              </h3>
              <button
                type="button"
                aria-label="Tutup panduan pasang"
                onClick={() => setShowGuide(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            {isIOS ? (
              <p className="text-sm text-slate-600">
                Di Safari iPhone/iPad: tekan tombol <strong>Bagikan (Share)</strong> di bilah browser lalu pilih{' '}
                <strong>Tambah ke Layar Utama (Add to Home Screen)</strong>.
              </p>
            ) : (
              <div className="space-y-3 text-sm text-slate-600">
                <div>
                  <p className="font-semibold text-slate-800">Windows 10 &amp; Windows 11 (Chrome / Edge):</p>
                  <p className="mt-0.5 text-xs">
                    Klik menu titik tiga (<strong>⋮</strong>) di pojok kanan atas browser →{' '}
                    <strong>Cast, save, and share / Apps</strong> → <strong>Install page as app</strong>.
                  </p>
                </div>
                <div>
                  <p className="font-semibold text-slate-800">Windows 7 &amp; Windows 8:</p>
                  <p className="mt-0.5 text-xs">
                    Buka lewat Chrome/Edge v109 → menu titik tiga → <strong>More tools → Create shortcut</strong> lalu centang{' '}
                    <strong>Open as window</strong>, atau bangun file installer <code>.exe</code> dengan paket Electron v22 di halaman{' '}
                    <strong>Hubungkan Baru</strong>.
                  </p>
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="w-full rounded-lg bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800"
            >
              Mengerti
            </button>
          </div>
        </div>
      )}
    </>
  );
}
