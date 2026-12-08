import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildRemoteCommandSummary,
  clampScrollSteps,
  classifyDesignFile,
  extractFolders,
  filterAndSortFiles,
  formatBytes,
  formatPairingCode,
  formatRelativeTimeId,
  generatePairingCode,
  isValidPairingCode,
  normalizePointerPercent,
  normalizeServerEndpointUrl,
  sanitizeRelativePath,
  type DesignFileEntry,
} from './relayProtocol';

test('pairing code generation and formatting produce valid 6-digit codes', () => {
  const code = generatePairingCode(() => 0.42);
  assert.equal(code.length, 6);
  assert.equal(isValidPairingCode(code), true);
  assert.equal(formatPairingCode('478291'), '478-291');
  assert.equal(isValidPairingCode('12ab56'), false);
});

test('formatBytes formats byte sizes cleanly', () => {
  assert.equal(formatBytes(512), '512 B');
  assert.equal(formatBytes(2048), '2.00 KB');
  assert.equal(formatBytes(15 * 1024 * 1024), '15.0 MB');
});

test('classifyDesignFile categorizes design extensions accurately', () => {
  assert.equal(classifyDesignFile('Logo_Utama.ai'), 'vector');
  assert.equal(classifyDesignFile('Banner_Promo.svg'), 'vector');
  assert.equal(classifyDesignFile('Mobile_Fintech.fig'), 'ui');
  assert.equal(classifyDesignFile('Brand_Guidelines.pdf'), 'document');
  assert.equal(classifyDesignFile('Mockup_Kemasan.psd'), 'raster');
});

test('sanitizeRelativePath prevents directory traversal', () => {
  assert.equal(sanitizeRelativePath('../../etc/passwd'), 'etc/passwd');
  assert.equal(sanitizeRelativePath('/Desain/Logo\\Vektor.svg'), 'Desain/Logo/Vektor.svg');
});

test('filterAndSortFiles filters by query, category, folder and sorts deterministically', () => {
  const sampleFiles: DesignFileEntry[] = [
    {
      id: '1',
      name: 'Logo_Aurora.svg',
      relativePath: 'Brand/Logo_Aurora.svg',
      folder: 'Brand',
      extension: 'svg',
      sizeBytes: 12000,
      modifiedAt: '2026-12-08T01:00:00.000Z',
      category: 'vector',
      mimeType: 'image/svg+xml',
    },
    {
      id: '2',
      name: 'Kemasan_Kopi.jpg',
      relativePath: 'Kemasan/Kemasan_Kopi.jpg',
      folder: 'Kemasan',
      extension: 'jpg',
      sizeBytes: 4200000,
      modifiedAt: '2026-12-08T02:00:00.000Z',
      category: 'raster',
      mimeType: 'image/jpeg',
    },
    {
      id: '3',
      name: 'UI_Payflex.fig',
      relativePath: 'UI/UI_Payflex.fig',
      folder: 'UI',
      extension: 'fig',
      sizeBytes: 850000,
      modifiedAt: '2026-12-08T03:00:00.000Z',
      category: 'ui',
      mimeType: 'application/octet-stream',
    },
  ];

  assert.deepEqual(extractFolders(sampleFiles), ['Brand', 'Kemasan', 'UI']);

  const byQuery = filterAndSortFiles(sampleFiles, {
    query: 'aurora',
    category: 'all',
    folder: 'ALL',
    sortBy: 'name',
    sortDir: 'asc',
  });
  assert.equal(byQuery.length, 1);
  assert.equal(byQuery[0].id, '1');

  const bySizeDesc = filterAndSortFiles(sampleFiles, {
    query: '',
    category: 'all',
    folder: 'ALL',
    sortBy: 'size',
    sortDir: 'desc',
  });
  assert.deepEqual(
    bySizeDesc.map((f) => f.id),
    ['2', '3', '1'],
  );
});

test('formatRelativeTimeId and buildRemoteCommandSummary produce readable Indonesian output', () => {
  const now = new Date('2026-12-08T05:00:00.000Z').getTime();
  assert.equal(formatRelativeTimeId('2026-12-08T04:55:00.000Z', now), '5 mnt lalu');
  assert.equal(
    buildRemoteCommandSummary('shortcut', { keys: 'Ctrl+Shift+S' }),
    'Kirim pintasan keyboard: Ctrl+Shift+S',
  );
  assert.equal(normalizePointerPercent(145.6), 100);
  assert.equal(normalizePointerPercent(-12), 0);
  assert.equal(
    buildRemoteCommandSummary('pointer', { x: 48, y: 62, button: 'right' }),
    'Klik kanan di koordinat (48%, 62%)',
  );
  assert.equal(
    buildRemoteCommandSummary('pointer', { x: 12, y: 20, button: 'double' }),
    'Klik ganda di koordinat (12%, 20%)',
  );
  assert.equal(
    buildRemoteCommandSummary('type-text', { text: 'Halo Tim Desain' }),
    'Ketik di layar aktif: "Halo Tim Desain"',
  );
  assert.equal(clampScrollSteps(25), 10);
  assert.equal(clampScrollSteps(-25), -10);
  assert.equal(
    buildRemoteCommandSummary('drag', { fromX: 10, fromY: 15, toX: 60, toY: 75 }),
    'Seret mouse (10%, 15%) → (60%, 75%)',
  );
  assert.equal(
    buildRemoteCommandSummary('scroll', { x: 50, y: 50, steps: -3 }),
    'Gulir layar ke bawah (3 klik)',
  );
  assert.equal(
    buildRemoteCommandSummary('scroll', { x: 50, y: 50, steps: 4 }),
    'Gulir layar ke atas (4 klik)',
  );
});

test('normalizeServerEndpointUrl formats Tailscale IPs, ports, and tunnel URLs safely', () => {
  assert.equal(normalizeServerEndpointUrl('100.85.12.34'), 'http://100.85.12.34:3000');
  assert.equal(normalizeServerEndpointUrl('100.85.12.34:3000/'), 'http://100.85.12.34:3000');
  assert.equal(
    normalizeServerEndpointUrl('https://studio-node.trycloudflare.com/'),
    'https://studio-node.trycloudflare.com',
  );
  assert.equal(normalizeServerEndpointUrl('pc-admin.tail123.ts.net'), 'http://pc-admin.tail123.ts.net:3000');
  assert.equal(normalizeServerEndpointUrl('javascript:alert(1)'), '');
  assert.equal(normalizeServerEndpointUrl('http://100.1.2.3:3000 & calc.exe'), '');
});

