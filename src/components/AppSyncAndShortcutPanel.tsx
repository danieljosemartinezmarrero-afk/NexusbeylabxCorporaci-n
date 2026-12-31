import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Home,
  Link2,
  Plus,
  RefreshCw,
  Share2,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react';
import { PWAInstallButton } from './PWAControls';
import { QuickAppLinkButton } from './QuickAppLinkButton';
import {
  loadLinkedApps,
  removeLinkedApp,
  type LinkedExternalApp,
} from '../lib/syncLink';
import type { PrivateCombo, PublicProfile, TrainingLog } from '../types/beylab';

interface AppSyncAndShortcutPanelProps {
  profile: PublicProfile | null;
  combos: PrivateCombo[];
  logs: TrainingLog[];
}

type SyncScope = 'profile.public' | 'combos.read' | 'style.read' | 'stats.aggregate';

interface TrustedExternalApp {
  id: string;
  name: string;
  origin: string;
  enabled: boolean;
}

interface SyncConfig {
  masterEnabled: boolean;
  scopes: Record<SyncScope, boolean>;
  trustedApps: TrustedExternalApp[];
}

const SYNC_CONFIG_KEY = 'beylab_external_sync_config_v1';
const BROADCAST_CHANNEL_NAME = 'beylab-sync-v1';

const DEFAULT_CONFIG: SyncConfig = {
  masterEnabled: false,
  scopes: {
    'profile.public': true,
    'combos.read': true,
    'style.read': true,
    'stats.aggregate': true,
  },
  trustedApps: [],
};

const SCOPE_LABELS: Record<SyncScope, { title: string; detail: string }> = {
  'profile.public': {
    title: 'Perfil público',
    detail: 'Alias deportivo, nivel y generación favorita (sin correo ni datos privados).',
  },
  'combos.read': {
    title: 'Combos deportivos',
    detail: 'Nombre, generación, arquetipo y piezas de tus combos (sin notas cifradas).',
  },
  'style.read': {
    title: 'Objetivos y estilo',
    detail: 'Preferencia de estilo y objetivos deportivos para apps como Nexus IA.',
  },
  'stats.aggregate': {
    title: 'Resumen de estadísticas',
    detail: 'Total de partidas, victorias y tasa general desglosada.',
  },
};

function loadSyncConfig(): SyncConfig {
  try {
    const raw = localStorage.getItem(SYNC_CONFIG_KEY);
    if (!raw) return DEFAULT_CONFIG;
    const parsed = JSON.parse(raw) as Partial<SyncConfig>;
    return {
      masterEnabled: Boolean(parsed.masterEnabled),
      scopes: {
        ...DEFAULT_CONFIG.scopes,
        ...(parsed.scopes || {}),
      },
      trustedApps: Array.isArray(parsed.trustedApps)
        ? parsed.trustedApps.filter(
            (a): a is TrustedExternalApp =>
              Boolean(a && typeof a.name === 'string' && typeof a.origin === 'string')
          )
        : [],
    };
  } catch {
    return DEFAULT_CONFIG;
  }
}

function normalizeOrigin(input: string): string | null {
  try {
    const candidate = input.trim().startsWith('http') ? input.trim() : `https://${input.trim()}`;
    const url = new URL(candidate);
    if (url.protocol !== 'https:' && url.hostname !== 'localhost' && url.hostname !== '127.0.0.1') {
      return null;
    }
    return url.origin;
  } catch {
    return null;
  }
}

export function AppSyncAndShortcutPanel({
  profile,
  combos,
  logs,
}: AppSyncAndShortcutPanelProps) {
  const [config, setConfig] = useState<SyncConfig>(() => loadSyncConfig());
  const [appNameInput, setAppNameInput] = useState('');
  const [appOriginInput, setAppOriginInput] = useState('');
  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [copiedPayload, setCopiedPayload] = useState(false);
  const [copiedShareUrl, setCopiedShareUrl] = useState(false);
  const [importDraft, setImportDraft] = useState('');
  const [importPreview, setImportPreview] = useState<string | null>(null);
  const [linkedApps, setLinkedApps] = useState<LinkedExternalApp[]>(() => loadLinkedApps());

  useEffect(() => {
    try {
      localStorage.setItem(SYNC_CONFIG_KEY, JSON.stringify(config));
    } catch {
      // Ignore storage errors
    }
  }, [config]);

  const syncPayload = useMemo(() => {
    const matchLogs = logs.filter((l) => l.outcome === 'victoria' || l.outcome === 'derrota');
    const wins = matchLogs.filter((l) => l.outcome === 'victoria').length;
    const data: Record<string, unknown> = {};

    if (config.scopes['profile.public']) {
      data.profile = profile
        ? {
            username: profile.username,
            experienceLevel: profile.experienceLevel,
            preferredGeneration: profile.preferredGeneration,
          }
        : null;
    }
    if (config.scopes['style.read']) {
      data.goals = profile?.sportsGoals || '';
      data.preferredGeneration = profile?.preferredGeneration || 'X';
    }
    if (config.scopes['combos.read']) {
      data.combos = combos.slice(0, 30).map((c) => ({
        name: c.name,
        generation: c.generation,
        archetype: c.archetype,
        blade: c.blade,
        ratchet: c.ratchet,
        bit: c.bit,
        wins: c.wins,
        losses: c.losses,
      }));
    }
    if (config.scopes['stats.aggregate']) {
      data.stats = {
        totalCombos: combos.length,
        matchesLogged: matchLogs.length,
        wins,
        winRatePct: matchLogs.length > 0 ? Math.round((wins / matchLogs.length) * 100) : 0,
      };
    }

    return {
      protocol: 'beylab-sync/v1',
      sourceApp: 'BEYLAB X',
      exportedAtIso: new Date().toISOString(),
      sourceOrigin: typeof window !== 'undefined' ? window.location.origin : '',
      scopes: Object.entries(config.scopes)
        .filter(([, enabled]) => enabled)
        .map(([scope]) => scope),
      data,
    };
  }, [config.scopes, profile, combos, logs]);

  // Listen for opt-in real-time sync requests from authorized external apps (e.g., Nexus IA)
  useEffect(() => {
    if (!config.masterEnabled) return;
    const allowedOrigins = new Set(
      config.trustedApps.filter((a) => a.enabled).map((a) => a.origin)
    );

    const onWindowMessage = (event: MessageEvent) => {
      if (!allowedOrigins.has(event.origin)) return;
      const msg = event.data as { type?: string } | null;
      if (msg?.type === 'beylab-sync:request' && event.source && 'postMessage' in event.source) {
        (event.source as Window).postMessage(
          { type: 'beylab-sync:payload', payload: syncPayload },
          event.origin
        );
        setSyncNotice(`Paquete sincronizado con ${event.origin}.`);
      }
    };

    window.addEventListener('message', onWindowMessage);

    let channel: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        channel = new BroadcastChannel(BROADCAST_CHANNEL_NAME);
        channel.onmessage = (event) => {
          const msg = event.data as { type?: string; requesterOrigin?: string } | null;
          if (msg?.type === 'beylab-sync:request') {
            channel?.postMessage({ type: 'beylab-sync:payload', payload: syncPayload });
          }
        };
      } catch {
        channel = null;
      }
    }

    return () => {
      window.removeEventListener('message', onWindowMessage);
      channel?.close();
    };
  }, [config.masterEnabled, config.trustedApps, syncPayload]);

  const handleAddTrustedApp = (e: React.FormEvent) => {
    e.preventDefault();
    setSyncError(null);
    setSyncNotice(null);
    const name = appNameInput.trim();
    const origin = normalizeOrigin(appOriginInput);
    if (name.length < 2) {
      setSyncError('Escribe un nombre para identificar la aplicación (ej. Nexus IA).');
      return;
    }
    if (!origin) {
      setSyncError('Introduce una URL válida con https:// (ej. https://nexus-ia.example.com).');
      return;
    }
    setConfig((prev) => {
      if (prev.trustedApps.some((a) => a.origin === origin)) return prev;
      return {
        ...prev,
        trustedApps: [
          ...prev.trustedApps,
          { id: `app-${Date.now()}`, name: name.slice(0, 48), origin, enabled: true },
        ],
      };
    });
    setAppNameInput('');
    setAppOriginInput('');
    setSyncNotice(`Aplicación "${name}" añadida a la lista de sincronización permitida.`);
  };

  const handleCopyPayload = async () => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(syncPayload, null, 2));
      setCopiedPayload(true);
      setSyncNotice('Paquete JSON (beylab-sync/v1) copiado. Pégalo en Nexus IA o tu app compatible.');
      setTimeout(() => setCopiedPayload(false), 2200);
    } catch {
      setSyncError('No se pudo copiar automáticamente. Usa el botón de descargar JSON.');
    }
  };

  const handleDownloadPayload = () => {
    const blob = new Blob([JSON.stringify(syncPayload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `beylab-sync-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setSyncNotice('Paquete de sincronización descargado.');
  };

  const handleShareOfficialUrl = async () => {
    const url = typeof window !== 'undefined' ? window.location.origin : '';
    if (!url) return;
    if (typeof navigator !== 'undefined' && navigator.share) {
      try {
        await navigator.share({
          title: 'BEYLAB X',
          text: 'Únete a BEYLAB X desde la web y añádelo a tu pantalla de inicio sin instalar nada.',
          url,
        });
        return;
      } catch {
        // Fallback to copy
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      setCopiedShareUrl(true);
      setSyncNotice('Enlace oficial copiado para compartir con la comunidad.');
      setTimeout(() => setCopiedShareUrl(false), 2200);
    } catch {
      setSyncError('No se pudo copiar el enlace.');
    }
  };

  const handleValidateImport = () => {
    setSyncError(null);
    setImportPreview(null);
    try {
      const parsed = JSON.parse(importDraft) as {
        protocol?: string;
        sourceApp?: string;
        scopes?: string[];
        data?: Record<string, unknown>;
      };
      if (!parsed || typeof parsed !== 'object' || !parsed.data) {
        setSyncError('El JSON no tiene el formato de intercambio compatible (falta "data").');
        return;
      }
      const source = parsed.sourceApp || 'App externa';
      const keys = Object.keys(parsed.data).join(', ') || 'ninguno';
      setImportPreview(
        `Origen detectado: ${source} (${parsed.protocol || 'formato genérico'}). Campos compatibles listos: ${keys}. Ningún dato privado o cifrado fue sobrescrito.`
      );
      setSyncNotice('Paquete verificado correctamente para sincronización manual.');
    } catch {
      setSyncError('JSON inválido. Verifica que copiaste el paquete completo desde la otra aplicación.');
    }
  };

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-6">
      {/* Section 1: Add to Home Screen without store install + Auto-Update */}
      <div className="space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div className="space-y-1">
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Home className="w-5 h-5 text-blue-700 dark:text-blue-400" />
              Pantalla principal y actualizaciones automáticas
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400 max-w-2xl">
              Coloca BEYLAB X en tu pantalla principal como una app completa <strong>sin instalarla</strong> desde ninguna tienda. Cada vez que la abres, se sincroniza y actualiza automáticamente con la página oficial (100% gratis).
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <PWAInstallButton compact />
            <button
              type="button"
              onClick={handleShareOfficialUrl}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              {copiedShareUrl ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                  Enlace copiado
                </>
              ) : (
                <>
                  <Share2 className="w-3.5 h-3.5" />
                  Compartir con la comunidad
                </>
              )}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-3 flex items-start gap-2.5">
            <RefreshCw className="w-4 h-4 text-blue-700 dark:text-blue-400 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold text-slate-900 dark:text-slate-100">Actualización directa</p>
              <p className="text-slate-600 dark:text-slate-400 mt-0.5">
                Al actualizar la web oficial, tu acceso directo en Android, iPhone o PC recibe la nueva versión al instante.
              </p>
            </div>
          </div>
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-3 flex items-start gap-2.5">
            <ShieldCheck className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold text-slate-900 dark:text-slate-100">Comparte sin tiendas</p>
              <p className="text-slate-600 dark:text-slate-400 mt-0.5">
                No necesita estar publicada en Google Play ni en búsquedas: basta compartir el enlace con tu comunidad.
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Section 2: Ultra-Simple 1-Click Linking + Collapsible Advanced Settings */}
      <div className="pt-5 border-t border-slate-200 dark:border-slate-800 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1">
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Link2 className="w-4 h-4 text-blue-700 dark:text-blue-400" />
              Vincular con otras apps (ej. Nexus IA)
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Conecta BEYLAB X con cualquier app compatible en 1 clic usando un enlace o código rápido. Jamás comparte correos, contraseñas ni tu bóveda cifrada.
            </p>
          </div>
          <QuickAppLinkButton
            profile={profile}
            combos={combos}
            logs={logs}
            onLinkedChange={setLinkedApps}
          />
        </div>

        {linkedApps.length > 0 && (
          <div className="space-y-2">
            <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
              Apps vinculadas ({linkedApps.length})
            </p>
            <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
              {linkedApps.map((app) => (
                <div
                  key={app.id}
                  className="px-3 py-2 flex items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {app.name}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      {app.summary}
                    </p>
                  </div>
                  <button
                    type="button"
                    aria-label={`Desvincular ${app.name}`}
                    onClick={() => setLinkedApps(removeLinkedApp(app.id))}
                    className="p-1 text-slate-400 hover:text-red-600 shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        <details className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/30 p-3.5 group">
          <summary className="text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer select-none flex items-center justify-between gap-2">
            <span>Opciones avanzadas (para creadores de apps y conexión directa)</span>
            <span className="text-[11px] font-normal text-slate-500">beylab-sync/v1</span>
          </summary>

          <div className="mt-4 space-y-4">
            <label className="inline-flex items-center gap-2 text-xs font-semibold cursor-pointer select-none">
              <input
                type="checkbox"
                checked={config.masterEnabled}
                onChange={(e) =>
                  setConfig((prev) => ({ ...prev, masterEnabled: e.target.checked }))
                }
                className="w-4 h-4 accent-blue-700 rounded"
              />
              <span>Permitir sincronización directa en tiempo real (postMessage / BroadcastChannel)</span>
            </label>

            {/* Permitted Data Scopes */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {(Object.keys(SCOPE_LABELS) as SyncScope[]).map((scope) => (
            <label
              key={scope}
              className="flex items-start gap-2.5 p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 cursor-pointer"
            >
              <input
                type="checkbox"
                checked={config.scopes[scope]}
                onChange={(e) =>
                  setConfig((prev) => ({
                    ...prev,
                    scopes: { ...prev.scopes, [scope]: e.target.checked },
                  }))
                }
                className="w-4 h-4 mt-0.5 accent-blue-700"
              />
              <span className="text-xs">
                <strong className="text-slate-900 dark:text-slate-100 block">
                  {SCOPE_LABELS[scope].title}
                </strong>
                <span className="text-slate-500 dark:text-slate-400">
                  {SCOPE_LABELS[scope].detail}
                </span>
              </span>
            </label>
          ))}
        </div>

        {/* Trusted Apps Allowlist */}
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
              Aplicaciones externas autorizadas ({config.trustedApps.length})
            </p>
            {!config.trustedApps.some((a) => a.name.toLowerCase().includes('nexus')) && (
              <button
                type="button"
                onClick={() => setAppNameInput('Nexus IA')}
                className="text-[11px] font-semibold text-blue-700 dark:text-blue-400 hover:underline"
              >
                + Usar plantilla &ldquo;Nexus IA&rdquo;
              </button>
            )}
          </div>

          <form onSubmit={handleAddTrustedApp} className="grid grid-cols-1 sm:grid-cols-12 gap-2">
            <input
              value={appNameInput}
              onChange={(e) => setAppNameInput(e.target.value)}
              placeholder="Nombre (ej. Nexus IA)"
              className="sm:col-span-4 px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
            <input
              value={appOriginInput}
              onChange={(e) => setAppOriginInput(e.target.value)}
              placeholder="URL HTTPS de la otra app (ej. https://nexus-ia.app)"
              className="sm:col-span-6 px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
            <button
              type="submit"
              className="sm:col-span-2 inline-flex items-center justify-center gap-1 px-3 py-2 text-xs font-semibold rounded-lg bg-blue-700 hover:bg-blue-800 text-white"
            >
              <Plus className="w-3.5 h-3.5" />
              Añadir
            </button>
          </form>

          {config.trustedApps.length > 0 && (
            <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
              {config.trustedApps.map((app) => (
                <div
                  key={app.id}
                  className="px-3 py-2 flex items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {app.name}
                    </p>
                    <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                      {app.origin}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <label className="inline-flex items-center gap-1 text-[11px] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={app.enabled}
                        onChange={(e) =>
                          setConfig((prev) => ({
                            ...prev,
                            trustedApps: prev.trustedApps.map((item) =>
                              item.id === app.id ? { ...item, enabled: e.target.checked } : item
                            ),
                          }))
                        }
                        className="accent-blue-700"
                      />
                      Activa
                    </label>
                    <button
                      type="button"
                      aria-label={`Quitar ${app.name}`}
                      onClick={() =>
                        setConfig((prev) => ({
                          ...prev,
                          trustedApps: prev.trustedApps.filter((item) => item.id !== app.id),
                        }))
                      }
                      className="p-1 text-slate-400 hover:text-red-600"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Manual Portable Sync (Works with ANY compatible app right now) */}
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <button
            type="button"
            onClick={handleCopyPayload}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            {copiedPayload ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-600" />
                Paquete copiado
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" />
                Copiar paquete JSON
              </>
            )}
          </button>
          <button
            type="button"
            onClick={handleDownloadPayload}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <Download className="w-3.5 h-3.5" />
            Exportar JSON
          </button>
          <a
            href="/.well-known/beylab-sync.json"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline"
          >
            Ver manifiesto de sincronización
          </a>
        </div>

        <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
            Verificar paquete entrante desde otra app (ej. Nexus IA)
          </label>
          <div className="flex flex-col sm:flex-row gap-2">
            <textarea
              rows={2}
              value={importDraft}
              onChange={(e) => setImportDraft(e.target.value)}
              placeholder='Pega aquí el JSON exportado desde la otra app compatible...'
              className="flex-1 px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
            <button
              type="button"
              onClick={handleValidateImport}
              disabled={!importDraft.trim()}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-slate-900 dark:bg-blue-700 text-white hover:opacity-90 disabled:opacity-50 shrink-0"
            >
              <Upload className="w-3.5 h-3.5" />
              Validar
            </button>
          </div>
          {importPreview && (
            <p className="text-xs text-emerald-700 dark:text-emerald-400">{importPreview}</p>
          )}
        </div>

        {syncNotice && (
          <p className="text-xs text-emerald-700 dark:text-emerald-400">{syncNotice}</p>
        )}
            {syncError && (
              <p className="text-xs text-red-600 dark:text-red-400">{syncError}</p>
            )}
          </div>
        </details>
      </div>
    </div>
  );
}
