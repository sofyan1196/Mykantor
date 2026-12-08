import { useState } from 'react';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  KeyRound,
  Terminal,
} from 'lucide-react';
import {
  formatPairingCode,
  formatRelativeTimeId,
  normalizeServerEndpointUrl,
  type PairingToken,
} from '../utils/relayProtocol';

interface PairingHubViewProps {
  pairingTokens: PairingToken[];
  authToken: string;
  onCreateToken: (label: string) => Promise<PairingToken>;
  onOpenAgentInTab: (code: string) => void;
}

export function PairingHubView({
  pairingTokens,
  authToken,
  onCreateToken,
  onOpenAgentInTab,
}: PairingHubViewProps) {
  const [label, setLabel] = useState('');
  const [creating, setCreating] = useState(false);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [serverAddressInput, setServerAddressInput] = useState(() => {
    try {
      return window.localStorage.getItem('kantorrelay_custom_server_url') || '';
    } catch {
      return '';
    }
  });

  const activeToken = pairingTokens[0] || null;
  const originUrl = typeof window !== 'undefined' ? window.location.origin : '';
  const normalizedServerUrl = normalizeServerEndpointUrl(serverAddressInput);

  function handleServerAddressChange(val: string) {
    setServerAddressInput(val);
    try {
      if (val.trim()) {
        window.localStorage.setItem('kantorrelay_custom_server_url', val);
      } else {
        window.localStorage.removeItem('kantorrelay_custom_server_url');
      }
    } catch {
      // Ignore storage failures
    }
  }

  async function handleGenerate(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    const trimmed = label.trim();
    if (!trimmed) {
      setFormError('Masukkan nama label komputer atau nama karyawan terlebih dahulu.');
      return;
    }
    setCreating(true);
    try {
      await onCreateToken(trimmed);
      setLabel('');
    } finally {
      setCreating(false);
    }
  }

  async function copyText(key: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedCode(key);
      setTimeout(() => setCopiedCode(null), 2000);
    } catch {
      // Fallback if clipboard blocked in headless context
      setCopiedCode(key);
      setTimeout(() => setCopiedCode(null), 2000);
    }
  }

  async function downloadDesktopFile(endpoint: string, filename: string) {
    setFormError(null);
    try {
      const res = await fetch(endpoint, {
        headers: { Authorization: `Bearer ${authToken}` },
      });
      if (!res.ok) throw new Error('Gagal mengunduh berkas desktop.');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Gagal mengunduh berkas.');
    }
  }

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left: Create Pairing Code */}
        <section
          aria-label="Buat Kode Pairing Baru"
          className="lg:col-span-5 rounded-xl border border-slate-200 bg-white p-6 space-y-5"
        >
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">
              Buat Kode Akses Lintas Jaringan
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              Karyawan di WiFi atau kota berbeda cukup membuka tautan agen atau menjalankan skrip desktop dengan kode ini—tanpa VPN atau pengaturan router.
            </p>
          </div>

          <form onSubmit={handleGenerate} className="space-y-3">
            <div>
              <label htmlFor="pairing-label-input" className="block text-xs font-semibold text-slate-700">
                Nama Karyawan / Perangkat
              </label>
              <input
                id="pairing-label-input"
                type="text"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder="Contoh: PC Desain Budi (Bekasi)"
                className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
              />
              {formError && (
                <p role="alert" className="mt-1.5 text-xs text-rose-700">
                  {formError}
                </p>
              )}
            </div>

            <button
              type="submit"
              disabled={creating}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-medium text-white hover:bg-blue-800 disabled:opacity-60"
            >
              <KeyRound className="h-4 w-4" aria-hidden="true" />
              {creating ? 'Membuat Kode...' : 'Buat Kode Pairing 6 Digit'}
            </button>
          </form>

          <div className="border-t border-slate-100 pt-4 space-y-2 text-xs text-slate-600">
            <p className="font-semibold text-slate-800">Cara Kerja Beda Jaringan:</p>
            <ol className="list-decimal pl-4 space-y-1">
              <li>Admin membuat kode 6 digit di konsol ini.</li>
              <li>Karyawan membuka Tautan Agen Browser atau menjalankan file agen Node.js.</li>
              <li>Kedua perangkat terhubung keluar lewat jalur WebSocket Relay aman.</li>
            </ol>
          </div>
        </section>

        {/* Right: Active Code & Connection Methods */}
        <section
          aria-label="Detail Koneksi Agen Karyawan"
          className="lg:col-span-7 rounded-xl border border-slate-200 bg-white p-6 space-y-6"
        >
          {activeToken ? (
            <>
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-slate-100 pb-5">
                <div>
                  <p className="text-xs font-medium text-slate-500">
                    Kode Pairing Aktif · {activeToken.label}
                  </p>
                  <p
                    data-testid="generated-pairing-code"
                    className="mt-1 font-mono text-3xl font-semibold tracking-wider text-slate-900 tabular-nums"
                  >
                    {formatPairingCode(activeToken.code)}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => copyText(`code-${activeToken.code}`, activeToken.code)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
                  >
                    {copiedCode === `code-${activeToken.code}` ? (
                      <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    {copiedCode === `code-${activeToken.code}` ? 'Kode Disalin' : 'Salin Kode'}
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenAgentInTab(activeToken.code)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-slate-800 whitespace-nowrap shrink-0"
                  >
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    Uji Mode Agen di Tab Ini
                  </button>
                </div>
              </div>

              {/* Option 1: Browser Web Agent */}
              <div className="space-y-2">
                <h3 className="font-display text-sm font-semibold text-slate-900">
                  Opsi 1 — Tautan Agen Browser (Tanpa Instalasi)
                </h3>
                <p className="text-xs text-slate-600">
                  Kirim tautan ini ke karyawan via WhatsApp/email. Karyawan bisa langsung membagikan layar &amp; memilih folder desain dari browser.
                </p>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    aria-label="Tautan agen browser untuk karyawan"
                    value={`${originUrl}/?mode=agent&code=${activeToken.code}`}
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-700"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      copyText(
                        `link-${activeToken.code}`,
                        `${originUrl}/?mode=agent&code=${activeToken.code}`,
                      )
                    }
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
                  >
                    {copiedCode === `link-${activeToken.code}` ? 'Tersalin' : 'Salin Tautan'}
                  </button>
                </div>
              </div>

              {/* Option 2: Windows 7-11 Batch + PowerShell Agent (Zero Node.js) */}
              <div className="space-y-3 border-t border-slate-100 pt-5">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <h3 className="font-display text-sm font-semibold text-slate-900">
                      Opsi 2 — Agen Windows 7 hingga Windows 11 (.bat, Auto-Start Windows)
                    </h3>
                    <p className="text-xs text-slate-600">
                      Khusus PC karyawan Windows 7, 8, 10, atau 11. Cukup jalankan sekali untuk mengatur folder desain dan mengaktifkan <strong>Auto-Start otomatis setiap Windows menyala</strong>—tanpa perlu pasang Node.js.
                    </p>
                  </div>
                  <a
                    href={`/api/agent/windows-bat?code=${encodeURIComponent(activeToken.code)}${
                      normalizedServerUrl ? `&server=${encodeURIComponent(normalizedServerUrl)}` : ''
                    }`}
                    className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-slate-800 whitespace-nowrap shrink-0"
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    Unduh Agen Windows 7–11 (.bat)
                  </a>
                </div>

                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-1.5">
                  <label
                    htmlFor="tailscale-server-input"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    Alamat IP Tailscale / Server Admin (Opsional, untuk Auto-Start Harian)
                  </label>
                  <input
                    id="tailscale-server-input"
                    type="text"
                    value={serverAddressInput}
                    onChange={(e) => handleServerAddressChange(e.target.value)}
                    placeholder="Contoh: 100.85.12.34 atau http://100.85.12.34:3000"
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
                  />
                  {normalizedServerUrl ? (
                    <p className="text-[11px] text-emerald-700">
                      Alamat tersemat otomatis di file <span className="font-mono">.bat</span>:{' '}
                      <span className="font-mono font-semibold">{normalizedServerUrl}</span>
                    </p>
                  ) : serverAddressInput.trim() ? (
                    <p className="text-[11px] text-rose-700">
                      Format alamat tidak valid. Masukkan IP Tailscale (mis. 100.85.12.34) atau URL http/https.
                    </p>
                  ) : (
                    <p className="text-[11px] text-slate-500">
                      Jika diisi IP Tailscale PC Admin, karyawan tidak perlu mengetik alamat server saat menjalankan file <span className="font-mono">.bat</span>.
                    </p>
                  )}
                </div>
              </div>

              {/* Option 3: Standalone Desktop Node.js Agent */}
              <div className="space-y-3 border-t border-slate-100 pt-5">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <h3 className="font-display text-sm font-semibold text-slate-900">
                      Opsi 3 — Skrip Agen Lintas OS (Node.js 22+ / macOS / Linux)
                    </h3>
                    <p className="text-xs text-slate-600">
                      Untuk Mac atau Windows 10/11 yang sudah terpasang Node.js 22+ agar berjalan otomatis di latar belakang.
                    </p>
                  </div>
                  <a
                    href={`/api/agent/script?code=${encodeURIComponent(activeToken.code)}${
                      normalizedServerUrl ? `&server=${encodeURIComponent(normalizedServerUrl)}` : ''
                    }`}
                    className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0"
                  >
                    <Download className="h-3.5 w-3.5 text-slate-600" aria-hidden="true" />
                    Unduh agent-karyawan.mjs
                  </a>
                </div>

                <div className="rounded-lg border border-slate-200 bg-slate-900 p-3.5 text-xs text-slate-100">
                  <div className="flex items-center gap-2 text-slate-400 mb-1.5">
                    <Terminal className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Jalankan di terminal komputer karyawan:</span>
                  </div>
                  <code className="block font-mono text-emerald-300 break-all">
                    node agent-karyawan-{activeToken.code}.mjs ./FolderDesain &quot;{activeToken.label}&quot;
                  </code>
                </div>
              </div>
            </>
          ) : (
            <div className="py-12 text-center">
              <KeyRound className="mx-auto h-8 w-8 text-slate-300" aria-hidden="true" />
              <p className="mt-3 font-display text-sm font-semibold text-slate-900">
                Belum ada kode pairing aktif
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Isi nama karyawan atau komputer di sebelah kiri lalu klik &quot;Buat Kode Pairing 6 Digit&quot;.
              </p>
            </div>
          )}
        </section>
      </div>

      {/* Desktop App (.exe Windows 7-11 & PWA) */}
      <section
        aria-label="Pasang Aplikasi Desktop Windows 7 sampai 11"
        className="rounded-xl border border-slate-200 bg-white p-6 space-y-4"
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">
              Pasang sebagai Aplikasi Desktop (Windows 7 – Windows 11)
            </h2>
            <p className="mt-1 text-xs text-slate-600">
              Gunakan <strong>Pasang Aplikasi Desktop (PWA)</strong> di bilah samping untuk Windows 10/11, atau unduh paket <strong>Electron v22</strong> di bawah ini untuk membuat file installer <code>.exe</code> yang mendukung penuh Windows 7 (32-bit &amp; 64-bit) hingga Windows 11.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => downloadDesktopFile('/api/desktop/electron-main', 'main.cjs')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              Unduh main.cjs
            </button>
            <button
              type="button"
              onClick={() => downloadDesktopFile('/api/desktop/electron-package', 'package.json')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              Unduh package.json (Win 7–11)
            </button>
          </div>
        </div>
        <div className="rounded-lg border border-slate-200 bg-slate-900 p-3.5 text-xs text-slate-100">
          <p className="text-slate-400 mb-1">
            Perintah membuat installer <code className="text-slate-200">.exe</code> Windows 7–11 dari folder berisi dua file di atas:
          </p>
          <code className="block font-mono text-emerald-300">
            npm install &amp;&amp; npm run build:win
          </code>
        </div>
      </section>

      {/* Free Self-Hosted on Admin PC (Tailscale Daily Auto-Start + Cloudflare Tunnel) */}
      <section
        aria-label="Jalankan Gratis di Komputer Sendiri"
        className="rounded-xl border border-slate-200 bg-white p-6 space-y-4"
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">
              Jalankan 100% Gratis di Komputer Admin (Tanpa Sewa Hosting)
            </h2>
            <p className="mt-1 text-xs text-slate-600">
              Untuk pemantauan rutin setiap hari dengan <strong>Auto-Start otomatis</strong> di beda WiFi atau beda kota, gunakan <strong>Tailscale</strong> (gratis, IP tetap tidak berubah walau PC dimatikan).
            </p>
          </div>
          <button
            type="button"
            onClick={() =>
              downloadDesktopFile(
                '/api/desktop/admin-autostart-bat',
                'KantorRelay-Server-Admin-AutoStart.bat',
              )
            }
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            Unduh Auto-Start Server Admin (.bat)
          </button>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-2">
            <p className="text-xs font-semibold text-slate-900">
              1. Auto-Start Server di PC Admin + Tailscale (Rekomendasi)
            </p>
            <ol className="list-decimal pl-4 space-y-1 text-xs text-slate-600">
              <li>
                Pasang <strong>Tailscale</strong> gratis di PC Admin dan PC Karyawan (<span className="font-mono">tailscale.com</span>; Win 7 pakai v1.48), login akun yang sama.
              </li>
              <li>
                Letakkan file <span className="font-mono">KantorRelay-Server-Admin-AutoStart.bat</span> di folder aplikasi ini, lalu jalankan sekali agar server otomatis menyala tiap Windows hidup.
              </li>
              <li>
                Salin IP Tailscale PC Admin (mis. <span className="font-mono">100.85.12.34</span>) ke kotak <strong>Alamat IP Tailscale</strong> di atas sebelum mengunduh file <span className="font-mono">.bat</span> karyawan.
              </li>
            </ol>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold text-slate-900">
                2. Alternatif Cepat Tanpa Tailscale (Cloudflare Tunnel)
              </p>
              <button
                type="button"
                onClick={() =>
                  copyText('tunnel-cmd', 'cloudflared tunnel --url http://localhost:3000')
                }
                className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
              >
                {copiedCode === 'tunnel-cmd' ? 'Disalin' : 'Salin'}
              </button>
            </div>
            <code className="block rounded bg-slate-900 px-3 py-2 font-mono text-xs text-emerald-300 break-all">
              cloudflared tunnel --url http://localhost:3000
            </code>
            <p className="text-xs text-slate-500">
              Atau jalankan manual dengan <span className="font-mono">npm install &amp;&amp; npm run build &amp;&amp; npm start</span> di PC Admin dan tempel URL <span className="font-mono">https://...trycloudflare.com</span> ke skrip karyawan.
            </p>
          </div>
        </div>
      </section>

      {/* Active Pairing Tokens List */}
      {pairingTokens.length > 0 && (
        <section aria-label="Daftar Kode Pairing Aktif" className="rounded-xl border border-slate-200 bg-white">
          <div className="border-b border-slate-200 px-5 py-3.5">
            <h3 className="font-display text-sm font-semibold text-slate-900">
              Kode Pairing Menunggu Koneksi ({pairingTokens.length})
            </h3>
          </div>
          <div className="divide-y divide-slate-100">
            {pairingTokens.map((tok) => (
              <div
                key={tok.code}
                className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 text-sm"
              >
                <div className="flex items-center gap-3">
                  <span className="font-mono font-semibold text-slate-900 tabular-nums">
                    {formatPairingCode(tok.code)}
                  </span>
                  <span className="text-slate-600">{tok.label}</span>
                </div>
                <div className="flex items-center gap-3 text-xs text-slate-500">
                  <span>Dibuat {formatRelativeTimeId(tok.createdAt)}</span>
                  <button
                    type="button"
                    onClick={() => onOpenAgentInTab(tok.code)}
                    className="font-medium text-blue-700 hover:underline"
                  >
                    Hubungkan Sekarang
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
