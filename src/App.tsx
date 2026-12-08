import { useCallback, useEffect, useRef, useState } from 'react';
import {
  FolderOpen,
  KeyRound,
  Laptop,
  LogOut,
  Menu,
  Monitor,
  Plus,
  X,
} from 'lucide-react';
import { WorkstationsView } from './components/WorkstationsView';
import { FileExplorerView } from './components/FileExplorerView';
import { RemoteControlView } from './components/RemoteControlView';
import { PairingHubView } from './components/PairingHubView';
import { EmployeeAgentMode } from './components/EmployeeAgentMode';
import { PWAInstallButton } from './components/PWAInstallButton';
import { AdminAuthGate } from './components/AdminAuthGate';
import type {
  PairingToken,
  RemoteCommandRecord,
  TransferRecord,
  Workstation,
} from './utils/relayProtocol';

type ActiveSection = 'workstations' | 'files' | 'remote' | 'pairing';

interface AppStateSnapshot {
  workstations: Workstation[];
  transfers: TransferRecord[];
  commands: RemoteCommandRecord[];
  pairingTokens: PairingToken[];
  activeTunnelUrl?: string | null;
}

export default function App() {
  const params = new URLSearchParams(
    typeof window !== 'undefined' ? window.location.search : '',
  );
  const initialAgentMode = params.get('mode') === 'agent';
  const initialCodeParam = params.get('code') || '';

  const [isAgentMode, setIsAgentMode] = useState(initialAgentMode);
  const [agentInitialCode, setAgentInitialCode] = useState(initialCodeParam);
  const [section, setSection] = useState<ActiveSection>('workstations');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [authToken, setAuthToken] = useState<string>('');
  const [authChecking, setAuthChecking] = useState(true);
  const [authConfigured, setAuthConfigured] = useState(true);
  const [authEnvOverride, setAuthEnvOverride] = useState(false);

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [state, setState] = useState<AppStateSnapshot>({
    workstations: [],
    transfers: [],
    commands: [],
    pairingTokens: [],
  });
  const [selectedWsId, setSelectedWsId] = useState<string>('');
  const [liveFrames, setLiveFrames] = useState<Record<string, string>>({});
  const [wsConnected, setWsConnected] = useState(false);
  const wsRef = useRef<WebSocket | null>(null);

  const checkAuthStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/auth/status');
      if (res.ok) {
        const data = (await res.json()) as {
          configured: boolean;
          envOverride: boolean;
        };
        setAuthConfigured(Boolean(data.configured));
        setAuthEnvOverride(Boolean(data.envOverride));
      }
    } finally {
      setAuthChecking(false);
    }
  }, []);

  useEffect(() => {
    if (!isAgentMode) {
      checkAuthStatus();
    } else {
      setAuthChecking(false);
    }
  }, [isAgentMode, checkAuthStatus]);

  const fetchState = useCallback(async () => {
    if (!authToken) return;
    try {
      const res = await fetch('/api/state', {
        headers: { Authorization: `Bearer ${authToken}` },
      });
      if (res.status === 401) {
        setAuthToken('');
        setAuthConfigured(true);
        return;
      }
      if (!res.ok) throw new Error('Gagal memuat data studio.');
      const data = (await res.json()) as AppStateSnapshot;
      setState(data);
      setSelectedWsId((prev) =>
        prev && data.workstations.some((w) => w.id === prev)
          ? prev
          : data.workstations[0]?.id || '',
      );
      setLoadError(null);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Gagal menghubungi server.');
    } finally {
      setLoading(false);
    }
  }, [authToken]);

  useEffect(() => {
    if (isAgentMode || !authToken) return;
    setLoading(true);
    fetchState();

    let cancelled = false;
    let reconnectTimer: number | null = null;

    function connectAdminWs() {
      if (cancelled) return;
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const socket = new WebSocket(`${proto}//${window.location.host}/ws`);
      wsRef.current = socket;

      socket.addEventListener('open', () => {
        setWsConnected(true);
        socket.send(JSON.stringify({ type: 'admin:subscribe', token: authToken }));
      });

      socket.addEventListener('message', (ev) => {
        try {
          const msg = JSON.parse(String(ev.data));
          if (msg.type === 'auth:error') {
            setAuthToken('');
            return;
          }
          if (msg.type === 'state:sync' && msg.data) {
            const next = msg.data as AppStateSnapshot;
            setState(next);
            setSelectedWsId((prev) =>
              prev && next.workstations.some((w) => w.id === prev)
                ? prev
                : next.workstations[0]?.id || '',
            );
          } else if (msg.type === 'screen:frame' && msg.workstationId && msg.dataUrl) {
            setLiveFrames((prev) => ({
              ...prev,
              [String(msg.workstationId)]: String(msg.dataUrl),
            }));
          }
        } catch {
          // Ignore malformed WS message
        }
      });

      socket.addEventListener('close', () => {
        setWsConnected(false);
        if (!cancelled) {
          reconnectTimer = window.setTimeout(connectAdminWs, 3000);
        }
      });
    }

    connectAdminWs();

    return () => {
      cancelled = true;
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      wsRef.current?.close();
    };
  }, [isAgentMode, authToken, fetchState]);

  async function handleCreatePairingToken(label: string): Promise<PairingToken> {
    const res = await fetch('/api/pairing', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify({ label }),
    });
    if (res.status === 401) {
      setAuthToken('');
      throw new Error('Sesi berakhir.');
    }
    const token = (await res.json()) as PairingToken;
    await fetchState();
    return token;
  }

  async function handleSendCommand(
    workstationId: string,
    type: RemoteCommandRecord['type'],
    payload: Record<string, unknown>,
  ) {
    const res = await fetch(`/api/workstations/${encodeURIComponent(workstationId)}/commands`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify({ type, payload }),
    });
    if (res.status === 401) {
      setAuthToken('');
      return;
    }
    await fetchState();
  }

  async function handleRemoveWorkstation(workstationId: string) {
    const res = await fetch(`/api/workstations/${encodeURIComponent(workstationId)}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${authToken}` },
    });
    if (res.status === 401) {
      setAuthToken('');
      return;
    }
    await fetchState();
  }

  async function handleLogout() {
    if (authToken) {
      await fetch('/api/auth/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${authToken}` },
      }).catch(() => {});
    }
    wsRef.current?.close();
    setAuthToken('');
    setAuthConfigured(true);
    setMobileMenuOpen(false);
  }

  if (isAgentMode) {
    return (
      <EmployeeAgentMode
        initialCode={agentInitialCode}
        onExitToAdmin={() => {
          setIsAgentMode(false);
          window.history.replaceState({}, '', '/');
          checkAuthStatus();
          if (authToken) fetchState();
        }}
      />
    );
  }

  if (authChecking) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6 text-sm text-slate-500">
        Memeriksa sesi admin KantorRelay...
      </div>
    );
  }

  if (!authToken) {
    return (
      <AdminAuthGate
        configured={authConfigured}
        envOverride={authEnvOverride}
        onAuthenticated={(token) => {
          setAuthConfigured(true);
          setAuthToken(token);
        }}
        onOpenEmployeeAgent={() => {
          setAgentInitialCode('');
          setIsAgentMode(true);
        }}
      />
    );
  }

  const navItems: Array<{ id: ActiveSection; label: string; icon: typeof Laptop }> = [
    { id: 'workstations', label: 'Daftar Komputer', icon: Laptop },
    { id: 'files', label: 'File Desain', icon: FolderOpen },
    { id: 'remote', label: 'Akses Layar', icon: Monitor },
    { id: 'pairing', label: 'Hubungkan Baru', icon: KeyRound },
  ];

  const sectionTitleMap: Record<ActiveSection, string> = {
    workstations: 'Daftar Komputer Karyawan',
    files: 'Penjelajah File Desain Lintas Jaringan',
    remote: 'Akses Layar & Kendali Jarak Jauh',
    pairing: 'Hubungkan Komputer Baru',
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex">
      {/* Desktop Sidebar (260px) */}
      <aside className="hidden lg:flex lg:w-[260px] lg:flex-col lg:border-r lg:border-slate-200 lg:bg-white lg:shrink-0">
        <div className="flex h-16 items-center border-b border-slate-200 px-6">
          <a
            href="/"
            className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            KantorRelay
          </a>
        </div>

        <nav aria-label="Navigasi Utama" className="flex-1 space-y-1 p-4">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSection(item.id)}
                className={`flex w-full items-center gap-3 rounded-lg px-3.5 py-2.5 text-sm font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="border-t border-slate-200 p-4 space-y-2.5">
          <div className="text-xs text-slate-500">
            <p className="font-medium text-slate-700">
              {wsConnected ? 'Relay Hub Aktif' : 'Menyambungkan Relay...'}
            </p>
            <p className="mt-0.5">Mendukung koneksi beda WiFi &amp; ISP</p>
          </div>
          <PWAInstallButton variant="sidebar" />
          <button
            type="button"
            onClick={() => {
              setAgentInitialCode('');
              setIsAgentMode(true);
            }}
            className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-800 hover:bg-slate-100 whitespace-nowrap"
          >
            Buka Mode Agen Karyawan
          </button>
          <button
            type="button"
            onClick={handleLogout}
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50 hover:text-rose-700 whitespace-nowrap"
          >
            <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
            Keluar Konsol Admin
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-50 flex w-64 flex-col bg-white border-r border-slate-200">
            <div className="flex h-16 items-center justify-between border-b border-slate-200 px-5">
              <span className="font-display text-lg font-bold text-slate-900">
                KantorRelay
              </span>
              <button
                type="button"
                aria-label="Tutup menu"
                onClick={() => setMobileMenuOpen(false)}
                className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>
            <nav aria-label="Menu Mobile" className="flex-1 space-y-1 p-4">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = section === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setSection(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`flex w-full items-center gap-3 rounded-lg px-3.5 py-2.5 text-sm font-medium whitespace-nowrap ${
                      active
                        ? 'bg-slate-900 text-white'
                        : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
            <div className="border-t border-slate-200 p-4 space-y-2">
              <PWAInstallButton variant="sidebar" />
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  setIsAgentMode(true);
                }}
                className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-800"
              >
                Buka Mode Agen Karyawan
              </button>
              <button
                type="button"
                onClick={handleLogout}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-600 hover:text-rose-700"
              >
                <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                Keluar Konsol Admin
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Header */}
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-4 border-b border-slate-200 bg-white px-4 sm:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              aria-label="Buka menu navigasi"
              onClick={() => setMobileMenuOpen(true)}
              className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 lg:hidden"
            >
              <Menu className="h-5 w-5" aria-hidden="true" />
            </button>
            <h1 className="truncate font-display text-base font-semibold text-slate-900 sm:text-lg">
              {sectionTitleMap[section]}
            </h1>
          </div>

          <button
            type="button"
            onClick={() => setSection('pairing')}
            className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800 whitespace-nowrap shrink-0 sm:text-sm"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Hubungkan Komputer
          </button>
        </header>

        <main className="mx-auto w-full max-w-7xl flex-1 p-4 sm:p-8">
          {loading ? (
            <div className="space-y-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {[1, 2, 3, 4].map((i) => (
                  <div
                    key={i}
                    className="h-28 animate-pulse rounded-xl border border-slate-200 bg-white"
                  />
                ))}
              </div>
              <div className="h-64 animate-pulse rounded-xl border border-slate-200 bg-white" />
            </div>
          ) : loadError ? (
            <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-800">
              {loadError}
            </div>
          ) : (
            <>
              {section === 'workstations' && (
                <WorkstationsView
                  workstations={state.workstations}
                  transferCount={state.transfers.length}
                  onSelectRemote={(id) => {
                    setSelectedWsId(id);
                    setSection('remote');
                  }}
                  onSelectFiles={(id) => {
                    setSelectedWsId(id);
                    setSection('files');
                  }}
                  onOpenPairing={() => setSection('pairing')}
                  onRemoveWorkstation={handleRemoveWorkstation}
                />
              )}

              {section === 'files' && (
                <FileExplorerView
                  workstations={state.workstations}
                  selectedWorkstationId={selectedWsId}
                  transfers={state.transfers}
                  authToken={authToken}
                  onChangeWorkstation={setSelectedWsId}
                  onRefreshFolder={async (wsId) => {
                    await handleSendCommand(wsId, 'refresh-files', {});
                  }}
                  onDownloadComplete={fetchState}
                />
              )}

              {section === 'remote' && (
                <RemoteControlView
                  workstations={state.workstations}
                  selectedWorkstationId={selectedWsId}
                  liveFrames={liveFrames}
                  commands={state.commands}
                  onChangeWorkstation={setSelectedWsId}
                  onSendCommand={handleSendCommand}
                  onOpenFiles={(id) => {
                    setSelectedWsId(id);
                    setSection('files');
                  }}
                />
              )}

              {section === 'pairing' && (
                <PairingHubView
                  pairingTokens={state.pairingTokens}
                  authToken={authToken}
                  activeTunnelUrl={state.activeTunnelUrl || null}
                  onCreateToken={handleCreatePairingToken}
                  onOpenAgentInTab={(code) => {
                    setAgentInitialCode(code);
                    setIsAgentMode(true);
                  }}
                />
              )}
            </>
          )}
        </main>
      </div>
    </div>
  );
}
