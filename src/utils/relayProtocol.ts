export type WorkstationStatus = 'online' | 'idle' | 'offline';
export type AgentSourceType = 'browser' | 'desktop-node' | 'windows-ps' | 'studio-host';
export type DesignFileCategory = 'all' | 'vector' | 'raster' | 'ui' | 'document';

export interface DesignFileEntry {
  id: string;
  name: string;
  relativePath: string;
  folder: string;
  extension: string;
  sizeBytes: number;
  modifiedAt: string;
  category: Exclude<DesignFileCategory, 'all'>;
  previewUrl?: string;
  mimeType: string;
}

export interface Workstation {
  id: string;
  name: string;
  employeeName: string;
  roleTitle: string;
  networkLabel: string;
  locationLabel: string;
  osLabel: string;
  status: WorkstationStatus;
  sourceType: AgentSourceType;
  pairingCode: string;
  lastActiveAt: string;
  sharedFolderName: string;
  screenSharing: boolean;
  previewImageUrl?: string;
  files: DesignFileEntry[];
}

export interface TransferRecord {
  id: string;
  workstationId: string;
  workstationName: string;
  employeeName: string;
  fileName: string;
  relativePath: string;
  sizeBytes: number;
  transferredAt: string;
  status: 'completed' | 'failed';
}

export interface RemoteCommandRecord {
  id: string;
  workstationId: string;
  type:
    | 'clipboard'
    | 'notice'
    | 'shortcut'
    | 'pointer'
    | 'drag'
    | 'scroll'
    | 'type-text'
    | 'refresh-files'
    | 'lock-session';
  summary: string;
  payload: Record<string, unknown>;
  sentAt: string;
  acknowledged: boolean;
}

export interface PairingToken {
  code: string;
  createdAt: string;
  expiresAt: string;
  label: string;
  usedByWorkstationId?: string;
}

export function generatePairingCode(randomFn: () => number = Math.random): string {
  const num = Math.floor(100000 + randomFn() * 900000);
  return String(num);
}

export function isValidPairingCode(code: string): boolean {
  return /^\d{6}$/.test(code.trim());
}

export function formatPairingCode(code: string): string {
  const clean = code.replace(/\D/g, '').slice(0, 6);
  if (clean.length <= 3) return clean;
  return `${clean.slice(0, 3)}-${clean.slice(3)}`;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let value = bytes / 1024;
  let unitIdx = 0;
  while (value >= 1024 && unitIdx < units.length - 1) {
    value /= 1024;
    unitIdx += 1;
  }
  return `${value >= 10 ? value.toFixed(1) : value.toFixed(2)} ${units[unitIdx]}`;
}

export function classifyDesignFile(fileName: string): Exclude<DesignFileCategory, 'all'> {
  const dotIdx = fileName.lastIndexOf('.');
  const ext = dotIdx >= 0 ? fileName.slice(dotIdx + 1).toLowerCase() : '';
  if (['svg', 'ai', 'eps', 'cdr'].includes(ext)) return 'vector';
  if (['fig', 'sketch', 'xd', 'json'].includes(ext)) return 'ui';
  if (['pdf', 'indd', 'txt', 'md'].includes(ext)) return 'document';
  return 'raster';
}

export function getFileExtension(fileName: string): string {
  const dotIdx = fileName.lastIndexOf('.');
  return dotIdx >= 0 ? fileName.slice(dotIdx + 1).toLowerCase() : 'file';
}

export function sanitizeRelativePath(rawPath: string): string {
  const normalized = rawPath.replace(/\\/g, '/').replace(/^\/+/, '');
  const parts = normalized.split('/').filter((seg) => seg !== '' && seg !== '.' && seg !== '..');
  return parts.join('/');
}

export interface FileFilterOptions {
  query: string;
  category: DesignFileCategory;
  folder: string;
  sortBy: 'name' | 'size' | 'date';
  sortDir: 'asc' | 'desc';
}

export function filterAndSortFiles(
  files: DesignFileEntry[],
  options: FileFilterOptions,
): DesignFileEntry[] {
  const q = options.query.trim().toLowerCase();
  const filtered = files.filter((file) => {
    if (options.category !== 'all' && file.category !== options.category) return false;
    if (options.folder !== 'ALL' && file.folder !== options.folder) return false;
    if (q) {
      const hay = `${file.name} ${file.relativePath} ${file.extension}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const sorted = [...filtered].sort((a, b) => {
    let cmp = 0;
    if (options.sortBy === 'name') {
      cmp = a.name.localeCompare(b.name, 'id');
    } else if (options.sortBy === 'size') {
      cmp = a.sizeBytes - b.sizeBytes;
    } else {
      cmp = new Date(a.modifiedAt).getTime() - new Date(b.modifiedAt).getTime();
    }
    return options.sortDir === 'asc' ? cmp : -cmp;
  });

  return sorted;
}

export function extractFolders(files: DesignFileEntry[]): string[] {
  const set = new Set<string>();
  for (const file of files) {
    if (file.folder) set.add(file.folder);
  }
  return Array.from(set).sort((a, b) => a.localeCompare(b, 'id'));
}

export function formatRelativeTimeId(isoDate: string, nowMs: number = Date.now()): string {
  const ts = new Date(isoDate).getTime();
  if (!Number.isFinite(ts)) return 'Baru saja';
  const diffSec = Math.max(0, Math.floor((nowMs - ts) / 1000));
  if (diffSec < 60) return 'Baru saja';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} mnt lalu`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour} jam lalu`;
  const diffDay = Math.floor(diffHour / 24);
  return `${diffDay} hari lalu`;
}

export function normalizePointerPercent(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, Math.round(value)));
}

export function clampScrollSteps(steps: number): number {
  if (!Number.isFinite(steps) || steps === 0) return -3;
  return Math.max(-10, Math.min(10, Math.trunc(steps)));
}

export function buildRemoteCommandSummary(
  type: RemoteCommandRecord['type'],
  payload: Record<string, unknown>,
): string {
  switch (type) {
    case 'clipboard': {
      const text = String(payload.text ?? '').trim();
      const snippet = text.length > 42 ? `${text.slice(0, 42)}…` : text;
      return `Salin ke clipboard: "${snippet}"`;
    }
    case 'notice': {
      const msg = String(payload.message ?? '').trim();
      const snippet = msg.length > 42 ? `${msg.slice(0, 42)}…` : msg;
      return `Pesan layar: "${snippet}"`;
    }
    case 'shortcut':
      return `Kirim pintasan keyboard: ${String(payload.keys ?? 'Ctrl+S')}`;
    case 'pointer': {
      const btn = String(payload.button ?? 'left');
      const btnLabel =
        btn === 'right' ? 'Klik kanan' : btn === 'double' ? 'Klik ganda' : 'Klik kiri';
      return `${btnLabel} di koordinat (${normalizePointerPercent(Number(payload.x ?? 0))}%, ${normalizePointerPercent(Number(payload.y ?? 0))}%)`;
    }
    case 'drag': {
      const fx = normalizePointerPercent(Number(payload.fromX ?? 0));
      const fy = normalizePointerPercent(Number(payload.fromY ?? 0));
      const tx = normalizePointerPercent(Number(payload.toX ?? 0));
      const ty = normalizePointerPercent(Number(payload.toY ?? 0));
      return `Seret mouse (${fx}%, ${fy}%) → (${tx}%, ${ty}%)`;
    }
    case 'scroll': {
      const steps = clampScrollSteps(Number(payload.steps ?? -3));
      const dir = steps > 0 ? 'ke atas' : 'ke bawah';
      return `Gulir layar ${dir} (${Math.abs(steps)} klik)`;
    }
    case 'type-text': {
      const text = String(payload.text ?? '').trim();
      const snippet = text.length > 42 ? `${text.slice(0, 42)}…` : text;
      return `Ketik di layar aktif: "${snippet}"`;
    }
    case 'refresh-files':
      return 'Segarkan indeks folder desain';
    case 'lock-session':
      return 'Kunci sesi akses & hentikan kontrol';
  }
}

export function normalizeServerEndpointUrl(rawInput: string): string {
  const trimmed = rawInput.trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  if (/\s/.test(trimmed) || /[&|;$`<>^"']/.test(trimmed)) return '';

  let candidate = trimmed;
  if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(candidate)) {
    if (/^[a-zA-Z0-9.-]+:\d{1,5}$/.test(candidate)) {
      candidate = `http://${candidate}`;
    } else if (/^\d{1,3}(\.\d{1,3}){3}$/.test(candidate) || candidate === 'localhost') {
      candidate = `http://${candidate}:3000`;
    } else if (candidate.endsWith('.trycloudflare.com')) {
      candidate = `https://${candidate}`;
    } else if (/^[a-zA-Z0-9.-]+$/.test(candidate)) {
      candidate = `http://${candidate}:3000`;
    } else {
      return '';
    }
  }

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
    return `${parsed.origin}${parsed.pathname.replace(/\/+$/, '')}`;
  } catch {
    return '';
  }
}

