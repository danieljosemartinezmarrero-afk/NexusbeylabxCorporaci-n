import { useMemo, useState } from 'react';
import {
  deleteDoc,
  doc,
  getDoc,
  increment,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Activity,
  BrainCircuit,
  Loader2,
  Mic,
  Newspaper,
  Trash2,
  Video,
  Volume2,
} from 'lucide-react';
import { api, type CoachAdviceResponse, type VideoAnalysisResponse } from '../lib/api';
import {
  DEFAULT_STADIUMS,
  NEWS_FEED,
  TOURNAMENTS_FEED,
} from '../lib/constants';
import {
  db,
  formatFirestoreDate,
  generateSafeId,
  handleFirestoreError,
  OperationType,
} from '../lib/firebase';
import { compressImageForModeration } from '../lib/imageUtils';
import type {
  AiMemory,
  CollectiveKnowledge,
  Generation,
  OwnedPart,
  PrivateCombo,
  PrivateSettings,
  PublicProfile,
  TrainingLog,
} from '../types/beylab';

interface TrainingAIViewProps {
  uid: string;
  profile: PublicProfile | null;
  settings: PrivateSettings | null;
  combos: PrivateCombo[];
  ownedParts: OwnedPart[];
  logs: TrainingLog[];
  aiMemory: AiMemory[];
  insights: CollectiveKnowledge[];
  onRefresh: () => Promise<void>;
  onNavigateProfile: () => void;
}

type TrainingSubTab = 'coach' | 'logs' | 'video' | 'events';

export function TrainingAIView({
  uid,
  profile,
  settings,
  combos,
  ownedParts,
  logs,
  aiMemory,
  insights,
  onRefresh,
  onNavigateProfile,
}: TrainingAIViewProps) {
  const [subTab, setSubTab] = useState<TrainingSubTab>('coach');

  // Coach state
  const [coachLoading, setCoachLoading] = useState(false);
  const [coachResult, setCoachResult] = useState<CoachAdviceResponse | null>(null);
  const [coachError, setCoachError] = useState<string | null>(null);

  // Training Log form
  const [sessionType, setSessionType] = useState<TrainingLog['sessionType']>('combate');
  const [logTitle, setLogTitle] = useState('');
  const [logGen, setLogGen] = useState<Generation>('X');
  const [logCombo, setLogCombo] = useState('Phoenix Wing 3-60 Rush');
  const [logOpponent, setLogOpponent] = useState('');
  const [logStadium, setLogStadium] = useState(DEFAULT_STADIUMS[0].name);
  const [outcome, setOutcome] = useState<TrainingLog['outcome']>('victoria');
  const [finishType, setFinishType] = useState<TrainingLog['finishType']>('xtreme');
  const [observations, setObservations] = useState('');
  const [shareAnonymized, setShareAnonymized] = useState(
    Boolean(settings?.allowCollectiveLearning)
  );
  const [logFeedback, setLogFeedback] = useState<string | null>(null);

  // Video Analyzer state
  const [videoObs, setVideoObs] = useState('');
  const [videoCombo, setVideoCombo] = useState('Phoenix Wing 3-60 Rush');
  const [videoFrame, setVideoFrame] = useState<{
    dataUrl: string;
    base64: string;
    mimeType: 'image/jpeg';
  } | null>(null);
  const [videoLoading, setVideoLoading] = useState(false);
  const [videoResult, setVideoResult] = useState<VideoAnalysisResponse | null>(null);
  const [videoError, setVideoError] = useState<string | null>(null);

  const finishChartData = useMemo(() => {
    const counts = { xtreme: 0, over: 0, burst: 0, spin: 0 };
    for (const l of logs) {
      if (l.finishType in counts) {
        counts[l.finishType as keyof typeof counts] += 1;
      }
    }
    return [
      { tipo: 'Xtreme', cantidad: counts.xtreme },
      { tipo: 'Over', cantidad: counts.over },
      { tipo: 'Burst', cantidad: counts.burst },
      { tipo: 'Spin', cantidad: counts.spin },
    ];
  }, [logs]);

  async function handleAskCoach() {
    if (!profile) {
      onNavigateProfile();
      return;
    }
    if (!settings?.allowPersonalizedAI) {
      setCoachError(
        'La personalización con IA está desactivada en tus preferencias de privacidad. Actívala en Mi Perfil.'
      );
      return;
    }

    setCoachLoading(true);
    setCoachError(null);
    try {
      const payload = {
        playerLevel: profile.experienceLevel,
        preferredGeneration: profile.preferredGeneration,
        sportsGoals: profile.sportsGoals || 'Mejorar consistencia en torneo',
        ownedParts: ownedParts.map((p) => `${p.partName} (${p.partType} ${p.generation})`).slice(0, 40),
        privateCombos: combos.slice(0, 15).map((c) => ({
          name: c.name,
          generation: c.generation,
          archetype: c.archetype,
          blade: c.blade,
          ratchet: c.ratchet,
          bit: c.bit,
          wins: c.wins,
          losses: c.losses,
        })),
        recentLogs: logs.slice(0, 15).map((l) => ({
          sessionType: l.sessionType,
          outcome: l.outcome,
          finishType: l.finishType,
          stadiumType: l.stadiumType || 'Estándar',
          observations: l.observations || '',
        })),
        collectiveMeta: insights.slice(0, 12).map((i) => ({
          comboSignature: i.comboSignature,
          generation: i.generation,
          stadiumType: i.stadiumType,
          sampleCount: i.sampleCount,
          winRatePct: Math.round((i.winCount / Math.max(1, i.sampleCount)) * 100),
          evidenceStatus: i.evidenceStatus,
        })),
      };

      const advice = await api.requestCoachAdvice(payload);
      setCoachResult(advice);

      // Persist in strictly private AI Memory
      const memId = generateSafeId('mem');
      await setDoc(doc(db, `users/${uid}/aiMemory`, memId), {
        ownerId: uid,
        focusArea: advice.focusArea.slice(0, 80),
        recommendation: `${advice.summary}\n• ${advice.trainingDrills.join('\n• ')}`.slice(0, 2400),
        strengths: advice.strengths.join(', ').slice(0, 500),
        weaknesses: advice.weaknesses.join(', ').slice(0, 500),
        sourceContext: 'coach',
        createdAt: serverTimestamp(),
      });
      await onRefresh();
    } catch (err) {
      setCoachError(err instanceof Error ? err.message : 'No se pudo consultar al entrenador IA.');
    } finally {
      setCoachLoading(false);
    }
  }

  function speakText(text: string) {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'es-ES';
    utterance.rate = 1.0;
    window.speechSynthesis.speak(utterance);
  }

  function startDictation(setter: (val: string) => void, current: string) {
    const SpeechRec =
      (window as unknown as { SpeechRecognition?: new () => { lang: string; onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void; start: () => void } }).SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => { lang: string; onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void; start: () => void } }).webkitSpeechRecognition;
    if (!SpeechRec) return;
    const rec = new SpeechRec();
    rec.lang = 'es-ES';
    rec.onresult = (e) => {
      const spoken = e.results?.[0]?.[0]?.transcript || '';
      if (spoken) setter(`${current ? `${current} ` : ''}${spoken}`);
    };
    rec.start();
  }

  async function handleSaveLog(e: React.FormEvent) {
    e.preventDefault();
    if (logTitle.trim().length < 2) return;
    setLogFeedback(null);

    const canContribute =
      Boolean(settings?.allowCollectiveLearning) &&
      shareAnonymized &&
      sessionType === 'combate' &&
      (outcome === 'victoria' || outcome === 'derrota') &&
      logCombo.trim().length >= 2;

    const logId = generateSafeId('log');
    const path = `users/${uid}/trainingLogs/${logId}`;
    try {
      await setDoc(doc(db, path), {
        ownerId: uid,
        sessionType,
        title: logTitle.trim().slice(0, 80),
        generation: logGen,
        comboSignature: logCombo.trim().slice(0, 160),
        opponentCombo: logOpponent.trim().slice(0, 160),
        stadiumType: logStadium.slice(0, 64),
        outcome,
        finishType,
        observations: observations.trim().slice(0, 600),
        contributedAnonymously: canContribute,
        createdAt: serverTimestamp(),
      });

      // Anonymized aggregate update — ZERO user identifiers sent to collectiveKnowledge
      if (canContribute) {
        const cleanSig = logCombo.trim().slice(0, 120);
        const safeKey = `ck-${logGen.toLowerCase()}-${cleanSig
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '')
          .slice(0, 64)}`;
        const ckRef = doc(db, 'collectiveKnowledge', safeKey);
        const existingSnap = await getDoc(ckRef);

        if (existingSnap.exists()) {
          await updateDoc(ckRef, {
            sampleCount: increment(1),
            winCount: increment(outcome === 'victoria' ? 1 : 0),
            burstCount: increment(finishType === 'burst' ? 1 : 0),
            overCount: increment(finishType === 'over' ? 1 : 0),
            xtremeCount: increment(finishType === 'xtreme' ? 1 : 0),
            spinCount: increment(finishType === 'spin' ? 1 : 0),
            updatedAt: serverTimestamp(),
          });
        } else {
          await setDoc(ckRef, {
            comboSignature: cleanSig,
            generation: logGen,
            stadiumType: logStadium.slice(0, 64),
            sampleCount: 1,
            winCount: outcome === 'victoria' ? 1 : 0,
            burstCount: finishType === 'burst' ? 1 : 0,
            overCount: finishType === 'over' ? 1 : 0,
            xtremeCount: finishType === 'xtreme' ? 1 : 0,
            spinCount: finishType === 'spin' ? 1 : 0,
            evidenceStatus: 'observacion',
            updatedAt: serverTimestamp(),
          });
        }
        setLogFeedback('Sesión guardada en privado y estadística anónima añadida al aprendizaje colectivo.');
      } else {
        setLogFeedback('Sesión guardada exclusivamente en tu historial privado.');
      }

      setLogTitle('');
      setObservations('');
      await onRefresh();
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  }

  async function deleteLog(id: string) {
    const path = `users/${uid}/trainingLogs/${id}`;
    try {
      await deleteDoc(doc(db, path));
      await onRefresh();
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
  }

  async function handleAnalyzeVideo() {
    if (videoObs.trim().length < 4) {
      setVideoError('Describe qué ocurrió en el lanzamiento o prueba.');
      return;
    }
    setVideoLoading(true);
    setVideoError(null);
    try {
      const res = await api.analyzeVideoNotes({
        observations: videoObs.trim(),
        generation: logGen,
        comboSignature: videoCombo.trim() || 'Combo X',
        stadiumType: logStadium,
        imageBase64: videoFrame?.base64,
        imageMimeType: videoFrame?.mimeType,
      });
      setVideoResult(res);

      await setDoc(doc(db, `users/${uid}/aiMemory`, generateSafeId('mem')), {
        ownerId: uid,
        focusArea: res.focusArea.slice(0, 80),
        recommendation: `${res.technicalFeedback}\nEjercicio: ${res.drillSuggestion}`.slice(0, 2400),
        sourceContext: 'video',
        createdAt: serverTimestamp(),
      });
      await onRefresh();
    } catch (err) {
      setVideoError(err instanceof Error ? err.message : 'No se pudo analizar la prueba.');
    } finally {
      setVideoLoading(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
            Entrenamiento e inteligencia artificial personal
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Recomendaciones adaptadas solo a tus datos autorizados, historial deportivo, analizador técnico y voz.
          </p>
        </div>
        <div className="flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800 rounded-lg self-start overflow-x-auto">
          {[
            { id: 'coach', label: 'Entrenador IA', icon: BrainCircuit },
            { id: 'logs', label: 'Registro', icon: Activity },
            { id: 'video', label: 'Analizador', icon: Video },
            { id: 'events', label: 'Torneos y noticias', icon: Newspaper },
          ].map((t) => {
            const Icon = t.icon;
            const active = subTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setSubTab(t.id as TrainingSubTab)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {t.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Personalized AI Coach */}
      {subTab === 'coach' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                  Plan personalizado de entrenador IA
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Personalización IA: {settings?.allowPersonalizedAI ? 'Autorizada' : 'Desactivada'} ·{' '}
                  Memoria privada: {aiMemory.length} registros
                </p>
              </div>
              <button
                type="button"
                disabled={coachLoading}
                onClick={handleAskCoach}
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium rounded-lg bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white whitespace-nowrap shrink-0"
              >
                {coachLoading && <Loader2 className="w-4 h-4 animate-spin" />}
                Generar plan adaptado
              </button>
            </div>

            {coachError && (
              <p className="text-sm text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 rounded-lg p-3">
                {coachError}
              </p>
            )}

            {coachResult ? (
              <div className="space-y-4 border-t border-slate-200 dark:border-slate-800 pt-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-xs text-slate-500 dark:text-slate-400">Área de enfoque</p>
                    <h3 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                      {coachResult.focusArea}
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      speakText(`${coachResult.focusArea}. ${coachResult.summary}`)
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700"
                  >
                    <Volume2 className="w-3.5 h-3.5" />
                    Escuchar
                  </button>
                </div>
                <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                  {coachResult.summary}
                </p>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
                  <div className="space-y-2">
                    <p className="font-semibold text-slate-900 dark:text-slate-100">
                      Combos recomendados para tus piezas
                    </p>
                    <ul className="space-y-1 text-slate-600 dark:text-slate-300 list-disc pl-5">
                      {coachResult.recommendedCombos.map((c, idx) => (
                        <li key={idx}>{c}</li>
                      ))}
                    </ul>
                  </div>
                  <div className="space-y-2">
                    <p className="font-semibold text-slate-900 dark:text-slate-100">
                      Ejercicios de entrenamiento
                    </p>
                    <ul className="space-y-1 text-slate-600 dark:text-slate-300 list-disc pl-5">
                      {coachResult.trainingDrills.map((d, idx) => (
                        <li key={idx}>{d}</li>
                      ))}
                    </ul>
                  </div>
                  <div className="space-y-2">
                    <p className="font-semibold text-slate-900 dark:text-slate-100">Fortalezas</p>
                    <ul className="space-y-1 text-slate-600 dark:text-slate-300 list-disc pl-5">
                      {coachResult.strengths.map((s, idx) => (
                        <li key={idx}>{s}</li>
                      ))}
                    </ul>
                  </div>
                  <div className="space-y-2">
                    <p className="font-semibold text-slate-900 dark:text-slate-100">
                      Aspectos a reforzar
                    </p>
                    <ul className="space-y-1 text-slate-600 dark:text-slate-300 list-disc pl-5">
                      {coachResult.weaknesses.map((w, idx) => (
                        <li key={idx}>{w}</li>
                      ))}
                    </ul>
                  </div>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 border-t border-slate-100 dark:border-slate-800 pt-3">
                  Base de evidencia: {coachResult.evidenceNote}
                </p>
              </div>
            ) : (
              <p className="text-sm text-slate-500 dark:text-slate-400 py-8 text-center border-t border-slate-100 dark:border-slate-800">
                Pulsa &ldquo;Generar plan adaptado&rdquo; para que la IA analice tu nivel, piezas, combos privados y objetivos sin revelar datos de otros jugadores.
              </p>
            )}
          </div>

          <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              Tu memoria deportiva privada
            </h2>
            {aiMemory.length === 0 ? (
              <p className="text-sm text-slate-500 dark:text-slate-400 py-6">
                Aquí se guardarán tus recomendaciones anteriores y análisis de progreso, accesibles únicamente por ti.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-96 overflow-y-auto">
                {aiMemory.map((m) => (
                  <div key={m.id} className="py-3 space-y-1">
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {m.sourceContext} · {formatFirestoreDate(m.createdAt)}
                    </p>
                    <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                      {m.focusArea}
                    </p>
                    <p className="text-xs text-slate-600 dark:text-slate-300 whitespace-pre-line">
                      {m.recommendation}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Training Logs & Stats */}
      {subTab === 'logs' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={handleSaveLog}
            className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4 self-start"
          >
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              Registrar sesión o combate
            </h2>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 space-y-1">
              Título de sesión
              <input
                type="text"
                maxLength={80}
                value={logTitle}
                onChange={(e) => setLogTitle(e.target.value)}
                placeholder="Ej. Práctica Xtreme contra resistencia"
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 space-y-1">
                Tipo
                <select
                  value={sessionType}
                  onChange={(e) => setSessionType(e.target.value as TrainingLog['sessionType'])}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="combate">Combate</option>
                  <option value="fisico">Entrenamiento físico</option>
                  <option value="teorico">Entrenamiento teórico</option>
                  <option value="video">Análisis de video</option>
                  <option value="experimento">Experimento</option>
                </select>
              </label>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 space-y-1">
                Generación
                <select
                  value={logGen}
                  onChange={(e) => setLogGen(e.target.value as Generation)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="X">Beyblade X</option>
                  <option value="Burst">Burst</option>
                  <option value="Metal">Metal</option>
                  <option value="Plastic">Plastic</option>
                </select>
              </label>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 space-y-1">
                Tu combo
                <input
                  value={logCombo}
                  onChange={(e) => setLogCombo(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </label>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 space-y-1">
                Combo rival (opcional)
                <input
                  value={logOpponent}
                  onChange={(e) => setLogOpponent(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </label>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 space-y-1">
                Resultado
                <select
                  value={outcome}
                  onChange={(e) => setOutcome(e.target.value as TrainingLog['outcome'])}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="victoria">Victoria</option>
                  <option value="derrota">Derrota</option>
                  <option value="empate">Empate</option>
                  <option value="practica">Solo práctica</option>
                </select>
              </label>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 space-y-1">
                Finalización
                <select
                  value={finishType}
                  onChange={(e) => setFinishType(e.target.value as TrainingLog['finishType'])}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="xtreme">Xtreme Finish</option>
                  <option value="over">Over Finish</option>
                  <option value="burst">Burst Finish</option>
                  <option value="spin">Spin Finish</option>
                  <option value="none">No aplica</option>
                </select>
              </label>
            </div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 space-y-1">
              Estadio
              <select
                value={logStadium}
                onChange={(e) => setLogStadium(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                {DEFAULT_STADIUMS.map((s) => (
                  <option key={s.name} value={s.name}>{s.name}</option>
                ))}
              </select>
            </label>
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  Observaciones (privadas)
                </span>
                <button
                  type="button"
                  onClick={() => startDictation(setObservations, observations)}
                  className="inline-flex items-center gap-1 text-xs text-blue-700 dark:text-blue-400 hover:underline"
                >
                  <Mic className="w-3.5 h-3.5" /> Dictar
                </button>
              </div>
              <textarea
                rows={2}
                maxLength={600}
                value={observations}
                onChange={(e) => setObservations(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
            <label className="flex items-start gap-2 text-xs text-slate-600 dark:text-slate-300">
              <input
                type="checkbox"
                className="mt-0.5"
                disabled={!settings?.allowCollectiveLearning}
                checked={Boolean(settings?.allowCollectiveLearning && shareAnonymized)}
                onChange={(e) => setShareAnonymized(e.target.checked)}
              />
              <span>
                Contribuir estadística agregada anónima al aprendizaje colectivo (nunca se publica tu nombre ni este registro).
                {!settings?.allowCollectiveLearning ? ' Activa el permiso en Mi Perfil.' : ''}
              </span>
            </label>
            <button
              type="submit"
              className="w-full px-4 py-2.5 text-sm font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white"
            >
              Guardar registro
            </button>
            {logFeedback && (
              <p className="text-xs text-emerald-700 dark:text-emerald-300">{logFeedback}</p>
            )}
          </form>

          <div className="lg:col-span-7 space-y-6">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-3">
              <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                Distribución personal de finales
              </h2>
              <div className="h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={finishChartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#334155" opacity={0.2} />
                    <XAxis dataKey="tipo" tick={{ fontSize: 12 }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
                    <Tooltip />
                    <Bar dataKey="cantidad" fill="#1d4ed8" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
              <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                Historial privado ({logs.length})
              </h2>
              {logs.length === 0 ? (
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  Aún no hay sesiones registradas.
                </p>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-80 overflow-y-auto">
                  {logs.map((l) => (
                    <div key={l.id} className="py-3 flex items-start justify-between gap-3">
                      <div className="space-y-0.5">
                        <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                          {l.title}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          {l.sessionType} · {l.outcome} · {l.finishType} · {formatFirestoreDate(l.createdAt)}
                        </p>
                        {l.observations && (
                          <p className="text-xs text-slate-600 dark:text-slate-300">{l.observations}</p>
                        )}
                      </div>
                      <button
                        type="button"
                        aria-label="Eliminar registro"
                        onClick={() => deleteLog(l.id)}
                        className="text-slate-400 hover:text-red-600 p-1"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Video & Launch Frame Analyzer */}
      {subTab === 'video' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
          <div className="space-y-1">
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              Analizador técnico de lanzamientos y fotogramas
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Describe el comportamiento o sube un fotograma de tu estadio para recibir ajustes de ángulo, riel Xtreme y estamina.
            </p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 space-y-1">
              Combo probado
              <input
                value={videoCombo}
                onChange={(e) => setVideoCombo(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </label>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 space-y-1">
              Fotograma opcional (solo estadio/Beyblade)
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (!f) return;
                  try {
                    const comp = await compressImageForModeration(f, 720, 0.78);
                    setVideoFrame(comp);
                  } catch (err) {
                    setVideoError(err instanceof Error ? err.message : 'Error al procesar imagen.');
                  }
                }}
                className="w-full text-xs mt-1"
              />
            </label>
          </div>
          <textarea
            rows={3}
            value={videoObs}
            onChange={(e) => setVideoObs(e.target.value)}
            placeholder="Ej. Al lanzar con inclinación fuerte a la derecha, entra muy rápido al riel pero rebota hacia el bolsillo propio..."
            className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
          />
          <button
            type="button"
            disabled={videoLoading}
            onClick={handleAnalyzeVideo}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white disabled:opacity-50"
          >
            {videoLoading && <Loader2 className="w-4 h-4 animate-spin" />}
            Analizar técnica con IA
          </button>
          {videoError && <p className="text-sm text-red-600 dark:text-red-400">{videoError}</p>}
          {videoResult && (
            <div className="border-t border-slate-200 dark:border-slate-800 pt-4 space-y-3 text-sm">
              <h3 className="font-semibold text-slate-900 dark:text-slate-100">
                {videoResult.focusArea}
              </h3>
              <p className="text-slate-700 dark:text-slate-300">{videoResult.technicalFeedback}</p>
              <ul className="list-disc pl-5 text-slate-600 dark:text-slate-300 space-y-1">
                {videoResult.adjustments.map((a, i) => (
                  <li key={i}>{a}</li>
                ))}
              </ul>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Ejercicio recomendado: {videoResult.drillSuggestion}
              </p>
            </div>
          )}
        </div>
      )}

      {/* Tournaments & News */}
      {subTab === 'events' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              Calendario de torneos
            </h2>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {TOURNAMENTS_FEED.map((t) => (
                <div key={t.title} className="py-3.5 space-y-1">
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {t.dateLabel} · Gen {t.generation} · {t.format}
                  </p>
                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {t.title}
                  </p>
                  <p className="text-xs text-slate-600 dark:text-slate-300">{t.notes}</p>
                </div>
              ))}
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              Noticias y metodología BEYLAB X
            </h2>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {NEWS_FEED.map((n) => (
                <div key={n.title} className="py-3.5 space-y-1">
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {n.category} · {n.dateLabel}
                  </p>
                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {n.title}
                  </p>
                  <p className="text-xs text-slate-600 dark:text-slate-300">{n.summary}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
