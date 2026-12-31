import { useEffect, useState } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import {
  AlertCircle,
  Bell,
  BellOff,
  Bookmark,
  BookmarkCheck,
  BrainCircuit,
  Calendar,
  ExternalLink,
  FlaskConical,
  Loader2,
  MapPin,
  MapPinOff,
  Search,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { api } from '../lib/api';
import {
  db,
  generateSafeId,
  handleFirestoreError,
  OperationType,
} from '../lib/firebase';
import type {
  GroundedSourceLink,
  LiveTournament,
  LiveTournamentCategory,
  LiveVerificationStatus,
  OwnedPart,
  PrivateCombo,
  PublicProfile,
  SavedBattleSimulation,
  TournamentTrainingPlan,
} from '../types/beylab';

const CATEGORY_OPTIONS: Array<{ id: LiveTournamentCategory; label: string }> = [
  { id: 'oficial', label: 'Oficial' },
  { id: 'tienda', label: 'Tienda' },
  { id: 'comunidad', label: 'Comunidad' },
  { id: 'local', label: 'Local' },
  { id: 'regional', label: 'Regional' },
  { id: 'nacional', label: 'Nacional' },
  { id: 'internacional', label: 'Internacional' },
];

const STATUS_LABELS: Record<LiveVerificationStatus, string> = {
  confirmado: 'Confirmado',
  anunciado: 'Anunciado',
  pendiente_verificacion: 'Pendiente de verificación',
  finalizado: 'Finalizado',
};

const STATUS_TONE: Record<LiveVerificationStatus, string> = {
  confirmado: 'text-emerald-700 dark:text-emerald-400',
  anunciado: 'text-blue-700 dark:text-blue-400',
  pendiente_verificacion: 'text-amber-700 dark:text-amber-400',
  finalizado: 'text-slate-500 dark:text-slate-400',
};

interface LiveNotificationPrefs {
  enabled: boolean;
  maxDistanceKm: number;
  leadDays: number;
  types: LiveTournamentCategory[];
  modalityFilter: 'todas' | 'individual' | 'equipos';
  frequency: 'inmediata' | 'diaria' | 'solo_guardados';
}

const DEFAULT_PREFS: LiveNotificationPrefs = {
  enabled: false,
  maxDistanceKm: 100,
  leadDays: 7,
  types: ['oficial', 'tienda', 'comunidad', 'local', 'regional'],
  modalityFilter: 'todas',
  frequency: 'inmediata',
};

interface BeylabLiveViewProps {
  uid: string;
  profile: PublicProfile | null;
  ownedParts: OwnedPart[];
  combos: PrivateCombo[];
  recentSimulations: SavedBattleSimulation[];
  onRefreshParent: () => Promise<void>;
  onOpenSimulatorForTournament: (tournamentContext: string) => void;
}

export function BeylabLiveView({
  uid,
  profile,
  ownedParts,
  combos,
  recentSimulations,
  onRefreshParent,
  onOpenSimulatorForTournament,
}: BeylabLiveViewProps) {
  const prefsStorageKey = `beylab_live_prefs_${uid}`;
  const notifiedStorageKey = `beylab_live_notified_${uid}`;

  // Voluntary location state — strictly OFF by default, NEVER published or persisted
  const [locationActive, setLocationActive] = useState(false);
  const [approxCoords, setApproxCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [locationMessage, setLocationMessage] = useState<string | null>(null);
  const [manualArea, setManualArea] = useState('');
  const [radiusKm, setRadiusKm] = useState<number>(100);
  const [preferredGen, setPreferredGen] = useState<string>(profile?.preferredGeneration || 'X');

  // Notification preferences
  const [prefs, setPrefs] = useState<LiveNotificationPrefs>(() => {
    try {
      const saved = localStorage.getItem(prefsStorageKey);
      return saved ? { ...DEFAULT_PREFS, ...(JSON.parse(saved) as Partial<LiveNotificationPrefs>) } : DEFAULT_PREFS;
    } catch {
      return DEFAULT_PREFS;
    }
  });
  const [notifStatus, setNotifStatus] = useState<string | null>(null);

  // Search results & grounded sources
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [searchAreaLabel, setSearchAreaLabel] = useState<string | null>(null);
  const [honestyNote, setHonestyNote] = useState<string | null>(null);
  const [foundTournaments, setFoundTournaments] = useState<LiveTournament[]>([]);
  const [sources, setSources] = useState<GroundedSourceLink[]>([]);

  // Saved tournaments (private Firestore subcollection)
  const [savedTournaments, setSavedTournaments] = useState<LiveTournament[]>([]);

  // Selected tournament for AI Training Adaptation
  const [selectedTournament, setSelectedTournament] = useState<LiveTournament | null>(null);
  const [suppliedRules, setSuppliedRules] = useState('');
  const [planLoading, setPlanLoading] = useState(false);
  const [planError, setPlanError] = useState<string | null>(null);
  const [trainingPlan, setTrainingPlan] = useState<TournamentTrainingPlan | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(prefsStorageKey, JSON.stringify(prefs));
    } catch {
      // ignore storage errors
    }
  }, [prefs, prefsStorageKey]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const snap = await getDocs(
        query(collection(db, `users/${uid}/savedTournaments`), limit(30))
      ).catch(() => null);
      if (cancelled || !snap) return;
      setSavedTournaments(
        snap.docs.map((d) => ({
          ...(d.data() as LiveTournament),
          id: d.id,
        }))
      );
    })();
    return () => {
      cancelled = true;
    };
  }, [uid]);

  function getNotifiedSet(): Set<string> {
    try {
      const raw = localStorage.getItem(notifiedStorageKey);
      const arr = raw ? (JSON.parse(raw) as string[]) : [];
      return new Set(arr);
    } catch {
      return new Set();
    }
  }

  function persistNotifiedSet(set: Set<string>) {
    try {
      localStorage.setItem(notifiedStorageKey, JSON.stringify(Array.from(set).slice(-120)));
    } catch {
      // ignore
    }
  }

  function maybeFireBrowserNotification(title: string, body: string, dedupeKey: string) {
    if (!prefs.enabled) return;
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    if (Notification.permission !== 'granted') return;
    const seen = getNotifiedSet();
    if (seen.has(dedupeKey)) return;
    try {
      new Notification(title, { body });
      seen.add(dedupeKey);
      persistNotifiedSet(seen);
    } catch {
      // browser blocked notification creation
    }
  }

  function handleActivateLocation() {
    setLocationMessage(null);
    setSearchError(null);
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      setLocationMessage(
        'Tu navegador o dispositivo no ofrece geolocalización. Introduce tu ciudad o región manualmente.'
      );
      return;
    }
    setLocationMessage('Solicitando permiso de ubicación al dispositivo...');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        // Coarsen immediately on client (~1 km) for privacy by design
        const lat = Math.round(pos.coords.latitude * 100) / 100;
        const lng = Math.round(pos.coords.longitude * 100) / 100;
        setApproxCoords({ lat, lng });
        setLocationActive(true);
        setLocationMessage(
          'Ubicación aproximada activada solo para buscar torneos cercanos en esta sesión. Nunca se publica ni se comparte con otros jugadores.'
        );
      },
      (err) => {
        setLocationActive(false);
        setApproxCoords(null);
        setLocationMessage(
          err.code === err.PERMISSION_DENIED
            ? 'Permiso de ubicación rechazado. Puedes introducir tu ciudad o región manualmente.'
            : 'No se pudo obtener tu ubicación actual. Puedes buscar escribiendo tu ciudad o región.'
        );
      },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 }
    );
  }

  function handleDeactivateLocation() {
    setLocationActive(false);
    setApproxCoords(null);
    setLocationMessage('Ubicación desactivada y coordenadas eliminadas de la sesión.');
  }

  async function handleToggleNotifications() {
    setNotifStatus(null);
    if (prefs.enabled) {
      setPrefs((p) => ({ ...p, enabled: false }));
      setNotifStatus('Notificaciones automáticas desactivadas.');
      return;
    }
    if (typeof window === 'undefined' || !('Notification' in window)) {
      setNotifStatus(
        'Este navegador no admite notificaciones del dispositivo. Las alertas solo aparecerán dentro de la app.'
      );
      return;
    }
    const permission = await Notification.requestPermission().catch(() => 'denied');
    if (permission === 'granted') {
      setPrefs((p) => ({ ...p, enabled: true }));
      setNotifStatus(
        'Notificaciones activadas mientras el navegador permita avisos. Nota: las alertas en segundo plano dependen del sistema operativo y no están garantizadas con la pestaña cerrada.'
      );
    } else {
      setPrefs((p) => ({ ...p, enabled: false }));
      setNotifStatus(
        'No se otorgó permiso de notificaciones. Puedes activarlo en los ajustes del navegador cuando lo desees.'
      );
    }
  }

  async function handleSearchTournaments(e?: React.FormEvent) {
    if (e) e.preventDefault();
    setSearchError(null);
    if (!locationActive && manualArea.trim().length < 2) {
      setSearchError(
        'Activa tu ubicación voluntariamente o escribe una ciudad o región para buscar torneos reales cercanos.'
      );
      return;
    }
    setSearching(true);
    try {
      const res = await api.searchLiveTournaments({
        areaQuery: manualArea.trim(),
        approxLat: locationActive ? approxCoords?.lat : undefined,
        approxLng: locationActive ? approxCoords?.lng : undefined,
        radiusKm,
        preferredTypes: prefs.types,
        preferredGeneration: preferredGen,
      });
      setSearchAreaLabel(res.searchAreaLabel);
      setHonestyNote(res.honestyNote);
      setFoundTournaments(res.tournaments);
      setSources(res.sources);

      // Deduplicated notification for newly discovered matching upcoming tournaments
      if (prefs.enabled && prefs.frequency !== 'solo_guardados') {
        const match = res.tournaments.find((t) => {
          if (t.verificationStatus === 'finalizado') return false;
          if (!prefs.types.includes(t.category)) return false;
          if (t.distanceKmApprox !== null && t.distanceKmApprox > prefs.maxDistanceKm) return false;
          if (prefs.modalityFilter === 'equipos' && !t.modality.toLowerCase().includes('equip')) return false;
          if (prefs.modalityFilter === 'individual' && t.modality.toLowerCase().includes('equip')) return false;
          return true;
        });
        if (match) {
          maybeFireBrowserNotification(
            '¡Hay un torneo de Beyblade X cerca de ti!',
            `${match.name} · ${match.dateLabel} ${match.timeLabel !== 'Por confirmar' ? `a las ${match.timeLabel}` : ''}. Consulta sus reglas y prepara tu equipo.`,
            `evt_${match.name}_${match.dateLabel}`
          );
        }
      }
    } catch (err) {
      setSearchError(
        err instanceof Error ? err.message : 'Error al consultar torneos cercanos.'
      );
    } finally {
      setSearching(false);
    }
  }

  async function handleSaveTournament(t: LiveTournament) {
    const safeId = generateSafeId('saved');
    const isAlreadySaved = savedTournaments.some(
      (s) => s.name === t.name && s.dateLabel === t.dateLabel
    );
    if (isAlreadySaved) return;
    const path = `users/${uid}/savedTournaments/${safeId}`;
    try {
      const payload = {
        ownerId: uid,
        name: t.name.slice(0, 140),
        organizer: t.organizer.slice(0, 80),
        category: t.category,
        verificationStatus: t.verificationStatus,
        locationLabel: t.locationLabel.slice(0, 120),
        distanceKmApprox: t.distanceKmApprox,
        dateLabel: t.dateLabel.slice(0, 60),
        timeLabel: t.timeLabel.slice(0, 40),
        modality: t.modality.slice(0, 64),
        generation: t.generation.slice(0, 32),
        stadiumType: t.stadiumType.slice(0, 80),
        rulesSummary: t.rulesSummary.slice(0, 420),
        requirements: t.requirements.slice(0, 240),
        registrationInfo: t.registrationInfo.slice(0, 240),
        registrationUrl: t.registrationUrl || '',
        sourceNote: t.sourceNote.slice(0, 100),
        savedAtIso: new Date().toISOString(),
      };
      await setDoc(doc(db, path), payload);
      setSavedTournaments((prev) => [{ ...payload, id: safeId }, ...prev]);
      maybeFireBrowserNotification(
        'Torneo guardado en BEYLAB X LIVE',
        `Te avisaremos cuando se acerque "${t.name}" (${t.dateLabel}).`,
        `saved_${t.name}_${t.dateLabel}`
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  }

  async function handleRemoveSaved(eventId: string) {
    const path = `users/${uid}/savedTournaments/${eventId}`;
    try {
      await deleteDoc(doc(db, path));
      setSavedTournaments((prev) => prev.filter((t) => t.id !== eventId));
      if (selectedTournament?.id === eventId) {
        setSelectedTournament(null);
        setTrainingPlan(null);
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
  }

  async function handleBuildTournamentPlan() {
    if (!selectedTournament) return;
    setPlanLoading(true);
    setPlanError(null);
    try {
      const plan = await api.requestTournamentTrainingPlan({
        tournament: {
          name: selectedTournament.name,
          dateLabel: selectedTournament.dateLabel,
          modality: selectedTournament.modality,
          generation: selectedTournament.generation,
          stadiumType: selectedTournament.stadiumType,
          rulesSummary: selectedTournament.rulesSummary,
          verificationStatus: selectedTournament.verificationStatus,
        },
        playerSuppliedRules: suppliedRules.trim(),
        playerLevel: profile?.experienceLevel || 'intermedio',
        sportsGoals: profile?.sportsGoals || 'Preparación competitiva',
        ownedParts: ownedParts
          .map((p) => `${p.partName} (${p.partType} ${p.generation})`)
          .slice(0, 40),
        privateCombos: combos.slice(0, 12).map((c) => ({
          name: c.name,
          generation: c.generation,
          blade: c.blade,
          ratchet: c.ratchet,
          bit: c.bit,
          archetype: c.archetype,
        })),
        recentSimulations: recentSimulations.slice(0, 5).map((s) => ({
          comboA: s.comboA,
          comboB: s.comboB,
          outcomeLabel: s.outcomeLabel,
          winnerSide: s.winnerSide,
        })),
      });
      setTrainingPlan(plan);

      // Persist inside strictly private AI Memory
      await setDoc(doc(db, `users/${uid}/aiMemory`, generateSafeId('mem')), {
        ownerId: uid,
        focusArea: `Torneo: ${selectedTournament.name}`.slice(0, 80),
        recommendation: `${plan.focusArea}\n${plan.timelineSummary}\n• ${plan.launchDrills.join('\n• ')}`.slice(
          0,
          2400
        ),
        sourceContext: 'progression',
        createdAt: serverTimestamp(),
      });
      await onRefreshParent();
    } catch (err) {
      setPlanError(
        err instanceof Error ? err.message : 'No se pudo generar el plan de entrenamiento.'
      );
    } finally {
      setPlanLoading(false);
    }
  }

  function toggleCategoryPref(cat: LiveTournamentCategory) {
    setPrefs((prev) => ({
      ...prev,
      types: prev.types.includes(cat)
        ? prev.types.filter((c) => c !== cat)
        : [...prev.types, cat],
    }));
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <p className="text-xs font-medium text-blue-700 dark:text-blue-400">
            Detección verificable en la web · Ubicación privada y voluntaria
          </p>
          <h1 className="text-2xl lg:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-100 mt-0.5">
            BEYLAB X LIVE — Torneos cercanos
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Encuentra competiciones reales próximas a tu zona, activa alertas opcionales y adapta tu entrenamiento al reglamento de cada torneo.
          </p>
        </div>
        <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 shrink-0">
          <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
          <span>Tu ubicación nunca es visible para otros</span>
        </div>
      </div>

      {/* Location & Search Controls */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              {locationActive ? (
                <MapPin className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              ) : (
                <MapPinOff className="w-4 h-4 text-slate-400" />
              )}
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Ubicación: {locationActive ? 'Activada (aproximada)' : 'Desactivada por defecto'}
              </h2>
            </div>
            {locationActive ? (
              <button
                type="button"
                onClick={handleDeactivateLocation}
                className="px-3 py-1.5 text-xs font-medium rounded-lg border border-red-300 dark:border-red-800 text-red-700 dark:text-red-300 whitespace-nowrap"
              >
                Desactivar ubicación
              </button>
            ) : (
              <button
                type="button"
                onClick={handleActivateLocation}
                className="px-3.5 py-1.5 text-xs font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white whitespace-nowrap"
              >
                Activar ubicación
              </button>
            )}
          </div>

          {locationMessage && (
            <p className="text-xs text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg p-3">
              {locationMessage}
            </p>
          )}

          <form onSubmit={handleSearchTournaments} className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
              <label className="sm:col-span-6 text-xs font-medium space-y-1">
                Ciudad o región manual (opcional si activas GPS)
                <input
                  value={manualArea}
                  onChange={(e) => setManualArea(e.target.value)}
                  placeholder="Ej. Madrid, España · Ciudad de México"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </label>
              <label className="sm:col-span-3 text-xs font-medium space-y-1">
                Radio de búsqueda
                <select
                  value={radiusKm}
                  onChange={(e) => setRadiusKm(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value={25}>25 km</option>
                  <option value={50}>50 km</option>
                  <option value={100}>100 km</option>
                  <option value={250}>250 km</option>
                  <option value={500}>500 km</option>
                  <option value={2000}>2000 km / Regional</option>
                </select>
              </label>
              <label className="sm:col-span-3 text-xs font-medium space-y-1">
                Generación
                <select
                  value={preferredGen}
                  onChange={(e) => setPreferredGen(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="X">Beyblade X</option>
                  <option value="Mixta">Todas</option>
                  <option value="Burst">Burst</option>
                  <option value="Metal">Metal</option>
                </select>
              </label>
            </div>
            <button
              type="submit"
              disabled={searching}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-medium rounded-lg bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white"
            >
              {searching ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Search className="w-4 h-4" />
              )}
              {searching ? 'Buscando fuentes reales...' : 'Buscar torneos reales cercanos'}
            </button>
          </form>

          {searchError && (
            <p className="text-xs text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 rounded-lg p-3">
              {searchError}
            </p>
          )}
        </div>

        {/* Notifications Settings */}
        <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              {prefs.enabled ? (
                <Bell className="w-4 h-4 text-blue-700 dark:text-blue-400" />
              ) : (
                <BellOff className="w-4 h-4 text-slate-400" />
              )}
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Alertas automáticas
              </h2>
            </div>
            <button
              type="button"
              onClick={handleToggleNotifications}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg border ${
                prefs.enabled
                  ? 'border-blue-600 text-blue-700 dark:text-blue-400'
                  : 'border-slate-300 dark:border-slate-700'
              }`}
            >
              {prefs.enabled ? 'Desactivar' : 'Activar'}
            </button>
          </div>

          <div className="grid grid-cols-2 gap-3 text-xs">
            <label className="font-medium space-y-1">
              Distancia máx. (km)
              <input
                type="number"
                min={5}
                max={5000}
                value={prefs.maxDistanceKm}
                onChange={(e) =>
                  setPrefs((p) => ({ ...p, maxDistanceKm: Number(e.target.value) || 50 }))
                }
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </label>
            <label className="font-medium space-y-1">
              Anticipación (días)
              <select
                value={prefs.leadDays}
                onChange={(e) => setPrefs((p) => ({ ...p, leadDays: Number(e.target.value) }))}
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value={1}>1 día antes</option>
                <option value={3}>3 días antes</option>
                <option value={7}>7 días antes</option>
                <option value={14}>14 días antes</option>
              </select>
            </label>
            <label className="font-medium space-y-1">
              Modalidad
              <select
                value={prefs.modalityFilter}
                onChange={(e) =>
                  setPrefs((p) => ({
                    ...p,
                    modalityFilter: e.target.value as LiveNotificationPrefs['modalityFilter'],
                  }))
                }
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="todas">Todas</option>
                <option value="individual">Individual</option>
                <option value="equipos">Por equipos</option>
              </select>
            </label>
            <label className="font-medium space-y-1">
              Frecuencia
              <select
                value={prefs.frequency}
                onChange={(e) =>
                  setPrefs((p) => ({
                    ...p,
                    frequency: e.target.value as LiveNotificationPrefs['frequency'],
                  }))
                }
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="inmediata">Al detectar</option>
                <option value="diaria">Resumen diario</option>
                <option value="solo_guardados">Solo guardados</option>
              </select>
            </label>
          </div>

          <div className="space-y-1.5">
            <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
              Tipos de torneos
            </p>
            <div className="flex flex-wrap gap-2">
              {CATEGORY_OPTIONS.map((c) => {
                const active = prefs.types.includes(c.id);
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => toggleCategoryPref(c.id)}
                    className={`px-2.5 py-1 text-xs rounded-lg border transition-colors ${
                      active
                        ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300'
                        : 'border-slate-200 dark:border-slate-800 text-slate-500'
                    }`}
                  >
                    {c.label}
                  </button>
                );
              })}
            </div>
          </div>

          {notifStatus && <p className="text-xs text-slate-500 dark:text-slate-400">{notifStatus}</p>}
        </div>
      </div>

      {/* Results + Sources */}
      {(honestyNote || foundTournaments.length > 0 || sources.length > 0) && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Resultados verificables en {searchAreaLabel || 'tu zona'} ({foundTournaments.length})
            </h2>
            <span className="text-xs text-slate-500">
              Sin eventos inventados · Verifica fecha y sede en la fuente
            </span>
          </div>

          {honestyNote && (
            <p className="text-xs text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg p-3">
              {honestyNote}
            </p>
          )}

          {foundTournaments.length > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {foundTournaments.map((t) => {
                const saved = savedTournaments.some(
                  (s) => s.name === t.name && s.dateLabel === t.dateLabel
                );
                return (
                  <div
                    key={t.id}
                    className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 flex flex-col justify-between gap-3"
                  >
                    <div className="space-y-1.5">
                      <p className="text-xs flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-slate-500">
                        <span className={`font-semibold ${STATUS_TONE[t.verificationStatus]}`}>
                          {STATUS_LABELS[t.verificationStatus]}
                        </span>
                        · <span>{t.category}</span> · <span>Gen {t.generation}</span>
                        {t.distanceKmApprox !== null && (
                          <span>· ~{t.distanceKmApprox} km</span>
                        )}
                      </p>
                      <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                        {t.name}
                      </h3>
                      <p className="text-xs text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                        <Calendar className="w-3.5 h-3.5 shrink-0" />
                        {t.dateLabel} · {t.timeLabel} · {t.locationLabel}
                      </p>
                      <p className="text-xs text-slate-500">
                        Organiza: {t.organizer} · Modalidad: {t.modality} · Estadio: {t.stadiumType}
                      </p>
                      <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                        Reglas: {t.rulesSummary}
                      </p>
                      <p className="text-xs text-slate-500">
                        Requisitos: {t.requirements} · Inscripción: {t.registrationInfo}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedTournament(t);
                          setTrainingPlan(null);
                        }}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white"
                      >
                        <BrainCircuit className="w-3.5 h-3.5" />
                        Preparar con IA
                      </button>
                      <button
                        type="button"
                        disabled={saved}
                        onClick={() => handleSaveTournament(t)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 disabled:opacity-60"
                      >
                        {saved ? (
                          <BookmarkCheck className="w-3.5 h-3.5 text-emerald-600" />
                        ) : (
                          <Bookmark className="w-3.5 h-3.5" />
                        )}
                        {saved ? 'Guardado' : 'Guardar'}
                      </button>
                      {t.registrationUrl && (
                        <a
                          href={t.registrationUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs text-blue-700 dark:text-blue-400 hover:underline"
                        >
                          Fuente <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {sources.length > 0 && (
            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-1">
              <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                Fuentes web consultadas:
              </p>
              <div className="flex flex-wrap gap-x-4 gap-y-1">
                {sources.map((s) => (
                  <a
                    key={s.url}
                    href={s.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-xs text-blue-700 dark:text-blue-400 hover:underline inline-flex items-center gap-1"
                  >
                    {s.title || s.url.slice(0, 48)}
                    <ExternalLink className="w-3 h-3" />
                  </a>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Saved Tournaments & AI Tournament Coach Integration */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-3">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Mis torneos guardados ({savedTournaments.length})
          </h2>
          {savedTournaments.length === 0 ? (
            <p className="text-xs text-slate-500 py-4">
              Guarda torneos encontrados para recibir recordatorios antes del evento y adaptar tu entrenamiento.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {savedTournaments.map((t) => (
                <div key={t.id} className="py-3 flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedTournament(t);
                      setTrainingPlan(null);
                    }}
                    className="text-left space-y-0.5 flex-1 min-w-0"
                  >
                    <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                      {t.name}
                    </p>
                    <p className="text-xs text-slate-500">
                      {t.dateLabel} · {STATUS_LABELS[t.verificationStatus]}
                    </p>
                  </button>
                  <button
                    type="button"
                    aria-label="Quitar guardado"
                    onClick={() => handleRemoveSaved(t.id)}
                    className="p-1.5 text-slate-400 hover:text-red-600"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Tournament-Adapted AI Coach */}
        <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <div className="flex items-center gap-2">
            <BrainCircuit className="w-5 h-5 text-blue-700 dark:text-blue-400" />
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Entrenamiento adaptado al reglamento del torneo
            </h2>
          </div>

          {!selectedTournament ? (
            <p className="text-sm text-slate-500 py-6">
              Selecciona un torneo de los resultados o de tu lista guardada para analizar sus reglas, piezas permitidas y preparar tu plan de entrenamiento específico.
            </p>
          ) : (
            <div className="space-y-4">
              <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1">
                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {selectedTournament.name}
                </p>
                <p className="text-xs text-slate-500">
                  {selectedTournament.dateLabel} · {selectedTournament.modality} · Gen{' '}
                  {selectedTournament.generation} · Estadio: {selectedTournament.stadiumType}
                </p>
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  {selectedTournament.rulesSummary}
                </p>
              </div>

              <label className="block text-xs font-medium space-y-1">
                Reglamento adicional / oficial aportado por ti (si falta en la web)
                <textarea
                  rows={2}
                  maxLength={1200}
                  value={suppliedRules}
                  onChange={(e) => setSuppliedRules(e.target.value)}
                  placeholder="Ej. Formato Deck 3v3 a 4 puntos, prohibido repetir piezas, solo estadio Xtreme estándar..."
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </label>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={planLoading}
                  onClick={handleBuildTournamentPlan}
                  className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white"
                >
                  {planLoading && <Loader2 className="w-4 h-4 animate-spin" />}
                  Generar plan para este torneo
                </button>
                {selectedTournament.generation.toLowerCase().includes('x') && (
                  <button
                    type="button"
                    onClick={() =>
                      onOpenSimulatorForTournament(
                        `${selectedTournament.name} (${selectedTournament.modality}, ${selectedTournament.stadiumType}): ${suppliedRules || selectedTournament.rulesSummary}`
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700"
                  >
                    <FlaskConical className="w-4 h-4 text-blue-700 dark:text-blue-400" />
                    Probar en Battle Simulator BETA
                  </button>
                )}
              </div>

              {planError && (
                <p className="text-xs text-red-600 dark:text-red-400">{planError}</p>
              )}

              {trainingPlan && (
                <div className="border-t border-slate-200 dark:border-slate-800 pt-4 space-y-3 text-xs">
                  <div className="flex items-start gap-2 text-amber-800 dark:text-amber-200 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 p-3 rounded-lg">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>
                      Estado de verificación de reglas:{' '}
                      <strong>{trainingPlan.rulesVerificationStatus}</strong>.{' '}
                      {trainingPlan.rulesMissingNotice}
                    </span>
                  </div>
                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {trainingPlan.focusArea}
                  </p>
                  <p className="text-slate-600 dark:text-slate-300">
                    {trainingPlan.timelineSummary}
                  </p>
                  <p className="text-slate-500">
                    Restricciones detectadas: {trainingPlan.excludedOrRestrictedNotice}
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                    <div>
                      <p className="font-semibold mb-1">Combos sugeridos</p>
                      <ul className="list-disc pl-4 space-y-1 text-slate-600 dark:text-slate-300">
                        {trainingPlan.recommendedCombos.map((c, i) => <li key={i}>{c}</li>)}
                      </ul>
                    </div>
                    <div>
                      <p className="font-semibold mb-1">Prácticas de lanzamiento</p>
                      <ul className="list-disc pl-4 space-y-1 text-slate-600 dark:text-slate-300">
                        {trainingPlan.launchDrills.map((c, i) => <li key={i}>{c}</li>)}
                      </ul>
                    </div>
                    <div>
                      <p className="font-semibold mb-1">Estrategias competitivas</p>
                      <ul className="list-disc pl-4 space-y-1 text-slate-600 dark:text-slate-300">
                        {trainingPlan.matchStrategies.map((c, i) => <li key={i}>{c}</li>)}
                      </ul>
                    </div>
                    <div>
                      <p className="font-semibold mb-1">Preparación física y progreso</p>
                      <ul className="list-disc pl-4 space-y-1 text-slate-600 dark:text-slate-300">
                        {[...trainingPlan.physicalPrep.slice(0, 2), ...trainingPlan.progressChecks.slice(0, 2)].map(
                          (c, i) => <li key={i}>{c}</li>
                        )}
                      </ul>
                    </div>
                  </div>
                  {trainingPlan.simulatorCompatible && (
                    <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-1.5">
                      <p className="font-semibold">Ejercicios para Battle Simulator BETA (experimental):</p>
                      <ul className="list-disc pl-4 space-y-1 text-slate-600 dark:text-slate-300">
                        {trainingPlan.simulationExercises.map((ex, i) => <li key={i}>{ex}</li>)}
                      </ul>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
