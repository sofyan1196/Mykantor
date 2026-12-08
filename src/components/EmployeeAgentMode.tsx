import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Clipboard,
  FolderUp,
  Monitor,
  MonitorOff,
  Wifi,
} from 'lucide-react';
import {
  classifyDesignFile,
  formatBytes,
  formatPairingCode,
  formatRelativeTimeId,
  getFileExtension,
  isValidPairingCode,
  sanitizeRelativePath,
  type DesignFileEntry,
  type RemoteCommandRecord,
  type Workstation,
} from '../utils/relayProtocol';

interface EmployeeAgentModeProps {
  initialCode?: string;
  onExitToAdmin: () => void;
}

export function EmployeeAgentMode({
  initialCode = '',
  onExitToAdmin,
}: EmployeeAgentModeProps) {
  const [pairingCode, setPairingCode] = useState(initialCode);
  const [pcName, setPcName] = useState('Laptop-Studio-Luar');
  const [employeeName, setEmployeeName] = useState('');
  const [networkLabel, setNetworkLabel] = useState('WiFi Rumah / Hotspot');
  const [locationLabel, setLocationLabel] = useState('Luar Kantor');
  const [connecting, setConnecting] = useState(false);
  const [connectError, setConnectError] = useState<string | null>(null);

  const [registeredWs, setRegisteredWs] = useState<Workstation | null>(null);
  const [sharedFiles, setSharedFiles] = useState<DesignFileEntry[]>([]);
  const [screenSharing, setScreenSharing] = useState(false);
  const [screenError, setScreenError] = useState<string | null>(null);
  const [incomingCommands, setIncomingCommands] = useState<RemoteCommandRecord[]>([]);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const fileMapRef = useRef<Map<string, File>>(new Map());
  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const frameTimerRef = useRef<number | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    return () => {
      stopScreenShare();
      if (wsRef.current) {
        wsRef.current.close();
      }
    };
  }, []);

  function stopScreenShare() {
    if (frameTimerRef.current) {
      window.clearInterval(frameTimerRef.current);
      frameTimerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setScreenSharing(false);
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'agent:screen-status', screenSharing: false }));
    }
  }

  async function startScreenShare() {
    setScreenError(null);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) {
      setScreenError('Browser ini tidak mendukung berbagi layar langsung (getDisplayMedia).');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: 5 },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }

      const track = stream.getVideoTracks()[0];
      track.addEventListener('ended', () => {
        stopScreenShare();
      });

      setScreenSharing(true);
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ type: 'agent:screen-status', screenSharing: true }));
      }

      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      frameTimerRef.current = window.setInterval(() => {
        const video = videoRef.current;
        if (!video || video.videoWidth === 0 || !ctx || !wsRef.current) return;
        if (wsRef.current.readyState !== WebSocket.OPEN) return;
        const targetW = 960;
        const targetH = Math.round((video.videoHeight / video.videoWidth) * targetW) || 540;
        canvas.width = targetW;
        canvas.height = targetH;
        ctx.drawImage(video, 0, 0, targetW, targetH);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.65);
        wsRef.current.send(JSON.stringify({ type: 'agent:screen-frame', dataUrl }));
      }, 1000);
    } catch {
      setScreenError('Izin berbagi layar dibatalkan oleh pengguna atau diblokir browser.');
    }
  }

  function handleConnectSubmit(e: React.FormEvent) {
    e.preventDefault();
    setConnectError(null);
    const cleanCode = pairingCode.replace(/\D/g, '');
    if (!isValidPairingCode(cleanCode)) {
      setConnectError('Kode pairing wajib berisi 6 digit angka dari Konsol Admin.');
      return;
    }
    if (!employeeName.trim()) {
      setConnectError('Nama karyawan wajib diisi agar admin mengenali perangkat Anda.');
      return;
    }

    setConnecting(true);
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${proto}//${window.location.host}/ws`);
    wsRef.current = ws;

    ws.addEventListener('open', () => {
      ws.send(
        JSON.stringify({
          type: 'agent:register',
          pairingCode: cleanCode,
          name: pcName.trim() || `PC-${cleanCode}`,
          employeeName: employeeName.trim(),
          roleTitle: 'Agen Browser Karyawan',
          networkLabel: networkLabel.trim() || 'WiFi Eksternal',
          locationLabel: locationLabel.trim() || 'Luar Kantor',
          osLabel: navigator.platform || 'Web Browser',
          sharedFolderName: 'Belum memilih folder',
          sourceType: 'browser',
          screenSharing: false,
          files: [],
        }),
      );
    });

    ws.addEventListener('message', async (ev) => {
      const msg = JSON.parse(String(ev.data));
      if (msg.type === 'agent:error') {
        setConnecting(false);
        setConnectError(msg.error || 'Gagal menghubungkan ke Relay Hub.');
        ws.close();
      } else if (msg.type === 'agent:registered') {
        setConnecting(false);
        setRegisteredWs(msg.workstation);
      } else if (msg.type === 'agent:request-file') {
        const relPath = String(msg.relativePath || '');
        const fileObj = fileMapRef.current.get(relPath);
        if (!fileObj) {
          ws.send(
            JSON.stringify({
              type: 'agent:file-error',
              requestId: msg.requestId,
              error: 'File tidak ditemukan di folder yang dipilih.',
            }),
          );
          return;
        }
        try {
          const uploadRes = await fetch(
            `/api/agent/http/file-raw/${encodeURIComponent(String(msg.requestId))}`,
            {
              method: 'POST',
              headers: {
                'Content-Type': 'application/octet-stream',
                'X-File-Name': encodeURIComponent(fileObj.name),
                'X-Mime-Type': fileObj.type || 'application/octet-stream',
              },
              body: fileObj,
            },
          );
          if (!uploadRes.ok) throw new Error('Raw upload failed');
        } catch {
          const buf = await fileObj.arrayBuffer();
          const bytes = new Uint8Array(buf);
          let binary = '';
          const chunkSize = 0x8000;
          for (let i = 0; i < bytes.length; i += chunkSize) {
            binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
          }
          const base64 = btoa(binary);
          ws.send(
            JSON.stringify({
              type: 'agent:file-data',
              requestId: msg.requestId,
              fileName: fileObj.name,
              mimeType: fileObj.type || 'application/octet-stream',
              base64,
            }),
          );
        }
      } else if (msg.type === 'agent:command') {
        const cmd = msg.command as RemoteCommandRecord;
        setIncomingCommands((prev) => [cmd, ...prev]);
        if (cmd.type === 'lock-session') {
          stopScreenShare();
        }
        ws.send(JSON.stringify({ type: 'agent:command-ack', commandId: cmd.id }));
      } else if (msg.type === 'agent:kicked') {
        stopScreenShare();
        setRegisteredWs(null);
        setConnectError(msg.reason || 'Sesi diputus oleh admin.');
      }
    });

    ws.addEventListener('error', () => {
      setConnecting(false);
      setConnectError('Gagal tersambung ke server Relay Hub.');
    });
  }

  function handleFolderSelected(fileList: FileList | null) {
    if (!fileList || fileList.length === 0) return;
    const nextMap = new Map<string, File>();
    const entries: DesignFileEntry[] = [];
    let rootFolder = 'Folder Desain Terpilih';

    Array.from(fileList).forEach((file, idx) => {
      const rawRel = (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
      const rel = sanitizeRelativePath(rawRel);
      const parts = rel.split('/');
      if (parts.length > 1 && idx === 0) {
        rootFolder = parts[0];
      }
      const folder = parts.length > 1 ? parts.slice(0, -1).join('/') : 'Root';
      nextMap.set(rel, file);
      entries.push({
        id: `local-${idx}-${file.name}`,
        name: file.name,
        relativePath: rel,
        folder,
        extension: getFileExtension(file.name),
        sizeBytes: file.size,
        modifiedAt: new Date(file.lastModified).toISOString(),
        category: classifyDesignFile(file.name),
        mimeType: file.type || 'application/octet-stream',
      });
    });

    fileMapRef.current = nextMap;
    setSharedFiles(entries);

    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(
        JSON.stringify({
          type: 'agent:files-updated',
          sharedFolderName: rootFolder,
          files: entries,
        }),
      );
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-4 sm:gap-8 sm:px-6">
          <span className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
            KantorRelay Agen
          </span>
          <button
            type="button"
            onClick={onExitToAdmin}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 sm:px-3.5"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>
              <span className="hidden sm:inline">Kembali ke </span>Konsol Admin
            </span>
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 py-6 sm:px-6 sm:py-8">
        {!registeredWs ? (
          <div className="mx-auto max-w-lg rounded-xl border border-slate-200 bg-white p-6 space-y-5">
            <div>
              <h1 className="font-display text-xl font-semibold text-slate-900">
                Hubungkan Komputer Karyawan ke Studio
              </h1>
              <p className="mt-1 text-sm text-slate-600">
                Masukkan kode pairing 6 digit dari Admin agar layar dan folder desain Anda dapat diakses aman dari jaringan mana pun.
              </p>
            </div>

            <form onSubmit={handleConnectSubmit} className="space-y-4">
              <div>
                <label htmlFor="agent-code-input" className="block text-xs font-semibold text-slate-700">
                  Kode Pairing 6 Digit
                </label>
                <input
                  id="agent-code-input"
                  type="text"
                  inputMode="numeric"
                  maxLength={7}
                  value={pairingCode}
                  onChange={(e) => setPairingCode(e.target.value)}
                  placeholder="Contoh: 482910"
                  className="mt-1.5 w-full rounded-lg border border-slate-200 px-3.5 py-2.5 font-mono text-base tracking-wider text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="agent-employee-name" className="block text-xs font-semibold text-slate-700">
                    Nama Karyawan
                  </label>
                  <input
                    id="agent-employee-name"
                    type="text"
                    value={employeeName}
                    onChange={(e) => setEmployeeName(e.target.value)}
                    placeholder="Contoh: Budi Santoso"
                    className="mt-1.5 w-full rounded-lg border border-slate-200 px-3.5 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="agent-pc-name" className="block text-xs font-semibold text-slate-700">
                    Nama Komputer
                  </label>
                  <input
                    id="agent-pc-name"
                    type="text"
                    value={pcName}
                    onChange={(e) => setPcName(e.target.value)}
                    className="mt-1.5 w-full rounded-lg border border-slate-200 px-3.5 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="agent-network" className="block text-xs font-semibold text-slate-700">
                    Jaringan / WiFi Saat Ini
                  </label>
                  <input
                    id="agent-network"
                    type="text"
                    value={networkLabel}
                    onChange={(e) => setNetworkLabel(e.target.value)}
                    className="mt-1.5 w-full rounded-lg border border-slate-200 px-3.5 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="agent-location" className="block text-xs font-semibold text-slate-700">
                    Kota / Lokasi
                  </label>
                  <input
                    id="agent-location"
                    type="text"
                    value={locationLabel}
                    onChange={(e) => setLocationLabel(e.target.value)}
                    className="mt-1.5 w-full rounded-lg border border-slate-200 px-3.5 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </div>
              </div>

              {connectError && (
                <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800">
                  {connectError}
                </div>
              )}

              <button
                type="submit"
                disabled={connecting}
                className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-medium text-white hover:bg-blue-800 disabled:opacity-60"
              >
                <Wifi className="h-4 w-4" aria-hidden="true" />
                {connecting ? 'Menghubungkan ke Relay...' : 'Hubungkan Komputer Ini'}
              </button>
            </form>
          </div>
        ) : (
          <div className="space-y-6">
            {/* Active Connected Banner */}
            <div className="flex flex-col gap-4 rounded-xl border border-slate-200 bg-white p-5 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                  <h1 className="font-display text-lg font-semibold text-slate-900">
                    {registeredWs.name}
                  </h1>
                  <span className="text-xs font-semibold text-emerald-700 whitespace-nowrap">
                    Terhubung ke Relay
                  </span>
                </div>
                <p className="mt-1 text-xs text-slate-600">
                  {registeredWs.employeeName} · {registeredWs.networkLabel} · Kode{' '}
                  <span className="font-mono">{formatPairingCode(registeredWs.pairingCode)}</span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  stopScreenShare();
                  wsRef.current?.close();
                  setRegisteredWs(null);
                }}
                className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-2 text-xs font-medium text-rose-800 hover:bg-rose-100 whitespace-nowrap shrink-0"
              >
                Putuskan Sesi
              </button>
            </div>

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              {/* Left: Screen Share + Design Folder Picker */}
              <div className="lg:col-span-7 space-y-6">
                <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <h2 className="font-display text-sm font-semibold text-slate-900">
                        1. Bagikan Layar ke Admin
                      </h2>
                      <p className="text-xs text-slate-500">
                        Admin dapat memantau layar Anda secara langsung meski berbeda WiFi.
                      </p>
                    </div>
                    {screenSharing ? (
                      <button
                        type="button"
                        onClick={stopScreenShare}
                        className="inline-flex items-center justify-center gap-2 rounded-lg bg-rose-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-rose-700 whitespace-nowrap shrink-0"
                      >
                        <MonitorOff className="h-3.5 w-3.5" aria-hidden="true" />
                        Hentikan Siaran
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={startScreenShare}
                        className="inline-flex items-center justify-center gap-2 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-slate-800 whitespace-nowrap shrink-0"
                      >
                        <Monitor className="h-3.5 w-3.5" aria-hidden="true" />
                        Mulai Bagikan Layar
                      </button>
                    )}
                  </div>

                  {screenError && (
                    <p role="alert" className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                      {screenError}
                    </p>
                  )}

                  <video
                    ref={videoRef}
                    muted
                    playsInline
                    className={`w-full rounded-lg border border-slate-200 bg-slate-950 aspect-video ${
                      screenSharing ? 'block' : 'hidden'
                    }`}
                  />
                </section>

                <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <h2 className="font-display text-sm font-semibold text-slate-900">
                        2. Bagikan Folder File Desain ({sharedFiles.length} file)
                      </h2>
                      <p className="text-xs text-slate-500">
                        Pilih folder kerja desain di komputer Anda agar Admin dapat mengunduh file yang dibutuhkan.
                      </p>
                    </div>
                    <input
                      ref={folderInputRef}
                      type="file"
                      multiple
                      webkitdirectory=""
                      className="sr-only"
                      onChange={(e) => handleFolderSelected(e.target.files)}
                    />
                    <button
                      type="button"
                      onClick={() => folderInputRef.current?.click()}
                      className="inline-flex items-center justify-center gap-2 rounded-lg bg-blue-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-800 whitespace-nowrap shrink-0"
                    >
                      <FolderUp className="h-3.5 w-3.5" aria-hidden="true" />
                      Pilih Folder / File
                    </button>
                  </div>

                  {sharedFiles.length > 0 && (
                    <ul className="max-h-56 overflow-y-auto divide-y divide-slate-100 rounded-lg border border-slate-200">
                      {sharedFiles.slice(0, 30).map((f) => (
                        <li key={f.id} className="flex items-center justify-between px-3 py-2 text-xs">
                          <span className="truncate font-medium text-slate-800">{f.relativePath}</span>
                          <span className="font-mono text-slate-500 tabular-nums shrink-0 ml-3">
                            {formatBytes(f.sizeBytes)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              </div>

              {/* Right: Incoming Admin Commands & Clipboard */}
              <section className="lg:col-span-5 rounded-xl border border-slate-200 bg-white p-5 space-y-4">
                <h2 className="font-display text-sm font-semibold text-slate-900">
                  Instruksi &amp; Clipboard dari Admin
                </h2>
                {incomingCommands.length === 0 ? (
                  <p className="py-8 text-center text-xs text-slate-500">
                    Belum ada instruksi atau teks clipboard masuk dari Admin.
                  </p>
                ) : (
                  <ul className="divide-y divide-slate-100">
                    {incomingCommands.map((cmd) => (
                      <li key={cmd.id} className="py-3 text-xs space-y-1.5">
                        <p className="font-medium text-slate-900">{cmd.summary}</p>
                        <div className="flex items-center justify-between text-slate-500">
                          <span>{formatRelativeTimeId(cmd.sentAt)}</span>
                          {cmd.type === 'clipboard' && typeof cmd.payload.text === 'string' && (
                            <button
                              type="button"
                              onClick={async () => {
                                await navigator.clipboard
                                  .writeText(String(cmd.payload.text))
                                  .catch(() => {});
                                setCopiedId(cmd.id);
                                setTimeout(() => setCopiedId(null), 1500);
                              }}
                              className="inline-flex items-center gap-1 font-medium text-blue-700 hover:underline"
                            >
                              {copiedId === cmd.id ? (
                                <Check className="h-3 w-3" aria-hidden="true" />
                              ) : (
                                <Clipboard className="h-3 w-3" aria-hidden="true" />
                              )}
                              {copiedId === cmd.id ? 'Disalin' : 'Salin Teks'}
                            </button>
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
