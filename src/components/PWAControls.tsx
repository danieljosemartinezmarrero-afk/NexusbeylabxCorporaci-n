import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  BookmarkPlus,
  Check,
  Copy,
  Globe,
  Home,
  Laptop,
  MoreVertical,
  PlusSquare,
  RefreshCw,
  Share2,
  Smartphone,
  WifiOff,
  X,
} from 'lucide-react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { usePWAInstall } from '../hooks/usePWAInstall';

type DeviceTab = 'android' | 'ios' | 'desktop';

interface PWAInstallButtonProps {
  compact?: boolean;
  label?: string;
  className?: string;
  showWhenInstalled?: boolean;
}

export async function copyOfficialUrlToClipboard(url: string): Promise<boolean> {
  if (!url) return false;
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(url);
      return true;
    }
  } catch {
    // Fall back to execCommand below for restricted mobile browsers or iframes
  }
  try {
    const textarea = document.createElement('textarea');
    textarea.value = url;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export function getOfficialPageUrl(): string {
  if (typeof window === 'undefined') return '';
  return window.location.origin;
}

export function PWAInstallButton({
  compact = false,
  label,
  className = '',
  showWhenInstalled = false,
}: PWAInstallButtonProps) {
  const {
    isInstalled,
    canPromptNatively,
    isIOS,
    isAndroid,
    isMac,
    installFeedback,
    clearInstallFeedback,
    promptInstall,
  } = usePWAInstall();
  const [showManualModal, setShowManualModal] = useState(false);
  const [deviceTab, setDeviceTab] = useState<DeviceTab>('android');
  const [copiedLink, setCopiedLink] = useState(false);

  useEffect(() => {
    if (isIOS) setDeviceTab('ios');
    else if (isAndroid) setDeviceTab('android');
    else setDeviceTab('desktop');
  }, [isIOS, isAndroid]);

  if (isInstalled && !showWhenInstalled) return null;

  const officialUrl = getOfficialPageUrl();
  const buttonLabel = label || (isInstalled ? 'En pantalla principal' : compact ? 'Poner en inicio' : 'Poner en pantalla principal');

  async function handleClick() {
    if (!isInstalled && canPromptNatively) {
      const outcome = await promptInstall();
      if (outcome === 'accepted') return;
    }
    setShowManualModal(true);
  }

  async function handleCopyOfficialLink() {
    const ok = await copyOfficialUrlToClipboard(officialUrl);
    if (ok) {
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2200);
    }
  }

  async function handleShareOfficialLink() {
    if (!officialUrl) return;
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: 'BEYLAB X',
          text: 'Guarda BEYLAB X en tu pantalla principal sin descargar nada. Siempre te lleva a la página oficial.',
          url: officialUrl,
        });
        return;
      } catch {
        // User cancelled or share blocked; fall back to copy
      }
    }
    await handleCopyOfficialLink();
  }

  const canShareNatively =
    typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  const modalContent =
    showManualModal && typeof document !== 'undefined'
      ? createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="pwa-manual-title"
            className="fixed inset-0 z-[80] bg-slate-950/65 backdrop-blur-sm flex items-center justify-center p-4"
            onClick={(e) => {
              if (e.target === e.currentTarget) setShowManualModal(false);
            }}
          >
            <div className="w-full max-w-lg rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-5 shadow-2xl max-h-[90vh] overflow-y-auto">
              <div className="flex items-start justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 text-blue-700 dark:text-blue-400">
                    <Home className="w-5 h-5 shrink-0" />
                    <h2
                      id="pwa-manual-title"
                      className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100"
                    >
                      Poner BEYLAB X en tu pantalla principal
                    </h2>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                    Sin descargas ni tiendas. Es solo un acceso directo que siempre abre la <strong>página oficial</strong> y se actualiza solo.
                  </p>
                </div>
                <button
                  type="button"
                  aria-label="Cerrar"
                  onClick={() => setShowManualModal(false)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* 1-click native button when browser supports it */}
              {!isInstalled && canPromptNatively && (
                <button
                  type="button"
                  onClick={async () => {
                    const outcome = await promptInstall();
                    if (outcome === 'accepted') setShowManualModal(false);
                  }}
                  className="w-full inline-flex items-center justify-center gap-2 py-3 px-4 text-sm font-semibold rounded-xl bg-blue-700 hover:bg-blue-800 text-white transition-colors"
                >
                  <PlusSquare className="w-4 h-4" />
                  Añadir ahora en 1 toque
                </button>
              )}

              {/* Device Selector Tabs */}
              <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
                <button
                  type="button"
                  onClick={() => setDeviceTab('android')}
                  className={`inline-flex items-center justify-center gap-1.5 py-2 px-2 text-xs font-semibold rounded-lg transition-colors ${
                    deviceTab === 'android'
                      ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-400 shadow-sm'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <Smartphone className="w-3.5 h-3.5 shrink-0" />
                  Android
                </button>
                <button
                  type="button"
                  onClick={() => setDeviceTab('ios')}
                  className={`inline-flex items-center justify-center gap-1.5 py-2 px-2 text-xs font-semibold rounded-lg transition-colors ${
                    deviceTab === 'ios'
                      ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-400 shadow-sm'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <Smartphone className="w-3.5 h-3.5 shrink-0" />
                  iPhone / iPad
                </button>
                <button
                  type="button"
                  onClick={() => setDeviceTab('desktop')}
                  className={`inline-flex items-center justify-center gap-1.5 py-2 px-2 text-xs font-semibold rounded-lg transition-colors ${
                    deviceTab === 'desktop'
                      ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-400 shadow-sm'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <Laptop className="w-3.5 h-3.5 shrink-0" />
                  PC / Mac
                </button>
              </div>

              {/* Simple 3-step visual instructions */}
              {deviceTab === 'android' && (
                <ol className="space-y-2.5 text-xs sm:text-sm text-slate-700 dark:text-slate-200">
                  <li className="flex items-start gap-3 p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50">
                    <span className="w-6 h-6 rounded-full bg-blue-700 text-white text-xs font-bold flex items-center justify-center shrink-0">
                      1
                    </span>
                    <span className="leading-relaxed">
                      Toca el menú <strong className="inline-flex items-center gap-0.5"><MoreVertical className="w-3.5 h-3.5 inline" /> (3 puntos)</strong> arriba a la derecha en Chrome, Edge o Samsung Internet.
                    </span>
                  </li>
                  <li className="flex items-start gap-3 p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50">
                    <span className="w-6 h-6 rounded-full bg-blue-700 text-white text-xs font-bold flex items-center justify-center shrink-0">
                      2
                    </span>
                    <span className="leading-relaxed">
                      Elige <strong>Añadir a pantalla de inicio</strong> (o <strong>Crear acceso directo</strong>).
                    </span>
                  </li>
                  <li className="flex items-start gap-3 p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50">
                    <span className="w-6 h-6 rounded-full bg-blue-700 text-white text-xs font-bold flex items-center justify-center shrink-0">
                      3
                    </span>
                    <span className="leading-relaxed">
                      Toca <strong>Añadir</strong>. El icono de BEYLAB X aparecerá en tu inicio y abrirá siempre la web oficial.
                    </span>
                  </li>
                </ol>
              )}

              {deviceTab === 'ios' && (
                <ol className="space-y-2.5 text-xs sm:text-sm text-slate-700 dark:text-slate-200">
                  <li className="flex items-start gap-3 p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50">
                    <span className="w-6 h-6 rounded-full bg-blue-700 text-white text-xs font-bold flex items-center justify-center shrink-0">
                      1
                    </span>
                    <span className="leading-relaxed">
                      Abre esta página en <strong>Safari</strong> y toca el botón <strong>Compartir</strong> abajo en la barra.
                    </span>
                  </li>
                  <li className="flex items-start gap-3 p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50">
                    <span className="w-6 h-6 rounded-full bg-blue-700 text-white text-xs font-bold flex items-center justify-center shrink-0">
                      2
                    </span>
                    <span className="leading-relaxed">
                      Desliza hacia abajo y toca <strong>Añadir a pantalla de inicio</strong>.
                    </span>
                  </li>
                  <li className="flex items-start gap-3 p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50">
                    <span className="w-6 h-6 rounded-full bg-blue-700 text-white text-xs font-bold flex items-center justify-center shrink-0">
                      3
                    </span>
                    <span className="leading-relaxed">
                      Pulsa <strong>Añadir</strong> arriba a la derecha. ¡Ya tienes el icono oficial en tu pantalla!
                    </span>
                  </li>
                </ol>
              )}

              {deviceTab === 'desktop' && (
                <ol className="space-y-2.5 text-xs sm:text-sm text-slate-700 dark:text-slate-200">
                  <li className="flex items-start gap-3 p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50">
                    <span className="w-6 h-6 rounded-full bg-blue-700 text-white text-xs font-bold flex items-center justify-center shrink-0">
                      1
                    </span>
                    <span className="leading-relaxed">
                      <strong>Opción más rápida (acceso en el escritorio):</strong> En Chrome o Edge, abre el menú <strong>⋮ → Guardar y compartir → Crear acceso directo</strong> y confirma.
                    </span>
                  </li>
                  <li className="flex items-start gap-3 p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50">
                    <span className="w-6 h-6 rounded-full bg-blue-700 text-white text-xs font-bold flex items-center justify-center shrink-0">
                      2
                    </span>
                    <span className="leading-relaxed">
                      <strong>O en tu barra de arriba:</strong> Pulsa{' '}
                      <kbd className="px-1.5 py-0.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono text-[11px]">
                        {isMac ? 'Cmd + D' : 'Ctrl + D'}
                      </kbd>{' '}
                      para guardarla en favoritos <BookmarkPlus className="w-3.5 h-3.5 inline text-blue-700 dark:text-blue-400" /> en 1 segundo.
                    </span>
                  </li>
                  <li className="flex items-start gap-3 p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50">
                    <span className="w-6 h-6 rounded-full bg-blue-700 text-white text-xs font-bold flex items-center justify-center shrink-0">
                      3
                    </span>
                    <span className="leading-relaxed">
                      En Safari (Mac): <strong>Archivo → Añadir al Dock</strong>. Siempre te abrirá la página oficial actualizada.
                    </span>
                  </li>
                </ol>
              )}

              {/* Official URL Box */}
              {officialUrl && (
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3 space-y-2">
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                    <Globe className="w-3.5 h-3.5 text-blue-700 dark:text-blue-400" />
                    Enlace de la página oficial
                  </div>
                  <div className="flex items-center gap-2">
                    <code className="flex-1 min-w-0 truncate text-[11px] font-mono px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300">
                      {officialUrl}
                    </code>
                    <button
                      type="button"
                      onClick={handleCopyOfficialLink}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                    >
                      {copiedLink ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-600" />
                          Copiado
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          Copiar
                        </>
                      )}
                    </button>
                  </div>
                </div>
              )}

              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  onClick={handleShareOfficialLink}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 px-3 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  {canShareNatively ? (
                    <>
                      <Share2 className="w-3.5 h-3.5" />
                      Compartir con la comunidad
                    </>
                  ) : copiedLink ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                      Enlace copiado
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      Copiar enlace oficial
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setShowManualModal(false)}
                  className="flex-1 py-2.5 px-3 text-xs font-semibold rounded-lg bg-blue-700 hover:bg-blue-800 text-white"
                >
                  Entendido
                </button>
              </div>
            </div>
          </div>,
          document.body
        )
      : null;

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        className={
          className ||
          (compact
            ? 'inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-900/60 transition-colors whitespace-nowrap shrink-0'
            : 'inline-flex items-center gap-2 px-5 py-3 text-sm font-semibold rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/60 text-blue-800 dark:text-blue-200 hover:bg-blue-100 dark:hover:bg-blue-900/60 transition-colors whitespace-nowrap shrink-0')
        }
      >
        <Home className={compact ? 'w-3.5 h-3.5 shrink-0' : 'w-4 h-4 shrink-0'} />
        {buttonLabel}
      </button>

      {installFeedback && !showManualModal && typeof document !== 'undefined'
        ? createPortal(
            <div
              role="status"
              className="fixed bottom-4 right-4 z-[80] max-w-sm rounded-xl border border-blue-200 dark:border-blue-800 bg-white dark:bg-slate-900 p-4 shadow-lg flex items-start gap-3"
            >
              <Smartphone className="w-4 h-4 text-blue-700 dark:text-blue-400 shrink-0 mt-0.5" />
              <p className="text-xs text-slate-700 dark:text-slate-200 flex-1">{installFeedback}</p>
              <button
                type="button"
                aria-label="Cerrar aviso"
                onClick={clearInstallFeedback}
                className="text-slate-400 hover:text-slate-600"
              >
                <X className="w-4 h-4" />
              </button>
            </div>,
            document.body
          )
        : null}

      {modalContent}
    </>
  );
}

export function OfflineIndicator() {
  const [isOffline, setIsOffline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );

  useEffect(() => {
    const goOffline = () => setIsOffline(true);
    const goOnline = () => setIsOffline(false);
    window.addEventListener('offline', goOffline);
    window.addEventListener('online', goOnline);
    return () => {
      window.removeEventListener('offline', goOffline);
      window.removeEventListener('online', goOnline);
    };
  }, []);

  if (!isOffline) return null;

  return (
    <div
      role="status"
      className="bg-amber-600 text-white px-4 py-2 text-xs font-medium flex items-center justify-center gap-2 text-center"
    >
      <WifiOff className="w-3.5 h-3.5 shrink-0" />
      <span>
        Sin conexión a Internet. Mostrando la interfaz almacenada localmente. El chat IA, el catálogo en vivo, los torneos y el simulador requieren conexión.
      </span>
    </div>
  );
}

export function PWAUpdatePrompt() {
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_swUrl, registration) {
      if (!registration) return;
      // Check for official web page updates whenever the user returns to the shortcut
      const checkUpdate = () => {
        if (document.visibilityState === 'visible') {
          void registration.update();
        }
      };
      document.addEventListener('visibilitychange', checkUpdate);
    },
    onRegisterError(error) {
      console.warn('[PWA] Registro de Service Worker omitido:', error);
    },
  });

  if (!needRefresh) return null;

  return (
    <div
      role="alert"
      className="fixed bottom-4 left-4 right-4 sm:left-auto sm:right-4 sm:max-w-sm z-50 rounded-xl border border-blue-300 dark:border-blue-800 bg-white dark:bg-slate-900 p-4 shadow-xl space-y-3"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="space-y-1">
          <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Actualización oficial disponible
          </p>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            Tu acceso directo se actualizará con la última versión de la página oficial sin perder tus datos.
          </p>
        </div>
        <button
          type="button"
          aria-label="Cerrar"
          onClick={() => setNeedRefresh(false)}
          className="text-slate-400 hover:text-slate-600"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => updateServiceWorker(true)}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-blue-700 hover:bg-blue-800 text-white"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Actualizar ahora
        </button>
        <button
          type="button"
          onClick={() => setNeedRefresh(false)}
          className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
        >
          Más tarde
        </button>
      </div>
    </div>
  );
}
