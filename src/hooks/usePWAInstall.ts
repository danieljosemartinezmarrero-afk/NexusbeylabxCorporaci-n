import { useCallback, useEffect, useState } from 'react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return (
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as Navigator & { standalone?: boolean }).standalone === true
    );
  });
  const [isIOS, setIsIOS] = useState(false);
  const [isAndroid, setIsAndroid] = useState(false);
  const [isMac, setIsMac] = useState(false);
  const [installFeedback, setInstallFeedback] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const ua = window.navigator.userAgent || '';
    const ios = /iPad|iPhone|iPod/.test(ua) && !('MSStream' in window);
    const android = /Android/i.test(ua);
    const mac = /Macintosh|Mac OS X/i.test(ua) && !ios;
    setIsIOS(ios);
    setIsAndroid(android);
    setIsMac(mac);

    const media = window.matchMedia('(display-mode: standalone)');
    const checkStandalone = () => {
      const standalone =
        media.matches ||
        (window.navigator as Navigator & { standalone?: boolean }).standalone === true;
      setIsInstalled(standalone);
    };
    checkStandalone();

    const onBeforeInstall = (event: Event) => {
      event.preventDefault();
      setDeferredPrompt(event as BeforeInstallPromptEvent);
    };

    const onAppInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
      setInstallFeedback('BEYLAB X ya quedó añadido en tu pantalla principal.');
    };

    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onAppInstalled);
    media.addEventListener?.('change', checkStandalone);

    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onAppInstalled);
      media.removeEventListener?.('change', checkStandalone);
    };
  }, []);

  const promptInstall = useCallback(async (): Promise<'accepted' | 'dismissed' | 'unavailable'> => {
    if (!deferredPrompt) return 'unavailable';
    await deferredPrompt.prompt();
    const choice = await deferredPrompt.userChoice;
    if (choice.outcome === 'accepted') {
      setDeferredPrompt(null);
      setInstallFeedback('Listo. BEYLAB X aparecerá en tu pantalla principal y siempre abrirá la página oficial.');
    } else {
      setInstallFeedback('Puedes añadir BEYLAB X a tu pantalla principal en cualquier momento desde este botón.');
    }
    return choice.outcome;
  }, [deferredPrompt]);

  return {
    isInstalled,
    canPromptNatively: Boolean(deferredPrompt),
    isIOS,
    isAndroid,
    isMac,
    isDesktop: !isIOS && !isAndroid,
    installFeedback,
    clearInstallFeedback: () => setInstallFeedback(null),
    promptInstall,
  };
}
