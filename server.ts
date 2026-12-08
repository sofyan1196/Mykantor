import 'dotenv/config';
import express from 'express';
import http from 'http';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { WebSocketServer, WebSocket } from 'ws';
import {
  buildRemoteCommandSummary,
  classifyDesignFile,
  generatePairingCode,
  getFileExtension,
  isValidPairingCode,
  normalizeServerEndpointUrl,
  sanitizeRelativePath,
  type DesignFileEntry,
  type PairingToken,
  type RemoteCommandRecord,
  type TransferRecord,
  type Workstation,
} from './src/utils/relayProtocol.ts';

const PORT = Number(process.env.PORT || 3000);
const DATA_DIR = path.resolve(process.cwd(), '.data');
const STATE_FILE = path.join(DATA_DIR, 'relay-state.json');
const STUDIOS_DIR = path.join(DATA_DIR, 'studios');

interface AdminAuthRecord {
  salt: string;
  hash: string;
}

interface PersistedState {
  workstations: Workstation[];
  transfers: TransferRecord[];
  commands: RemoteCommandRecord[];
  pairingTokens: PairingToken[];
  adminAuth?: AdminAuthRecord | null;
}

const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const revokedTokens = new Set<string>();

function getEnvAdminPasscode(): string {
  return (process.env.ADMIN_PASSCODE || '').trim();
}

function hashPasscode(passcode: string, saltHex?: string): AdminAuthRecord {
  const salt = saltHex || crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(passcode, salt, 64).toString('hex');
  return { salt, hash };
}

function verifyPasscode(passcode: string, record: AdminAuthRecord): boolean {
  const derived = crypto.scryptSync(passcode, record.salt, 64);
  const stored = Buffer.from(record.hash, 'hex');
  if (derived.length !== stored.length) return false;
  return crypto.timingSafeEqual(derived, stored);
}

function createAdminToken(): string {
  const payload = Buffer.from(
    JSON.stringify({
      role: 'admin',
      jti: crypto.randomUUID(),
      exp: Date.now() + SESSION_TTL_MS,
    }),
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifyAdminToken(token: string | undefined | null): boolean {
  if (!token || typeof token !== 'string') return false;
  if (revokedTokens.has(token)) return false;
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [payload, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(payload)
    .digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return false;
  }
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      role?: string;
      exp?: number;
    };
    return parsed.role === 'admin' && typeof parsed.exp === 'number' && parsed.exp > Date.now();
  } catch {
    return false;
  }
}

function extractBearerToken(req: express.Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  return header.slice('Bearer '.length).trim() || null;
}

function isAdminConfigured(): boolean {
  return Boolean(getEnvAdminPasscode() || state.adminAuth);
}

function ensureDirectories() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(STUDIOS_DIR, { recursive: true });
}

function writeSampleStudioFiles() {
  const rakaDir = path.join(STUDIOS_DIR, 'ws-raka-studio');
  const dinaDir = path.join(STUDIOS_DIR, 'ws-dina-mac');
  fs.mkdirSync(path.join(rakaDir, 'Kemasan'), { recursive: true });
  fs.mkdirSync(path.join(rakaDir, 'Brand-Logo'), { recursive: true });
  fs.mkdirSync(path.join(rakaDir, 'Dokumen-Cetak'), { recursive: true });
  fs.mkdirSync(path.join(dinaDir, 'UI-Fintech'), { recursive: true });
  fs.mkdirSync(path.join(dinaDir, 'Social-Campaign'), { recursive: true });

  const imgPkg = path.resolve(
    process.cwd(),
    'src/assets/images/design_brand_packaging_1796720388144.jpg',
  );
  const imgUi = path.resolve(
    process.cwd(),
    'src/assets/images/design_mobile_ui_kit_1796720386083.jpg',
  );
  const imgScreen = path.resolve(
    process.cwd(),
    'src/assets/images/workstation_desktop_preview_1796720386914.jpg',
  );

  const rakaPkgDest = path.join(rakaDir, 'Kemasan', 'Aurora_Coffee_Mockup_Final.jpg');
  if (fs.existsSync(imgPkg) && !fs.existsSync(rakaPkgDest)) {
    fs.copyFileSync(imgPkg, rakaPkgDest);
  }

  const rakaVectorDest = path.join(rakaDir, 'Brand-Logo', 'Aurora_Architects_Logo.svg');
  if (!fs.existsSync(rakaVectorDest)) {
    fs.writeFileSync(
      rakaVectorDest,
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 420 220" width="420" height="220">
  <rect width="420" height="220" fill="#F8FAFC"/>
  <polygon points="210,32 288,162 132,162" fill="none" stroke="#0F172A" stroke-width="10" stroke-linejoin="round"/>
  <line x1="168" y1="128" x2="252" y2="128" stroke="#1D4ED8" stroke-width="8" stroke-linecap="round"/>
  <text x="210" y="196" text-anchor="middle" font-family="sans-serif" font-size="18" font-weight="700" letter-spacing="4" fill="#0F172A">AURORA STUDIO</text>
</svg>`,
      'utf8',
    );
  }

  const rakaSwatchDest = path.join(rakaDir, 'Brand-Logo', 'Palet_Warna_Brand.json');
  if (!fs.existsSync(rakaSwatchDest)) {
    fs.writeFileSync(
      rakaSwatchDest,
      JSON.stringify(
        {
          brand: 'Aurora Coffee & Architects',
          updatedBy: 'Raka Pratama',
          colors: [
            { name: 'Espresso Dark', hex: '#2B1E18', cmyk: '0, 30, 44, 83' },
            { name: 'Warm Travertine', hex: '#EDE7DE', cmyk: '0, 3, 6, 7' },
            { name: 'Cobalt Studio', hex: '#1D4ED8', cmyk: '86, 63, 0, 15' },
          ],
        },
        null,
        2,
      ),
      'utf8',
    );
  }

  const rakaPdfDest = path.join(rakaDir, 'Dokumen-Cetak', 'Panduan_Cetak_Kemasan.pdf');
  if (!fs.existsSync(rakaPdfDest)) {
    const minimalPdf = `%PDF-1.4
1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj
2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj
3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj
4 0 obj << /Length 98 >> stream
BT /F1 18 Tf 54 720 Td (Spesifikasi Cetak Kemasan Aurora Coffee - Bleed 3mm CMYK 300DPI) Tj ET
endstream endobj
5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj
xref
0 6
0000000000 65535 f 
0000000009 00000 n 
0000000058 00000 n 
0000000115 00000 n 
0000000241 00000 n 
0000000389 00000 n 
trailer << /Size 6 /Root 1 0 R >>
startxref
457
%%EOF`;
    fs.writeFileSync(rakaPdfDest, minimalPdf, 'utf8');
  }

  const dinaUiDest = path.join(dinaDir, 'UI-Fintech', 'Payflex_Mobile_Presentation.jpg');
  if (fs.existsSync(imgUi) && !fs.existsSync(dinaUiDest)) {
    fs.copyFileSync(imgUi, dinaUiDest);
  }

  const dinaIconDest = path.join(dinaDir, 'UI-Fintech', 'Payflex_Icon_Grid.svg');
  if (!fs.existsSync(dinaIconDest)) {
    fs.writeFileSync(
      dinaIconDest,
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 180" width="360" height="180">
  <rect width="360" height="180" fill="#0F172A" rx="12"/>
  <rect x="28" y="34" width="88" height="112" rx="10" fill="#1E293B" stroke="#334155"/>
  <rect x="136" y="34" width="88" height="112" rx="10" fill="#1D4ED8"/>
  <rect x="244" y="34" width="88" height="112" rx="10" fill="#1E293B" stroke="#334155"/>
  <circle cx="72" cy="74" r="16" fill="#38BDF8"/>
  <circle cx="180" cy="74" r="16" fill="#FFFFFF"/>
  <circle cx="288" cy="74" r="16" fill="#34D399"/>
</svg>`,
      'utf8',
    );
  }

  const dinaBannerDest = path.join(dinaDir, 'Social-Campaign', 'Banner_Kampanye_Desember.svg');
  if (!fs.existsSync(dinaBannerDest)) {
    fs.writeFileSync(
      dinaBannerDest,
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 480 240" width="480" height="240">
  <rect width="480" height="240" fill="#F1F5F9"/>
  <rect x="24" y="24" width="432" height="192" rx="8" fill="#0F172A"/>
  <text x="48" y="96" font-family="sans-serif" font-size="28" font-weight="700" fill="#FFFFFF">Payflex Q4 Campaign</text>
  <text x="48" y="132" font-family="sans-serif" font-size="14" fill="#94A3B8">Master Artboard 1080x1080 · Siap Ekspor</text>
  <rect x="48" y="158" width="124" height="32" rx="6" fill="#2563EB"/>
</svg>`,
      'utf8',
    );
  }

  const dinaPreviewCopy = path.join(dinaDir, 'Social-Campaign', 'Artboard_Workspace_Capture.jpg');
  if (fs.existsSync(imgScreen) && !fs.existsSync(dinaPreviewCopy)) {
    fs.copyFileSync(imgScreen, dinaPreviewCopy);
  }
}

function scanStudioDiskFiles(workstationId: string): DesignFileEntry[] {
  const baseDir = path.join(STUDIOS_DIR, workstationId);
  if (!fs.existsSync(baseDir)) return [];
  const results: DesignFileEntry[] = [];

  function walk(currentDir: string, folderPrefix: string) {
    const entries = fs.readdirSync(currentDir, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(currentDir, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath, folderPrefix ? `${folderPrefix}/${entry.name}` : entry.name);
      } else if (entry.isFile()) {
        const stat = fs.statSync(fullPath);
        const relPath = sanitizeRelativePath(folderPrefix ? `${folderPrefix}/${entry.name}` : entry.name);
        const ext = getFileExtension(entry.name);
        const mimeMap: Record<string, string> = {
          jpg: 'image/jpeg',
          jpeg: 'image/jpeg',
          png: 'image/png',
          svg: 'image/svg+xml',
          pdf: 'application/pdf',
          json: 'application/json',
        };
        const isImage = ['jpg', 'jpeg', 'png', 'svg'].includes(ext);
        results.push({
          id: crypto.createHash('sha1').update(`${workstationId}:${relPath}`).digest('hex').slice(0, 12),
          name: entry.name,
          relativePath: relPath,
          folder: folderPrefix || 'Root',
          extension: ext,
          sizeBytes: stat.size,
          modifiedAt: stat.mtime.toISOString(),
          category: classifyDesignFile(entry.name),
          previewUrl: isImage
            ? `/api/workstations/${encodeURIComponent(workstationId)}/files/preview?path=${encodeURIComponent(relPath)}`
            : undefined,
          mimeType: mimeMap[ext] || 'application/octet-stream',
        });
      }
    }
  }

  walk(baseDir, '');
  return results;
}

function loadInitialState(): PersistedState {
  ensureDirectories();
  writeSampleStudioFiles();

  if (fs.existsSync(STATE_FILE)) {
    try {
      const raw = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) as PersistedState;
      // Re-sync disk files for studio-host workstations and mark transient browser agents offline until they reconnect
      const workstations = (raw.workstations || []).map((wsItem) => {
        if (wsItem.sourceType === 'studio-host') {
          return {
            ...wsItem,
            files: scanStudioDiskFiles(wsItem.id),
          };
        }
        return {
          ...wsItem,
          status: 'offline' as const,
          screenSharing: false,
        };
      });
      return {
        workstations,
        transfers: raw.transfers || [],
        commands: raw.commands || [],
        pairingTokens: raw.pairingTokens || [],
        adminAuth: raw.adminAuth || null,
      };
    } catch {
      // Fall through to clean seed
    }
  }

  const nowIso = new Date().toISOString();
  const initialWorkstations: Workstation[] = [
    {
      id: 'ws-raka-studio',
      name: 'PC-Raka-Desain',
      employeeName: 'Raka Pratama',
      roleTitle: 'Senior Brand Designer',
      networkLabel: 'WiFi Indihome · Kemang',
      locationLabel: 'Jakarta Selatan',
      osLabel: 'Windows 11 Pro',
      status: 'online',
      sourceType: 'studio-host',
      pairingCode: '482910',
      lastActiveAt: nowIso,
      sharedFolderName: 'D:\\Project-Desain-Klien',
      screenSharing: true,
      previewImageUrl: '/src/assets/images/workstation_desktop_preview_1796720386914.jpg',
      files: scanStudioDiskFiles('ws-raka-studio'),
    },
    {
      id: 'ws-dina-mac',
      name: 'MacBook-Dina-UI',
      employeeName: 'Dina Larasati',
      roleTitle: 'Product & UI Designer',
      networkLabel: 'Biznet Fiber · Dago',
      locationLabel: 'Bandung',
      osLabel: 'macOS Sequoia 15.2',
      status: 'online',
      sourceType: 'studio-host',
      pairingCode: '739104',
      lastActiveAt: nowIso,
      sharedFolderName: '~/Documents/Studio-Assets',
      screenSharing: true,
      previewImageUrl: '/src/assets/images/design_mobile_ui_kit_1796720386083.jpg',
      files: scanStudioDiskFiles('ws-dina-mac'),
    },
  ];

  const initialState: PersistedState = {
    workstations: initialWorkstations,
    transfers: [
      {
        id: 'tr-seed-1',
        workstationId: 'ws-raka-studio',
        workstationName: 'PC-Raka-Desain',
        employeeName: 'Raka Pratama',
        fileName: 'Aurora_Coffee_Mockup_Final.jpg',
        relativePath: 'Kemasan/Aurora_Coffee_Mockup_Final.jpg',
        sizeBytes: fs.existsSync(
          path.join(STUDIOS_DIR, 'ws-raka-studio', 'Kemasan', 'Aurora_Coffee_Mockup_Final.jpg'),
        )
          ? fs.statSync(
              path.join(STUDIOS_DIR, 'ws-raka-studio', 'Kemasan', 'Aurora_Coffee_Mockup_Final.jpg'),
            ).size
          : 240000,
        transferredAt: new Date(Date.now() - 18 * 60 * 1000).toISOString(),
        status: 'completed',
      },
    ],
    commands: [
      {
        id: 'cmd-seed-1',
        workstationId: 'ws-raka-studio',
        type: 'notice',
        summary: 'Pesan layar: "Tolong siapkan final PDF kemasan Aurora sebelum jam 15.00"',
        payload: { message: 'Tolong siapkan final PDF kemasan Aurora sebelum jam 15.00' },
        sentAt: new Date(Date.now() - 25 * 60 * 1000).toISOString(),
        acknowledged: true,
      },
    ],
    pairingTokens: [],
  };

  fs.writeFileSync(STATE_FILE, JSON.stringify(initialState, null, 2), 'utf8');
  return initialState;
}

const state: PersistedState = loadInitialState();

function persistState() {
  try {
    fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2), 'utf8');
  } catch (err) {
    console.error('Failed to persist state:', err);
  }
}

const adminSockets = new Set<WebSocket>();
const agentSockets = new Map<string, WebSocket>();
const latestScreenFrames = new Map<string, string>();
const httpAgentQueues = new Map<
  string,
  {
    lastSeenMs: number;
    fileRequests: Array<{ requestId: string; relativePath: string; fileId?: string }>;
    commands: RemoteCommandRecord[];
  }
>();
const pendingFileRequests = new Map<
  string,
  {
    resolve: (data: { buffer: Buffer; mimeType: string; fileName: string }) => void;
    reject: (err: Error) => void;
    timer: NodeJS.Timeout;
  }
>();

function broadcastToAdmins(payload: Record<string, unknown>) {
  const serialized = JSON.stringify(payload);
  for (const sock of adminSockets) {
    if (sock.readyState === WebSocket.OPEN) {
      sock.send(serialized);
    }
  }
}

function getPublicStateSnapshot() {
  return {
    workstations: state.workstations,
    transfers: state.transfers.slice(0, 50),
    commands: state.commands.slice(0, 50),
    pairingTokens: state.pairingTokens.filter(
      (t) => new Date(t.expiresAt).getTime() > Date.now() && !t.usedByWorkstationId,
    ),
  };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '20mb' }));

  function requireAdmin(
    req: express.Request,
    res: express.Response,
    next: express.NextFunction,
  ) {
    const token = extractBearerToken(req);
    if (!verifyAdminToken(token)) {
      res.status(401).json({ error: 'Sesi admin diperlukan. Silakan masuk terlebih dahulu.' });
      return;
    }
    next();
  }

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, connectedAgents: agentSockets.size, totalWorkstations: state.workstations.length });
  });

  app.get('/api/auth/status', (req, res) => {
    const token = extractBearerToken(req);
    res.json({
      configured: isAdminConfigured(),
      envOverride: Boolean(getEnvAdminPasscode()),
      authenticated: verifyAdminToken(token),
    });
  });

  app.post('/api/auth/setup', (req, res) => {
    if (isAdminConfigured()) {
      res.status(403).json({
        error: 'Password admin sudah dikonfigurasi. Silakan masuk dengan password yang ada.',
      });
      return;
    }
    const password = String(req.body?.password || '');
    if (password.length < 6) {
      res.status(400).json({ error: 'Password admin minimal 6 karakter.' });
      return;
    }
    state.adminAuth = hashPasscode(password);
    persistState();
    const token = createAdminToken();
    res.status(201).json({ token, configured: true });
  });

  app.post('/api/auth/login', (req, res) => {
    const password = String(req.body?.password || '');
    const envPass = getEnvAdminPasscode();

    if (envPass) {
      const a = Buffer.from(password, 'utf8');
      const b = Buffer.from(envPass, 'utf8');
      if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
        res.status(401).json({ error: 'Password admin tidak sesuai.' });
        return;
      }
      res.json({ token: createAdminToken() });
      return;
    }

    if (!state.adminAuth) {
      res.status(409).json({ error: 'Password admin belum dibuat. Selesaikan pengaturan awal terlebih dahulu.' });
      return;
    }

    if (!verifyPasscode(password, state.adminAuth)) {
      res.status(401).json({ error: 'Password admin tidak sesuai.' });
      return;
    }

    res.json({ token: createAdminToken() });
  });

  app.post('/api/auth/logout', (req, res) => {
    const token = extractBearerToken(req);
    if (token) {
      revokedTokens.add(token);
      if (revokedTokens.size > 500) {
        const oldest = revokedTokens.values().next().value;
        if (oldest) revokedTokens.delete(oldest);
      }
    }
    res.json({ ok: true });
  });

  app.get('/api/state', requireAdmin, (_req, res) => {
    res.json(getPublicStateSnapshot());
  });

  app.post('/api/pairing', requireAdmin, (req, res) => {
    const label = String(req.body?.label || 'Komputer Karyawan Baru').trim().slice(0, 60);
    let code = generatePairingCode();
    while (state.pairingTokens.some((t) => t.code === code && !t.usedByWorkstationId)) {
      code = generatePairingCode();
    }
    const createdAt = new Date().toISOString();
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();
    const token: PairingToken = { code, createdAt, expiresAt, label };
    state.pairingTokens.unshift(token);
    state.pairingTokens = state.pairingTokens.slice(0, 20);
    persistState();
    broadcastToAdmins({ type: 'state:sync', data: getPublicStateSnapshot() });
    res.status(201).json(token);
  });

  app.delete('/api/workstations/:id', requireAdmin, (req, res) => {
    const targetId = req.params.id;
    const idx = state.workstations.findIndex((w) => w.id === targetId);
    if (idx === -1) {
      res.status(404).json({ error: 'Komputer tidak ditemukan.' });
      return;
    }
    const agentSock = agentSockets.get(targetId);
    if (agentSock && agentSock.readyState === WebSocket.OPEN) {
      agentSock.send(JSON.stringify({ type: 'agent:kicked', reason: 'Akses dihapus oleh admin' }));
      agentSock.close();
      agentSockets.delete(targetId);
    }
    state.workstations.splice(idx, 1);
    persistState();
    broadcastToAdmins({ type: 'state:sync', data: getPublicStateSnapshot() });
    res.json({ ok: true });
  });

  app.post('/api/workstations/:id/commands', requireAdmin, (req, res) => {
    const targetId = req.params.id;
    const wsItem = state.workstations.find((w) => w.id === targetId);
    if (!wsItem) {
      res.status(404).json({ error: 'Komputer tidak ditemukan.' });
      return;
    }
    const type = req.body?.type as RemoteCommandRecord['type'];
    const payload = (req.body?.payload || {}) as Record<string, unknown>;
    const allowed: RemoteCommandRecord['type'][] = [
      'clipboard',
      'notice',
      'shortcut',
      'pointer',
      'drag',
      'scroll',
      'type-text',
      'refresh-files',
      'lock-session',
    ];
    if (!allowed.includes(type)) {
      res.status(400).json({ error: 'Tipe perintah tidak valid.' });
      return;
    }

    const command: RemoteCommandRecord = {
      id: `cmd-${crypto.randomUUID().slice(0, 8)}`,
      workstationId: targetId,
      type,
      summary: buildRemoteCommandSummary(type, payload),
      payload,
      sentAt: new Date().toISOString(),
      acknowledged: wsItem.sourceType === 'studio-host',
    };

    if (type === 'lock-session') {
      wsItem.screenSharing = false;
    }
    if (type === 'refresh-files' && wsItem.sourceType === 'studio-host') {
      wsItem.files = scanStudioDiskFiles(wsItem.id);
    }
    wsItem.lastActiveAt = new Date().toISOString();

    state.commands.unshift(command);
    state.commands = state.commands.slice(0, 80);

    const agentSock = agentSockets.get(targetId);
    if (agentSock && agentSock.readyState === WebSocket.OPEN) {
      agentSock.send(JSON.stringify({ type: 'agent:command', command }));
    } else if (wsItem.sourceType === 'windows-ps') {
      const q = httpAgentQueues.get(targetId);
      if (q) q.commands.push(command);
    }

    persistState();
    broadcastToAdmins({ type: 'state:sync', data: getPublicStateSnapshot() });
    res.status(201).json(command);
  });

  // Preview or download a design file across networks
  async function resolveWorkstationFile(
    wsItem: Workstation,
    relPathRaw: string,
  ): Promise<{ buffer: Buffer; mimeType: string; fileName: string; relativePath: string }> {
    const relPath = sanitizeRelativePath(relPathRaw);
    const matched = wsItem.files.find((f) => f.relativePath === relPath);

    if (wsItem.sourceType === 'studio-host') {
      const baseDir = path.resolve(STUDIOS_DIR, wsItem.id);
      const diskPath = path.resolve(baseDir, relPath);
      if (!diskPath.startsWith(baseDir) || !fs.existsSync(diskPath)) {
        throw new Error('File tidak ditemukan pada studio host.');
      }
      const buffer = fs.readFileSync(diskPath);
      return {
        buffer,
        mimeType: matched?.mimeType || 'application/octet-stream',
        fileName: path.basename(diskPath),
        relativePath: relPath,
      };
    }

    const agentSock = agentSockets.get(wsItem.id);
    const httpQueue = httpAgentQueues.get(wsItem.id);
    const isHttpAlive = Boolean(httpQueue && Date.now() - httpQueue.lastSeenMs < 20000);

    if ((!agentSock || agentSock.readyState !== WebSocket.OPEN) && !isHttpAlive) {
      throw new Error('Agen komputer karyawan sedang offline atau terputus.');
    }

    const requestId = crypto.randomUUID();
    const result = await new Promise<{ buffer: Buffer; mimeType: string; fileName: string }>(
      (resolve, reject) => {
        const timer = setTimeout(() => {
          pendingFileRequests.delete(requestId);
          reject(new Error('Waktu permintaan file ke komputer karyawan habis (timeout).'));
        }, 20000);

        pendingFileRequests.set(requestId, { resolve, reject, timer });
        if (agentSock && agentSock.readyState === WebSocket.OPEN) {
          agentSock.send(
            JSON.stringify({
              type: 'agent:request-file',
              requestId,
              relativePath: relPath,
              fileId: matched?.id,
            }),
          );
        } else if (httpQueue) {
          httpQueue.fileRequests.push({
            requestId,
            relativePath: relPath,
            fileId: matched?.id,
          });
        }
      },
    );

    return {
      ...result,
      relativePath: relPath,
    };
  }

  app.get('/api/workstations/:id/files/preview', requireAdmin, async (req, res) => {
    const wsItem = state.workstations.find((w) => w.id === req.params.id);
    if (!wsItem) {
      res.status(404).send('Komputer tidak ditemukan');
      return;
    }
    const relPath = String(req.query.path || '');
    if (!relPath) {
      res.status(400).send('Path wajib diisi');
      return;
    }
    try {
      const file = await resolveWorkstationFile(wsItem, relPath);
      res.setHeader('Content-Type', file.mimeType);
      res.setHeader('Cache-Control', 'no-store');
      res.send(file.buffer);
    } catch (err) {
      res.status(404).send(err instanceof Error ? err.message : 'Gagal memuat preview');
    }
  });

  app.get('/api/workstations/:id/files/download', requireAdmin, async (req, res) => {
    const wsItem = state.workstations.find((w) => w.id === req.params.id);
    if (!wsItem) {
      res.status(404).json({ error: 'Komputer tidak ditemukan.' });
      return;
    }
    const relPath = String(req.query.path || '');
    if (!relPath) {
      res.status(400).json({ error: 'Path file wajib diisi.' });
      return;
    }
    try {
      const file = await resolveWorkstationFile(wsItem, relPath);
      const record: TransferRecord = {
        id: `tr-${crypto.randomUUID().slice(0, 8)}`,
        workstationId: wsItem.id,
        workstationName: wsItem.name,
        employeeName: wsItem.employeeName,
        fileName: file.fileName,
        relativePath: file.relativePath,
        sizeBytes: file.buffer.byteLength,
        transferredAt: new Date().toISOString(),
        status: 'completed',
      };
      state.transfers.unshift(record);
      state.transfers = state.transfers.slice(0, 80);
      wsItem.lastActiveAt = new Date().toISOString();
      persistState();
      broadcastToAdmins({ type: 'state:sync', data: getPublicStateSnapshot() });

      res.setHeader('Content-Type', file.mimeType);
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${encodeURIComponent(file.fileName)}"`,
      );
      res.send(file.buffer);
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Gagal mengambil file dari komputer karyawan.',
      });
    }
  });

  // Downloadable zero-dependency Node.js desktop agent script for employees on any WiFi
  app.get('/api/agent/script', (req, res) => {
    const code = String(req.query.code || '000000').replace(/\D/g, '').slice(0, 6) || '000000';
    const hostHeader = req.get('host') || `localhost:${PORT}`;
    const wsProto = req.headers['x-forwarded-proto'] === 'https' || req.secure ? 'wss' : 'ws';
    const httpProto = req.headers['x-forwarded-proto'] === 'https' || req.secure ? 'https' : 'http';
    const normalizedCustom =
      typeof req.query.server === 'string' ? normalizeServerEndpointUrl(req.query.server) : '';
    const baseUrl = normalizedCustom || `${httpProto}://${hostHeader}`;
    const wsUrl = normalizedCustom
      ? `${normalizedCustom.replace(/^http/i, 'ws')}/ws`
      : `${wsProto}://${hostHeader}/ws`;

    const scriptContent = `#!/usr/bin/env node
/**
 * KantorRelay - Agen Desktop Karyawan (Zero Dependency, Node.js 22+)
 * Mendukung transfer biner hingga 250 MB untuk file desain besar (.psd, .ai, .pdf).
 * Jalankan di komputer karyawan pada jaringan / WiFi mana saja:
 *   node agent-karyawan.mjs ./FolderDesain "Nama Karyawan"
 */
import fs from 'fs';
import path from 'path';
import os from 'os';
import crypto from 'crypto';

const PAIRING_CODE = process.env.KANTOR_CODE || '${code}';
const RELAY_WS_URL = process.env.KANTOR_RELAY || '${wsUrl}';
const RELAY_HTTP_BASE = process.env.KANTOR_HTTP || '${baseUrl}';
const TARGET_DIR = path.resolve(process.argv[2] || process.cwd());
const EMPLOYEE_NAME = process.argv[3] || os.userInfo().username || 'Desainer Studio';

const DESIGN_EXTS = new Set(['svg', 'ai', 'eps', 'psd', 'fig', 'sketch', 'xd', 'pdf', 'png', 'jpg', 'jpeg', 'webp', 'indd', 'json']);

function scanFiles(dir, prefix = '') {
  const results = [];
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
    const full = path.join(dir, entry.name);
    const rel = prefix ? prefix + '/' + entry.name : entry.name;
    if (entry.isDirectory()) {
      results.push(...scanFiles(full, rel));
    } else if (entry.isFile()) {
      const ext = entry.name.split('.').pop()?.toLowerCase() || '';
      if (!DESIGN_EXTS.has(ext)) continue;
      const st = fs.statSync(full);
      results.push({
        id: crypto.createHash('sha1').update(rel).digest('hex').slice(0, 12),
        name: entry.name,
        relativePath: rel,
        folder: prefix || 'Root',
        extension: ext,
        sizeBytes: st.size,
        modifiedAt: st.mtime.toISOString(),
        category: ['svg', 'ai', 'eps'].includes(ext) ? 'vector' : ['fig', 'sketch', 'xd', 'json'].includes(ext) ? 'ui' : ext === 'pdf' ? 'document' : 'raster',
        mimeType: ext === 'svg' ? 'image/svg+xml' : ext === 'png' ? 'image/png' : (ext === 'jpg' || ext === 'jpeg') ? 'image/jpeg' : ext === 'pdf' ? 'application/pdf' : 'application/octet-stream'
      });
    }
  }
  return results.slice(0, 300);
}

console.log('Menghubungkan ke KantorRelay:', RELAY_WS_URL);
console.log('Folder desain dibagikan:', TARGET_DIR);

const ws = new WebSocket(RELAY_WS_URL);

ws.addEventListener('open', () => {
  const files = scanFiles(TARGET_DIR);
  ws.send(JSON.stringify({
    type: 'agent:register',
    pairingCode: PAIRING_CODE,
    name: os.hostname(),
    employeeName: EMPLOYEE_NAME,
    roleTitle: 'Desktop Agent',
    networkLabel: 'Jaringan Eksternal (Node Agent)',
    locationLabel: 'Remote WiFi',
    osLabel: os.type() + ' ' + os.release(),
    sharedFolderName: path.basename(TARGET_DIR),
    sourceType: 'desktop-node',
    files,
  }));
  console.log('Terhubung! Mengindeks ' + files.length + ' file desain.');
});

ws.addEventListener('message', async (event) => {
  const msg = JSON.parse(String(event.data));
  if (msg.type === 'agent:request-file') {
    const safeRel = String(msg.relativePath || '').replace(/\\.\\./g, '');
    const full = path.resolve(TARGET_DIR, safeRel);
    if (!full.startsWith(TARGET_DIR) || !fs.existsSync(full)) {
      ws.send(JSON.stringify({ type: 'agent:file-error', requestId: msg.requestId, error: 'File tidak ditemukan' }));
      return;
    }
    const buf = fs.readFileSync(full);
    try {
      const up = await fetch(RELAY_HTTP_BASE + '/api/agent/http/file-raw/' + encodeURIComponent(msg.requestId), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/octet-stream',
          'X-File-Name': encodeURIComponent(path.basename(full)),
          'X-Mime-Type': 'application/octet-stream',
        },
        body: buf,
      });
      if (!up.ok) throw new Error('HTTP ' + up.status);
      console.log('Mengirim file biner:', safeRel, '(' + buf.byteLength + ' bytes)');
    } catch {
      ws.send(JSON.stringify({
        type: 'agent:file-data',
        requestId: msg.requestId,
        fileName: path.basename(full),
        mimeType: 'application/octet-stream',
        base64: buf.toString('base64'),
      }));
    }
  } else if (msg.type === 'agent:command') {
    console.log('[Perintah Admin]', msg.command?.summary);
    if (msg.command?.type === 'refresh-files') {
      ws.send(JSON.stringify({ type: 'agent:files-updated', files: scanFiles(TARGET_DIR) }));
    }
    ws.send(JSON.stringify({ type: 'agent:command-ack', commandId: msg.command?.id }));
  }
});

ws.addEventListener('close', () => {
  console.log('Koneksi relay ditutup.');
  process.exit(0);
});
`;

    res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="agent-karyawan-${code}.mjs"`);
    res.send(scriptContent);
  });

  // HTTP Relay endpoints for Windows 7-11 PowerShell Agent (zero Node.js required)
  app.post('/api/agent/http/register', (req, res) => {
    const pairingCode = String(req.body?.pairingCode || '').trim();
    const tokenMatch = state.pairingTokens.find(
      (t) => t.code === pairingCode && new Date(t.expiresAt).getTime() > Date.now(),
    );
    const existingByCode = state.workstations.find((w) => w.pairingCode === pairingCode);
    if (!tokenMatch && !existingByCode) {
      res.status(400).json({ error: 'Kode pairing tidak ditemukan atau sudah kedaluwarsa.' });
      return;
    }

    const targetWsId = existingByCode?.id || `ws-win-${crypto.randomUUID().slice(0, 8)}`;
    const incomingFiles = Array.isArray(req.body?.files) ? (req.body.files as DesignFileEntry[]) : [];
    const wsRecord: Workstation = {
      id: targetWsId,
      name: String(req.body?.name || `WIN-${pairingCode}`).slice(0, 50),
      employeeName: String(req.body?.employeeName || 'Karyawan Windows').slice(0, 50),
      roleTitle: 'Agen Windows 7–11',
      networkLabel: String(req.body?.networkLabel || 'Jaringan Windows').slice(0, 50),
      locationLabel: String(req.body?.locationLabel || 'Remote WiFi').slice(0, 50),
      osLabel: String(req.body?.osLabel || 'Windows 7–11').slice(0, 50),
      status: 'online',
      sourceType: 'windows-ps',
      pairingCode,
      lastActiveAt: new Date().toISOString(),
      sharedFolderName: String(req.body?.sharedFolderName || 'Folder Desain').slice(0, 80),
      screenSharing: false,
      files: incomingFiles,
    };

    const idx = state.workstations.findIndex((w) => w.id === targetWsId);
    if (idx >= 0) state.workstations[idx] = wsRecord;
    else state.workstations.unshift(wsRecord);
    if (tokenMatch) tokenMatch.usedByWorkstationId = targetWsId;

    httpAgentQueues.set(targetWsId, { lastSeenMs: Date.now(), fileRequests: [], commands: [] });
    persistState();
    broadcastToAdmins({ type: 'state:sync', data: getPublicStateSnapshot() });
    res.json({ ok: true, workstationId: targetWsId });
  });

  app.post('/api/agent/http/poll', (req, res) => {
    const wsId = String(req.body?.workstationId || '');
    const wsItem = state.workstations.find((w) => w.id === wsId);
    const queue = httpAgentQueues.get(wsId);
    if (!wsItem || !queue) {
      res.status(404).json({ error: 'Sesi agen tidak ditemukan.' });
      return;
    }
    queue.lastSeenMs = Date.now();
    wsItem.status = 'online';
    wsItem.lastActiveAt = new Date().toISOString();
    if (Array.isArray(req.body?.files)) {
      wsItem.files = req.body.files as DesignFileEntry[];
      broadcastToAdmins({ type: 'state:sync', data: getPublicStateSnapshot() });
    }
    const fileRequests = queue.fileRequests.splice(0, queue.fileRequests.length);
    const commands = queue.commands.splice(0, queue.commands.length);
    res.json({ fileRequests, commands });
  });

  app.post('/api/agent/http/file', (req, res) => {
    const reqId = String(req.body?.requestId || '');
    const pending = pendingFileRequests.get(reqId);
    if (!pending) {
      res.status(404).json({ error: 'Permintaan file sudah kedaluwarsa.' });
      return;
    }
    clearTimeout(pending.timer);
    pendingFileRequests.delete(reqId);
    if (req.body?.error) {
      pending.reject(new Error(String(req.body.error)));
      res.json({ ok: true });
      return;
    }
    const buffer = Buffer.from(String(req.body?.base64 || ''), 'base64');
    pending.resolve({
      buffer,
      mimeType: String(req.body?.mimeType || 'application/octet-stream'),
      fileName: String(req.body?.fileName || 'design-file'),
    });
    res.json({ ok: true });
  });

  // Binary raw upload endpoint for large design files (.psd, .ai, .pdf) up to 250 MB
  app.post(
    '/api/agent/http/file-raw/:requestId',
    express.raw({ type: '*/*', limit: '250mb' }),
    (req, res) => {
      const reqId = String(req.params.requestId || '');
      const pending = pendingFileRequests.get(reqId);
      if (!pending) {
        res.status(404).json({ error: 'Permintaan file sudah kedaluwarsa.' });
        return;
      }
      clearTimeout(pending.timer);
      pendingFileRequests.delete(reqId);
      const rawName = String(req.headers['x-file-name'] || 'design-file');
      let decodedName = rawName;
      try {
        decodedName = decodeURIComponent(rawName);
      } catch {
        // Use raw header if not URI encoded
      }
      const safeFileName = path.basename(decodedName) || 'design-file';
      const mimeType = String(req.headers['x-mime-type'] || 'application/octet-stream');
      const buffer = Buffer.isBuffer(req.body) ? req.body : Buffer.from(req.body || '');
      pending.resolve({
        buffer,
        mimeType,
        fileName: safeFileName,
      });
      res.json({ ok: true, bytes: buffer.byteLength });
    },
  );

  app.post('/api/agent/http/ack', (req, res) => {
    const cmdId = String(req.body?.commandId || '');
    const cmd = state.commands.find((c) => c.id === cmdId);
    if (cmd) {
      cmd.acknowledged = true;
      persistState();
      broadcastToAdmins({ type: 'state:sync', data: getPublicStateSnapshot() });
    }
    res.json({ ok: true });
  });

  app.post('/api/agent/http/screen', (req, res) => {
    const wsId = String(req.body?.workstationId || '');
    const dataUrl = String(req.body?.dataUrl || '');
    const wsItem = state.workstations.find((w) => w.id === wsId);
    if (!wsItem || !dataUrl.startsWith('data:image/')) {
      res.status(400).json({ error: 'Data frame layar tidak valid.' });
      return;
    }
    latestScreenFrames.set(wsId, dataUrl);
    wsItem.screenSharing = true;
    wsItem.lastActiveAt = new Date().toISOString();
    const queue = httpAgentQueues.get(wsId);
    if (queue) queue.lastSeenMs = Date.now();
    broadcastToAdmins({ type: 'screen:frame', workstationId: wsId, dataUrl });
    res.json({ ok: true });
  });

  // Downloadable Windows 7-11 .bat + PowerShell 2.0+ Agent (zero Node.js, auto-start at boot, real Win32 mouse drag/scroll/click/keyboard + 250MB binary file upload)
  app.get('/api/agent/windows-bat', (req, res) => {
    const code = String(req.query.code || '000000').replace(/\D/g, '').slice(0, 6) || '000000';
    const hostHeader = req.get('host') || `localhost:${PORT}`;
    const proto = req.headers['x-forwarded-proto'] === 'https' || req.secure ? 'https' : 'http';
    const defaultBaseUrl = `${proto}://${hostHeader}`;
    const normalizedCustom =
      typeof req.query.server === 'string' ? normalizeServerEndpointUrl(req.query.server) : '';
    const customServer = normalizedCustom || defaultBaseUrl;

    const batContent = `@echo off
title KantorRelay Agen Windows 7-11
set "CFG_DIR=%APPDATA%\\KantorRelay"
set "CFG_FILE=%CFG_DIR%\\agent-config.ini"
set "INSTALLED_BAT=%CFG_DIR%\\KantorRelay-Agen.bat"

if /i "%~1"=="--remove-autostart" (
  reg delete "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run" /v "KantorRelayAgent" /f >nul 2>&1
  echo Auto-start KantorRelay telah dihapus dari Windows Startup.
  pause
  exit /b
)

if /i "%~1"=="--autostart" if exist "%CFG_FILE%" (
  for /f "usebackq tokens=1,* delims==" %%A in ("%CFG_FILE%") do set "%%A=%%B"
  goto RUN_AGENT
)

echo ==================================================
echo   KantorRelay - Agen Komputer Karyawan (Win 7-11)
echo ==================================================
echo.
set "CODE=${code}"
set "SERVER=${customServer}"
set /p "INPUT_CODE=Kode Pairing 6 Digit (Enter = ${code}): "
if not "%INPUT_CODE%"=="" set "CODE=%INPUT_CODE%"
set /p "INPUT_SRV=URL Server / Tunnel Gratis (Enter = ${customServer}): "
if not "%INPUT_SRV%"=="" set "SERVER=%INPUT_SRV%"
set /p "FOLDER=Masukkan path folder desain (kosong = Desktop\\Desain): "
if "%FOLDER%"=="" set "FOLDER=%USERPROFILE%\\Desktop\\Desain"
set /p "EMP=Nama Karyawan (kosong = %USERNAME%): "
if "%EMP%"=="" set "EMP=%USERNAME%"
set /p "SHARE_SCR=Bagikan layar ke Admin? (Y/N, default Y): "
if "%SHARE_SCR%"=="" set "SHARE_SCR=Y"
set /p "ALLOW_CTRL=Izinkan kontrol mouse & keyboard jarak jauh? (Y/N, default Y): "
if "%ALLOW_CTRL%"=="" set "ALLOW_CTRL=Y"
set /p "AUTOSTART=Jalankan otomatis setiap Windows dinyalakan? (Y/N, default Y): "
if "%AUTOSTART%"=="" set "AUTOSTART=Y"

if /i not "%AUTOSTART%"=="N" (
  if not exist "%CFG_DIR%" mkdir "%CFG_DIR%"
  > "%CFG_FILE%" echo CODE=%CODE%
  >> "%CFG_FILE%" echo SERVER=%SERVER%
  >> "%CFG_FILE%" echo FOLDER=%FOLDER%
  >> "%CFG_FILE%" echo EMP=%EMP%
  >> "%CFG_FILE%" echo SHARE_SCR=%SHARE_SCR%
  >> "%CFG_FILE%" echo ALLOW_CTRL=%ALLOW_CTRL%
  if /i not "%~f0"=="%INSTALLED_BAT%" copy /y "%~f0" "%INSTALLED_BAT%" >nul
  reg add "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run" /v "KantorRelayAgent" /t REG_SZ /d "\\"%INSTALLED_BAT%\\" --autostart" /f >nul 2>&1
  echo.
  echo [OK] Auto-start aktif! Agen akan otomatis menyambung setiap kali Windows menyala.
  echo      Untuk menonaktifkan nanti, jalankan: "%INSTALLED_BAT%" --remove-autostart
  echo.
)

:RUN_AGENT
powershell -NoProfile -ExecutionPolicy Bypass -Command "$c=[IO.File]::ReadAllText('%~f0');$i=$c.IndexOf('#KR_PS_'+'BEGIN');if($i -ge 0){Invoke-Expression $c.Substring($i)}"
if /i "%~1"=="--autostart" exit /b
pause
exit /b

#KR_PS_BEGIN
$ErrorActionPreference = 'Stop'
try { [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]3072 } catch {}
Add-Type -AssemblyName System.Windows.Forms,System.Drawing,System.Web.Extensions

Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public class KantorInput {
  [DllImport("user32.dll")]
  public static extern bool SetCursorPos(int X, int Y);
  [DllImport("user32.dll")]
  public static extern void mouse_event(uint dwFlags, uint dx, uint dy, uint dwData, UIntPtr dwExtraInfo);
  public const uint LEFTDOWN = 0x02;
  public const uint LEFTUP = 0x04;
  public const uint RIGHTDOWN = 0x08;
  public const uint RIGHTUP = 0x10;
  public const uint WHEEL = 0x0800;
  public static void ClickAt(int x, int y, string btn) {
    SetCursorPos(x, y);
    System.Threading.Thread.Sleep(40);
    if (btn == "right") {
      mouse_event(RIGHTDOWN, 0, 0, 0, UIntPtr.Zero);
      mouse_event(RIGHTUP, 0, 0, 0, UIntPtr.Zero);
    } else if (btn == "double") {
      mouse_event(LEFTDOWN | LEFTUP, 0, 0, 0, UIntPtr.Zero);
      System.Threading.Thread.Sleep(60);
      mouse_event(LEFTDOWN | LEFTUP, 0, 0, 0, UIntPtr.Zero);
    } else {
      mouse_event(LEFTDOWN | LEFTUP, 0, 0, 0, UIntPtr.Zero);
    }
  }
  public static void Drag(int x1, int y1, int x2, int y2) {
    SetCursorPos(x1, y1);
    System.Threading.Thread.Sleep(40);
    mouse_event(LEFTDOWN, 0, 0, 0, UIntPtr.Zero);
    System.Threading.Thread.Sleep(40);
    int steps = 10;
    for (int i = 1; i <= steps; i++) {
      int cx = x1 + ((x2 - x1) * i) / steps;
      int cy = y1 + ((y2 - y1) * i) / steps;
      SetCursorPos(cx, cy);
      System.Threading.Thread.Sleep(15);
    }
    mouse_event(LEFTUP, 0, 0, 0, UIntPtr.Zero);
  }
  public static void ScrollAt(int x, int y, int delta) {
    SetCursorPos(x, y);
    System.Threading.Thread.Sleep(25);
    mouse_event(WHEEL, 0, 0, unchecked((uint)delta), UIntPtr.Zero);
  }
}
"@ -ErrorAction SilentlyContinue

$krSerializer = New-Object System.Web.Script.Serialization.JavaScriptSerializer
$krSerializer.MaxJsonLength = 67108864
function To-KrJson($obj) { return $krSerializer.Serialize($obj) }
function From-KrJson($str) { return $krSerializer.DeserializeObject($str) }

$folder = $env:FOLDER
if (!(Test-Path $folder)) { New-Item -ItemType Directory -Path $folder -Force | Out-Null }
$shareScreen = ($env:SHARE_SCR.ToUpper() -ne 'N')
$allowControl = ($env:ALLOW_CTRL.ToUpper() -ne 'N')
$serverBase = $env:SERVER.TrimEnd('/')
$pairCode = $env:CODE
$empName = $env:EMP
$os = (Get-WmiObject Win32_OperatingSystem).Caption
$exts = @('.svg','.ai','.eps','.psd','.fig','.sketch','.xd','.pdf','.png','.jpg','.jpeg','.json')

function Scan-Design($dir) {
  $list = @()
  Get-ChildItem -Path $dir -Recurse -File -ErrorAction SilentlyContinue | Where-Object { $exts -contains $_.Extension.ToLower() } | Select-Object -First 250 | ForEach-Object {
    $rel = $_.FullName.Substring($dir.TrimEnd('\\','/').Length).TrimStart('\\','/') -replace '\\\\','/'
    $ext = $_.Extension.TrimStart('.').ToLower()
    $cat = 'raster'
    if ('svg','ai','eps' -contains $ext) { $cat = 'vector' }
    elseif ('fig','sketch','xd','json' -contains $ext) { $cat = 'ui' }
    elseif ($ext -eq 'pdf') { $cat = 'document' }
    $fld = Split-Path $rel -Parent
    if (!$fld) { $fld = 'Root' }
    $list += @{
      id = [guid]::NewGuid().ToString().Substring(0,12)
      name = $_.Name
      relativePath = $rel
      folder = $fld
      extension = $ext
      sizeBytes = [int64]$_.Length
      modifiedAt = $_.LastWriteTimeUtc.ToString('o')
      category = $cat
      mimeType = 'application/octet-stream'
    }
  }
  return ,$list
}

function Capture-ScreenDataUrl() {
  $bounds = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
  $bmp = New-Object System.Drawing.Bitmap $bounds.Width, $bounds.Height
  $gfx = [System.Drawing.Graphics]::FromImage($bmp)
  $gfx.CopyFromScreen($bounds.Location, [System.Drawing.Point]::Empty, $bounds.Size)
  $ms = New-Object System.IO.MemoryStream
  $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Jpeg)
  $b64 = [Convert]::ToBase64String($ms.ToArray())
  $ms.Dispose(); $gfx.Dispose(); $bmp.Dispose()
  return 'data:image/jpeg;base64,' + $b64
}

function Send-WinShortcut($keys) {
  switch ($keys) {
    'Ctrl+S' { [System.Windows.Forms.SendKeys]::SendWait('^s') }
    'Ctrl+Shift+E' { [System.Windows.Forms.SendKeys]::SendWait('^+e') }
    'Ctrl+C' { [System.Windows.Forms.SendKeys]::SendWait('^c') }
    'Ctrl+Z' { [System.Windows.Forms.SendKeys]::SendWait('^z') }
    'Alt+Tab' { [System.Windows.Forms.SendKeys]::SendWait('%{TAB}') }
    'Enter' { [System.Windows.Forms.SendKeys]::SendWait('{ENTER}') }
    default { [System.Windows.Forms.SendKeys]::SendWait($keys) }
  }
}

$wsId = $null
while (-not $wsId) {
  try {
    $wc = New-Object System.Net.WebClient; $wc.Encoding = [System.Text.Encoding]::UTF8; $wc.Headers.Add('Content-Type','application/json')
    $files = Scan-Design $folder
    $reg = To-KrJson @{ pairingCode=$pairCode; name=$env:COMPUTERNAME; employeeName=$empName; osLabel=$os; sharedFolderName=(Split-Path $folder -Leaf); files=$files }
    $resp = From-KrJson ($wc.UploadString($serverBase + '/api/agent/http/register','POST',$reg))
    $wsId = $resp['workstationId']
  } catch {
    Write-Host ('Menunggu koneksi ke server (' + $serverBase + ')...') -ForegroundColor Yellow
    Start-Sleep -Seconds 5
  }
}
Write-Host ('Terhubung! Komputer: ' + $env:COMPUTERNAME + ' | File: ' + $files.Count + ' | Layar: ' + $shareScreen + ' | Kendali OS: ' + $allowControl) -ForegroundColor Green

while ($true) {
  try {
    if ($shareScreen) {
      $frame = Capture-ScreenDataUrl
      $wcScr = New-Object System.Net.WebClient; $wcScr.Encoding = [System.Text.Encoding]::UTF8; $wcScr.Headers.Add('Content-Type','application/json')
      $null = $wcScr.UploadString($serverBase + '/api/agent/http/screen','POST',(To-KrJson @{ workstationId=$wsId; dataUrl=$frame }))
    }
    $wc2 = New-Object System.Net.WebClient; $wc2.Encoding = [System.Text.Encoding]::UTF8; $wc2.Headers.Add('Content-Type','application/json')
    $poll = From-KrJson ($wc2.UploadString($serverBase + '/api/agent/http/poll','POST',(To-KrJson @{ workstationId=$wsId })))

    foreach ($fr in $poll['fileRequests']) {
      $relP = $fr['relativePath']
      $reqId = $fr['requestId']
      $target = Join-Path $folder ($relP -replace '/','\\')
      if (Test-Path $target) {
        $bytes = [IO.File]::ReadAllBytes($target)
        $wc3 = New-Object System.Net.WebClient
        $wc3.Headers.Add('Content-Type','application/octet-stream')
        $wc3.Headers.Add('X-File-Name',[Uri]::EscapeDataString((Split-Path $target -Leaf)))
        $wc3.Headers.Add('X-Mime-Type','application/octet-stream')
        $null = $wc3.UploadData($serverBase + '/api/agent/http/file-raw/' + $reqId, 'POST', $bytes)
        Write-Host ('File biner dikirim: ' + $relP + ' (' + $bytes.Length + ' bytes)')
      } else {
        $wcErr = New-Object System.Net.WebClient; $wcErr.Encoding = [System.Text.Encoding]::UTF8; $wcErr.Headers.Add('Content-Type','application/json')
        $null = $wcErr.UploadString($serverBase + '/api/agent/http/file','POST',(To-KrJson @{ requestId=$reqId; error='File tidak ditemukan' }))
      }
    }

    foreach ($cmd in $poll['commands']) {
      Write-Host ('[Perintah Admin] ' + $cmd['summary']) -ForegroundColor Cyan
      $ctype = $cmd['type']
      $cpay = $cmd['payload']
      if ($ctype -eq 'clipboard' -and $cpay['text']) { $cpay['text'] | clip }
      if ($ctype -eq 'notice' -and $cpay['message']) { Start-Process cmd -ArgumentList ('/c msg * "' + ($cpay['message'] -replace '"','') + '"') -WindowStyle Hidden }
      if ($ctype -eq 'lock-session') { $shareScreen = $false }
      if ($allowControl) {
        $bounds = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
        if ($ctype -eq 'pointer') {
          $px = [int][Math]::Round($bounds.X + ($bounds.Width * ([double]$cpay['x'] / 100.0)))
          $py = [int][Math]::Round($bounds.Y + ($bounds.Height * ([double]$cpay['y'] / 100.0)))
          $btn = 'left'; if ($cpay['button']) { $btn = [string]$cpay['button'] }
          [KantorInput]::ClickAt($px, $py, $btn)
        }
        if ($ctype -eq 'drag') {
          $x1 = [int][Math]::Round($bounds.X + ($bounds.Width * ([double]$cpay['fromX'] / 100.0)))
          $y1 = [int][Math]::Round($bounds.Y + ($bounds.Height * ([double]$cpay['fromY'] / 100.0)))
          $x2 = [int][Math]::Round($bounds.X + ($bounds.Width * ([double]$cpay['toX'] / 100.0)))
          $y2 = [int][Math]::Round($bounds.Y + ($bounds.Height * ([double]$cpay['toY'] / 100.0)))
          [KantorInput]::Drag($x1, $y1, $x2, $y2)
        }
        if ($ctype -eq 'scroll') {
          $sx = [int][Math]::Round($bounds.X + ($bounds.Width * ([double]$cpay['x'] / 100.0)))
          $sy = [int][Math]::Round($bounds.Y + ($bounds.Height * ([double]$cpay['y'] / 100.0)))
          $steps = -3; if ($cpay['steps']) { $steps = [int]$cpay['steps'] }
          [KantorInput]::ScrollAt($sx, $sy, $steps * 120)
        }
        if ($ctype -eq 'shortcut' -and $cpay['keys']) { Send-WinShortcut ([string]$cpay['keys']) }
        if ($ctype -eq 'type-text' -and $cpay['text']) {
          $escaped = ([string]$cpay['text']) -replace '([+^%~(){}\\[\\]])', '{$1}'
          [System.Windows.Forms.SendKeys]::SendWait($escaped)
        }
      }
      if ($ctype -eq 'refresh-files') {
        $refFiles = Scan-Design $folder
        $wcRef = New-Object System.Net.WebClient; $wcRef.Encoding = [System.Text.Encoding]::UTF8; $wcRef.Headers.Add('Content-Type','application/json')
        $null = $wcRef.UploadString($serverBase + '/api/agent/http/poll','POST',(To-KrJson @{ workstationId=$wsId; files=$refFiles }))
      }
      $wc4 = New-Object System.Net.WebClient; $wc4.Encoding = [System.Text.Encoding]::UTF8; $wc4.Headers.Add('Content-Type','application/json')
      $null = $wc4.UploadString($serverBase + '/api/agent/http/ack','POST',(To-KrJson @{ commandId=$cmd['id'] }))
    }
  } catch { Start-Sleep -Seconds 3 }
  Start-Sleep -Seconds 2
}
`;
    res.setHeader('Content-Type', 'application/x-msdownload');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="KantorRelay-Agen-Win7-11-${code}.bat"`,
    );
    res.send(batContent.replace(/\n/g, '\r\n'));
  });

  // Downloadable Electron v22 Desktop Wrapper files (compatible with Windows 7, 8, 10, and 11)
  app.get('/api/desktop/electron-main', requireAdmin, (req, res) => {
    const hostHeader = req.get('host') || `localhost:${PORT}`;
    const proto = req.headers['x-forwarded-proto'] === 'https' || req.secure ? 'https' : 'http';
    const appUrl = `${proto}://${hostHeader}`;
    const mainCjs = `const { app, BrowserWindow, shell } = require('electron');

const APP_URL = process.env.KANTOR_RELAY_URL || '${appUrl}';

function createWindow() {
  const win = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 960,
    minHeight: 640,
    title: 'KantorRelay Desktop',
    autoHideMenuBar: true,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
    },
  });

  win.loadURL(APP_URL);
  win.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });
}

app.whenReady().then(createWindow);
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
`;
    res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="main.cjs"');
    res.send(mainCjs);
  });

  app.get('/api/desktop/electron-package', requireAdmin, (_req, res) => {
    const pkg = {
      name: 'kantor-relay-desktop',
      version: '1.0.0',
      description: 'KantorRelay Desktop App (Kompatibel Windows 7, 8, 10, dan 11)',
      main: 'main.cjs',
      scripts: {
        start: 'electron .',
        'build:win': 'electron-builder --win nsis --ia32 --x64',
      },
      devDependencies: {
        electron: '22.3.27',
        'electron-builder': '23.6.0',
      },
      build: {
        appId: 'com.kantorrelay.desktop',
        productName: 'KantorRelay',
        win: {
          target: [{ target: 'nsis', arch: ['x64', 'ia32'] }],
        },
        nsis: {
          oneClick: false,
          allowToChangeInstallationDirectory: true,
        },
      },
    };
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="package.json"');
    res.send(JSON.stringify(pkg, null, 2));
  });

  app.get('/api/desktop/admin-autostart-bat', requireAdmin, (_req, res) => {
    const adminBat = `@echo off
title KantorRelay Server Admin (Auto-Start)
cd /d "%~dp0"

if /i "%~1"=="--remove-autostart" (
  reg delete "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run" /v "KantorRelayAdminServer" /f >nul 2>&1
  echo Auto-start Server Admin KantorRelay telah dihapus dari Windows Startup.
  pause
  exit /b
)

if not exist "package.json" (
  echo [!] Letakkan file ini di dalam folder project KantorRelay (satu folder dengan package.json).
  pause
  exit /b 1
)

if /i not "%~1"=="--autostart" (
  echo ==================================================
  echo   KantorRelay - Server PC Admin (Gratis + Tailscale)
  echo ==================================================
  echo.
  set /p "AUTOSTART=Aktifkan Auto-Start Server Admin tiap Windows menyala? (Y/N, default Y): "
  if "%AUTOSTART%"=="" set "AUTOSTART=Y"
  if /i not "%AUTOSTART%"=="N" (
    reg add "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run" /v "KantorRelayAdminServer" /t REG_SZ /d "\\"%~f0\\" --autostart" /f >nul 2>&1
    echo [OK] Auto-start Server Admin aktif!
    echo      Untuk menghapus nanti, jalankan: "%~nx0" --remove-autostart
    echo.
  )
  netsh advfirewall firewall add rule name="KantorRelay Server 3000" dir=in action=allow protocol=TCP localport=3000 >nul 2>&1
)

if not exist "node_modules" (
  echo Memasang paket aplikasi...
  call npm install
)
if not exist "dist" (
  echo Menyiapkan tampilan web...
  call npm run build
)

echo Menjalankan server KantorRelay di http://localhost:3000 ...
call npm start
if /i "%~1"=="--autostart" exit /b
pause
`;
    res.setHeader('Content-Type', 'application/x-msdownload');
    res.setHeader('Content-Disposition', 'attachment; filename="KantorRelay-Server-Admin-AutoStart.bat"');
    res.send(adminBat.replace(/\n/g, '\r\n'));
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (req, socket, head) => {
    const pathname = new URL(req.url || '/', 'http://localhost').pathname;
    if (pathname === '/ws') {
      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit('connection', ws, req);
      });
    }
  });

  wss.on('connection', (socket) => {
    let clientRole: 'admin' | 'agent' | null = null;
    let boundWorkstationId: string | null = null;

    socket.on('message', (rawData) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(String(rawData));
      } catch {
        return;
      }

      const msgType = String(msg.type || '');

      if (msgType === 'admin:subscribe') {
        if (!verifyAdminToken(String(msg.token || ''))) {
          socket.send(
            JSON.stringify({ type: 'auth:error', error: 'Sesi admin diperlukan untuk sinkronisasi.' }),
          );
          return;
        }
        clientRole = 'admin';
        adminSockets.add(socket);
        socket.send(JSON.stringify({ type: 'state:sync', data: getPublicStateSnapshot() }));
        // Send any cached live screen frames
        for (const [wsId, frame] of latestScreenFrames.entries()) {
          socket.send(JSON.stringify({ type: 'screen:frame', workstationId: wsId, dataUrl: frame }));
        }
        return;
      }

      if (msgType === 'agent:register') {
        const pairingCode = String(msg.pairingCode || '').trim();
        const requestedId = msg.workstationId ? String(msg.workstationId) : '';
        const tokenMatch = state.pairingTokens.find(
          (t) =>
            t.code === pairingCode &&
            new Date(t.expiresAt).getTime() > Date.now() &&
            (!t.usedByWorkstationId || t.usedByWorkstationId === requestedId),
        );

        const existingById = requestedId
          ? state.workstations.find((w) => w.id === requestedId)
          : undefined;

        // Allow connecting with a valid active pairing token OR reconnecting an existing workstation with matching pairingCode
        const existingByCode = state.workstations.find((w) => w.pairingCode === pairingCode);
        if (!tokenMatch && !existingById && !existingByCode) {
          socket.send(
            JSON.stringify({
              type: 'agent:error',
              error: isValidPairingCode(pairingCode)
                ? 'Kode pairing tidak ditemukan atau sudah kedaluwarsa. Minta kode baru di Konsol Admin.'
                : 'Kode pairing harus terdiri dari 6 digit angka.',
            }),
          );
          return;
        }

        const targetWsId =
          existingById?.id ||
          existingByCode?.id ||
          `ws-agent-${crypto.randomUUID().slice(0, 8)}`;

        const nowIso = new Date().toISOString();
        const incomingFiles = Array.isArray(msg.files) ? (msg.files as DesignFileEntry[]) : [];
        const wsRecord: Workstation = {
          id: targetWsId,
          name: String(msg.name || `PC-${pairingCode}`).slice(0, 50),
          employeeName: String(msg.employeeName || 'Karyawan Studio').slice(0, 50),
          roleTitle: String(msg.roleTitle || 'Desainer / Operator').slice(0, 50),
          networkLabel: String(msg.networkLabel || 'WiFi Eksternal').slice(0, 50),
          locationLabel: String(msg.locationLabel || 'Luar Kantor').slice(0, 50),
          osLabel: String(msg.osLabel || 'Browser Web Agent').slice(0, 50),
          status: 'online',
          sourceType:
            msg.sourceType === 'desktop-node' ? 'desktop-node' : 'browser',
          pairingCode,
          lastActiveAt: nowIso,
          sharedFolderName: String(msg.sharedFolderName || 'Folder Desain').slice(0, 80),
          screenSharing: Boolean(msg.screenSharing),
          files: incomingFiles,
        };

        const idx = state.workstations.findIndex((w) => w.id === targetWsId);
        if (idx >= 0) {
          state.workstations[idx] = wsRecord;
        } else {
          state.workstations.unshift(wsRecord);
        }

        if (tokenMatch) {
          tokenMatch.usedByWorkstationId = targetWsId;
        }

        clientRole = 'agent';
        boundWorkstationId = targetWsId;
        agentSockets.set(targetWsId, socket);
        persistState();

        socket.send(JSON.stringify({ type: 'agent:registered', workstation: wsRecord }));
        broadcastToAdmins({ type: 'state:sync', data: getPublicStateSnapshot() });
        return;
      }

      if (clientRole === 'agent' && boundWorkstationId) {
        const wsItem = state.workstations.find((w) => w.id === boundWorkstationId);
        if (!wsItem) return;

        if (msgType === 'agent:files-updated') {
          wsItem.files = Array.isArray(msg.files) ? (msg.files as DesignFileEntry[]) : [];
          if (msg.sharedFolderName) {
            wsItem.sharedFolderName = String(msg.sharedFolderName).slice(0, 80);
          }
          wsItem.lastActiveAt = new Date().toISOString();
          persistState();
          broadcastToAdmins({ type: 'state:sync', data: getPublicStateSnapshot() });
          return;
        }

        if (msgType === 'agent:screen-status') {
          wsItem.screenSharing = Boolean(msg.screenSharing);
          wsItem.lastActiveAt = new Date().toISOString();
          if (!wsItem.screenSharing) {
            latestScreenFrames.delete(boundWorkstationId);
          }
          persistState();
          broadcastToAdmins({ type: 'state:sync', data: getPublicStateSnapshot() });
          return;
        }

        if (msgType === 'agent:screen-frame' && typeof msg.dataUrl === 'string') {
          latestScreenFrames.set(boundWorkstationId, msg.dataUrl);
          wsItem.screenSharing = true;
          wsItem.lastActiveAt = new Date().toISOString();
          broadcastToAdmins({
            type: 'screen:frame',
            workstationId: boundWorkstationId,
            dataUrl: msg.dataUrl,
          });
          return;
        }

        if (msgType === 'agent:file-data') {
          const reqId = String(msg.requestId || '');
          const pending = pendingFileRequests.get(reqId);
          if (pending) {
            clearTimeout(pending.timer);
            pendingFileRequests.delete(reqId);
            const buffer = Buffer.from(String(msg.base64 || ''), 'base64');
            pending.resolve({
              buffer,
              mimeType: String(msg.mimeType || 'application/octet-stream'),
              fileName: String(msg.fileName || 'design-file'),
            });
          }
          return;
        }

        if (msgType === 'agent:file-error') {
          const reqId = String(msg.requestId || '');
          const pending = pendingFileRequests.get(reqId);
          if (pending) {
            clearTimeout(pending.timer);
            pendingFileRequests.delete(reqId);
            pending.reject(new Error(String(msg.error || 'Gagal membaca file di agen.')));
          }
          return;
        }

        if (msgType === 'agent:command-ack') {
          const cmdId = String(msg.commandId || '');
          const cmd = state.commands.find((c) => c.id === cmdId);
          if (cmd) {
            cmd.acknowledged = true;
            persistState();
            broadcastToAdmins({ type: 'state:sync', data: getPublicStateSnapshot() });
          }
          return;
        }

        if (msgType === 'rtc:answer' || msgType === 'rtc:ice') {
          broadcastToAdmins({ ...msg, workstationId: boundWorkstationId });
          return;
        }
      }

      if (clientRole === 'admin') {
        if (msgType === 'rtc:offer' || msgType === 'rtc:ice') {
          const targetId = String(msg.workstationId || '');
          const agentSock = agentSockets.get(targetId);
          if (agentSock && agentSock.readyState === WebSocket.OPEN) {
            agentSock.send(JSON.stringify(msg));
          }
        }
      }
    });

    socket.on('close', () => {
      if (clientRole === 'admin') {
        adminSockets.delete(socket);
      }
      if (clientRole === 'agent' && boundWorkstationId) {
        if (agentSockets.get(boundWorkstationId) === socket) {
          agentSockets.delete(boundWorkstationId);
        }
        latestScreenFrames.delete(boundWorkstationId);
        const wsItem = state.workstations.find((w) => w.id === boundWorkstationId);
        if (wsItem) {
          wsItem.status = 'offline';
          wsItem.screenSharing = false;
          persistState();
          broadcastToAdmins({ type: 'state:sync', data: getPublicStateSnapshot() });
        }
      }
    });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        hmr: false,
        ws: { server },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`KantorRelay server running at http://localhost:${PORT}`);
  });
}

startServer();
