import { useCallback, useEffect, useRef, useState } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  AlertTriangle,
  FlaskConical,
  History,
  Loader2,
  Share2,
  Trash2,
} from 'lucide-react';
import { api } from '../lib/api';
import {
  SIMULATOR_REFERENCE_COMBOS,
  SIMULATOR_STADIUM_NAME,
} from '../lib/constants';
import {
  db,
  generateSafeId,
  handleFirestoreError,
  OperationType,
} from '../lib/firebase';
import type {
  BattleSimulationResult,
  LaunchAngle,
  LauncherSide,
  PrivateCombo,
  PublicProfile,
  SavedBattleSimulation,
  SimulatorQuotaSnapshot,
} from '../types/beylab';
import { BattleStadiumCanvas } from './BattleStadiumCanvas';

const PERFORMANCE_WARNING_TEXT =
  'Este emulador beta utiliza inteligencia artificial para generar una simulación experimental. La generación puede tardar bastante tiempo y provocar lentitud o consumo elevado de recursos en tu dispositivo.\n\nPuedes experimentar retrasos durante el proceso.\n\n¿Deseas continuar?';

const QUOTA_EXHAUSTED_TEXT =
  'Has utilizado las tres generaciones disponibles para hoy. Podrás volver a realizar simulaciones cuando se renueve tu límite.';

interface BattleSimulatorViewProps {
  uid: string;
  profile: PublicProfile | null;
  combos: PrivateCombo[];
  tournamentContext: string | null;
  onClearTournamentContext: () => void;
  onHistoryLoaded: (items: SavedBattleSimulation[]) => void;
  onShareToForumPrefill?: (title: string, content: string, comboSig: string) => void;
}

export function BattleSimulatorView({
  uid,
  profile,
  combos,
  tournamentContext,
  onClearTournamentContext,
  onHistoryLoaded,
  onShareToForumPrefill,
}: BattleSimulatorViewProps) {
  // Exclusive stadium: Xtreme Stadium (Estándar X)
  const [comboA, setComboA] = useState<string>(SIMULATOR_REFERENCE_COMBOS[0].exactName);
  const [launchAngleA, setLaunchAngleA] = useState<LaunchAngle>('recto');
  const [launcherSideA, setLauncherSideA] = useState<LauncherSide>('izquierdo');

  const [comboB, setComboB] = useState<string>(SIMULATOR_REFERENCE_COMBOS[1].exactName);
  const [launchAngleB, setLaunchAngleB] = useState<LaunchAngle>('inclinado');
  const [launcherSideB, setLauncherSideB] = useState<LauncherSide>('derecho');

  const [seedInput, setSeedInput] = useState<string>('');
  const [showPerfWarning, setShowPerfWarning] = useState(false);

  // Server-authoritative quota & async job tracking
  const [quota, setQuota] = useState<SimulatorQuotaSnapshot | null>(null);
  const [activeJobId, setActiveJobId] = useState<string | null>(null);
  const [generating, setGenerating] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusNote, setStatusNote] = useState<string | null>(null);

  const [currentSim, setCurrentSim] = useState<BattleSimulationResult | null>(null);
  const [currentSimDocId, setCurrentSimDocId] = useState<string | null>(null);
  const [history, setHistory] = useState<SavedBattleSimulation[]>([]);

  // Real-battle experimental comparison (calibration)
  const [realOutcomeInput, setRealOutcomeInput] = useState<string>('spin_a');
  const [realNotesInput, setRealNotesInput] = useState('');
  const [feedbackMessage, setFeedbackMessage] = useState<string | null>(null);

  const pollTimerRef = useRef<number | null>(null);

  const loadHistory = useCallback(async () => {
    const snap = await getDocs(
      query(collection(db, `users/${uid}/battleSimulations`), limit(30))
    ).catch(() => null);
    if (!snap) return;
    const items: SavedBattleSimulation[] = [];
    for (const d of snap.docs) {
      const data = d.data() as Record<string, unknown>;
      try {
        const parsedResult =
          typeof data.resultJson === 'string'
            ? (JSON.parse(data.resultJson) as BattleSimulationResult)
            : (data.resultJson as BattleSimulationResult);
        items.push({
          id: d.id,
          ownerId: String(data.ownerId || uid),
          comboA: String(data.comboA || ''),
          launchAngleA: (data.launchAngleA as LaunchAngle) || 'recto',
          launcherSideA: (data.launcherSideA as LauncherSide) || 'izquierdo',
          comboB: String(data.comboB || ''),
          launchAngleB: (data.launchAngleB as LaunchAngle) || 'recto',
          launcherSideB: (data.launcherSideB as LauncherSide) || 'derecho',
          stadium: SIMULATOR_STADIUM_NAME,
          seedUsed: Number(data.seedUsed || 0),
          outcome: String(data.outcome || ''),
          outcomeLabel: String(data.outcomeLabel || ''),
          winnerSide: (data.winnerSide as 'A' | 'B' | 'empate') || 'empate',
          durationSec: Number(data.durationSec || 12),
          resultJson: parsedResult,
          realOutcomeNote: data.realOutcomeNote ? String(data.realOutcomeNote) : undefined,
          realOutcomeMatched:
            typeof data.realOutcomeMatched === 'boolean' ? data.realOutcomeMatched : undefined,
          sharedToTeam: Boolean(data.sharedToTeam),
          sharedToForum: Boolean(data.sharedToForum),
          createdAtIso: String(data.createdAtIso || ''),
        });
      } catch {
        // skip corrupted row
      }
    }
    items.sort((a, b) => b.createdAtIso.localeCompare(a.createdAtIso));
    setHistory(items);
    onHistoryLoaded(items);
  }, [uid, onHistoryLoaded]);

  const persistSimulationPrivately = useCallback(
    async (
      sim: BattleSimulationResult,
      echo: {
        comboA: string;
        launchAngleA: LaunchAngle;
        launcherSideA: LauncherSide;
        comboB: string;
        launchAngleB: LaunchAngle;
        launcherSideB: LauncherSide;
      }
    ) => {
      const simId = generateSafeId('sim');
      const path = `users/${uid}/battleSimulations/${simId}`;
      const payload = {
        ownerId: uid,
        comboA: echo.comboA.slice(0, 100),
        launchAngleA: echo.launchAngleA,
        launcherSideA: echo.launcherSideA,
        comboB: echo.comboB.slice(0, 100),
        launchAngleB: echo.launchAngleB,
        launcherSideB: echo.launcherSideB,
        stadium: SIMULATOR_STADIUM_NAME,
        seedUsed: sim.seedUsed,
        outcome: sim.outcome,
        outcomeLabel: sim.outcomeLabel.slice(0, 120),
        winnerSide: sim.winnerSide,
        durationSec: sim.durationSec,
        resultJson: JSON.stringify(sim).slice(0, 39000),
        createdAtIso: new Date().toISOString(),
      };
      await setDoc(doc(db, path), payload);
      setCurrentSimDocId(simId);
      await loadHistory();
    },
    [uid, loadHistory]
  );

  // Check server quota, latest running/completed job, and private history on mount
  useEffect(() => {
    let cancelled = false;
    (async () => {
      await loadHistory();
      try {
        const latest = await api.getLatestSimulatorJob();
        if (cancelled) return;
        setQuota(latest.quota);
        if (latest.job?.status === 'running') {
          setActiveJobId(latest.job.jobId);
          setGenerating(true);
          setStatusNote('Recuperando simulación en curso en el servidor...');
        } else if (latest.job?.status === 'completed' && latest.job.result) {
          setCurrentSim(latest.job.result.simulation);
        }
      } catch {
        const q = await api.getSimulatorQuota().catch(() => null);
        if (!cancelled && q) setQuota(q);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [loadHistory]);

  // Poll active background simulation job
  useEffect(() => {
    if (!activeJobId) return;
    let active = true;
    const poll = async () => {
      try {
        const res = await api.getSimulatorJob(activeJobId);
        if (!active) return;
        setQuota(res.quota);
        if (!res.job) {
          setGenerating(false);
          setActiveJobId(null);
          return;
        }
        if (res.job.status === 'completed' && res.job.result) {
          const { simulation, requestEcho } = res.job.result;
          setCurrentSim(simulation);
          setGenerating(false);
          setActiveJobId(null);
          setStatusNote(
            '¡Tu batalla simulada está lista! Recuerda que este resultado es experimental (IA) y no sustituye un combate real.'
          );
          await persistSimulationPrivately(simulation, requestEcho).catch(() => {});

          if (
            typeof window !== 'undefined' &&
            'Notification' in window &&
            Notification.permission === 'granted'
          ) {
            try {
              new Notification('¡Tu batalla simulada está lista!', {
                body: 'Entra en BEYLAB X Battle Simulator para consultar el resultado.',
              });
            } catch {
              // ignore browser restriction
            }
          }
          return;
        }
        if (res.job.status === 'failed') {
          setGenerating(false);
          setActiveJobId(null);
          setErrorMsg(
            `${res.job.error || 'Error técnico durante la generación.'} No se descontó ninguna generación de tu límite diario.`
          );
          return;
        }
      } catch {
        // retry next tick
      }
      if (active) {
        pollTimerRef.current = window.setTimeout(poll, 2500);
      }
    };
    poll();
    return () => {
      active = false;
      if (pollTimerRef.current) window.clearTimeout(pollTimerRef.current);
    };
  }, [activeJobId, persistSimulationPrivately]);

  function handleOpenWarning() {
    setErrorMsg(null);
    setStatusNote(null);
    if (quota && quota.remaining <= 0) {
      setErrorMsg(QUOTA_EXHAUSTED_TEXT);
      return;
    }
    if (comboA.trim().length < 3 || comboB.trim().length < 3) {
      setErrorMsg('Introduce o selecciona ambos combos de Beyblade X antes de simular.');
      return;
    }
    setShowPerfWarning(true);
  }

  async function handleConfirmAndGenerate() {
    setShowPerfWarning(false);
    setGenerating(true);
    setErrorMsg(null);
    setStatusNote('Iniciando simulación experimental con IA en el servidor...');
    try {
      const parsedSeed = seedInput.trim() ? Number(seedInput.trim()) : undefined;
      const startRes = await api.startBattleSimulation({
        acceptedWarning: true,
        comboA: comboA.trim(),
        launchAngleA,
        launcherSideA,
        comboB: comboB.trim(),
        launchAngleB,
        launcherSideB,
        seed:
          typeof parsedSeed === 'number' && Number.isFinite(parsedSeed) && parsedSeed > 0
            ? Math.floor(parsedSeed)
            : undefined,
        tournamentContext: tournamentContext || undefined,
      });
      setQuota(startRes.quota);
      setActiveJobId(startRes.jobId);
      setStatusNote(
        'Generación experimental en progreso. Si cambias de pestaña, podrás recuperar el resultado al volver.'
      );
    } catch (err) {
      setGenerating(false);
      setStatusNote(null);
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'No se pudo iniciar la simulación. No se descontó tu límite.'
      );
      const q = await api.getSimulatorQuota().catch(() => null);
      if (q) setQuota(q);
    }
  }

  async function handleRecordRealComparison(e: React.FormEvent) {
    e.preventDefault();
    if (!currentSim || !currentSimDocId) return;
    try {
      const fb = await api.submitSimulatorFeedback({
        simulationId: currentSimDocId,
        comboA,
        comboB,
        simulatedOutcome: currentSim.outcome,
        realOutcome: realOutcomeInput,
        notes: realNotesInput.trim(),
      });
      const matched = currentSim.outcome === realOutcomeInput;
      await updateDoc(doc(db, `users/${uid}/battleSimulations`, currentSimDocId), {
        realOutcomeNote: `${realOutcomeInput}: ${realNotesInput.trim() || 'Comparación real registrada'}`.slice(
          0,
          300
        ),
        realOutcomeMatched: matched,
      });
      setFeedbackMessage(
        `Comparación registrada por separado (${matched ? 'coincidió' : 'difirió'}). Muestra global de calibración: ${fb.totalSamples} pruebas (${fb.matchRatePct}% coincidencia).`
      );
      setRealNotesInput('');
      await loadHistory();
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.UPDATE,
        `users/${uid}/battleSimulations/${currentSimDocId}`
      );
    }
  }

  async function handleShareToMyTeam() {
    if (!currentSim || !profile) return;
    try {
      // Find a team administered or joined by the user (preferring admin or public list)
      const adminSnap = await getDocs(
        query(collection(db, 'teams'), where('adminUid', '==', uid), limit(1))
      ).catch(() => null);
      let teamId = adminSnap?.docs[0]?.id || null;
      if (!teamId) {
        const pubSnap = await getDocs(
          query(collection(db, 'teams'), where('privacyMode', '==', 'publico_stats'), limit(20))
        ).catch(() => null);
        if (pubSnap) {
          for (const td of pubSnap.docs) {
            const mem = await getDocs(
              query(collection(db, `teams/${td.id}/members`), where('uid', '==', uid), limit(1))
            ).catch(() => null);
            if (mem && !mem.empty && (mem.docs[0].data() as { status: string }).status === 'activo') {
              teamId = td.id;
              break;
            }
          }
        }
      }
      if (!teamId) {
        setFeedbackMessage('Primero únete o crea un equipo en BEYLAB X TEAM para compartir simulaciones.');
        return;
      }
      const id = generateSafeId('tsi');
      await setDoc(doc(db, `teams/${teamId}/sharedData`, id), {
        teamId,
        ownerUid: uid,
        ownerUsername: profile.username,
        category: 'experimento',
        title: `Simulación BETA: ${comboA} vs ${comboB}`.slice(0, 100),
        summary: `Resultado SIMULADO (no real): ${currentSim.outcomeLabel}. Variables: A(${launcherSideA}, ${launchAngleA}) vs B(${launcherSideB}, ${launchAngleB}). Semilla: ${currentSim.seedUsed}.`.slice(
          0,
          800
        ),
        comboSignature: `${comboA} vs ${comboB}`.slice(0, 160),
        generation: 'X',
        verifiedSource: 'estimacion',
        createdAt: serverTimestamp(),
      });
      if (currentSimDocId) {
        await updateDoc(doc(db, `users/${uid}/battleSimulations`, currentSimDocId), {
          sharedToTeam: true,
        }).catch(() => {});
      }
      setFeedbackMessage('Resumen experimental compartido voluntariamente con tu equipo en BEYLAB X TEAM.');
    } catch (error) {
      setFeedbackMessage(
        error instanceof Error ? error.message : 'No se pudo compartir con tu equipo.'
      );
    }
  }

  async function handleDeleteHistoryItem(simId: string) {
    try {
      await deleteDoc(doc(db, `users/${uid}/battleSimulations`, simId));
      await loadHistory();
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `users/${uid}/battleSimulations/${simId}`);
    }
  }

  const remaining = quota?.remaining ?? 3;
  const resetLocal = quota?.resetsAtIso
    ? new Date(quota.resetsAtIso).toLocaleTimeString('es-ES', {
        hour: '2-digit',
        minute: '2-digit',
      })
    : '00:00';

  return (
    <div className="space-y-6">
      {/* Header + Server-Enforced Daily Quota */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-blue-700 dark:text-blue-400">
            Emulador experimental IA · Exclusivo {SIMULATOR_STADIUM_NAME}
          </p>
          <h1 className="text-2xl lg:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-100 mt-0.5">
            BEYLAB X Battle Simulator <span className="font-mono text-lg text-slate-400">BETA</span>
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Prueba enfrentamientos experimentales con dos variables independientes de lanzamiento. No sustituye combates reales ni modifica reglas oficiales.
          </p>
        </div>

        <div className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shrink-0 text-right space-y-0.5">
          <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
            Te quedan <span className="font-mono tabular-nums text-blue-700 dark:text-blue-400">{remaining}</span> de 3 simulaciones disponibles hoy.
          </p>
          <p className="text-xs text-slate-500">
            Usadas: {quota?.used ?? 0}/3 · Renovación: {resetLocal}
          </p>
        </div>
      </div>

      {tournamentContext && (
        <div className="p-3.5 rounded-xl bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800 flex items-start justify-between gap-3 text-xs">
          <div>
            <p className="font-semibold text-blue-900 dark:text-blue-200">
              Practicando bajo contexto de torneo seleccionado:
            </p>
            <p className="text-blue-800 dark:text-blue-300 mt-0.5">{tournamentContext}</p>
          </div>
          <button
            type="button"
            onClick={onClearTournamentContext}
            className="text-blue-700 dark:text-blue-400 hover:underline shrink-0"
          >
            Quitar
          </button>
        </div>
      )}

      {quota && quota.remaining <= 0 && (
        <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-sm text-amber-900 dark:text-amber-100">
          {QUOTA_EXHAUSTED_TEXT}
        </div>
      )}

      {/* Reference Presets */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Enfrentamientos y configuraciones de referencia
          </h2>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => {
                setComboA(SIMULATOR_REFERENCE_COMBOS[0].exactName);
                setComboB(SIMULATOR_REFERENCE_COMBOS[1].exactName);
              }}
              className="px-3 py-1 text-xs font-medium rounded-lg border border-blue-300 dark:border-blue-800 text-blue-700 dark:text-blue-300"
            >
              Estándar vs Ataque
            </button>
            <button
              type="button"
              onClick={() => {
                setComboA(SIMULATOR_REFERENCE_COMBOS[0].exactName);
                setComboB(SIMULATOR_REFERENCE_COMBOS[2].exactName);
              }}
              className="px-3 py-1 text-xs font-medium rounded-lg border border-blue-300 dark:border-blue-800 text-blue-700 dark:text-blue-300"
            >
              Estándar vs Equilibrio
            </button>
          </div>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {SIMULATOR_REFERENCE_COMBOS.map((ref) => (
            <div
              key={ref.id}
              className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1.5"
            >
              <p className="text-xs font-semibold text-slate-500">{ref.label}</p>
              <p className="text-sm font-mono font-semibold text-slate-900 dark:text-slate-100">
                {ref.exactName}
              </p>
              <p className="text-xs text-slate-500">{ref.verificationNote}</p>
              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setComboA(ref.exactName)}
                  className="px-2 py-1 text-xs rounded border border-slate-300 dark:border-slate-700 hover:bg-white dark:hover:bg-slate-900"
                >
                  Usar en A
                </button>
                <button
                  type="button"
                  onClick={() => setComboB(ref.exactName)}
                  className="px-2 py-1 text-xs rounded border border-slate-300 dark:border-slate-700 hover:bg-white dark:hover:bg-slate-900"
                >
                  Usar en B
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Main Arena + Configurator */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Controls */}
        <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5 self-start">
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Configuración de combate BETA
            </h2>
            <p className="text-xs text-slate-500">
              Estadio bloqueado: <strong>{SIMULATOR_STADIUM_NAME}</strong>
            </p>
          </div>

          {/* Combo A */}
          <div className="p-4 rounded-lg border border-blue-200 dark:border-blue-900 bg-blue-50/40 dark:bg-blue-950/20 space-y-3">
            <label className="block text-xs font-semibold text-blue-900 dark:text-blue-200 space-y-1">
              Beyblade A (Azul)
              <input
                maxLength={100}
                value={comboA}
                onChange={(e) => setComboA(e.target.value)}
                placeholder="Ej. Wizard Rod 160 Extra"
                className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-blue-200 dark:border-blue-800 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </label>
            {combos.filter((c) => c.generation === 'X').length > 0 && (
              <select
                value=""
                onChange={(e) => e.target.value && setComboA(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="">Elegir de mis combos Beyblade X...</option>
                {combos
                  .filter((c) => c.generation === 'X')
                  .map((c) => {
                    const sig = `${c.blade} ${c.ratchet} ${c.bit}`;
                    return (
                      <option key={c.id} value={sig}>
                        {c.name} ({sig})
                      </option>
                    );
                  })}
              </select>
            )}
            <div className="grid grid-cols-2 gap-2 text-xs">
              <label className="space-y-1 font-medium">
                Tipo de lanzamiento
                <select
                  value={launchAngleA}
                  onChange={(e) => setLaunchAngleA(e.target.value as LaunchAngle)}
                  className="w-full px-2 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="recto">Lanzamiento recto</option>
                  <option value="inclinado">Lanzamiento inclinado</option>
                </select>
              </label>
              <label className="space-y-1 font-medium">
                Posición lanzador
                <select
                  value={launcherSideA}
                  onChange={(e) => setLauncherSideA(e.target.value as LauncherSide)}
                  className="w-full px-2 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="izquierdo">Lado izquierdo</option>
                  <option value="derecho">Lado derecho</option>
                </select>
              </label>
            </div>
          </div>

          {/* Combo B */}
          <div className="p-4 rounded-lg border border-orange-200 dark:border-orange-900 bg-orange-50/40 dark:bg-orange-950/20 space-y-3">
            <label className="block text-xs font-semibold text-orange-900 dark:text-orange-200 space-y-1">
              Beyblade B (Naranja)
              <input
                maxLength={100}
                value={comboB}
                onChange={(e) => setComboB(e.target.value)}
                placeholder="Ej. AeroPegasus 160 Elevate"
                className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-orange-200 dark:border-orange-800 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </label>
            {combos.filter((c) => c.generation === 'X').length > 0 && (
              <select
                value=""
                onChange={(e) => e.target.value && setComboB(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="">Elegir de mis combos Beyblade X...</option>
                {combos
                  .filter((c) => c.generation === 'X')
                  .map((c) => {
                    const sig = `${c.blade} ${c.ratchet} ${c.bit}`;
                    return (
                      <option key={c.id} value={sig}>
                        {c.name} ({sig})
                      </option>
                    );
                  })}
              </select>
            )}
            <div className="grid grid-cols-2 gap-2 text-xs">
              <label className="space-y-1 font-medium">
                Tipo de lanzamiento
                <select
                  value={launchAngleB}
                  onChange={(e) => setLaunchAngleB(e.target.value as LaunchAngle)}
                  className="w-full px-2 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="recto">Lanzamiento recto</option>
                  <option value="inclinado">Lanzamiento inclinado</option>
                </select>
              </label>
              <label className="space-y-1 font-medium">
                Posición lanzador
                <select
                  value={launcherSideB}
                  onChange={(e) => setLauncherSideB(e.target.value as LauncherSide)}
                  className="w-full px-2 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="izquierdo">Lado izquierdo</option>
                  <option value="derecho">Lado derecho</option>
                </select>
              </label>
            </div>
          </div>

          <label className="block text-xs font-medium space-y-1">
            Semilla reproducible (opcional)
            <input
              type="number"
              min={1}
              max={999999}
              value={seedInput}
              onChange={(e) => setSeedInput(e.target.value)}
              placeholder="Ej. 421500 (dejar vacío para variar)"
              className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </label>

          <button
            type="button"
            disabled={generating || (quota ? quota.remaining <= 0 : false)}
            onClick={handleOpenWarning}
            className="w-full inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-medium rounded-lg bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white"
          >
            {generating ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <FlaskConical className="w-4 h-4" />
            )}
            {generating ? 'Generando batalla experimental...' : 'Generar batalla simulada'}
          </button>

          {statusNote && (
            <p className="text-xs text-blue-800 dark:text-blue-200 bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800 rounded-lg p-3">
              {statusNote}
            </p>
          )}
          {errorMsg && (
            <p className="text-xs text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 rounded-lg p-3">
              {errorMsg}
            </p>
          )}
        </div>

        {/* Visual Stadium Canvas */}
        <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Visualizador — {SIMULATOR_STADIUM_NAME}
            </h2>
            {currentSim && (
              <span className="text-xs font-mono text-slate-500">
                Semilla #{currentSim.seedUsed}
              </span>
            )}
          </div>
          <BattleStadiumCanvas
            simulation={currentSim}
            comboA={comboA}
            launchAngleA={launchAngleA}
            launcherSideA={launcherSideA}
            comboB={comboB}
            launchAngleB={launchAngleB}
            launcherSideB={launcherSideB}
          />
        </div>
      </div>

      {/* Mandatory Performance Warning Dialog (Inline / Modal Overlay) */}
      {showPerfWarning && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="sim-warning-title"
        >
          <div className="max-w-md w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4 shadow-xl">
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-6 h-6 text-amber-600 shrink-0 mt-0.5" />
              <div className="space-y-2">
                <h3
                  id="sim-warning-title"
                  className="text-base font-semibold text-slate-900 dark:text-slate-100"
                >
                  Advertencia de rendimiento — Simulador BETA
                </h3>
                <p className="text-sm text-slate-700 dark:text-slate-300 whitespace-pre-line leading-relaxed">
                  {PERFORMANCE_WARNING_TEXT}
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setShowPerfWarning(false)}
                className="px-4 py-2 text-sm font-medium rounded-lg border border-slate-300 dark:border-slate-700"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleConfirmAndGenerate}
                className="px-4 py-2 text-sm font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white"
              >
                Aceptar y generar batalla
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Analysis Report */}
      {currentSim && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <p className="text-xs font-semibold text-amber-700 dark:text-amber-400">
                RESULTADO SIMULADO (IA EXPERIMENTAL BETA — NO ES MEDICIÓN FÍSICA EXACTA)
              </p>
              <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100 mt-0.5">
                {currentSim.outcomeLabel}
              </h2>
              <p className="text-xs text-slate-500">
                Ganador estimado: {currentSim.winnerSide === 'empate' ? 'Empate' : `Beyblade ${currentSim.winnerSide}`} ·{' '}
                Duración estimada: {currentSim.durationSec}s · Colisiones: {currentSim.collisions.length}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleShareToMyTeam}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700"
              >
                <Share2 className="w-3.5 h-3.5" />
                Compartir con equipo
              </button>
              {onShareToForumPrefill && (
                <button
                  type="button"
                  onClick={() =>
                    onShareToForumPrefill(
                      `Simulación BETA: ${comboA} vs ${comboB}`,
                      `Resultado SIMULADO experimental (${SIMULATOR_STADIUM_NAME}, semilla ${currentSim.seedUsed}): ${currentSim.outcomeLabel}. Variables: A(${launcherSideA}, ${launchAngleA}) vs B(${launcherSideB}, ${launchAngleB}). Nota: simulación de IA pendiente de validación física real.`,
                      `${comboA} vs ${comboB}`
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700"
                >
                  Publicar en foro
                </button>
              )}
            </div>
          </div>

          <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
            {currentSim.analysis.estimatedTrajectories}
          </p>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            <div className="space-y-1">
              <p className="font-semibold text-blue-800 dark:text-blue-300">
                Ventajas y desventajas estimadas — A ({comboA})
              </p>
              <ul className="list-disc pl-4 space-y-1 text-slate-600 dark:text-slate-300">
                {currentSim.analysis.advantagesA.map((x, i) => <li key={i}>+ {x}</li>)}
                {currentSim.analysis.disadvantagesA.map((x, i) => <li key={i}>− {x}</li>)}
              </ul>
            </div>
            <div className="space-y-1">
              <p className="font-semibold text-orange-800 dark:text-orange-300">
                Ventajas y desventajas estimadas — B ({comboB})
              </p>
              <ul className="list-disc pl-4 space-y-1 text-slate-600 dark:text-slate-300">
                {currentSim.analysis.advantagesB.map((x, i) => <li key={i}>+ {x}</li>)}
                {currentSim.analysis.disadvantagesB.map((x, i) => <li key={i}>− {x}</li>)}
              </ul>
            </div>
            <div className="space-y-1">
              <p className="font-semibold">Factores que influyeron</p>
              <ul className="list-disc pl-4 space-y-1 text-slate-600 dark:text-slate-300">
                {currentSim.analysis.influencingFactors.map((x, i) => <li key={i}>{x}</li>)}
                {currentSim.analysis.observedBehaviors.map((x, i) => <li key={i}>{x}</li>)}
              </ul>
            </div>
            <div className="space-y-1">
              <p className="font-semibold">Recomendaciones para nuevas pruebas reales</p>
              <ul className="list-disc pl-4 space-y-1 text-slate-600 dark:text-slate-300">
                {currentSim.analysis.nextTestRecommendations.map((x, i) => <li key={i}>{x}</li>)}
              </ul>
            </div>
          </div>

          <p className="text-xs text-slate-500 border-t border-slate-100 dark:border-slate-800 pt-3">
            Incertidumbre del modelo: {currentSim.analysis.modelUncertaintyNote}
          </p>

          {/* Real Battle Comparison (Experimental Calibration) */}
          {currentSimDocId && (
            <form
              onSubmit={handleRecordRealComparison}
              className="border-t border-slate-200 dark:border-slate-800 pt-4 space-y-2"
            >
              <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                Comparar con una prueba real (mejora experimental separada de datos simulados)
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                <select
                  value={realOutcomeInput}
                  onChange={(e) => setRealOutcomeInput(e.target.value)}
                  className="sm:col-span-3 px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="xtreme_a">Xtreme Finish A</option>
                  <option value="xtreme_b">Xtreme Finish B</option>
                  <option value="over_a">Over Finish A</option>
                  <option value="over_b">Over Finish B</option>
                  <option value="burst_a">Burst Finish A</option>
                  <option value="burst_b">Burst Finish B</option>
                  <option value="spin_a">Spin Finish A</option>
                  <option value="spin_b">Spin Finish B</option>
                  <option value="empate">Empate</option>
                </select>
                <input
                  maxLength={400}
                  value={realNotesInput}
                  onChange={(e) => setRealNotesInput(e.target.value)}
                  placeholder="¿En qué coincidió o falló la estimación real?"
                  className="sm:col-span-6 px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <button
                  type="submit"
                  className="sm:col-span-3 px-3 py-1.5 text-xs font-medium rounded-lg bg-slate-900 dark:bg-blue-700 text-white"
                >
                  Registrar comparación
                </button>
              </div>
              {feedbackMessage && (
                <p className="text-xs text-emerald-700 dark:text-emerald-300">{feedbackMessage}</p>
              )}
            </form>
          )}
        </div>
      )}

      {/* Private History */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
        <div className="flex items-center gap-2">
          <History className="w-4 h-4 text-blue-700 dark:text-blue-400" />
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Mi historial privado de simulaciones ({history.length})
          </h2>
        </div>
        {history.length === 0 ? (
          <p className="text-xs text-slate-500">
            Tus simulaciones aparecerán aquí y permanecerán privadas por defecto.
          </p>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {history.map((item) => (
              <div key={item.id} className="py-3 flex items-start justify-between gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setComboA(item.comboA);
                    setLaunchAngleA(item.launchAngleA);
                    setLauncherSideA(item.launcherSideA);
                    setComboB(item.comboB);
                    setLaunchAngleB(item.launchAngleB);
                    setLauncherSideB(item.launcherSideB);
                    setCurrentSim(item.resultJson);
                    setCurrentSimDocId(item.id);
                    setStatusNote('Simulación cargada desde tu historial privado.');
                  }}
                  className="text-left space-y-0.5 flex-1 min-w-0"
                >
                  <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                    {item.comboA} vs {item.comboB}
                  </p>
                  <p className="text-xs text-slate-500">
                    SIMULADO: {item.outcomeLabel} · A({item.launcherSideA}, {item.launchAngleA}) vs B({item.launcherSideB}, {item.launchAngleB}) · Semilla #{item.seedUsed}
                  </p>
                  {item.realOutcomeNote && (
                    <p className="text-xs text-emerald-700 dark:text-emerald-400">
                      Comparación real: {item.realOutcomeNote}
                    </p>
                  )}
                </button>
                <button
                  type="button"
                  aria-label="Eliminar simulación"
                  onClick={() => handleDeleteHistoryItem(item.id)}
                  className="p-1.5 text-slate-400 hover:text-red-600"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
