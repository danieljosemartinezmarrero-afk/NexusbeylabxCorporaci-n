import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  CheckCircle2,
  ClipboardPaste,
  Copy,
  Link2,
  Share2,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { copyOfficialUrlToClipboard } from './PWAControls';
import {
  buildShareableSyncLink,
  buildSyncPayload,
  clearIncomingSyncFromLocation,
  COMPATIBLE_APP_PRESETS,
  decodeSyncInput,
  encodeSyncCode,
  extractIncomingSyncFromLocation,
  loadLinkedApps,
  removeLinkedApp,
  saveLinkedApp,
  type DecodeSyncResult,
  type LinkedExternalApp,
  type SyncScope,
} from '../lib/syncLink';
import type { PrivateCombo, PublicProfile, TrainingLog } from '../types/beylab';

interface QuickAppLinkButtonProps {
  profile: PublicProfile | null;
  combos: PrivateCombo[];
  logs: TrainingLog[];
  label?: string;
  className?: string;
  onLinkedChange?: (apps: LinkedExternalApp[]) => void;
}

export function QuickAppLinkButton({
  profile,
  combos,
  logs,
  label = 'Vincular con otra app',
  className = '',
  onLinkedChange,
}: QuickAppLinkButtonProps) {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<'send' | 'receive'>('send');
  const [selectedPresetId, setSelectedPresetId] = useState<string>('nexus-ia');
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [pasteInput, setPasteInput] = useState('');
  const [decodedPreview, setDecodedPreview] = useState<DecodeSyncResult | null>(null);
  const [pasteError, setPasteError] = useState<string | null>(null);
  const [linkedApps, setLinkedApps] = useState<LinkedExternalApp[]>([]);
  const [justLinkedName, setJustLinkedName] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setLinkedApps(loadLinkedApps());
    }
  }, [open]);

  const activePreset =
    COMPATIBLE_APP_PRESETS.find((p) => p.id === selectedPresetId) || COMPATIBLE_APP_PRESETS[0];

  const scopes = useMemo(() => {
    const map: Record<SyncScope, boolean> = {
      'profile.public': false,
      'combos.read': false,
      'style.read': false,
      'stats.aggregate': false,
    };
    activePreset.defaultScopes.forEach((s) => {
      map[s] = true;
    });
    return map;
  }, [activePreset]);

  const payload = useMemo(
    () => buildSyncPayload({ profile, combos, logs, scopes }),
    [profile, combos, logs, scopes]
  );

  const shareLink = useMemo(() => buildShareableSyncLink(payload), [payload]);
  const syncCode = useMemo(() => encodeSyncCode(payload), [payload]);

  const canShareNatively =
    typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  async function handleOneTapShareOrCopy() {
    if (canShareNatively) {
      try {
        await navigator.share({
          title: `Vincular BEYLAB X con ${activePreset.name}`,
          text: 'Abre este enlace para vincular tu ficha deportiva de BEYLAB X en 1 toque (sin datos privados).',
          url: shareLink,
        });
        return;
      } catch {
        // Fallback to copy
      }
    }
    const ok = await copyOfficialUrlToClipboard(shareLink);
    if (ok) {
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2200);
    }
  }

  async function handleCopyCode() {
    const ok = await copyOfficialUrlToClipboard(syncCode);
    if (ok) {
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 2200);
    }
  }

  function handlePasteChange(value: string) {
    setPasteInput(value);
    setJustLinkedName(null);
    if (!value.trim()) {
      setDecodedPreview(null);
      setPasteError(null);
      return;
    }
    const decoded = decodeSyncInput(value);
    if (decoded.ok) {
      setDecodedPreview(decoded);
      setPasteError(null);
    } else {
      setDecodedPreview(null);
      setPasteError(decoded.error);
    }
  }

  function handleConfirmLink() {
    if (!decodedPreview) return;
    const updated = saveLinkedApp(decodedPreview);
    setLinkedApps(updated);
    onLinkedChange?.(updated);
    setJustLinkedName(decodedPreview.sourceApp);
    setPasteInput('');
    setDecodedPreview(null);
    setPasteError(null);
  }

  function handleRemoveLink(id: string) {
    const updated = removeLinkedApp(id);
    setLinkedApps(updated);
    onLinkedChange?.(updated);
  }

  const modal =
    open && typeof document !== 'undefined'
      ? createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="quick-link-title"
            className="fixed inset-0 z-[80] bg-slate-950/65 backdrop-blur-sm flex items-center justify-center p-4"
            onClick={(e) => {
              if (e.target === e.currentTarget) setOpen(false);
            }}
          >
            <div className="w-full max-w-lg rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-5 shadow-2xl max-h-[90vh] overflow-y-auto">
              <div className="flex items-start justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 text-blue-700 dark:text-blue-400">
                    <Link2 className="w-5 h-5 shrink-0" />
                    <h2
                      id="quick-link-title"
                      className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100"
                    >
                      Vincular con otra app en 1 clic
                    </h2>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                    Sin configuraciones difíciles. Envía un enlace o pega el de otra app compatible (como <strong>Nexus IA</strong>). Nunca comparte tu correo, contraseñas ni bóveda privada.
                  </p>
                </div>
                <button
                  type="button"
                  aria-label="Cerrar"
                  onClick={() => setOpen(false)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* 2 Simple Tabs */}
              <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
                <button
                  type="button"
                  onClick={() => setTab('send')}
                  className={`inline-flex items-center justify-center gap-1.5 py-2.5 px-3 text-xs font-semibold rounded-lg transition-colors ${
                    tab === 'send'
                      ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-400 shadow-sm'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <Share2 className="w-3.5 h-3.5" />
                  Enviar mi vínculo
                </button>
                <button
                  type="button"
                  onClick={() => setTab('receive')}
                  className={`inline-flex items-center justify-center gap-1.5 py-2.5 px-3 text-xs font-semibold rounded-lg transition-colors ${
                    tab === 'receive'
                      ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-400 shadow-sm'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <ClipboardPaste className="w-3.5 h-3.5" />
                  Tengo un enlace o código
                </button>
              </div>

              {tab === 'send' ? (
                <div className="space-y-4">
                  {/* Preset selector */}
                  <div className="space-y-2">
                    <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                      ¿Con qué app quieres vincularla?
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      {COMPATIBLE_APP_PRESETS.map((preset) => {
                        const active = preset.id === selectedPresetId;
                        return (
                          <button
                            key={preset.id}
                            type="button"
                            onClick={() => setSelectedPresetId(preset.id)}
                            className={`text-left p-2.5 rounded-xl border transition-colors ${
                              active
                                ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/50 dark:border-blue-500'
                                : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                            }`}
                          >
                            <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                              {preset.name}
                            </p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                              {preset.shortDesc}
                            </p>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Primary 1-click button */}
                  <div className="space-y-2">
                    <button
                      type="button"
                      onClick={handleOneTapShareOrCopy}
                      className="w-full inline-flex items-center justify-center gap-2 py-3 px-4 text-sm font-semibold rounded-xl bg-blue-700 hover:bg-blue-800 text-white transition-colors"
                    >
                      {copiedLink ? (
                        <>
                          <Check className="w-4 h-4" />
                          ¡Enlace copiado! Ábrelo en {activePreset.name}
                        </>
                      ) : canShareNatively ? (
                        <>
                          <Share2 className="w-4 h-4" />
                          Enviar enlace a {activePreset.name}
                        </>
                      ) : (
                        <>
                          <Copy className="w-4 h-4" />
                          Copiar enlace de vínculo ({activePreset.name})
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={handleCopyCode}
                      className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 text-xs font-semibold rounded-xl border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                    >
                      {copiedCode ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-600" />
                          Código rápido copiado
                        </>
                      ) : (
                        <>
                          <Sparkles className="w-3.5 h-3.5 text-blue-700 dark:text-blue-400" />
                          Copiar código rápido (BLX-...)
                        </>
                      )}
                    </button>
                  </div>

                  <p className="flex items-start gap-2 text-[11px] text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-lg p-3">
                    <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                    <span>
                      Los datos viajan dentro del propio enlace (<strong>#</strong>), sin pasar por servidores externos y sin incluir correo, contraseñas ni notas cifradas.
                    </span>
                  </p>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="space-y-2">
                    <label
                      htmlFor="incoming-sync-input"
                      className="block text-xs font-semibold text-slate-700 dark:text-slate-200"
                    >
                      Pega el enlace o código que te dio la otra app
                    </label>
                    <textarea
                      id="incoming-sync-input"
                      rows={3}
                      value={pasteInput}
                      onChange={(e) => handlePasteChange(e.target.value)}
                      placeholder="Pega aquí el enlace (https://...#beylab=...) o el código BLX-..."
                      className="w-full px-3 py-2.5 text-xs font-mono rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>

                  {pasteError && (
                    <p className="text-xs text-red-600 dark:text-red-400">{pasteError}</p>
                  )}

                  {decodedPreview && (
                    <div className="rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30 p-3.5 space-y-2.5">
                      <div className="flex items-start gap-2">
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                        <div className="text-xs">
                          <p className="font-semibold text-slate-900 dark:text-slate-100">
                            Listo para vincular con {decodedPreview.sourceApp}
                          </p>
                          <p className="text-slate-600 dark:text-slate-300 mt-0.5">
                            {decodedPreview.summary}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={handleConfirmLink}
                        className="w-full py-2.5 px-4 text-xs font-semibold rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white transition-colors"
                      >
                        Vincular ahora en 1 clic
                      </button>
                    </div>
                  )}

                  {justLinkedName && (
                    <p className="text-xs font-medium text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4" />
                      ¡Listo! {justLinkedName} quedó vinculada correctamente.
                    </p>
                  )}
                </div>
              )}

              {/* Linked apps compact summary */}
              {linkedApps.length > 0 && (
                <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
                  <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wide">
                    Apps vinculadas en este dispositivo ({linkedApps.length})
                  </p>
                  <div className="space-y-1.5">
                    {linkedApps.map((app) => (
                      <div
                        key={app.id}
                        className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 text-xs"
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
                          onClick={() => handleRemoveLink(app.id)}
                          className="p-1 text-slate-400 hover:text-red-600 shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>,
          document.body
        )
      : null;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={
          className ||
          'inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 text-xs sm:text-sm font-semibold rounded-lg border border-blue-200 dark:border-blue-800 bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-300 hover:bg-blue-50 dark:hover:bg-blue-950/50 transition-colors whitespace-nowrap shrink-0'
        }
      >
        <Link2 className="w-4 h-4 shrink-0" />
        {label}
      </button>
      {modal}
    </>
  );
}

/**
 * Automatically detects incoming #beylab=... magic links opened from another app
 * and shows a clean 1-click confirmation banner.
 */
export function IncomingSyncLinkBanner() {
  const [incoming, setIncoming] = useState<DecodeSyncResult | null>(null);
  const [confirmedName, setConfirmedName] = useState<string | null>(null);

  useEffect(() => {
    const checkHash = () => {
      const found = extractIncomingSyncFromLocation();
      if (found) setIncoming(found);
    };
    checkHash();
    window.addEventListener('hashchange', checkHash);
    return () => window.removeEventListener('hashchange', checkHash);
  }, []);

  if (!incoming && !confirmedName) return null;

  if (confirmedName) {
    return (
      <div
        role="status"
        className="bg-emerald-700 text-white px-4 py-2.5 text-xs font-medium flex items-center justify-center gap-3"
      >
        <CheckCircle2 className="w-4 h-4 shrink-0" />
        <span>¡Listo! Tu vínculo con <strong>{confirmedName}</strong> se guardó en este dispositivo.</span>
        <button
          type="button"
          aria-label="Cerrar"
          onClick={() => setConfirmedName(null)}
          className="p-0.5 hover:opacity-80"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    );
  }

  if (!incoming) return null;

  return (
    <div
      role="region"
      aria-label="Solicitud de vínculo de otra aplicación"
      className="bg-blue-700 text-white px-4 py-3 text-xs flex flex-wrap items-center justify-between gap-3"
    >
      <div className="flex items-center gap-2.5 min-w-0">
        <Link2 className="w-4 h-4 shrink-0" />
        <span className="truncate">
          <strong>{incoming.sourceApp}</strong> quiere vincularse contigo ({incoming.summary}).
        </span>
      </div>
      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={() => {
            saveLinkedApp(incoming);
            clearIncomingSyncFromLocation();
            setConfirmedName(incoming.sourceApp);
            setIncoming(null);
          }}
          className="px-3 py-1.5 rounded-lg bg-white text-blue-800 font-semibold hover:bg-blue-50 transition-colors"
        >
          Vincular en 1 clic
        </button>
        <button
          type="button"
          onClick={() => {
            clearIncomingSyncFromLocation();
            setIncoming(null);
          }}
          className="px-2.5 py-1.5 rounded-lg border border-blue-400 text-white hover:bg-blue-800 transition-colors"
        >
          Ahora no
        </button>
      </div>
    </div>
  );
}
