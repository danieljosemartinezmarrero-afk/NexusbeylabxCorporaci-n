import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  where,
} from 'firebase/firestore';
import {
  Activity,
  Bot,
  BrainCircuit,
  FlaskConical,
  LayoutDashboard,
  Loader2,
  LogOut,
  MapPin,
  Menu,
  MessageSquare,
  Moon,
  ShieldAlert,
  ShieldCheck,
  Sun,
  Swords,
  UserCircle2,
  Users,
  X,
} from 'lucide-react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { OverviewView } from './components/OverviewView';
import {
  OfflineIndicator,
  PWAInstallButton,
  PWAUpdatePrompt,
} from './components/PWAControls';
import { IncomingSyncLinkBanner } from './components/QuickAppLinkButton';
import { DEFAULT_EMBLEM_IMAGE, HERO_ARENA_IMAGE } from './lib/constants';
import {
  ADMIN_EMAIL,
  auth,
  db,
  loginWithGoogle,
  logoutUser,
  testConnection,
} from './lib/firebase';
import { getPathForTab, resolveTabFromPath } from './lib/routes';
import type {
  ActiveTab,
  AiMemory,
  CollectiveKnowledge,
  ContentReport,
  CustomStadium,
  ForumPost,
  ModerationAuditLog,
  ModerationQueueItem,
  OwnedPart,
  PrivateCombo,
  PrivateSettings,
  PublicProfile,
  SavedBattleSimulation,
  TrainingLog,
} from './types/beylab';

// Route-level code splitting for fast mobile-first initial load
const AssistantChatView = lazy(() =>
  import('./components/AssistantChatView').then((m) => ({ default: m.AssistantChatView }))
);
const CommunityForumView = lazy(() =>
  import('./components/CommunityForumView').then((m) => ({ default: m.CommunityForumView }))
);
const LabView = lazy(() =>
  import('./components/LabView').then((m) => ({ default: m.LabView }))
);
const TrainingAIView = lazy(() =>
  import('./components/TrainingAIView').then((m) => ({ default: m.TrainingAIView }))
);
const CollectiveLearningView = lazy(() =>
  import('./components/CollectiveLearningView').then((m) => ({ default: m.CollectiveLearningView }))
);
const BeylabLiveView = lazy(() =>
  import('./components/BeylabLiveView').then((m) => ({ default: m.BeylabLiveView }))
);
const BattleSimulatorView = lazy(() =>
  import('./components/BattleSimulatorView').then((m) => ({ default: m.BattleSimulatorView }))
);
const BeylabTeamView = lazy(() =>
  import('./components/BeylabTeamView').then((m) => ({ default: m.BeylabTeamView }))
);
const ProfilePrivacyView = lazy(() =>
  import('./components/ProfilePrivacyView').then((m) => ({ default: m.ProfilePrivacyView }))
);
const ModerationAdminView = lazy(() =>
  import('./components/ModerationAdminView').then((m) => ({ default: m.ModerationAdminView }))
);

function ViewFallback() {
  return (
    <div className="flex flex-col items-center justify-center py-20 gap-3 text-slate-500 dark:text-slate-400">
      <Loader2 className="w-6 h-6 animate-spin text-blue-700" />
      <p className="text-xs">Cargando módulo...</p>
    </div>
  );
}

function GoogleMark() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="w-4 h-4 shrink-0">
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"
      />
      <path
        fill="#FBBC05"
        d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
      />
    </svg>
  );
}

function translateAuthError(err: unknown): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code: unknown }).code)
      : '';
  if (code === 'auth/unauthorized-domain') {
    const host = typeof window !== 'undefined' ? window.location.hostname : 'este dominio';
    return `El dominio (${host}) no está autorizado en Firebase Authentication. Añádelo en Firebase Console → Authentication → Settings → Authorized domains.`;
  }
  if (code === 'auth/popup-blocked') {
    return 'El navegador bloqueó la ventana de Google. Permite ventanas emergentes (pop-ups) para esta página e inténtalo de nuevo.';
  }
  if (code === 'auth/popup-closed-by-user') {
    return 'Se cerró la ventana de inicio de sesión antes de completar.';
  }
  if (code === 'auth/cancelled-popup-request') {
    return 'Ya hay una ventana de inicio de sesión abierta. Complétala o ciérrala e intenta nuevamente.';
  }
  if (code === 'auth/network-request-failed') {
    return 'Error de conexión. Verifica tu red e inténtalo nuevamente.';
  }
  return err instanceof Error ? err.message : 'No se pudo completar el acceso.';
}

function BeylabApp() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);

  const [activeTab, setActiveTabState] = useState<ActiveTab>(() =>
    typeof window !== 'undefined' ? resolveTabFromPath(window.location.pathname) : 'overview'
  );
  const [labInitialSubTab, setLabInitialSubTab] = useState<'combos' | 'library'>(() =>
    typeof window !== 'undefined' && window.location.pathname.toLowerCase().startsWith('/catalogo')
      ? 'library'
      : 'combos'
  );
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [darkMode, setDarkMode] = useState(false);
  const [loadingData, setLoadingData] = useState(false);

  // Scoped application state
  const [profile, setProfile] = useState<PublicProfile | null>(null);
  const [settings, setSettings] = useState<PrivateSettings | null>(null);
  const [combos, setCombos] = useState<PrivateCombo[]>([]);
  const [logs, setLogs] = useState<TrainingLog[]>([]);
  const [ownedParts, setOwnedParts] = useState<OwnedPart[]>([]);
  const [aiMemory, setAiMemory] = useState<AiMemory[]>([]);
  const [stadiums, setStadiums] = useState<CustomStadium[]>([]);
  const [forumPosts, setForumPosts] = useState<ForumPost[]>([]);
  const [collectiveInsights, setCollectiveInsights] = useState<CollectiveKnowledge[]>([]);
  const [myModerationItems, setMyModerationItems] = useState<ModerationQueueItem[]>([]);

  // Admin-only collections
  const [adminQueue, setAdminQueue] = useState<ModerationQueueItem[]>([]);
  const [adminReports, setAdminReports] = useState<ContentReport[]>([]);
  const [adminAuditLogs, setAdminAuditLogs] = useState<ModerationAuditLog[]>([]);

  // Integration state between BEYLAB X LIVE and Battle Simulator BETA
  const [simulatorTournamentContext, setSimulatorTournamentContext] = useState<string | null>(null);
  const [recentSimulations, setRecentSimulations] = useState<SavedBattleSimulation[]>([]);

  const navigateToTab = useCallback((tab: ActiveTab, sub?: 'combos' | 'library') => {
    setActiveTabState(tab);
    if (tab === 'lab') {
      setLabInitialSubTab(sub || 'library');
    }
    if (typeof window !== 'undefined') {
      const targetPath = getPathForTab(tab);
      if (window.location.pathname !== targetPath) {
        window.history.pushState({ tab }, '', targetPath);
      }
    }
  }, []);

  useEffect(() => {
    const onPopState = () => {
      const tab = resolveTabFromPath(window.location.pathname);
      setActiveTabState(tab);
      if (tab === 'lab') {
        setLabInitialSubTab(
          window.location.pathname.toLowerCase().startsWith('/catalogo') ? 'library' : 'combos'
        );
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
  }, [darkMode]);

  useEffect(() => {
    testConnection();
    const unsub = onAuthStateChanged(auth, (u) => {
      setUser(u);
      setAuthReady(true);
    });
    return unsub;
  }, []);

  const loadAllData = useCallback(async (activeUser: User) => {
    setLoadingData(true);
    const uid = activeUser.uid;
    try {
      let adminFlag =
        activeUser.emailVerified &&
        activeUser.email?.toLowerCase() === ADMIN_EMAIL.toLowerCase();
      if (!adminFlag && activeUser.emailVerified) {
        const adminSnap = await getDoc(doc(db, 'admins', uid)).catch(() => null);
        if (adminSnap?.exists()) adminFlag = true;
      }
      setIsAdmin(adminFlag);

      const [
        profSnap,
        settingsSnap,
        combosSnap,
        logsSnap,
        partsSnap,
        memSnap,
        stadSnap,
        myModSnap,
      ] = await Promise.all([
        getDoc(doc(db, 'publicProfiles', uid)).catch(() => null),
        getDoc(doc(db, `users/${uid}/private/settings`)).catch(() => null),
        getDocs(query(collection(db, `users/${uid}/privateCombos`), limit(40))).catch(() => null),
        getDocs(
          query(
            collection(db, `users/${uid}/trainingLogs`),
            orderBy('createdAt', 'desc'),
            limit(40)
          )
        ).catch(() => null),
        getDocs(query(collection(db, `users/${uid}/parts`), limit(60))).catch(() => null),
        getDocs(
          query(
            collection(db, `users/${uid}/aiMemory`),
            orderBy('createdAt', 'desc'),
            limit(25)
          )
        ).catch(() => null),
        getDocs(query(collection(db, `users/${uid}/stadiums`), limit(20))).catch(() => null),
        getDocs(
          query(
            collection(db, 'moderationQueue'),
            where('ownerId', '==', uid),
            limit(25)
          )
        ).catch(() => null),
      ]);

      setProfile(profSnap?.exists() ? (profSnap.data() as PublicProfile) : null);
      setSettings(settingsSnap?.exists() ? (settingsSnap.data() as PrivateSettings) : null);
      setCombos(
        combosSnap ? combosSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<PrivateCombo, 'id'>) })) : []
      );
      setLogs(
        logsSnap ? logsSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<TrainingLog, 'id'>) })) : []
      );
      setOwnedParts(
        partsSnap ? partsSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<OwnedPart, 'id'>) })) : []
      );
      setAiMemory(
        memSnap ? memSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<AiMemory, 'id'>) })) : []
      );
      setStadiums(
        stadSnap ? stadSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CustomStadium, 'id'>) })) : []
      );
      setMyModerationItems(
        myModSnap
          ? myModSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ModerationQueueItem, 'id'>) }))
          : []
      );

      const [approvedPostsSnap, myPostsSnap, ckSnap] = await Promise.all([
        getDocs(
          query(
            collection(db, 'forumPosts'),
            where('moderationStatus', '==', 'approved'),
            limit(40)
          )
        ).catch(() => null),
        getDocs(
          query(
            collection(db, 'forumPosts'),
            where('authorId', '==', uid),
            limit(20)
          )
        ).catch(() => null),
        getDocs(
          query(
            collection(db, 'collectiveKnowledge'),
            where('sampleCount', '>=', 1),
            limit(40)
          )
        ).catch(() => null),
      ]);

      const postMap = new Map<string, ForumPost>();
      approvedPostsSnap?.docs.forEach((d) =>
        postMap.set(d.id, { id: d.id, ...(d.data() as Omit<ForumPost, 'id'>) })
      );
      myPostsSnap?.docs.forEach((d) =>
        postMap.set(d.id, { id: d.id, ...(d.data() as Omit<ForumPost, 'id'>) })
      );
      setForumPosts(Array.from(postMap.values()));

      setCollectiveInsights(
        ckSnap
          ? ckSnap.docs.map((d) => ({
              id: d.id,
              ...(d.data() as Omit<CollectiveKnowledge, 'id'>),
            }))
          : []
      );

      if (adminFlag) {
        const [qSnap, rSnap, aSnap] = await Promise.all([
          getDocs(query(collection(db, 'moderationQueue'), limit(50))).catch(() => null),
          getDocs(query(collection(db, 'reports'), limit(50))).catch(() => null),
          getDocs(
            query(
              collection(db, 'moderationAuditLogs'),
              orderBy('createdAt', 'desc'),
              limit(50)
            )
          ).catch(() => null),
        ]);
        setAdminQueue(
          qSnap
            ? qSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ModerationQueueItem, 'id'>) }))
            : []
        );
        setAdminReports(
          rSnap
            ? rSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ContentReport, 'id'>) }))
            : []
        );
        setAdminAuditLogs(
          aSnap
            ? aSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ModerationAuditLog, 'id'>) }))
            : []
        );
      } else {
        setAdminQueue([]);
        setAdminReports([]);
        setAdminAuditLogs([]);
      }
    } finally {
      setLoadingData(false);
    }
  }, []);

  useEffect(() => {
    if (authReady && user) {
      loadAllData(user);
    }
  }, [authReady, user, loadAllData]);

  async function handleGoogleSignIn() {
    setSigningIn(true);
    setAuthError(null);
    try {
      await loginWithGoogle();
    } catch (err) {
      setAuthError(translateAuthError(err));
    } finally {
      setSigningIn(false);
    }
  }

  async function handleLogout() {
    await logoutUser();
    setProfile(null);
    setSettings(null);
    setCombos([]);
    setLogs([]);
    setOwnedParts([]);
    setAiMemory([]);
    setStadiums([]);
    navigateToTab('overview');
  }

  const refreshData = async () => {
    if (user) await loadAllData(user);
  };

  if (!authReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950">
        <Loader2 className="w-6 h-6 animate-spin text-blue-700" />
      </div>
    );
  }

  // Official Public Landing & Authentication Gate
  if (!user) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col">
        <OfflineIndicator />
        <IncomingSyncLinkBanner />
        <header className="w-full max-w-6xl mx-auto px-4 sm:px-6 py-4 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 shrink-0">
            <img
              src={DEFAULT_EMBLEM_IMAGE}
              alt="Emblema oficial de BEYLAB X"
              width={32}
              height={32}
              className="w-8 h-8 rounded-lg object-cover border border-slate-200 dark:border-slate-800"
            />
            <span className="font-display text-xl font-bold tracking-tight whitespace-nowrap">
              BEYLAB X
            </span>
          </div>
          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <PWAInstallButton
              compact
              label="Inicio"
              className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-xs font-semibold rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-900/60 transition-colors whitespace-nowrap shrink-0"
            />
            <button
              type="button"
              aria-label="Cambiar tema"
              onClick={() => setDarkMode((d) => !d)}
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300"
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={handleGoogleSignIn}
              disabled={signingIn}
              className="px-4 py-2 text-xs sm:text-sm font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
            >
              {signingIn ? 'Conectando...' : 'Entrar'}
            </button>
          </div>
        </header>

        <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 py-8 lg:py-12 grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
          <div className="lg:col-span-6 space-y-6">
            <p className="text-xs font-semibold text-blue-700 dark:text-blue-400">
              Página web oficial · Comunidad deportiva global · Protección de menores
            </p>
            <h1 className="text-4xl lg:text-5xl font-bold tracking-tight leading-tight">
              Aprende, entrena y compite en Beyblade desde un solo laboratorio
            </h1>
            <p className="text-base text-slate-600 dark:text-slate-300 leading-relaxed max-w-xl">
              Catálogo inteligente universal con estadísticas verificables, entrenador personal IA, comunidad pública segura sin mensajes privados, equipos, torneos cercanos y simulador experimental.
            </p>

            {/* Simple One-Click Google Sign-In */}
            <div className="space-y-3 max-w-md pt-1">
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={handleGoogleSignIn}
                  disabled={signingIn}
                  className="inline-flex items-center justify-center gap-2.5 px-6 py-3 text-sm font-semibold rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 shadow-sm transition-colors disabled:opacity-60"
                >
                  {signingIn ? (
                    <Loader2 className="w-4 h-4 animate-spin text-blue-700" />
                  ) : (
                    <GoogleMark />
                  )}
                  {signingIn ? 'Abriendo Google...' : 'Continuar con Google'}
                </button>
                <PWAInstallButton />
              </div>

              <p className="text-xs text-slate-500 dark:text-slate-400">
                Acceso rápido en un solo clic con tu cuenta de Google. Sin contraseñas que recordar.
              </p>

              {authError && (
                <div
                  role="alert"
                  className="rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/50 px-3 py-2 text-xs text-red-700 dark:text-red-300"
                >
                  {authError}
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-5 pt-4 border-t border-slate-200 dark:border-slate-800">
              <div>
                <p className="text-sm font-semibold">Catálogo inteligente</p>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Piezas reales verificadas y estadísticas separadas por origen.
                </p>
              </div>
              <div>
                <p className="text-sm font-semibold">Seguridad total</p>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Cero mensajería privada y bóveda personal cifrada AES-256-GCM.
                </p>
              </div>
              <div>
                <p className="text-sm font-semibold">Web y App (PWA)</p>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Una misma cuenta sincronizada en navegador, Android y escritorio.
                </p>
              </div>
            </div>
          </div>

          <div className="lg:col-span-6 space-y-4">
            <div className="rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-900 shadow-sm">
              <img
                src={HERO_ARENA_IMAGE}
                alt="Arena competitiva de BEYLAB X"
                referrerPolicy="no-referrer"
                decoding="async"
                className="w-full h-72 sm:h-80 lg:h-[420px] object-cover"
              />
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center text-xs">
              {[
                'BEYLAB X LIVE',
                'Simulador BETA',
                'BEYLAB X TEAM',
                'Entrenador IA',
              ].map((moduleName) => (
                <div
                  key={moduleName}
                  className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-2.5 px-2 font-semibold text-slate-700 dark:text-slate-200"
                >
                  {moduleName}
                </div>
              ))}
            </div>
          </div>
        </main>
        <PWAUpdatePrompt />
      </div>
    );
  }

  const navItems: Array<{ id: ActiveTab; label: string; icon: typeof LayoutDashboard }> = [
    { id: 'overview', label: 'Panel', icon: LayoutDashboard },
    { id: 'assistant', label: 'Chat IA', icon: Bot },
    { id: 'community', label: 'Comunidad', icon: MessageSquare },
    { id: 'lab', label: 'Catálogo y Lab', icon: FlaskConical },
    { id: 'training', label: 'Entrenamiento e IA', icon: Activity },
    { id: 'learning', label: 'Aprendizaje', icon: BrainCircuit },
    { id: 'live', label: 'BEYLAB X LIVE', icon: MapPin },
    { id: 'simulator', label: 'Simulador BETA', icon: Swords },
    { id: 'team', label: 'BEYLAB X TEAM', icon: Users },
    { id: 'profile', label: 'Perfil y privacidad', icon: UserCircle2 },
  ];
  if (isAdmin) {
    navItems.push({ id: 'moderation', label: 'Moderación', icon: ShieldAlert });
  }

  const activeLabel = navItems.find((i) => i.id === activeTab)?.label || 'Panel';

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shrink-0">
        <div className="px-6 h-16 flex items-center gap-2.5 border-b border-slate-200 dark:border-slate-800">
          <img
            src={DEFAULT_EMBLEM_IMAGE}
            alt="BEYLAB X"
            width={28}
            height={28}
            loading="lazy"
            decoding="async"
            className="w-7 h-7 rounded-md object-cover"
          />
          <span className="font-display text-xl font-bold tracking-tight">BEYLAB X</span>
        </div>
        <nav className="flex-1 p-4 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => navigateToTab(item.id, item.id === 'lab' ? 'library' : undefined)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-400'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                {item.label}
              </button>
            );
          })}
        </nav>
        <div className="p-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
          <PWAInstallButton compact className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-900/60 transition-colors" />
          <div className="flex items-start gap-2 text-xs text-slate-500 dark:text-slate-400">
            <ShieldCheck className="w-4 h-4 text-blue-700 dark:text-blue-400 shrink-0 mt-0.5" />
            <span>Comunidad pública · Sin mensajería privada</span>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="w-full flex items-center gap-2 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <LogOut className="w-3.5 h-3.5" />
            Cerrar sesión
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden bg-slate-950/50 flex">
          <div className="w-64 bg-white dark:bg-slate-900 h-full flex flex-col border-r border-slate-200 dark:border-slate-800">
            <div className="px-5 h-16 flex items-center justify-between border-b border-slate-200 dark:border-slate-800">
              <span className="font-display text-lg font-bold">BEYLAB X</span>
              <button type="button" onClick={() => setMobileMenuOpen(false)}>
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      navigateToTab(item.id, item.id === 'lab' ? 'library' : undefined);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm font-medium rounded-lg ${
                      active
                        ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-400'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    {item.label}
                  </button>
                );
              })}
            </nav>
            <div className="p-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
              <PWAInstallButton compact className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300" />
              <button
                type="button"
                onClick={handleLogout}
                className="w-full flex items-center gap-2 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700"
              >
                <LogOut className="w-3.5 h-3.5" />
                Cerrar sesión
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        <OfflineIndicator />
        <IncomingSyncLinkBanner />
        <header className="h-16 px-4 lg:px-8 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-between gap-4 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              aria-label="Abrir menú"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 rounded-lg border border-slate-200 dark:border-slate-800"
            >
              <Menu className="w-4 h-4" />
            </button>
            <p className="text-sm text-slate-500 dark:text-slate-400 truncate">
              BEYLAB X <span aria-hidden="true">/</span>{' '}
              <span className="text-slate-900 dark:text-slate-100 font-medium">
                {activeLabel}
              </span>
            </p>
          </div>
          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            {loadingData && <Loader2 className="w-4 h-4 animate-spin text-blue-700" />}
            <PWAInstallButton
              compact
              label="Poner en inicio"
              className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-xs font-semibold rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-900/60 transition-colors whitespace-nowrap shrink-0"
            />
            <button
              type="button"
              aria-label="Cambiar tema claro/oscuro"
              onClick={() => setDarkMode((d) => !d)}
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300"
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={() => navigateToTab('profile')}
              className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 whitespace-nowrap shrink-0"
            >
              {profile?.username || 'Mi Perfil'}
            </button>
          </div>
        </header>

        <main className="flex-1 w-full max-w-6xl mx-auto p-4 lg:p-8">
          <Suspense fallback={<ViewFallback />}>
            {activeTab === 'overview' && (
              <OverviewView
                profile={profile}
                combos={combos}
                logs={logs}
                posts={forumPosts}
                insights={collectiveInsights}
                onNavigate={(tab) => navigateToTab(tab)}
              />
            )}
            {activeTab === 'assistant' && (
              <AssistantChatView
                uid={user.uid}
                profile={profile}
                combos={combos}
                onOpenCatalog={() => navigateToTab('lab', 'library')}
              />
            )}
            {activeTab === 'community' && (
              <CommunityForumView
                uid={user.uid}
                profile={profile}
                isAdmin={isAdmin}
                posts={forumPosts}
                onPostsChange={refreshData}
                onNavigateProfile={() => navigateToTab('profile')}
              />
            )}
            {activeTab === 'lab' && (
              <LabView
                uid={user.uid}
                combos={combos}
                stadiums={stadiums}
                insights={collectiveInsights}
                onRefresh={refreshData}
                initialSubTab={labInitialSubTab}
              />
            )}
            {activeTab === 'training' && (
              <TrainingAIView
                uid={user.uid}
                profile={profile}
                settings={settings}
                combos={combos}
                ownedParts={ownedParts}
                logs={logs}
                aiMemory={aiMemory}
                insights={collectiveInsights}
                onRefresh={refreshData}
                onNavigateProfile={() => navigateToTab('profile')}
              />
            )}
            {activeTab === 'learning' && (
              <CollectiveLearningView
                insights={collectiveInsights}
                onRefresh={refreshData}
              />
            )}
            {activeTab === 'live' && (
              <BeylabLiveView
                uid={user.uid}
                profile={profile}
                ownedParts={ownedParts}
                combos={combos}
                recentSimulations={recentSimulations}
                onRefreshParent={refreshData}
                onOpenSimulatorForTournament={(ctx) => {
                  setSimulatorTournamentContext(ctx);
                  navigateToTab('simulator');
                }}
              />
            )}
            {activeTab === 'simulator' && (
              <BattleSimulatorView
                uid={user.uid}
                profile={profile}
                combos={combos}
                tournamentContext={simulatorTournamentContext}
                onClearTournamentContext={() => setSimulatorTournamentContext(null)}
                onHistoryLoaded={setRecentSimulations}
                onShareToForumPrefill={() => navigateToTab('community')}
              />
            )}
            {activeTab === 'team' && (
              <BeylabTeamView
                uid={user.uid}
                profile={profile}
                isAdmin={isAdmin}
                myPrivateCombos={combos}
                onNavigateProfile={() => navigateToTab('profile')}
              />
            )}
            {activeTab === 'profile' && (
              <ProfilePrivacyView
                uid={user.uid}
                userEmail={user.email || ''}
                profile={profile}
                settings={settings}
                ownedParts={ownedParts}
                combos={combos}
                logs={logs}
                aiMemory={aiMemory}
                myModerationItems={myModerationItems}
                onRefresh={refreshData}
              />
            )}
            {activeTab === 'moderation' && isAdmin && (
              <ModerationAdminView
                adminUid={user.uid}
                queue={adminQueue}
                reports={adminReports}
                auditLogs={adminAuditLogs}
                onRefresh={refreshData}
              />
            )}
          </Suspense>
        </main>
      </div>
      <PWAUpdatePrompt />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <BeylabApp />
    </ErrorBoundary>
  );
}
