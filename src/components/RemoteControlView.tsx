import { useRef, useState, type MouseEvent, type WheelEvent } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Clipboard,
  FolderOpen,
  Keyboard,
  Lock,
  MessageSquare,
  Monitor,
  MousePointerClick,
  RefreshCw,
  Send,
} from 'lucide-react';
import {
  clampScrollSteps,
  formatRelativeTimeId,
  normalizePointerPercent,
  type RemoteCommandRecord,
  type Workstation,
} from '../utils/relayProtocol';

interface RemoteControlViewProps {
  workstations: Workstation[];
  selectedWorkstationId: string;
  liveFrames: Record<string, string>;
  commands: RemoteCommandRecord[];
  onChangeWorkstation: (id: string) => void;
  onSendCommand: (
    workstationId: string,
    type: RemoteCommandRecord['type'],
    payload: Record<string, unknown>,
  ) => Promise<void>;
  onOpenFiles: (workstationId: string) => void;
}

export function RemoteControlView({
  workstations,
  selectedWorkstationId,
  liveFrames,
  commands,
  onChangeWorkstation,
  onSendCommand,
  onOpenFiles,
}: RemoteControlViewProps) {
  const activeWs =
    workstations.find((w) => w.id === selectedWorkstationId) || workstations[0] || null;

  const [clipboardText, setClipboardText] = useState('');
  const [noticeText, setNoticeText] = useState('');
  const [typeTextValue, setTypeTextValue] = useState('');
  const [clickButton, setClickButton] = useState<'left' | 'double' | 'right' | 'drag'>('left');
  const [sending, setSending] = useState(false);
  const [pointerPulse, setPointerPulse] = useState<{ x: number; y: number } | null>(null);
  const [dragStart, setDragStart] = useState<{ x: number; y: number } | null>(null);
  const [dragCurrent, setDragCurrent] = useState<{ x: number; y: number } | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const lastWheelAtRef = useRef<number>(0);

  if (!activeWs) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white px-6 py-14 text-center">
        <p className="font-display text-base font-semibold text-slate-900">
          Tidak ada komputer karyawan untuk dikendalikan
        </p>
        <p className="mt-1 text-sm text-slate-500">
          Silakan buat kode pairing dan hubungkan perangkat karyawan terlebih dahulu.
        </p>
      </div>
    );
  }

  const wsCommands = commands.filter((c) => c.workstationId === activeWs.id).slice(0, 8);
  const liveFrameSrc = liveFrames[activeWs.id] || activeWs.previewImageUrl;
  const isOnline = activeWs.status === 'online';

  async function dispatch(
    type: RemoteCommandRecord['type'],
    payload: Record<string, unknown>,
    successMsg: string,
  ) {
    if (!activeWs) return;
    setSending(true);
    setFeedback(null);
    try {
      await onSendCommand(activeWs.id, type, payload);
      setFeedback(successMsg);
    } finally {
      setSending(false);
    }
  }

  function getRelativePercent(e: MouseEvent<HTMLDivElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: normalizePointerPercent(((e.clientX - rect.left) / rect.width) * 100),
      y: normalizePointerPercent(((e.clientY - rect.top) / rect.height) * 100),
    };
  }

  async function handleMouseDown(e: MouseEvent<HTMLDivElement>) {
    if (!isOnline || !activeWs || clickButton !== 'drag') return;
    const coords = getRelativePercent(e);
    setDragStart(coords);
    setDragCurrent(coords);
  }

  function handleMouseMove(e: MouseEvent<HTMLDivElement>) {
    if (!dragStart || clickButton !== 'drag') return;
    setDragCurrent(getRelativePercent(e));
  }

  async function handleMouseUp(e: MouseEvent<HTMLDivElement>) {
    if (!isOnline || !activeWs) {
      setDragStart(null);
      setDragCurrent(null);
      return;
    }
    const end = getRelativePercent(e);
    if (clickButton === 'drag' && dragStart) {
      const start = dragStart;
      setDragStart(null);
      setDragCurrent(null);
      const dist = Math.hypot(end.x - start.x, end.y - start.y);
      if (dist >= 2) {
        setPointerPulse(end);
        await dispatch(
          'drag',
          { fromX: start.x, fromY: start.y, toX: end.x, toY: end.y },
          `Seret mouse (${start.x}%, ${start.y}%) → (${end.x}%, ${end.y}%) dikirim.`,
        );
        return;
      }
    }
    setDragStart(null);
    setDragCurrent(null);
    if (clickButton !== 'drag') {
      setPointerPulse(end);
      const label =
        clickButton === 'right' ? 'Klik kanan' : clickButton === 'double' ? 'Klik ganda' : 'Klik kiri';
      await dispatch(
        'pointer',
        { x: end.x, y: end.y, button: clickButton },
        `${label} dikirim ke koordinat (${end.x}%, ${end.y}%).`,
      );
    }
  }

  async function handleWheel(e: WheelEvent<HTMLDivElement>) {
    if (!isOnline || !activeWs) return;
    const now = Date.now();
    if (now - lastWheelAtRef.current < 450) return;
    lastWheelAtRef.current = now;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = normalizePointerPercent(((e.clientX - rect.left) / rect.width) * 100);
    const y = normalizePointerPercent(((e.clientY - rect.top) / rect.height) * 100);
    const steps = clampScrollSteps(e.deltaY < 0 ? 3 : -3);
    setPointerPulse({ x, y });
    await dispatch(
      'scroll',
      { x, y, steps },
      `Gulir roda ${steps > 0 ? 'ke atas' : 'ke bawah'} dikirim ke layar.`,
    );
  }

  return (
    <div className="space-y-6">
      {/* Control Header */}
      <div className="flex flex-col gap-4 rounded-xl border border-slate-200 bg-white p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-3">
          <label htmlFor="remote-ws-select" className="text-xs font-semibold text-slate-500 whitespace-nowrap">
            Perangkat Aktif
          </label>
          <select
            id="remote-ws-select"
            value={activeWs.id}
            onChange={(e) => onChangeWorkstation(e.target.value)}
            className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-900 focus:border-blue-600 focus:outline-none"
          >
            {workstations.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name} — {w.employeeName} ({w.status === 'online' ? 'Terhubung' : 'Terputus'})
              </option>
            ))}
          </select>
          <span
            className={`text-xs font-semibold ${
              isOnline ? 'text-emerald-700' : 'text-rose-700'
            }`}
          >
            {isOnline ? 'Sesi Aktif' : 'Offline'}
          </span>
          <span className="text-slate-300" aria-hidden="true">
            ·
          </span>
          <span className="text-xs text-slate-500">{activeWs.networkLabel}</span>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => onOpenFiles(activeWs.id)}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <FolderOpen className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
            Buka Folder Desain
          </button>
          <button
            type="button"
            disabled={!isOnline || sending}
            onClick={() =>
              dispatch('lock-session', {}, `Permintaan kunci sesi dikirim ke ${activeWs.name}.`)
            }
            className="inline-flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-medium text-rose-800 hover:bg-rose-100 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Lock className="h-3.5 w-3.5" aria-hidden="true" />
            Kunci Sesi
          </button>
        </div>
      </div>

      {feedback && (
        <div role="status" className="rounded-lg border border-blue-200 bg-blue-50 px-4 py-2.5 text-sm text-blue-900">
          {feedback}
        </div>
      )}

      {/* Split Workspace: Remote Viewport + Controls */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Remote Desktop Screen Canvas */}
        <div className="xl:col-span-8 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <MousePointerClick className="h-4 w-4 text-slate-400 shrink-0" aria-hidden="true" />
              <span>Klik, seret (drag), atau gulir roda mouse di area layar</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div role="group" aria-label="Mode Kontrol Mouse" className="inline-flex flex-wrap rounded-lg border border-slate-200 bg-white p-0.5">
                {[
                  { id: 'left' as const, label: 'Klik Kiri' },
                  { id: 'double' as const, label: 'Klik Ganda' },
                  { id: 'right' as const, label: 'Klik Kanan' },
                  { id: 'drag' as const, label: 'Seret (Drag)' },
                ].map((mode) => (
                  <button
                    key={mode.id}
                    type="button"
                    onClick={() => setClickButton(mode.id)}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                      clickButton === mode.id
                        ? 'bg-slate-900 text-white'
                        : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    {mode.label}
                  </button>
                ))}
              </div>
              <div role="group" aria-label="Gulir Layar" className="inline-flex items-center gap-1">
                <button
                  type="button"
                  disabled={!isOnline || sending}
                  onClick={() =>
                    dispatch('scroll', { x: 50, y: 50, steps: 3 }, 'Gulir roda ke atas dikirim ke layar.')
                  }
                  aria-label="Gulir layar ke atas"
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
                >
                  <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                  Gulir Atas
                </button>
                <button
                  type="button"
                  disabled={!isOnline || sending}
                  onClick={() =>
                    dispatch('scroll', { x: 50, y: 50, steps: -3 }, 'Gulir roda ke bawah dikirim ke layar.')
                  }
                  aria-label="Gulir layar ke bawah"
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
                >
                  <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                  Gulir Bawah
                </button>
              </div>
              <span className="font-mono text-xs text-slate-500 tabular-nums whitespace-nowrap">
                {activeWs.screenSharing ? 'Siaran Layar Aktif' : 'Mode Siaga'}
              </span>
            </div>
          </div>

          <div
            onMouseDown={handleMouseDown}
            onMouseMove={handleMouseMove}
            onMouseUp={handleMouseUp}
            onMouseLeave={() => {
              setDragStart(null);
              setDragCurrent(null);
            }}
            onWheel={handleWheel}
            data-testid="remote-screen-viewport"
            className={`relative overflow-hidden rounded-xl border border-slate-200 bg-slate-900 aspect-[16/9] select-none ${
              clickButton === 'drag' ? 'cursor-grab active:cursor-grabbing' : 'cursor-crosshair'
            }`}
          >
            {isOnline && liveFrameSrc ? (
              <img
                src={liveFrameSrc}
                alt={`Tampilan layar jarak jauh ${activeWs.name}`}
                draggable={false}
                referrerPolicy="no-referrer"
                className="h-full w-full object-contain bg-slate-950 pointer-events-none"
              />
            ) : (
              <div className="flex h-full w-full flex-col items-center justify-center p-8 text-center text-slate-300">
                <Monitor className="h-10 w-10 text-slate-500" aria-hidden="true" />
                <p className="mt-3 font-display text-sm font-semibold text-white">
                  {isOnline
                    ? 'Karyawan belum mengaktifkan Bagikan Layar'
                    : 'Komputer karyawan sedang terputus'}
                </p>
                <p className="mt-1 max-w-md text-xs text-slate-400">
                  Minta karyawan menekan tombol &quot;Mulai Bagikan Layar&quot; di Mode Agen, atau langsung ambil file desain melalui menu Penjelajah File.
                </p>
              </div>
            )}

            {dragStart && dragCurrent && isOnline && (
              <div
                style={{
                  left: `${Math.min(dragStart.x, dragCurrent.x)}%`,
                  top: `${Math.min(dragStart.y, dragCurrent.y)}%`,
                  width: `${Math.max(2, Math.abs(dragCurrent.x - dragStart.x))}%`,
                  height: `${Math.max(2, Math.abs(dragCurrent.y - dragStart.y))}%`,
                }}
                className="pointer-events-none absolute border-2 border-dashed border-blue-400 bg-blue-500/20 rounded"
              />
            )}

            {pointerPulse && isOnline && (
              <div
                style={{ left: `${pointerPulse.x}%`, top: `${pointerPulse.y}%` }}
                className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2"
              >
                <span className="block h-5 w-5 rounded-full border-2 border-blue-400 bg-blue-500/30" />
              </div>
            )}
          </div>

          {/* Quick Keyboard Shortcuts */}
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <span className="text-xs font-medium text-slate-500 mr-1">Pintasan Cepat:</span>
            {[
              { label: 'Simpan (Ctrl+S)', keys: 'Ctrl+S' },
              { label: 'Ekspor (Ctrl+Shift+E)', keys: 'Ctrl+Shift+E' },
              { label: 'Undo (Ctrl+Z)', keys: 'Ctrl+Z' },
              { label: 'Salin (Ctrl+C)', keys: 'Ctrl+C' },
              { label: 'Enter', keys: 'Enter' },
            ].map((sc) => (
              <button
                key={sc.keys}
                type="button"
                disabled={!isOnline || sending}
                onClick={() =>
                  dispatch('shortcut', { keys: sc.keys }, `Pintasan ${sc.keys} dikirim ke ${activeWs.name}.`)
                }
                className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-mono text-xs text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                {sc.label}
              </button>
            ))}
            <button
              type="button"
              disabled={!isOnline || sending}
              onClick={() =>
                dispatch('refresh-files', {}, `Permintaan segarkan file dikirim ke ${activeWs.name}.`)
              }
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              Segarkan Folder
            </button>
          </div>
        </div>

        {/* Right Panel: Remote Keyboard Input + Clipboard Sync + On-screen Message + Command Log */}
        <div className="xl:col-span-4 space-y-5">
          {/* Live Keyboard Input Form */}
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!typeTextValue.trim()) return;
              await dispatch(
                'type-text',
                { text: typeTextValue },
                `Teks diketik ke jendela aktif ${activeWs.name}.`,
              );
              setTypeTextValue('');
            }}
            className="rounded-xl border border-slate-200 bg-white p-4 space-y-3"
          >
            <div className="flex items-center gap-2">
              <Keyboard className="h-4 w-4 text-slate-500" aria-hidden="true" />
              <label htmlFor="type-text-input" className="font-display text-sm font-semibold text-slate-900">
                Ketik ke Jendela Aktif Windows
              </label>
            </div>
            <input
              id="type-text-input"
              type="text"
              value={typeTextValue}
              onChange={(e) => setTypeTextValue(e.target.value)}
              placeholder="Ketik teks langsung ke aplikasi yang terbuka..."
              className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none"
            />
            <button
              type="submit"
              disabled={!isOnline || sending || !typeTextValue.trim()}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50"
            >
              <Send className="h-3.5 w-3.5" aria-hidden="true" />
              Kirim Ketikan Keyboard
            </button>
          </form>

          {/* Clipboard Sync Form */}
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!clipboardText.trim()) return;
              await dispatch(
                'clipboard',
                { text: clipboardText.trim() },
                `Teks dikirim ke clipboard ${activeWs.employeeName}.`,
              );
              setClipboardText('');
            }}
            className="rounded-xl border border-slate-200 bg-white p-4 space-y-3"
          >
            <div className="flex items-center gap-2">
              <Clipboard className="h-4 w-4 text-slate-500" aria-hidden="true" />
              <label htmlFor="clipboard-input" className="font-display text-sm font-semibold text-slate-900">
                Kirim ke Clipboard Karyawan
              </label>
            </div>
            <textarea
              id="clipboard-input"
              rows={2}
              value={clipboardText}
              onChange={(e) => setClipboardText(e.target.value)}
              placeholder="Tempel kode warna #1D4ED8, tautan brief, atau catatan revisi..."
              className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none"
            />
            <button
              type="submit"
              disabled={!isOnline || sending || !clipboardText.trim()}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50"
            >
              <Send className="h-3.5 w-3.5" aria-hidden="true" />
              Kirim ke Clipboard
            </button>
          </form>

          {/* On-screen Notice Form */}
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!noticeText.trim()) return;
              await dispatch(
                'notice',
                { message: noticeText.trim() },
                `Pesan layar dikirim ke ${activeWs.name}.`,
              );
              setNoticeText('');
            }}
            className="rounded-xl border border-slate-200 bg-white p-4 space-y-3"
          >
            <div className="flex items-center gap-2">
              <MessageSquare className="h-4 w-4 text-slate-500" aria-hidden="true" />
              <label htmlFor="notice-input" className="font-display text-sm font-semibold text-slate-900">
                Kirim Pesan Layar Karyawan
              </label>
            </div>
            <input
              id="notice-input"
              type="text"
              value={noticeText}
              onChange={(e) => setNoticeText(e.target.value)}
              placeholder="Contoh: Tolong ekspor ulang versi SVG..."
              className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none"
            />
            <button
              type="submit"
              disabled={!isOnline || sending || !noticeText.trim()}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-50"
            >
              <Send className="h-3.5 w-3.5" aria-hidden="true" />
              Tampilkan di Layar Karyawan
            </button>
          </form>

          {/* Command History */}
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <h3 className="font-display text-sm font-semibold text-slate-900">
              Riwayat Perintah ke {activeWs.name}
            </h3>
            {wsCommands.length === 0 ? (
              <p className="mt-3 text-xs text-slate-500">
                Belum ada perintah yang dikirim ke komputer ini.
              </p>
            ) : (
              <ul className="mt-3 divide-y divide-slate-100">
                {wsCommands.map((cmd) => (
                  <li key={cmd.id} className="py-2.5 text-xs">
                    <p className="font-medium text-slate-800">{cmd.summary}</p>
                    <p className="mt-0.5 text-slate-500 tabular-nums">
                      {formatRelativeTimeId(cmd.sentAt)} ·{' '}
                      <span className={cmd.acknowledged ? 'text-emerald-700 font-medium' : 'text-amber-700'}>
                        {cmd.acknowledged ? 'Diterima agen' : 'Terkirim ke relay'}
                      </span>
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
