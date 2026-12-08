import { useMemo, useState } from 'react';
import {
  FolderOpen,
  Monitor,
  Plus,
  Search,
  Trash2,
  Wifi,
} from 'lucide-react';
import {
  formatBytes,
  formatPairingCode,
  formatRelativeTimeId,
  type Workstation,
} from '../utils/relayProtocol';

interface WorkstationsViewProps {
  workstations: Workstation[];
  transferCount: number;
  onSelectRemote: (workstationId: string) => void;
  onSelectFiles: (workstationId: string) => void;
  onOpenPairing: () => void;
  onRemoveWorkstation: (workstationId: string) => Promise<void>;
}

export function WorkstationsView({
  workstations,
  transferCount,
  onSelectRemote,
  onSelectFiles,
  onOpenPairing,
  onRemoveWorkstation,
}: WorkstationsViewProps) {
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'online' | 'offline'>('all');
  const [removingId, setRemovingId] = useState<string | null>(null);

  const onlineCount = useMemo(
    () => workstations.filter((w) => w.status === 'online').length,
    [workstations],
  );
  const totalFilesCount = useMemo(
    () => workstations.reduce((acc, w) => acc + w.files.length, 0),
    [workstations],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return workstations.filter((ws) => {
      if (statusFilter === 'online' && ws.status !== 'online') return false;
      if (statusFilter === 'offline' && ws.status === 'online') return false;
      if (!q) return true;
      return `${ws.name} ${ws.employeeName} ${ws.networkLabel} ${ws.locationLabel} ${ws.osLabel}`
        .toLowerCase()
        .includes(q);
    });
  }, [workstations, query, statusFilter]);

  async function handleDelete(ws: Workstation) {
    setRemovingId(ws.id);
    try {
      await onRemoveWorkstation(ws.id);
    } finally {
      setRemovingId(null);
    }
  }

  return (
    <div className="space-y-8">
      {/* KPI Overview Strip */}
      <section aria-label="Ringkasan Jaringan Studio" className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Komputer Terhubung</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {onlineCount} <span className="text-sm font-normal text-slate-400">/ {workstations.length}</span>
          </p>
          <p className="mt-1 text-xs text-slate-500">Siap diakses lintas jaringan</p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Total File Desain Terindeks</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {totalFilesCount}
          </p>
          <p className="mt-1 text-xs text-slate-500">Siap preview &amp; unduh langsung</p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">File Berhasil Diambil</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {transferCount}
          </p>
          <p className="mt-1 text-xs text-slate-500">Tercatat di riwayat transfer</p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Jalur Koneksi Relay</p>
          <p className="mt-2 font-display text-lg font-semibold text-slate-900">
            WebSocket Aman
          </p>
          <p className="mt-1 text-xs text-slate-500">Tanpa VPN &amp; beda WiFi tetap tembus</p>
        </div>
      </section>

      {/* Toolbar: Search + Status Segmented Filter */}
      <section aria-label="Filter Komputer Karyawan" className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative w-full sm:max-w-sm">
          <label htmlFor="search-workstations" className="sr-only">
            Cari komputer atau nama karyawan
          </label>
          <Search
            className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400"
            aria-hidden="true"
          />
          <input
            id="search-workstations"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Cari nama karyawan, PC, atau kota..."
            className="w-full rounded-lg border border-slate-200 bg-white py-2.5 pr-4 pl-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
          />
        </div>

        <div className="flex items-center gap-3">
          <div role="group" aria-label="Filter status koneksi" className="inline-flex rounded-lg bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setStatusFilter('all')}
              className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                statusFilter === 'all'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Semua ({workstations.length})
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter('online')}
              className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                statusFilter === 'online'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Terhubung ({onlineCount})
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter('offline')}
              className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                statusFilter === 'offline'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Terputus ({workstations.length - onlineCount})
            </button>
          </div>
        </div>
      </section>

      {/* Workstation List */}
      {filtered.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white px-6 py-14 text-center">
          <Wifi className="mx-auto h-8 w-8 text-slate-300" aria-hidden="true" />
          <h2 className="mt-3 font-display text-base font-semibold text-slate-900">
            {workstations.length === 0
              ? 'Belum ada komputer karyawan terhubung'
              : 'Tidak ada komputer yang cocok dengan filter'}
          </h2>
          <p className="mx-auto mt-1 max-w-md text-sm text-slate-500">
            {workstations.length === 0
              ? 'Buat kode pairing 6 digit lalu buka Mode Agen di komputer karyawan pada jaringan WiFi mana pun.'
              : 'Ubah kata kunci pencarian atau pilih tab Semua untuk melihat perangkat lain.'}
          </p>
          <button
            type="button"
            onClick={onOpenPairing}
            className="mt-5 inline-flex items-center gap-2 rounded-lg bg-blue-700 px-4 py-2 text-sm font-medium text-white hover:bg-blue-800 whitespace-nowrap shrink-0"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Hubungkan Komputer Baru
          </button>
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white divide-y divide-slate-200">
          {filtered.map((ws) => {
            const totalSize = ws.files.reduce((acc, f) => acc + f.sizeBytes, 0);
            const isOnline = ws.status === 'online';

            return (
              <div
                key={ws.id}
                className="flex flex-col gap-5 p-5 transition-colors hover:bg-slate-50/70 lg:flex-row lg:items-center lg:justify-between"
              >
                <div className="min-w-0 flex-1 space-y-2">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <h2 className="font-display text-base font-semibold text-slate-900">
                      {ws.name}
                    </h2>
                    <span
                      className={`text-xs font-semibold ${
                        isOnline ? 'text-emerald-700' : 'text-rose-700'
                      }`}
                    >
                      {isOnline ? 'Terhubung' : 'Terputus'}
                    </span>
                    <span className="text-slate-300" aria-hidden="true">
                      ·
                    </span>
                    <span className="font-mono text-xs text-slate-500 tabular-nums">
                      Kode {formatPairingCode(ws.pairingCode)}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-sm text-slate-600">
                    <span className="font-medium text-slate-800">{ws.employeeName}</span>
                    <span className="text-slate-300" aria-hidden="true">
                      ·
                    </span>
                    <span>{ws.roleTitle}</span>
                    <span className="text-slate-300" aria-hidden="true">
                      ·
                    </span>
                    <span>{ws.networkLabel}</span>
                    <span className="text-slate-300" aria-hidden="true">
                      ·
                    </span>
                    <span>{ws.locationLabel}</span>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-500 tabular-nums">
                    <span>{ws.osLabel}</span>
                    <span aria-hidden="true">·</span>
                    <span>Folder: {ws.sharedFolderName}</span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {ws.files.length} file ({formatBytes(totalSize)})
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>Aktif {formatRelativeTimeId(ws.lastActiveAt)}</span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => onSelectFiles(ws.id)}
                    className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0"
                  >
                    <FolderOpen className="h-4 w-4 text-slate-500" aria-hidden="true" />
                    Ambil File Desain
                  </button>
                  <button
                    type="button"
                    onClick={() => onSelectRemote(ws.id)}
                    className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 whitespace-nowrap shrink-0"
                  >
                    <Monitor className="h-4 w-4" aria-hidden="true" />
                    Akses Layar
                  </button>
                  <button
                    type="button"
                    disabled={removingId === ws.id}
                    onClick={() => handleDelete(ws)}
                    aria-label={`Putuskan dan hapus ${ws.name}`}
                    className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 text-slate-500 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700 disabled:opacity-50"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
