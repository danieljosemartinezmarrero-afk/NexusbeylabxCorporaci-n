import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  Database,
  Dumbbell,
  ExternalLink,
  HardDrive,
  Loader2,
  RefreshCw,
  Search,
  Send,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { api } from '../lib/api';
import { upsertVerifiedCatalogPartFromChat } from '../lib/catalogPersistence';
import type {
  ChatCatalogUpdate,
  ChatMessage,
  ChatPersona,
  ChatSessionState,
  ChatStorageConsent,
  PrivateCombo,
  PublicProfile,
} from '../types/beylab';

interface AssistantChatViewProps {
  uid: string;
  profile: PublicProfile | null;
  combos: PrivateCombo[];
  onOpenCatalog: () => void;
}

const TEMP_CLEAR_MESSAGES = 8; // Full sharpness without device storage before consistency begins dropping
const TEMP_MAX_CONTEXT_TURNS = 6; // Context window when local memory is NOT enabled
const STORED_MAX_CONTEXT_TURNS = 20; // Richer context window when local memory IS enabled
const STORAGE_BUDGET_BYTES = 1_500_000; // ~1.5 MB soft cap per assistant inside device localStorage

const PLAY_STYLES = [
  'Ataque explosivo',
  'Resistencia y precisión',
  'Defensa y estabilidad',
  'Equilibrio versátil',
] as const;

function getStorageKey(uid: string, persona: ChatPersona): string {
  return `beylab_ai_chat_v1:${uid}:${persona}`;
}

function getConsentKey(uid: string, persona: ChatPersona): string {
  return `beylab_ai_chat_consent_v1:${uid}:${persona}`;
}

function estimateBytes(value: unknown): number {
  try {
    return new Blob([JSON.stringify(value)]).size;
  } catch {
    return JSON.stringify(value).length * 2;
  }
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function makeMessageId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function buildInitialGreeting(persona: ChatPersona): ChatMessage {
  const now = new Date().toISOString();
  if (persona === 'beyblade') {
    return {
      id: `greet-bey-${Date.now()}`,
      role: 'assistant',
      createdAtIso: now,
      text: '¡Hola! Soy BEYLAB AI, tu asistente personal de Beyblade. Podemos conversar sin límite sobre combos, física del estadio, contra-picks y técnica de lanzamiento. Además, cuando me lo pidas (o detecte una pieza nueva), investigo fuentes confiables para actualizar el catálogo — si una pieza todavía no tiene estadísticas confirmadas por varias fuentes, la añado como "Sin estadísticas" para no inventar datos.',
    };
  }
  return {
    id: `greet-fit-${Date.now()}`,
    role: 'assistant',
    createdAtIso: now,
    text: '¡Hola! Soy BEYLAB FIT, tu entrenador físico independiente para Beyblade. Me enfoco en fuerza de agarre, potencia de tirón, control de muñeca, estabilidad del core, reflejos y cuidado articular según tu estilo de juego. Elige tu estilo arriba o cuéntame cómo juegas y armamos tu plan.',
  };
}

function createEmptySession(persona: ChatPersona, consent: ChatStorageConsent): ChatSessionState {
  return {
    messages: [buildInitialGreeting(persona)],
    memorySummary: '',
    storageConsent: consent,
    storageFullWarned: false,
  };
}

function loadSavedSession(uid: string, persona: ChatPersona): ChatSessionState {
  try {
    const savedConsent = (localStorage.getItem(getConsentKey(uid, persona)) || 'unknown') as ChatStorageConsent;
    const consent: ChatStorageConsent =
      savedConsent === 'granted' || savedConsent === 'declined' ? savedConsent : 'unknown';
    if (consent === 'granted') {
      const raw = localStorage.getItem(getStorageKey(uid, persona));
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<ChatSessionState>;
        if (Array.isArray(parsed.messages) && parsed.messages.length > 0) {
          return {
            messages: parsed.messages,
            memorySummary: typeof parsed.memorySummary === 'string' ? parsed.memorySummary : '',
            storageConsent: 'granted',
            storageFullWarned: Boolean(parsed.storageFullWarned),
          };
        }
      }
    }
    return createEmptySession(persona, consent);
  } catch {
    return createEmptySession(persona, 'unknown');
  }
}

function summarizeDroppedMessages(dropped: ChatMessage[], existingSummary: string): string {
  const highlights = dropped
    .filter((m) => m.role === 'user')
    .slice(-4)
    .map((m) => m.text.trim().slice(0, 90))
    .filter(Boolean);
  if (highlights.length === 0) return existingSummary.slice(0, 1200);
  const appended = highlights.join(' | ');
  const combined = existingSummary ? `${existingSummary} · ${appended}` : appended;
  return combined.slice(-1200);
}

function getBlurClassForMessage(
  index: number,
  total: number,
  storageConsent: ChatStorageConsent,
  storageRatio: number
): string {
  const ageFromNewest = total - 1 - index;
  if (ageFromNewest <= 2) return '';

  // When storage is granted AND still has healthy headroom, everything stays crystal sharp
  if (storageConsent === 'granted' && storageRatio < 0.9) {
    return '';
  }

  // If device memory is almost full, softly blur oldest messages to show real pressure
  if (storageConsent === 'granted' && storageRatio >= 0.9) {
    if (ageFromNewest >= 16) return 'blur-[2.5px] opacity-65 select-none';
    if (ageFromNewest >= 10) return 'blur-[1.2px] opacity-80';
    return '';
  }

  // Temporary memory mode (consent unknown or declined): progressive blur once past limit
  if (total <= TEMP_CLEAR_MESSAGES) return '';
  const overflow = total - TEMP_CLEAR_MESSAGES;
  if (ageFromNewest >= TEMP_CLEAR_MESSAGES + 2 || (overflow >= 6 && ageFromNewest >= 5)) {
    return 'blur-[2.8px] opacity-60 transition-all duration-300';
  }
  if (ageFromNewest >= TEMP_CLEAR_MESSAGES - 2) {
    return 'blur-[1.5px] opacity-75 transition-all duration-300';
  }
  if (ageFromNewest >= TEMP_CLEAR_MESSAGES - 4 && overflow >= 3) {
    return 'blur-[0.6px] opacity-90 transition-all duration-300';
  }
  return '';
}

function computeConsistencyPct(
  messageCount: number,
  storageConsent: ChatStorageConsent,
  storageRatio: number
): number {
  if (storageConsent === 'granted') {
    if (storageRatio < 0.9) return 100;
    return Math.max(35, Math.round(100 - (storageRatio - 0.9) * 500));
  }
  if (messageCount <= TEMP_CLEAR_MESSAGES) return 100;
  const overflow = messageCount - TEMP_CLEAR_MESSAGES;
  return Math.max(22, Math.round(100 - overflow * 9));
}

export function AssistantChatView({
  uid,
  profile,
  combos,
  onOpenCatalog,
}: AssistantChatViewProps) {
  const [activePersona, setActivePersona] = useState<ChatPersona>('beyblade');
  const [beySession, setBeySession] = useState<ChatSessionState>(() =>
    loadSavedSession(uid, 'beyblade')
  );
  const [fitSession, setFitSession] = useState<ChatSessionState>(() =>
    loadSavedSession(uid, 'fitness')
  );

  const [beyInput, setBeyInput] = useState('');
  const [fitInput, setFitInput] = useState('');
  const [sendingPersona, setSendingPersona] = useState<ChatPersona | null>(null);
  const [errorByPersona, setErrorByPersona] = useState<Record<ChatPersona, string | null>>({
    beyblade: null,
    fitness: null,
  });
  const [forceCatalogSearchNext, setForceCatalogSearchNext] = useState(false);
  const [playStyle, setPlayStyle] = useState<(typeof PLAY_STYLES)[number]>('Ataque explosivo');
  const [deviceQuotaText, setDeviceQuotaText] = useState<string | null>(null);

  const scrollEndRef = useRef<HTMLDivElement | null>(null);

  // Check real browser/phone storage quota when available
  useEffect(() => {
    if (typeof navigator !== 'undefined' && navigator.storage?.estimate) {
      navigator.storage
        .estimate()
        .then((est) => {
          if (typeof est.usage === 'number' && typeof est.quota === 'number' && est.quota > 0) {
            setDeviceQuotaText(`${formatBytes(est.usage)} / ${formatBytes(est.quota)}`);
          }
        })
        .catch(() => {
          // Ignore browsers that block estimate()
        });
    }
  }, [beySession.storageConsent, fitSession.storageConsent]);

  const currentSession = activePersona === 'beyblade' ? beySession : fitSession;
  const setCurrentSession = useCallback(
    (updater: (prev: ChatSessionState) => ChatSessionState) => {
      if (activePersona === 'beyblade') {
        setBeySession(updater);
      } else {
        setFitSession(updater);
      }
    },
    [activePersona]
  );

  const persistSessionIfAllowed = useCallback(
    (persona: ChatPersona, next: ChatSessionState): ChatSessionState => {
      if (next.storageConsent !== 'granted') return next;
      const bytes = estimateBytes(next);
      if (bytes > STORAGE_BUDGET_BYTES) {
        return { ...next, storageFullWarned: true };
      }
      try {
        localStorage.setItem(getConsentKey(uid, persona), 'granted');
        localStorage.setItem(getStorageKey(uid, persona), JSON.stringify(next));
        return { ...next, storageFullWarned: false };
      } catch {
        return { ...next, storageFullWarned: true };
      }
    },
    [uid]
  );

  const currentBytes = useMemo(() => estimateBytes(currentSession), [currentSession]);
  const storageRatio = currentBytes / STORAGE_BUDGET_BYTES;
  const consistencyPct = computeConsistencyPct(
    currentSession.messages.length,
    currentSession.storageConsent,
    storageRatio
  );

  const shouldShowConsentPrompt =
    (currentSession.storageConsent === 'unknown' && consistencyPct < 82) ||
    (currentSession.storageConsent === 'granted' && Boolean(currentSession.storageFullWarned));

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [activePersona, currentSession.messages.length, sendingPersona]);

  const handleGrantStorage = () => {
    const persona = activePersona;
    setCurrentSession((prev) => {
      const updated: ChatSessionState = {
        ...prev,
        storageConsent: 'granted',
        storageFullWarned: false,
      };
      return persistSessionIfAllowed(persona, updated);
    });
  };

  const handleDeclineStorage = () => {
    const persona = activePersona;
    try {
      localStorage.setItem(getConsentKey(uid, persona), 'declined');
      localStorage.removeItem(getStorageKey(uid, persona));
    } catch {
      // Ignore
    }
    setCurrentSession((prev) => ({
      ...prev,
      storageConsent: 'declined',
      storageFullWarned: false,
    }));
  };

  const handleClearChat = () => {
    const persona = activePersona;
    try {
      localStorage.removeItem(getStorageKey(uid, persona));
    } catch {
      // Ignore
    }
    const fresh = createEmptySession(persona, currentSession.storageConsent);
    if (persona === 'beyblade') {
      setBeySession(fresh);
    } else {
      setFitSession(fresh);
    }
    setErrorByPersona((prev) => ({ ...prev, [persona]: null }));
  };

  const handleFreeDeviceMemory = () => {
    const persona = activePersona;
    try {
      localStorage.removeItem(getStorageKey(uid, persona));
      localStorage.setItem(getConsentKey(uid, persona), 'unknown');
    } catch {
      // Ignore
    }
    const fresh = createEmptySession(persona, 'unknown');
    if (persona === 'beyblade') {
      setBeySession(fresh);
    } else {
      setFitSession(fresh);
    }
  };

  const sendMessage = async (overrideText?: string, forceSearch = false) => {
    const persona = activePersona;
    const raw = (overrideText ?? (persona === 'beyblade' ? beyInput : fitInput)).trim();
    if (!raw || sendingPersona !== null) return;

    const sessionSnapshot = persona === 'beyblade' ? beySession : fitSession;
    const userMsg: ChatMessage = {
      id: makeMessageId('user'),
      role: 'user',
      text: raw,
      createdAtIso: new Date().toISOString(),
    };

    const withUser: ChatSessionState = {
      ...sessionSnapshot,
      messages: [...sessionSnapshot.messages, userMsg],
    };

    const savedWithUser = persistSessionIfAllowed(persona, withUser);
    if (persona === 'beyblade') {
      setBeySession(savedWithUser);
      if (overrideText === undefined) setBeyInput('');
    } else {
      setFitSession(savedWithUser);
      if (overrideText === undefined) setFitInput('');
    }

    setErrorByPersona((prev) => ({ ...prev, [persona]: null }));
    setSendingPersona(persona);

    const maxTurns =
      sessionSnapshot.storageConsent === 'granted' && storageRatio < 0.9
        ? STORED_MAX_CONTEXT_TURNS
        : TEMP_MAX_CONTEXT_TURNS;

    const priorMessages = sessionSnapshot.messages;
    const droppedCount = Math.max(0, priorMessages.length - maxTurns);
    const historyWindow = priorMessages.slice(-maxTurns).map((m) => ({
      role: m.role,
      text: m.text.slice(0, 1200),
    }));

    const nextSummary =
      sessionSnapshot.storageConsent === 'granted' && droppedCount > 0
        ? summarizeDroppedMessages(
            priorMessages.slice(0, droppedCount),
            sessionSnapshot.memorySummary
          )
        : '';

    const memoryDegraded =
      droppedCount > 0 &&
      (sessionSnapshot.storageConsent !== 'granted' || Boolean(savedWithUser.storageFullWarned));

    try {
      if (persona === 'beyblade') {
        const useForceSearch = forceSearch || forceCatalogSearchNext;
        setForceCatalogSearchNext(false);

        const res = await api.chatBeyblade({
          message: raw,
          history: historyWindow,
          memorySummary: nextSummary,
          memoryDegraded,
          droppedCount,
          forceCatalogSearch: useForceSearch,
          playerContext: {
            playerLevel: profile?.experienceLevel || 'intermedio',
            preferredGeneration: profile?.preferredGeneration || 'X',
            sportsGoals: profile?.sportsGoals || '',
            knownCombos: combos.map((c) => `${c.blade} ${c.ratchet}${c.bit}`),
          },
        });

        let appliedUpdates: ChatCatalogUpdate[] = [];
        if (res.catalogUpdates && res.catalogUpdates.length > 0) {
          appliedUpdates = await Promise.all(
            res.catalogUpdates.map((item) => upsertVerifiedCatalogPartFromChat(item))
          );
        }

        const aiMsg: ChatMessage = {
          id: makeMessageId('ai'),
          role: 'assistant',
          text: res.replyText,
          createdAtIso: new Date().toISOString(),
          sources: res.sources,
          catalogUpdates: appliedUpdates,
          usedWebSearch: res.usedWebSearch,
          memoryDegraded,
        };

        setBeySession((prev) =>
          persistSessionIfAllowed('beyblade', {
            ...prev,
            memorySummary: nextSummary || prev.memorySummary,
            messages: [...prev.messages, aiMsg],
          })
        );
      } else {
        const res = await api.chatFitness({
          message: raw,
          history: historyWindow,
          memorySummary: nextSummary,
          memoryDegraded,
          droppedCount,
          playerContext: {
            playerLevel: profile?.experienceLevel || 'intermedio',
            playStyle,
            sportsGoals: profile?.sportsGoals || '',
          },
        });

        const aiMsg: ChatMessage = {
          id: makeMessageId('ai'),
          role: 'assistant',
          text: res.replyText,
          createdAtIso: new Date().toISOString(),
          exercises: res.exercises,
          memoryDegraded,
        };

        setFitSession((prev) =>
          persistSessionIfAllowed('fitness', {
            ...prev,
            memorySummary: nextSummary || prev.memorySummary,
            messages: [...prev.messages, aiMsg],
          })
        );
      }
    } catch (err) {
      setErrorByPersona((prev) => ({
        ...prev,
        [persona]:
          err instanceof Error
            ? err.message
            : 'No se pudo obtener respuesta en este momento.',
      }));
    } finally {
      setSendingPersona(null);
    }
  };

  const quickPrompts =
    activePersona === 'beyblade'
      ? [
          { label: 'Actualizar catálogo Beyblade X', text: 'Busca las piezas más recientes de Beyblade X y actualiza el catálogo verificando si tienen estadísticas confiables.', forceSearch: true },
          { label: 'Verificar estadísticas de una pieza', text: 'Revisa fuentes confiables para confirmar estadísticas y peso real de Wizard Rod y Dran Buster.', forceSearch: true },
          { label: 'Mejor combo para estadio Xtreme', text: 'Recomiéndame 2 combos equilibrados para competir en el estadio Xtreme estándar.', forceSearch: false },
        ]
      : [
          { label: 'Rutina de 15 min para mi estilo', text: `Ármame una rutina física de 15 minutos en casa para mi estilo ${playStyle}.`, forceSearch: false },
          { label: 'Fortalecer muñeca y agarre', text: 'Qué ejercicios seguros me ayudan a mejorar la fuerza de agarre y control de muñeca al lanzar?', forceSearch: false },
          { label: 'Calentamiento antes de torneo', text: 'Dame un calentamiento rápido de 5 minutos para antes de competir y evitar molestias.', forceSearch: false },
        ];

  const inputValue = activePersona === 'beyblade' ? beyInput : fitInput;
  const setInputValue = activePersona === 'beyblade' ? setBeyInput : setFitInput;
  const activeError = errorByPersona[activePersona];

  return (
    <div className="flex flex-col h-[calc(100vh-8.5rem)] min-h-[540px] max-h-[860px] rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-sm">
      {/* Top Bar: Two Independent AI Assistants + Memory Meter */}
      <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/60 space-y-3 shrink-0">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-1 w-full sm:w-auto">
            <button
              type="button"
              onClick={() => setActivePersona('beyblade')}
              className={`flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-3.5 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                activePersona === 'beyblade'
                  ? 'bg-blue-700 text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Bot className="w-4 h-4 shrink-0" />
              Especialista Beyblade
            </button>
            <button
              type="button"
              onClick={() => setActivePersona('fitness')}
              className={`flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-3.5 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                activePersona === 'fitness'
                  ? 'bg-emerald-700 text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Dumbbell className="w-4 h-4 shrink-0" />
              Entrenador Físico
            </button>
          </div>

          <div className="flex items-center justify-between sm:justify-end gap-2">
            <div
              title={
                currentSession.storageConsent === 'granted'
                  ? 'Conversación guardada en la memoria local de tu dispositivo.'
                  : 'Memoria temporal de sesión. Activa el almacenamiento local para evitar que los mensajes antiguos se vuelvan borrosos.'
              }
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-medium border ${
                consistencyPct >= 90
                  ? 'border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                  : consistencyPct >= 65
                  ? 'border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300'
                  : 'border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300'
              }`}
            >
              <HardDrive className="w-3.5 h-3.5 shrink-0" />
              <span className="tabular-nums">
                {currentSession.storageConsent === 'granted'
                  ? `Memoria local · ${consistencyPct}% · ${formatBytes(currentBytes)}`
                  : `Temporal · Consistencia ${consistencyPct}%`}
              </span>
            </div>

            <button
              type="button"
              onClick={handleClearChat}
              title="Reiniciar esta conversación"
              className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Context sub-bar tailored to each independent AI */}
        {activePersona === 'beyblade' ? (
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              <Database className="w-3.5 h-3.5 text-blue-700 dark:text-blue-400" />
              Actualiza piezas del catálogo con fuentes confiables (sin inventar estadísticas).
            </span>
            <button
              type="button"
              onClick={onOpenCatalog}
              className="text-blue-700 dark:text-blue-400 font-semibold hover:underline"
            >
              Ver catálogo universal →
            </button>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2 text-[11px]">
            <span className="text-slate-600 dark:text-slate-400 font-medium">Tu estilo de juego:</span>
            <select
              value={playStyle}
              onChange={(e) => setPlayStyle(e.target.value as (typeof PLAY_STYLES)[number])}
              className="px-2 py-1 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium"
            >
              {PLAY_STYLES.map((style) => (
                <option key={style} value={style}>
                  {style}
                </option>
              ))}
            </select>
            <span className="text-slate-500 dark:text-slate-400">
              Chat e historial independientes del Especialista Beyblade.
            </span>
          </div>
        )}
      </div>

      {/* Explicit Memory Expansion Prompt (Phone/Device Storage Consent) */}
      {shouldShowConsentPrompt && (
        <div className="px-4 py-3 border-b border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/50 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0">
          <div className="flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-200">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
            <div className="space-y-0.5">
              <p className="font-semibold">
                {currentSession.storageFullWarned
                  ? 'La memoria local de tu dispositivo para este chat está casi llena.'
                  : 'Este chat está perdiendo consistencia de memoria.'}
              </p>
              <p className="text-amber-800 dark:text-amber-300">
                {currentSession.storageFullWarned
                  ? `Uso actual: ${formatBytes(currentBytes)}${deviceQuotaText ? ` (dispositivo: ${deviceQuotaText})` : ''}. Los mensajes más antiguos empezarán a volverse borrosos hasta liberar espacio.`
                  : '¿Permites usar la memoria de tu celular o dispositivo para guardar esta conversación y quitar lo borroso hasta que el espacio se llene?'}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {currentSession.storageFullWarned ? (
              <button
                type="button"
                onClick={handleFreeDeviceMemory}
                className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-amber-700 hover:bg-amber-800 text-white"
              >
                Liberar espacio
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={handleGrantStorage}
                  className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-blue-700 hover:bg-blue-800 text-white"
                >
                  Usar memoria del dispositivo
                </button>
                <button
                  type="button"
                  onClick={handleDeclineStorage}
                  className="px-3 py-1.5 text-xs font-medium rounded-lg border border-amber-400 dark:border-amber-700 text-amber-900 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-900/40"
                >
                  No, seguir sin guardar
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {/* Subtle opt-in toggle if user previously declined */}
      {currentSession.storageConsent === 'declined' && (
        <div className="px-4 py-1.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/40 flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400 shrink-0">
          <span>
            Sigues conversando sin guardar en el dispositivo; los mensajes antiguos se irán volviendo borrosos y perdiendo contexto.
          </span>
          <button
            type="button"
            onClick={handleGrantStorage}
            className="text-blue-700 dark:text-blue-400 font-semibold hover:underline whitespace-nowrap shrink-0"
          >
            Activar memoria
          </button>
        </div>
      )}

      {/* Scrollable Message Thread */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4 bg-slate-50/40 dark:bg-slate-950/20">
        {currentSession.messages.map((msg, idx) => {
          const isUser = msg.role === 'user';
          const blurClass = getBlurClassForMessage(
            idx,
            currentSession.messages.length,
            currentSession.storageConsent,
            storageRatio
          );
          const timeLabel = new Date(msg.createdAtIso).toLocaleTimeString('es-ES', {
            hour: '2-digit',
            minute: '2-digit',
          });

          return (
            <div
              key={msg.id}
              className={`flex flex-col ${isUser ? 'items-end' : 'items-start'} ${blurClass}`}
            >
              <div
                className={`max-w-[88%] sm:max-w-[78%] rounded-2xl px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap shadow-xs ${
                  isUser
                    ? activePersona === 'beyblade'
                      ? 'bg-blue-700 text-white rounded-br-md'
                      : 'bg-emerald-700 text-white rounded-br-md'
                    : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-100 rounded-bl-md'
                }`}
              >
                {!isUser && (
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold mb-1 text-slate-500 dark:text-slate-400">
                    {activePersona === 'beyblade' ? (
                      <>
                        <Sparkles className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                        <span>BEYLAB AI · Beyblade</span>
                      </>
                    ) : (
                      <>
                        <Dumbbell className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                        <span>BEYLAB FIT · Físico</span>
                      </>
                    )}
                    {msg.usedWebSearch && (
                      <span className="ml-1 inline-flex items-center gap-1 text-blue-700 dark:text-blue-400">
                        <Search className="w-3 h-3" />
                        Fuentes web
                      </span>
                    )}
                  </div>
                )}

                <div>{msg.text}</div>

                {/* Inline Catalog Updates returned by Beyblade Specialist */}
                {msg.catalogUpdates && msg.catalogUpdates.length > 0 && (
                  <div className="mt-3 space-y-2 border-t border-slate-200 dark:border-slate-800 pt-2.5">
                    <p className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                      Actualizaciones del catálogo universal
                    </p>
                    {msg.catalogUpdates.map((item) => {
                      const hasVerifiedStats = item.statsStatus === 'disponibles' && item.officialStats;
                      return (
                        <div
                          key={item.id}
                          className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950/70 p-2.5 text-xs space-y-1.5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-semibold text-slate-900 dark:text-slate-100">
                              {item.name} · {item.generation} ({item.category})
                            </span>
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold ${
                                hasVerifiedStats
                                  ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300'
                                  : 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                              }`}
                            >
                              {hasVerifiedStats ? (
                                <>
                                  <CheckCircle2 className="w-3 h-3" />
                                  Estadísticas verificadas
                                </>
                              ) : (
                                <>
                                  <RefreshCw className="w-3 h-3" />
                                  Sin estadísticas
                                </>
                              )}
                            </span>
                          </div>
                          {hasVerifiedStats && item.officialStats && (
                            <div className="grid grid-cols-4 gap-1.5 text-[11px] tabular-nums text-slate-700 dark:text-slate-300">
                              <span>ATQ: {item.officialStats.attack ?? '—'}</span>
                              <span>DEF: {item.officialStats.defense ?? '—'}</span>
                              <span>EST: {item.officialStats.stability ?? '—'}</span>
                              <span>RES: {item.officialStats.stamina ?? '—'}</span>
                            </div>
                          )}
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            {item.appliedMessage ||
                              (hasVerifiedStats
                                ? `Respaldado por ${item.trustedSourceCount} fuentes.`
                                : 'Sin estadísticas 100% generadas hasta confirmar varias fuentes confiables.')}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Inline Exercise Cards returned by Physical Trainer */}
                {msg.exercises && msg.exercises.length > 0 && (
                  <div className="mt-3 space-y-2 border-t border-slate-200 dark:border-slate-800 pt-2.5">
                    <p className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                      Rutina sugerida ({playStyle})
                    </p>
                    <div className="space-y-1.5">
                      {msg.exercises.map((ex, i) => (
                        <div
                          key={`${ex.name}-${i}`}
                          className="rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50/70 dark:bg-emerald-950/40 p-2 text-xs"
                        >
                          <div className="flex items-center justify-between gap-2 font-semibold text-slate-900 dark:text-slate-100">
                            <span>{ex.name}</span>
                            <span className="text-[11px] text-emerald-700 dark:text-emerald-300 tabular-nums shrink-0">
                              {ex.setsReps}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5">
                            {ex.purpose}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Grounded Source Links */}
                {msg.sources && msg.sources.length > 0 && (
                  <div className="mt-2.5 flex flex-wrap gap-1.5 border-t border-slate-200 dark:border-slate-800 pt-2">
                    {msg.sources.slice(0, 4).map((src) => (
                      <a
                        key={src.url}
                        href={src.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] text-blue-700 dark:text-blue-300 hover:underline max-w-[200px] truncate"
                      >
                        <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                        <span className="truncate">{src.title || src.url.replace(/^https?:\/\//, '')}</span>
                      </a>
                    ))}
                  </div>
                )}
              </div>

              <span className="text-[10px] text-slate-400 dark:text-slate-500 mt-1 px-1 tabular-nums">
                {timeLabel}
                {msg.memoryDegraded ? ' · memoria parcial' : ''}
              </span>
            </div>
          );
        })}

        {sendingPersona === activePersona && (
          <div className="flex items-start">
            <div className="rounded-2xl rounded-bl-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-4 py-3 text-xs text-slate-500 dark:text-slate-400 flex items-center gap-2">
              <Loader2 className={`w-4 h-4 animate-spin ${activePersona === 'beyblade' ? 'text-blue-700' : 'text-emerald-700'}`} />
              <span>
                {activePersona === 'beyblade'
                  ? 'Pensando y verificando fuentes de Beyblade...'
                  : 'Preparando tu guía física personalizada...'}
              </span>
            </div>
          </div>
        )}

        <div ref={scrollEndRef} />
      </div>

      {/* Composer + Quick Suggestions */}
      <div className="p-3 sm:p-4 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-2.5 shrink-0">
        <div className="flex gap-1.5 overflow-x-auto pb-0.5">
          {quickPrompts.map((qp) => (
            <button
              key={qp.label}
              type="button"
              disabled={sendingPersona !== null}
              onClick={() => void sendMessage(qp.text, qp.forceSearch)}
              className="px-2.5 py-1 text-[11px] font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              {qp.label}
            </button>
          ))}
        </div>

        {activeError && (
          <div
            role="alert"
            className="rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/50 px-3 py-1.5 text-xs text-red-700 dark:text-red-300"
          >
            {activeError}
          </div>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void sendMessage();
          }}
          className="flex items-end gap-2"
        >
          {activePersona === 'beyblade' && (
            <button
              type="button"
              title="Activar búsqueda web verificada para actualizar catálogo en este mensaje"
              onClick={() => setForceCatalogSearchNext((v) => !v)}
              className={`p-2.5 rounded-lg border transition-colors shrink-0 ${
                forceCatalogSearchNext
                  ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/70 text-blue-700 dark:text-blue-300'
                  : 'border-slate-300 dark:border-slate-700 text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-100'
              }`}
            >
              <Search className="w-4 h-4" />
            </button>
          )}
          <textarea
            rows={1}
            value={inputValue}
            onChange={(e) => setInputValue(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void sendMessage();
              }
            }}
            placeholder={
              activePersona === 'beyblade'
                ? 'Pregunta sobre combos, técnica o pide actualizar el catálogo...'
                : `Pregunta sobre ejercicios para tu estilo (${playStyle})...`
            }
            className="flex-1 resize-none rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-sm leading-snug max-h-28"
          />
          <button
            type="submit"
            disabled={sendingPersona !== null || !inputValue.trim()}
            className={`inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-lg text-sm font-semibold text-white transition-colors shrink-0 disabled:opacity-50 ${
              activePersona === 'beyblade'
                ? 'bg-blue-700 hover:bg-blue-800'
                : 'bg-emerald-700 hover:bg-emerald-800'
            }`}
          >
            <Send className="w-4 h-4" />
            <span className="hidden sm:inline">Enviar</span>
          </button>
        </form>
        {forceCatalogSearchNext && activePersona === 'beyblade' && (
          <p className="text-[11px] text-blue-700 dark:text-blue-400">
            Búsqueda web activa para este mensaje: se verificarán fuentes confiables y se actualizará el catálogo si hay piezas nuevas.
          </p>
        )}
      </div>
    </div>
  );
}
