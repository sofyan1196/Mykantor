import { useEffect, useMemo, useState } from 'react';
import {
  CheckSquare,
  Download,
  FileCode2,
  FileImage,
  FileText,
  Folder,
  RefreshCw,
  Search,
  Square,
} from 'lucide-react';
import {
  extractFolders,
  filterAndSortFiles,
  formatBytes,
  formatRelativeTimeId,
  type DesignFileCategory,
  type DesignFileEntry,
  type TransferRecord,
  type Workstation,
} from '../utils/relayProtocol';

interface FileExplorerViewProps {
  workstations: Workstation[];
  selectedWorkstationId: string;
  transfers: TransferRecord[];
  authToken: string;
  onChangeWorkstation: (id: string) => void;
  onRefreshFolder: (workstationId: string) => Promise<void>;
  onDownloadComplete: () => Promise<void>;
}

const CATEGORY_TABS: Array<{ id: DesignFileCategory; label: string }> = [
  { id: 'all', label: 'Semua' },
  { id: 'vector', label: 'Vektor' },
  { id: 'raster', label: 'Gambar / PSD' },
  { id: 'ui', label: 'UI & Token' },
  { id: 'document', label: 'Dokumen PDF' },
];

export function FileExplorerView({
  workstations,
  selectedWorkstationId,
  transfers,
  authToken,
  onChangeWorkstation,
  onRefreshFolder,
  onDownloadComplete,
}: FileExplorerViewProps) {
  const activeWs =
    workstations.find((w) => w.id === selectedWorkstationId) || workstations[0] || null;

  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<DesignFileCategory>('all');
  const [folder, setFolder] = useState('ALL');
  const [sortBy, setSortBy] = useState<'name' | 'size' | 'date'>('name');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [selectedFileId, setSelectedFileId] = useState<string | null>(null);
  const [checkedIds, setCheckedIds] = useState<Set<string>>(new Set());
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [batchBusy, setBatchBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null);
  const [previewObjectUrl, setPreviewObjectUrl] = useState<string | null>(null);

  const folders = useMemo(() => (activeWs ? extractFolders(activeWs.files) : []), [activeWs]);

  const filteredFiles = useMemo(() => {
    if (!activeWs) return [];
    return filterAndSortFiles(activeWs.files, {
      query,
      category,
      folder,
      sortBy,
      sortDir,
    });
  }, [activeWs, query, category, folder, sortBy, sortDir]);

  useEffect(() => {
    setFolder('ALL');
    setCheckedIds(new Set());
    setErrorMsg(null);
    if (activeWs && activeWs.files.length > 0) {
      setSelectedFileId(activeWs.files[0].id);
    } else {
      setSelectedFileId(null);
    }
  }, [activeWs?.id]);

  const inspectedFile: DesignFileEntry | null = useMemo(() => {
    if (!activeWs) return null;
    return (
      filteredFiles.find((f) => f.id === selectedFileId) ||
      filteredFiles[0] ||
      null
    );
  }, [activeWs, filteredFiles, selectedFileId]);

  useEffect(() => {
    const rawPreviewUrl = inspectedFile?.previewUrl;
    if (!rawPreviewUrl || !authToken) {
      setPreviewObjectUrl(null);
      return;
    }
    let active = true;
    let createdUrl: string | null = null;
    fetch(rawPreviewUrl, {
      headers: { Authorization: `Bearer ${authToken}` },
    })
      .then((res) => (res.ok ? res.blob() : null))
      .then((blob) => {
        if (!active || !blob) return;
        createdUrl = URL.createObjectURL(blob);
        setPreviewObjectUrl(createdUrl);
      })
      .catch(() => {
        if (active) setPreviewObjectUrl(null);
      });

    return () => {
      active = false;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [inspectedFile?.previewUrl, authToken]);

  function toggleChecked(id: string) {
    setCheckedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function downloadSingleFile(ws: Workstation, file: DesignFileEntry) {
    setErrorMsg(null);
    setNoticeMsg(null);
    setDownloadingId(file.id);
    try {
      const url = `/api/workstations/${encodeURIComponent(ws.id)}/files/download?path=${encodeURIComponent(
        file.relativePath,
      )}`;
      const res = await fetch(url, {
        headers: { Authorization: `Bearer ${authToken}` },
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || 'Gagal mengunduh file dari komputer karyawan.');
      }
      const blob = await res.blob();
      const objectUrl = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = objectUrl;
      anchor.download = file.name;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(objectUrl);

      setNoticeMsg(`File "${file.name}" berhasil diambil dari ${ws.name}.`);
      await onDownloadComplete();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mengunduh file.');
    } finally {
      setDownloadingId(null);
    }
  }

  async function downloadSelectedBatch() {
    if (!activeWs || checkedIds.size === 0) return;
    setBatchBusy(true);
    setErrorMsg(null);
    const targets = activeWs.files.filter((f) => checkedIds.has(f.id));
    for (const file of targets) {
      await downloadSingleFile(activeWs, file);
    }
    setCheckedIds(new Set());
    setBatchBusy(false);
  }

  async function handleRefresh() {
    if (!activeWs) return;
    setRefreshing(true);
    setErrorMsg(null);
    try {
      await onRefreshFolder(activeWs.id);
      setNoticeMsg(`Permintaan segarkan folder dikirim ke ${activeWs.name}.`);
    } finally {
      setRefreshing(false);
    }
  }

  function renderCategoryIcon(cat: DesignFileEntry['category']) {
    if (cat === 'vector' || cat === 'ui') {
      return <FileCode2 className="h-4 w-4 text-blue-600 shrink-0" aria-hidden="true" />;
    }
    if (cat === 'document') {
      return <FileText className="h-4 w-4 text-amber-600 shrink-0" aria-hidden="true" />;
    }
    return <FileImage className="h-4 w-4 text-slate-600 shrink-0" aria-hidden="true" />;
  }

  if (!activeWs) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white px-6 py-14 text-center">
        <p className="font-display text-base font-semibold text-slate-900">
          Belum ada komputer karyawan terdaftar
        </p>
        <p className="mt-1 text-sm text-slate-500">
          Hubungkan komputer karyawan terlebih dahulu untuk menjelajahi dan mengambil file desain.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Workstation Switcher & Refresh Bar */}
      <div className="flex flex-col gap-4 rounded-xl border border-slate-200 bg-white p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-4">
          <label htmlFor="file-ws-select" className="text-xs font-semibold text-slate-500 whitespace-nowrap">
            Komputer Sumber
          </label>
          <select
            id="file-ws-select"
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
          <span className="text-xs text-slate-500">
            Folder: <span className="font-mono text-slate-700">{activeWs.sharedFolderName}</span>
          </span>
        </div>

        <div className="flex items-center gap-2.5">
          {checkedIds.size > 0 && (
            <button
              type="button"
              disabled={batchBusy}
              onClick={downloadSelectedBatch}
              className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              {batchBusy ? 'Mengunduh...' : `Unduh ${checkedIds.size} File Terpilih`}
            </button>
          )}
          <button
            type="button"
            disabled={refreshing}
            onClick={handleRefresh}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60 whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
            Segarkan Indeks
          </button>
        </div>
      </div>

      {errorMsg && (
        <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          {errorMsg}
        </div>
      )}
      {noticeMsg && (
        <div role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          {noticeMsg}
        </div>
      )}

      {/* Search, Folder Filter & Category Tabs */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-full sm:w-64">
            <label htmlFor="search-design-files" className="sr-only">
              Cari nama file desain
            </label>
            <Search
              className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <input
              id="search-design-files"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Cari .svg, .jpg, .pdf, logo..."
              className="w-full rounded-lg border border-slate-200 bg-white py-2 pr-3 pl-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
            />
          </div>

          <label htmlFor="folder-select" className="sr-only">
            Filter folder
          </label>
          <select
            id="folder-select"
            value={folder}
            onChange={(e) => setFolder(e.target.value)}
            className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 focus:border-blue-600 focus:outline-none"
          >
            <option value="ALL">Semua Folder ({activeWs.files.length})</option>
            {folders.map((f) => (
              <option key={f} value={f}>
                Folder: {f}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div role="group" aria-label="Kategori file desain" className="inline-flex flex-wrap rounded-lg bg-slate-100 p-1">
            {CATEGORY_TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setCategory(tab.id)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                  category === tab.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <label htmlFor="sort-files" className="sr-only">
            Urutkan file
          </label>
          <select
            id="sort-files"
            value={`${sortBy}:${sortDir}`}
            onChange={(e) => {
              const [by, dir] = e.target.value.split(':') as ['name' | 'size' | 'date', 'asc' | 'desc'];
              setSortBy(by);
              setSortDir(dir);
            }}
            className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 focus:border-blue-600 focus:outline-none"
          >
            <option value="name:asc">Nama (A–Z)</option>
            <option value="size:desc">Ukuran Terbesar</option>
            <option value="date:desc">Terbaru Diubah</option>
          </select>
        </div>
      </div>

      {/* Main Split: File Table + Preview Inspector */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12 xl:items-start">
        <div className="xl:col-span-7 overflow-hidden rounded-xl border border-slate-200 bg-white">
          {filteredFiles.length === 0 ? (
            <div className="px-6 py-12 text-center">
              <Folder className="mx-auto h-8 w-8 text-slate-300" aria-hidden="true" />
              <p className="mt-3 font-display text-sm font-semibold text-slate-900">
                Tidak ada file desain ditemukan
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Pastikan karyawan sudah memilih folder desain atau ubah kata kunci pencarian.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-500">
                  <tr>
                    <th className="w-10 px-4 py-3">
                      <span className="sr-only">Pilih</span>
                    </th>
                    <th className="px-3 py-3">Nama File</th>
                    <th className="px-3 py-3">Folder</th>
                    <th className="px-3 py-3 text-right">Ukuran</th>
                    <th className="px-4 py-3 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredFiles.map((file) => {
                    const isSelected = inspectedFile?.id === file.id;
                    const isChecked = checkedIds.has(file.id);
                    return (
                      <tr
                        key={file.id}
                        className={`transition-colors ${
                          isSelected ? 'bg-blue-50/60' : 'hover:bg-slate-50'
                        }`}
                      >
                        <td className="px-4 py-3">
                          <button
                            type="button"
                            onClick={() => toggleChecked(file.id)}
                            aria-label={`Pilih ${file.name}`}
                            className="flex items-center justify-center text-slate-500 hover:text-blue-700"
                          >
                            {isChecked ? (
                              <CheckSquare className="h-4 w-4 text-blue-700" aria-hidden="true" />
                            ) : (
                              <Square className="h-4 w-4" aria-hidden="true" />
                            )}
                          </button>
                        </td>
                        <td className="px-3 py-3">
                          <button
                            type="button"
                            onClick={() => setSelectedFileId(file.id)}
                            className="flex items-center gap-2.5 text-left font-medium text-slate-900 hover:text-blue-700"
                          >
                            {renderCategoryIcon(file.category)}
                            <span className="truncate max-w-[220px]">{file.name}</span>
                          </button>
                        </td>
                        <td className="px-3 py-3 text-xs text-slate-500">{file.folder}</td>
                        <td className="px-3 py-3 text-right font-mono text-xs text-slate-600 tabular-nums">
                          {formatBytes(file.sizeBytes)}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <button
                            type="button"
                            disabled={downloadingId === file.id || activeWs.status !== 'online'}
                            onClick={() => downloadSingleFile(activeWs, file)}
                            aria-label={`Unduh ${file.name}`}
                            className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 whitespace-nowrap shrink-0"
                          >
                            <Download className="h-3.5 w-3.5" aria-hidden="true" />
                            {downloadingId === file.id ? 'Mengambil...' : 'Unduh'}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Right File Inspector & Preview */}
        <aside aria-label="Pratinjau File Desain" className="xl:col-span-5 rounded-xl border border-slate-200 bg-white p-5">
          {inspectedFile ? (
            <div className="space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-medium text-slate-500">Pratinjau Aset Desain</p>
                  <h3 className="mt-0.5 truncate font-display text-base font-semibold text-slate-900">
                    {inspectedFile.name}
                  </h3>
                </div>
                <span className="font-mono text-xs font-medium uppercase text-slate-500">
                  .{inspectedFile.extension}
                </span>
              </div>

              <div className="overflow-hidden rounded-lg border border-slate-200 bg-slate-100 aspect-[4/3] flex items-center justify-center">
                {inspectedFile.previewUrl && previewObjectUrl ? (
                  <img
                    src={previewObjectUrl}
                    alt={`Pratinjau ${inspectedFile.name}`}
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="flex flex-col items-center justify-center p-6 text-center">
                    <FileText className="h-10 w-10 text-slate-400" aria-hidden="true" />
                    <p className="mt-2 font-mono text-xs font-medium text-slate-600">
                      {inspectedFile.relativePath}
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      Format .{inspectedFile.extension} siap diunduh langsung dari komputer {activeWs.employeeName}.
                    </p>
                  </div>
                )}
              </div>

              <dl className="grid grid-cols-2 gap-3 border-t border-slate-100 pt-4 text-xs">
                <div>
                  <dt className="text-slate-500">Lokasi Folder</dt>
                  <dd className="mt-0.5 font-mono text-slate-800 truncate">{inspectedFile.relativePath}</dd>
                </div>
                <div>
                  <dt className="text-slate-500">Ukuran Berkas</dt>
                  <dd className="mt-0.5 font-mono text-slate-800 tabular-nums">
                    {formatBytes(inspectedFile.sizeBytes)}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">Pemilik Workstation</dt>
                  <dd className="mt-0.5 font-medium text-slate-800">{activeWs.employeeName}</dd>
                </div>
                <div>
                  <dt className="text-slate-500">Diubah Terakhir</dt>
                  <dd className="mt-0.5 font-mono text-slate-800 tabular-nums">
                    {formatRelativeTimeId(inspectedFile.modifiedAt)}
                  </dd>
                </div>
              </dl>

              <button
                type="button"
                disabled={downloadingId === inspectedFile.id || activeWs.status !== 'online'}
                onClick={() => downloadSingleFile(activeWs, inspectedFile)}
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-medium text-white hover:bg-blue-800 disabled:opacity-50"
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                {downloadingId === inspectedFile.id
                  ? 'Mengunduh melalui Relay...'
                  : 'Unduh File ke Komputer Saya'}
              </button>
            </div>
          ) : (
            <div className="py-12 text-center text-sm text-slate-500">
              Pilih salah satu file di sebelah kiri untuk melihat detail dan mengunduhnya.
            </div>
          )}
        </aside>
      </div>

      {/* Transfer History Table */}
      <section aria-label="Riwayat Pengambilan File" className="rounded-xl border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-5 py-4">
          <h3 className="font-display text-sm font-semibold text-slate-900">
            Riwayat File Desain Diambil
          </h3>
        </div>
        {transfers.length === 0 ? (
          <p className="px-5 py-8 text-center text-sm text-slate-500">
            Belum ada file yang diunduh pada sesi ini.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
                <tr>
                  <th className="px-5 py-2.5 font-semibold">Nama File</th>
                  <th className="px-3 py-2.5 font-semibold">Komputer Sumber</th>
                  <th className="px-3 py-2.5 font-semibold text-right">Ukuran</th>
                  <th className="px-5 py-2.5 font-semibold text-right">Waktu Ambil</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {transfers.slice(0, 8).map((tr) => (
                  <tr key={tr.id}>
                    <td className="px-5 py-2.5 font-medium text-slate-800">{tr.fileName}</td>
                    <td className="px-3 py-2.5 text-slate-600">
                      {tr.workstationName} · {tr.employeeName}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono text-slate-600 tabular-nums">
                      {formatBytes(tr.sizeBytes)}
                    </td>
                    <td className="px-5 py-2.5 text-right font-mono text-slate-500 tabular-nums">
                      {formatRelativeTimeId(tr.transferredAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
