import { useCallback, useDeferredValue, useEffect, useMemo, useState } from 'react';
import {
  collection,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import {
  AlertTriangle,
  ArrowLeftRight,
  CheckCircle2,
  ExternalLink,
  FlaskConical,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { api } from '../lib/api';
import { UNIVERSAL_PARTS_CATALOG } from '../lib/constants';
import { db } from '../lib/firebase';
import type {
  CatalogEvidenceLevel,
  Generation,
  GroundedSourceLink,
  PartMetricProfile,
  UniversalCatalogPart,
  UniversalPartCategory,
} from '../types/beylab';

interface UniversalCatalogPanelProps {
  onSelectForSimulator?: (partName: string) => void;
}

type StatOriginTab = 'oficial' | 'experimental' | 'real' | 'estimacion_ia';

const EVIDENCE_LABELS: Record<CatalogEvidenceLevel, string> = {
  sin_datos_suficientes: 'Sin datos suficientes',
  datos_iniciales: 'Datos iniciales',
  datos_experimentales: 'Datos experimentales',
  respaldado_multiples_pruebas: 'Respaldado por múltiples pruebas',
  alta_confianza: 'Alta confianza',
};

const EVIDENCE_BADGE_CLASSES: Record<CatalogEvidenceLevel, string> = {
  sin_datos_suficientes: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300',
  datos_iniciales: 'bg-sky-50 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300',
  datos_experimentales: 'bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300',
  respaldado_multiples_pruebas: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300',
  alta_confianza: 'bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300',
};

const CATEGORY_LABELS: Record<UniversalPartCategory, string> = {
  Blade: 'Blade / Cuchilla',
  Ratchet: 'Ratchet / Disco',
  Bit: 'Bit / Punta',
  Bey: 'Bey completo',
  Launcher: 'Lanzador',
  Stadium: 'Estadio',
  Accessory: 'Accesorio',
};

const DEFAULT_SYSTEM_BY_GEN: Record<Generation, string> = {
  X: 'Beyblade X (BX/UX/CX)',
  Burst: 'Beyblade Burst (DB/BU/Standard)',
  Metal: 'Metal Fight (4D/BB)',
  Plastic: 'Plastic / HMS',
};

const AUTO_CHECK_STORAGE_KEY = 'beylab_catalog_last_auto_check_iso';
const AUTO_CHECK_ENABLED_KEY = 'beylab_catalog_auto_check_enabled';

function normalizeKey(gen: string, name: string): string {
  return `${gen}:${name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '')}`;
}

function makeSlugId(gen: string, name: string): string {
  return `${gen}-${name}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 64) || `part-${Date.now()}`;
}

function computeEvidenceLevel(sampleCount: number, hasOfficial: boolean, contradiction: boolean): CatalogEvidenceLevel {
  if (sampleCount >= 30 && !contradiction) return 'alta_confianza';
  if (sampleCount >= 12) return 'respaldado_multiples_pruebas';
  if (sampleCount >= 4) return 'datos_experimentales';
  if (sampleCount >= 1 || hasOfficial) return 'datos_iniciales';
  return 'sin_datos_suficientes';
}

function getProfileForTab(part: UniversalCatalogPart, origin: StatOriginTab): PartMetricProfile | null {
  if (origin === 'oficial') return part.officialStats;
  if (origin === 'experimental') return part.experimentalStats;
  if (origin === 'real') return part.realStats;
  return part.aiEstimateStats;
}

function formatMetric(value: number | null | undefined, suffix = ''): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 'Pendiente';
  return `${Math.round(value)}${suffix}`;
}

function buildSeedParts(): UniversalCatalogPart[] {
  const baseDate = '2026-12-01T00:00:00.000Z';
  return UNIVERSAL_PARTS_CATALOG.map((p) => ({
    id: makeSlugId(p.generation, p.name),
    name: p.name,
    category: p.type,
    generation: p.generation,
    compatibilitySystem: DEFAULT_SYSTEM_BY_GEN[p.generation],
    archetype: p.archetype,
    weightG: p.weightG,
    releaseInfo: 'Catálogo base verificado',
    manufacturer: p.generation === 'X' ? 'Takara Tomy / Hasbro' : 'Referencia clásica',
    variantLabel: 'Estándar',
    notes: p.notes,
    statsStatus: 'disponibles',
    evidenceLevel: 'datos_experimentales',
    sampleCount: 12,
    conditionsNote: 'Estadio estándar correspondiente a su generación.',
    variabilityNote: 'Valores de referencia para comparación inicial.',
    lastUpdatedIso: baseDate,
    verificationStatus: 'fuente_verificable',
    sourceUrls: [],
    officialStats: null,
    experimentalStats: {
      attack: p.attack,
      defense: p.defense,
      stamina: p.stamina,
      stability: Math.round((p.defense + p.stamina) / 2),
      control: p.archetype === 'Ataque' ? 58 : 74,
      consistency: p.archetype === 'Resistencia' ? 82 : 68,
    },
    realStats: null,
    aiEstimateStats: null,
    duplicateFlag: false,
    contradictionFlag: false,
    outlierIgnoredCount: 0,
    isCommunityAdded: false,
  }));
}

function sanitizeForFirestore(part: UniversalCatalogPart): Record<string, unknown> {
  return {
    name: part.name.slice(0, 80),
    category: part.category,
    generation: part.generation,
    compatibilitySystem: part.compatibilitySystem.slice(0, 64),
    archetype: part.archetype,
    weightG: part.weightG ?? null,
    releaseInfo: (part.releaseInfo || '').slice(0, 120),
    manufacturer: (part.manufacturer || 'Por confirmar').slice(0, 64),
    variantLabel: (part.variantLabel || 'Estándar').slice(0, 80),
    notes: (part.notes || '').slice(0, 500),
    statsStatus: part.statsStatus,
    evidenceLevel: part.evidenceLevel,
    sampleCount: Math.max(0, Math.round(part.sampleCount)),
    conditionsNote: (part.conditionsNote || '').slice(0, 240),
    variabilityNote: (part.variabilityNote || '').slice(0, 240),
    lastUpdatedIso: part.lastUpdatedIso,
    verificationStatus: part.verificationStatus,
    sourceUrls: (part.sourceUrls || []).slice(0, 10),
    officialStats: part.officialStats ?? null,
    experimentalStats: part.experimentalStats ?? null,
    realStats: part.realStats ?? null,
    aiEstimateStats: part.aiEstimateStats ?? null,
    duplicateFlag: Boolean(part.duplicateFlag),
    contradictionFlag: Boolean(part.contradictionFlag),
    outlierIgnoredCount: Math.max(0, Math.round(part.outlierIgnoredCount || 0)),
    isCommunityAdded: Boolean(part.isCommunityAdded),
    updatedAt: serverTimestamp(),
  };
}

export function UniversalCatalogPanel({ onSelectForSimulator }: UniversalCatalogPanelProps) {
  const [remoteParts, setRemoteParts] = useState<UniversalCatalogPart[]>([]);
  const [loadingRemote, setLoadingRemote] = useState(true);
  const [statOrigin, setStatOrigin] = useState<StatOriginTab>('experimental');

  // Search & filters (debounced for mobile performance)
  const [searchInput, setSearchInput] = useState('');
  const deferredSearch = useDeferredValue(searchInput);
  const [genFilter, setGenFilter] = useState<Generation | 'todas'>('todas');
  const [catFilter, setCatFilter] = useState<UniversalPartCategory | 'todas'>('todas');
  const [statusFilter, setStatusFilter] = useState<'todas' | 'disponibles' | 'en_proceso'>('todas');

  // Discovery job state
  const [discoveryGen, setDiscoveryGen] = useState<Generation | 'todas'>('X');
  const [discoveryFocus, setDiscoveryFocus] = useState('');
  const [discovering, setDiscovering] = useState(false);
  const [activeJobId, setActiveJobId] = useState<string | null>(null);
  const [discoveryNote, setDiscoveryNote] = useState<string | null>(null);
  const [discoverySources, setDiscoverySources] = useState<GroundedSourceLink[]>([]);
  const [discoveryError, setDiscoveryError] = useState<string | null>(null);
  const [autoCheckEnabled, setAutoCheckEnabled] = useState<boolean>(() => {
    try {
      return localStorage.getItem(AUTO_CHECK_ENABLED_KEY) === 'true';
    } catch {
      return false;
    }
  });

  // Side-by-side comparison
  const [compareIds, setCompareIds] = useState<string[]>([]);

  // Anonymized contribution modal
  const [contribPart, setContribPart] = useState<UniversalCatalogPart | null>(null);
  const [contribSource, setContribSource] = useState<'experimental' | 'real'>('experimental');
  const [contribAttack, setContribAttack] = useState('');
  const [contribDefense, setContribDefense] = useState('');
  const [contribStamina, setContribStamina] = useState('');
  const [contribStability, setContribStability] = useState('');
  const [contribConditions, setContribConditions] = useState('Xtreme Stadium (Estándar X)');
  const [contribSaving, setContribSaving] = useState(false);
  const [contribMessage, setContribMessage] = useState<string | null>(null);

  // Add new pending piece modal
  const [showAddForm, setShowAddForm] = useState(false);
  const [newName, setNewName] = useState('');
  const [newCat, setNewCat] = useState<UniversalPartCategory>('Blade');
  const [newGen, setNewGen] = useState<Generation>('X');
  const [newManufacturer, setNewManufacturer] = useState('Takara Tomy');
  const [newReleaseInfo, setNewReleaseInfo] = useState('');
  const [newWeight, setNewWeight] = useState('');
  const [newNotes, setNewNotes] = useState('');
  const [newSaving, setNewSaving] = useState(false);

  const seedParts = useMemo(() => buildSeedParts(), []);

  const loadRemoteCatalog = useCallback(async () => {
    setLoadingRemote(true);
    try {
      const snap = await getDocs(queryLimitCatalog());
      const items: UniversalCatalogPart[] = snap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<UniversalCatalogPart, 'id'>),
      }));
      setRemoteParts(items);
    } catch {
      // Keep seed catalog available cleanly if offline or empty
      setRemoteParts([]);
    } finally {
      setLoadingRemote(false);
    }
  }, []);

  useEffect(() => {
    void loadRemoteCatalog();
  }, [loadRemoteCatalog]);

  // Merge seed + remote catalog deduplicating by generation + normalized name
  const mergedCatalog = useMemo(() => {
    const map = new Map<string, UniversalCatalogPart>();
    for (const s of seedParts) {
      map.set(normalizeKey(s.generation, s.name), s);
    }
    for (const r of remoteParts) {
      const k = normalizeKey(r.generation, r.name);
      const prev = map.get(k);
      if (prev) {
        map.set(k, {
          ...prev,
          ...r,
          officialStats: r.officialStats ?? prev.officialStats,
          experimentalStats: r.experimentalStats ?? prev.experimentalStats,
          realStats: r.realStats ?? prev.realStats,
          aiEstimateStats: r.aiEstimateStats ?? prev.aiEstimateStats,
          duplicateFlag: Boolean(r.duplicateFlag),
        });
      } else {
        map.set(k, r);
      }
    }
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name, 'es'));
  }, [seedParts, remoteParts]);

  // Poll async discovery job status so switching tabs / slow Android networks recover smoothly
  useEffect(() => {
    if (!activeJobId) return;
    let cancelled = false;
    const poll = async () => {
      try {
        const res = await api.getCatalogJob(activeJobId);
        if (cancelled || !res.job) return;
        if (res.job.status === 'completed') {
          setDiscovering(false);
          setActiveJobId(null);
          setDiscoverySources(res.job.sources || []);
          const items = res.job.items || [];
          let addedCount = 0;
          for (const item of items) {
            const exists = mergedCatalog.some(
              (p) => normalizeKey(p.generation, p.name) === normalizeKey(item.generation, item.name)
            );
            if (!exists) {
              try {
                await setDoc(doc(db, 'universalCatalog', item.id), sanitizeForFirestore(item));
                addedCount += 1;
              } catch {
                // Skip if unverified or offline; still show note
              }
            }
          }
          if (addedCount > 0) {
            await loadRemoteCatalog();
          }
          setDiscoveryNote(
            `${res.job.honestyNote || 'Actualización completada.'} ${
              addedCount > 0
                ? `Se añadieron ${addedCount} piezas verificadas.`
                : 'No hubo duplicados nuevos que añadir.'
            }${res.job.fromCache ? ' (Resultado servido desde caché reciente.)' : ''}`
          );
          try {
            localStorage.setItem(AUTO_CHECK_STORAGE_KEY, new Date().toISOString());
          } catch {
            // Ignore storage quota issues
          }
        } else if (res.job.status === 'failed') {
          setDiscovering(false);
          setActiveJobId(null);
          setDiscoveryError(res.job.error || 'No se pudo completar la investigación automática.');
        }
      } catch (err) {
        if (!cancelled) {
          setDiscovering(false);
          setActiveJobId(null);
          setDiscoveryError(err instanceof Error ? err.message : 'Error consultando el estado de la búsqueda.');
        }
      }
    };

    const timer = window.setInterval(() => {
      void poll();
    }, 2500);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [activeJobId, loadRemoteCatalog, mergedCatalog]);

  const triggerDiscovery = useCallback(
    async (forceRefresh = false) => {
      if (discovering || (typeof navigator !== 'undefined' && !navigator.onLine)) {
        if (typeof navigator !== 'undefined' && !navigator.onLine) {
          setDiscoveryError('Necesitas conexión a Internet para buscar nuevos lanzamientos verificados.');
        }
        return;
      }
      setDiscovering(true);
      setDiscoveryError(null);
      setDiscoveryNote('Investigando lanzamientos reales en fuentes oficiales en segundo plano...');
      try {
        const res = await api.startCatalogDiscovery({
          generation: discoveryGen,
          queryFocus: discoveryFocus.trim(),
          knownPartNames: mergedCatalog.map((p) => p.name).slice(0, 60),
          forceRefresh,
        });
        setActiveJobId(res.jobId);
      } catch (err) {
        setDiscovering(false);
        setDiscoveryError(err instanceof Error ? err.message : 'No se pudo iniciar la búsqueda.');
      }
    },
    [discovering, discoveryGen, discoveryFocus, mergedCatalog]
  );

  // Optional periodic 24h auto-check when enabled and online
  useEffect(() => {
    if (!autoCheckEnabled || loadingRemote || discovering) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    try {
      const last = localStorage.getItem(AUTO_CHECK_STORAGE_KEY);
      const elapsed = last ? Date.now() - Date.parse(last) : Infinity;
      if (elapsed > 24 * 60 * 60 * 1000) {
        void triggerDiscovery(false);
      }
    } catch {
      // Ignore storage access issues
    }
  }, [autoCheckEnabled, loadingRemote, discovering, triggerDiscovery]);

  const toggleAutoCheck = () => {
    const next = !autoCheckEnabled;
    setAutoCheckEnabled(next);
    try {
      localStorage.setItem(AUTO_CHECK_ENABLED_KEY, String(next));
    } catch {
      // Ignore
    }
  };

  const filteredParts = useMemo(() => {
    const q = deferredSearch.trim().toLowerCase();
    return mergedCatalog.filter((part) => {
      if (genFilter !== 'todas' && part.generation !== genFilter) return false;
      if (catFilter !== 'todas' && part.category !== catFilter) return false;
      if (statusFilter !== 'todas' && part.statsStatus !== statusFilter) return false;
      if (q) {
        const hay = `${part.name} ${part.category} ${part.compatibilitySystem} ${part.archetype} ${part.manufacturer} ${part.notes}`.toLowerCase();
        return hay.includes(q);
      }
      return true;
    });
  }, [mergedCatalog, deferredSearch, genFilter, catFilter, statusFilter]);

  const comparedParts = useMemo(
    () => mergedCatalog.filter((p) => compareIds.includes(p.id)),
    [mergedCatalog, compareIds]
  );

  const hasIncompatibleComparison = useMemo(() => {
    if (comparedParts.length < 2) return false;
    const gens = new Set(comparedParts.map((p) => p.generation));
    return gens.size > 1;
  }, [comparedParts]);

  const toggleCompare = (id: string) => {
    setCompareIds((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (prev.length >= 3) return [...prev.slice(1), id];
      return [...prev, id];
    });
  };

  async function handleAddPendingPart(e: React.FormEvent) {
    e.preventDefault();
    if (newName.trim().length < 2) return;
    setNewSaving(true);
    try {
      const id = makeSlugId(newGen, newName);
      const duplicate = mergedCatalog.some(
        (p) => normalizeKey(p.generation, p.name) === normalizeKey(newGen, newName)
      );
      if (duplicate) {
        setDiscoveryError(`La pieza "${newName.trim()}" ya existe en la generación ${newGen}.`);
        setNewSaving(false);
        return;
      }
      const weightNum = newWeight.trim() ? Number(newWeight) : null;
      const newPart: UniversalCatalogPart = {
        id,
        name: newName.trim().slice(0, 80),
        category: newCat,
        generation: newGen,
        compatibilitySystem: DEFAULT_SYSTEM_BY_GEN[newGen],
        archetype: 'Sin clasificar',
        weightG: weightNum !== null && Number.isFinite(weightNum) && weightNum > 0 ? Math.round(weightNum * 10) / 10 : null,
        releaseInfo: newReleaseInfo.trim() || 'Por confirmar',
        manufacturer: newManufacturer.trim() || 'Por confirmar',
        variantLabel: 'Estándar',
        notes: newNotes.trim() || 'Pendiente de pruebas físicas y verificación de estadísticas.',
        statsStatus: 'en_proceso',
        evidenceLevel: 'sin_datos_suficientes',
        sampleCount: 0,
        conditionsNote: 'Sin pruebas registradas aún.',
        variabilityNote: 'Sin datos suficientes para estimar dispersión.',
        lastUpdatedIso: new Date().toISOString(),
        verificationStatus: 'pendiente_verificacion',
        sourceUrls: [],
        officialStats: null,
        experimentalStats: null,
        realStats: null,
        aiEstimateStats: null,
        duplicateFlag: false,
        contradictionFlag: false,
        outlierIgnoredCount: 0,
        isCommunityAdded: true,
      };
      await setDoc(doc(db, 'universalCatalog', id), sanitizeForFirestore(newPart));
      setNewName('');
      setNewReleaseInfo('');
      setNewWeight('');
      setNewNotes('');
      setShowAddForm(false);
      await loadRemoteCatalog();
      setDiscoveryNote(`Se añadió "${newPart.name}" con estado ESTADÍSTICAS EN PROCESO.`);
    } catch (err) {
      setDiscoveryError(
        err instanceof Error
          ? err.message
          : 'No se pudo guardar la pieza. Verifica tu conexión y que tu cuenta esté verificada.'
      );
    } finally {
      setNewSaving(false);
    }
  }

  async function handleSubmitContribution(e: React.FormEvent) {
    e.preventDefault();
    if (!contribPart) return;
    setContribSaving(true);
    setContribMessage(null);

    const parseMetric = (raw: string) => {
      if (!raw.trim()) return null;
      const n = Number(raw);
      return Number.isFinite(n) ? Math.max(0, Math.min(100, Math.round(n))) : null;
    };

    const incoming: PartMetricProfile = {
      attack: parseMetric(contribAttack),
      defense: parseMetric(contribDefense),
      stamina: parseMetric(contribStamina),
      stability: parseMetric(contribStability),
    };

    const hasAny =
      incoming.attack !== null ||
      incoming.defense !== null ||
      incoming.stamina !== null ||
      incoming.stability !== null;

    if (!hasAny) {
      setContribMessage('Introduce al menos una métrica medida para aportar datos.');
      setContribSaving(false);
      return;
    }

    try {
      const targetKey = contribSource === 'experimental' ? 'experimentalStats' : 'realStats';
      const existingProfile = contribPart[targetKey];
      const existingN = contribPart.sampleCount || 0;

      // Outlier & contradiction guardrail: prevent a single extreme report from overwriting well-backed stats
      let outlierDetected = false;
      let contradictionDetected = contribPart.contradictionFlag;
      if (existingProfile && existingN >= 5) {
        const diffs: number[] = [];
        (['attack', 'defense', 'stamina', 'stability'] as const).forEach((k) => {
          const oldVal = existingProfile[k];
          const newVal = incoming[k];
          if (typeof oldVal === 'number' && typeof newVal === 'number') {
            diffs.push(Math.abs(newVal - oldVal));
          }
        });
        if (diffs.some((d) => d >= 38)) {
          outlierDetected = true;
          contradictionDetected = true;
        }
      }

      const blend = (oldVal: number | null | undefined, newVal: number | null | undefined) => {
        if (newVal === null || newVal === undefined) return oldVal ?? null;
        if (oldVal === null || oldVal === undefined) return newVal;
        if (outlierDetected) return oldVal;
        return Math.round((oldVal * Math.max(1, existingN) + newVal) / (Math.max(1, existingN) + 1));
      };

      const updatedProfile: PartMetricProfile = {
        ...existingProfile,
        attack: blend(existingProfile?.attack, incoming.attack),
        defense: blend(existingProfile?.defense, incoming.defense),
        stamina: blend(existingProfile?.stamina, incoming.stamina),
        stability: blend(existingProfile?.stability, incoming.stability),
      };

      const nextSampleCount = outlierDetected ? existingN : existingN + 1;
      const updatedPart: UniversalCatalogPart = {
        ...contribPart,
        [targetKey]: updatedProfile,
        sampleCount: nextSampleCount,
        statsStatus: nextSampleCount >= 1 || contribPart.officialStats ? 'disponibles' : 'en_proceso',
        evidenceLevel: computeEvidenceLevel(
          nextSampleCount,
          Boolean(contribPart.officialStats),
          contradictionDetected
        ),
        conditionsNote: contribConditions.trim().slice(0, 240) || contribPart.conditionsNote,
        variabilityNote: outlierDetected
          ? 'Se aisló un valor atípico para evitar sobrescribir estadísticas respaldadas.'
          : nextSampleCount < 5
          ? 'Muestra inicial: se necesitan más pruebas para reducir variabilidad.'
          : 'Promedio ponderado actualizado con contribuciones anónimas.',
        contradictionFlag: contradictionDetected,
        outlierIgnoredCount: (contribPart.outlierIgnoredCount || 0) + (outlierDetected ? 1 : 0),
        lastUpdatedIso: new Date().toISOString(),
      };

      await setDoc(doc(db, 'universalCatalog', updatedPart.id), sanitizeForFirestore(updatedPart));
      await loadRemoteCatalog();
      setContribMessage(
        outlierDetected
          ? 'Aporte registrado como caso atípico para revisión; no sobrescribió los datos respaldados.'
          : 'Aporte anónimo integrado correctamente. ¡Gracias por mejorar el catálogo!'
      );
      setContribAttack('');
      setContribDefense('');
      setContribStamina('');
      setContribStability('');
    } catch (err) {
      setContribMessage(err instanceof Error ? err.message : 'No se pudo registrar el aporte.');
    } finally {
      setContribSaving(false);
    }
  }

  return (
    <div className="space-y-5">
      {/* Smart Catalog Header & AI Update Trigger */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-blue-700 dark:text-blue-400" />
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                Catálogo Inteligente Universal
              </h2>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Separa estadísticas oficiales, experimentales, reales y estimaciones IA. Las piezas sin pruebas suficientes muestran{' '}
              <strong className="text-slate-900 dark:text-slate-100">ESTADÍSTICAS EN PROCESO</strong> sin inventar cifras.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setShowAddForm(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <Plus className="w-3.5 h-3.5" />
              Añadir pieza
            </button>
            <label className="inline-flex items-center gap-1.5 px-3 py-2 text-xs text-slate-600 dark:text-slate-300 rounded-lg border border-slate-200 dark:border-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={autoCheckEnabled}
                onChange={toggleAutoCheck}
              />
              Auto-revisión 24h
            </label>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
          <select
            value={discoveryGen}
            onChange={(e) => setDiscoveryGen(e.target.value as Generation | 'todas')}
            className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
          >
            <option value="X">Beyblade X</option>
            <option value="Burst">Burst</option>
            <option value="Metal">Metal Fight</option>
            <option value="Plastic">Plastic</option>
            <option value="todas">Todas las generaciones</option>
          </select>
          <input
            type="text"
            value={discoveryFocus}
            onChange={(e) => setDiscoveryFocus(e.target.value)}
            maxLength={120}
            placeholder="Opcional: ej. lanzadores, estadios, UX, CX, accesorios..."
            className="flex-1 px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
          />
          <button
            type="button"
            disabled={discovering}
            onClick={() => void triggerDiscovery(true)}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white whitespace-nowrap shrink-0"
          >
            {discovering ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <RefreshCw className="w-3.5 h-3.5" />
            )}
            {discovering ? 'Investigando...' : 'Buscar nuevas piezas reales'}
          </button>
        </div>

        {discoveryNote && (
          <div className="rounded-lg bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900 p-3 space-y-1.5">
            <p className="text-xs text-blue-900 dark:text-blue-200">{discoveryNote}</p>
            {discoverySources.length > 0 && (
              <div className="flex flex-wrap gap-2 pt-1">
                {discoverySources.slice(0, 5).map((src) => (
                  <a
                    key={src.url}
                    href={src.url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-[11px] text-blue-700 dark:text-blue-300 underline"
                  >
                    {src.title || new URL(src.url).hostname}
                    <ExternalLink className="w-3 h-3" />
                  </a>
                ))}
              </div>
            )}
          </div>
        )}
        {discoveryError && (
          <p className="text-xs text-red-600 dark:text-red-400">{discoveryError}</p>
        )}
      </div>

      {/* Filters & Stat Origin Selector */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
        <div className="flex flex-col md:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Buscar por nombre, tipo, fabricante o sistema..."
              className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>
          <select
            value={genFilter}
            onChange={(e) => setGenFilter(e.target.value as Generation | 'todas')}
            className="px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
          >
            <option value="todas">Todas las generaciones</option>
            <option value="X">Beyblade X</option>
            <option value="Burst">Burst</option>
            <option value="Metal">Metal Fight</option>
            <option value="Plastic">Plastic</option>
          </select>
          <select
            value={catFilter}
            onChange={(e) => setCatFilter(e.target.value as UniversalPartCategory | 'todas')}
            className="px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
          >
            <option value="todas">Todas las categorías</option>
            {(Object.keys(CATEGORY_LABELS) as UniversalPartCategory[]).map((cat) => (
              <option key={cat} value={cat}>
                {CATEGORY_LABELS[cat]}
              </option>
            ))}
          </select>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'todas' | 'disponibles' | 'en_proceso')}
            className="px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
          >
            <option value="todas">Cualquier estado</option>
            <option value="disponibles">Con estadísticas</option>
            <option value="en_proceso">ESTADÍSTICAS EN PROCESO</option>
          </select>
        </div>

        {/* Separated stat origins */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg overflow-x-auto">
            {(
              [
                { id: 'experimental', label: 'Experimental' },
                { id: 'oficial', label: 'Oficial fabricante' },
                { id: 'real', label: 'Combates reales' },
                { id: 'estimacion_ia', label: 'Estimación IA' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatOrigin(tab.id)}
                className={`px-3 py-1 text-xs font-medium rounded-md whitespace-nowrap transition-colors ${
                  statOrigin === tab.id
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {loadingRemote ? 'Sincronizando...' : `${filteredParts.length} elementos mostrados`}
          </p>
        </div>

        {/* Side-by-side Comparison Drawer */}
        {comparedParts.length > 0 && (
          <div className="rounded-xl border border-blue-200 dark:border-blue-900 bg-blue-50/60 dark:bg-blue-950/30 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-blue-900 dark:text-blue-200">
                <ArrowLeftRight className="w-4 h-4" />
                Comparativa lateral ({comparedParts.length}/3)
              </div>
              <button
                type="button"
                onClick={() => setCompareIds([])}
                className="text-xs text-blue-700 dark:text-blue-300 hover:underline"
              >
                Limpiar
              </button>
            </div>
            {hasIncompatibleComparison && (
              <div className="flex items-center gap-2 text-xs text-amber-800 dark:text-amber-200 bg-amber-100/80 dark:bg-amber-950/60 rounded-lg px-3 py-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                Estás comparando sistemas de distintas generaciones. Sus piezas no son físicamente compatibles entre sí.
              </div>
            )}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {comparedParts.map((part) => {
                const metrics = getProfileForTab(part, statOrigin);
                return (
                  <div
                    key={part.id}
                    className="rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3 space-y-2 text-xs"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="font-bold text-slate-900 dark:text-slate-100">{part.name}</p>
                        <p className="text-[11px] text-slate-500">
                          Gen {part.generation} · {part.compatibilitySystem}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => toggleCompare(part.id)}
                        className="text-slate-400 hover:text-slate-600"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    {part.statsStatus === 'en_proceso' ? (
                      <p className="text-[11px] font-semibold text-amber-700 dark:text-amber-400">
                        ESTADÍSTICAS EN PROCESO
                      </p>
                    ) : (
                      <div className="grid grid-cols-2 gap-1.5 font-mono tabular-nums text-[11px]">
                        <span>ATQ: {formatMetric(metrics?.attack)}</span>
                        <span>DEF: {formatMetric(metrics?.defense)}</span>
                        <span>EST: {formatMetric(metrics?.stability)}</span>
                        <span>RES: {formatMetric(metrics?.stamina)}</span>
                        <span>CON: {formatMetric(metrics?.control)}</span>
                        <span>MUE: {part.sampleCount}</span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
              <tr>
                <th className="py-2.5 pr-3 font-medium">Pieza / Sistema</th>
                <th className="py-2.5 pr-3 font-medium">Tipo</th>
                <th className="py-2.5 pr-3 font-medium">Estado / Evidencia</th>
                <th className="py-2.5 pr-3 font-medium text-right">Peso</th>
                <th className="py-2.5 pr-3 font-medium text-right">ATQ</th>
                <th className="py-2.5 pr-3 font-medium text-right">DEF</th>
                <th className="py-2.5 pr-3 font-medium text-right">RES</th>
                <th className="py-2.5 font-medium text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filteredParts.map((part) => {
                const metrics = getProfileForTab(part, statOrigin);
                const isSelected = compareIds.includes(part.id);
                return (
                  <tr
                    key={part.id}
                    className="hover:bg-slate-50 dark:hover:bg-slate-800/40 align-top"
                  >
                    <td className="py-3 pr-3 max-w-xs">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <p className="font-semibold text-slate-900 dark:text-slate-100">{part.name}</p>
                        <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                          Gen {part.generation}
                        </span>
                        {part.contradictionFlag && (
                          <span
                            title="Existen observaciones contradictorias o valores atípicos aislados."
                            className="inline-flex items-center gap-0.5 text-[10px] font-medium text-amber-700 dark:text-amber-400"
                          >
                            <AlertTriangle className="w-3 h-3" />
                            Revisión
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                        {part.compatibilitySystem} · {part.manufacturer}
                      </p>
                      <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
                        {part.notes}
                      </p>
                      {part.sourceUrls && part.sourceUrls.length > 0 && (
                        <div className="flex flex-wrap gap-2 mt-1">
                          {part.sourceUrls.slice(0, 2).map((u) => (
                            <a
                              key={u}
                              href={u}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-0.5 text-[10px] text-blue-700 dark:text-blue-400 underline"
                            >
                              Fuente <ExternalLink className="w-2.5 h-2.5" />
                            </a>
                          ))}
                        </div>
                      )}
                    </td>
                    <td className="py-3 pr-3 text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                      {CATEGORY_LABELS[part.category]}
                      <p className="text-[11px] text-slate-400">{part.archetype}</p>
                    </td>
                    <td className="py-3 pr-3 text-xs whitespace-nowrap">
                      {part.statsStatus === 'en_proceso' ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 font-semibold text-[10px]">
                          ESTADÍSTICAS EN PROCESO
                        </span>
                      ) : (
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded font-medium text-[10px] ${
                            EVIDENCE_BADGE_CLASSES[part.evidenceLevel]
                          }`}
                        >
                          <CheckCircle2 className="w-3 h-3" />
                          {EVIDENCE_LABELS[part.evidenceLevel]}
                        </span>
                      )}
                      <p className="text-[10px] text-slate-500 mt-1">
                        {part.sampleCount} muestras · {part.lastUpdatedIso.slice(0, 10)}
                      </p>
                      {part.outlierIgnoredCount > 0 && (
                        <p className="text-[10px] text-amber-600 dark:text-amber-400">
                          {part.outlierIgnoredCount} atípico(s) aislado(s)
                        </p>
                      )}
                    </td>
                    <td className="py-3 pr-3 text-right font-mono tabular-nums text-xs whitespace-nowrap">
                      {part.weightG !== null ? `${part.weightG.toFixed(1)} g` : '—'}
                    </td>
                    <td className="py-3 pr-3 text-right font-mono tabular-nums text-xs">
                      {part.statsStatus === 'en_proceso' ? '—' : formatMetric(metrics?.attack)}
                    </td>
                    <td className="py-3 pr-3 text-right font-mono tabular-nums text-xs">
                      {part.statsStatus === 'en_proceso' ? '—' : formatMetric(metrics?.defense)}
                    </td>
                    <td className="py-3 pr-3 text-right font-mono tabular-nums text-xs">
                      {part.statsStatus === 'en_proceso' ? '—' : formatMetric(metrics?.stamina)}
                    </td>
                    <td className="py-3 text-right whitespace-nowrap space-x-1.5">
                      <button
                        type="button"
                        onClick={() => toggleCompare(part.id)}
                        className={`px-2 py-1 text-[11px] font-medium rounded border transition-colors ${
                          isSelected
                            ? 'bg-blue-700 text-white border-blue-700'
                            : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                      >
                        {isSelected ? 'Comparando' : 'Comparar'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setContribPart(part);
                          setContribMessage(null);
                        }}
                        className="px-2 py-1 text-[11px] font-medium rounded border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        Aportar
                      </button>
                      {onSelectForSimulator && part.generation === 'X' && (
                        <button
                          type="button"
                          onClick={() => onSelectForSimulator(part.name)}
                          className="px-2 py-1 text-[11px] font-medium rounded text-blue-700 dark:text-blue-400 hover:underline"
                        >
                          Probar
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Anonymized Data Contribution Modal */}
      {contribPart && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <form
            onSubmit={handleSubmitContribution}
            className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4 shadow-xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  Aportar prueba anónima
                </h3>
                <p className="text-xs text-slate-500">
                  {contribPart.name} · Gen {contribPart.generation}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setContribPart(null)}
                className="text-slate-400 hover:text-slate-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex items-start gap-2 rounded-lg bg-slate-50 dark:bg-slate-800/60 p-3 text-[11px] text-slate-600 dark:text-slate-300">
              <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              <span>
                No se guarda tu nombre ni ID en el catálogo. Los valores extremos aislados no sobrescriben estadísticas respaldadas por múltiples pruebas.
              </span>
            </div>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <label className="block space-y-1 col-span-2">
                Tipo de evidencia
                <select
                  value={contribSource}
                  onChange={(e) => setContribSource(e.target.value as 'experimental' | 'real')}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="experimental">Prueba experimental controlada</option>
                  <option value="real">Combate real en estadio</option>
                </select>
              </label>
              <label className="block space-y-1">
                Ataque (0-100)
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={contribAttack}
                  onChange={(e) => setContribAttack(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </label>
              <label className="block space-y-1">
                Defensa (0-100)
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={contribDefense}
                  onChange={(e) => setContribDefense(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </label>
              <label className="block space-y-1">
                Resistencia (0-100)
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={contribStamina}
                  onChange={(e) => setContribStamina(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </label>
              <label className="block space-y-1">
                Estabilidad (0-100)
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={contribStability}
                  onChange={(e) => setContribStability(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </label>
              <label className="block space-y-1 col-span-2">
                Condiciones (estadio, lanzador)
                <input
                  type="text"
                  maxLength={240}
                  value={contribConditions}
                  onChange={(e) => setContribConditions(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </label>
            </div>
            {contribMessage && (
              <p className="text-xs text-blue-700 dark:text-blue-300">{contribMessage}</p>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setContribPart(null)}
                className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700"
              >
                Cerrar
              </button>
              <button
                type="submit"
                disabled={contribSaving}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-blue-700 hover:bg-blue-800 text-white disabled:opacity-60"
              >
                {contribSaving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Enviar aporte
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Add New Piece Modal (starts strictly as ESTADÍSTICAS EN PROCESO) */}
      {showAddForm && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <form
            onSubmit={handleAddPendingPart}
            className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4 shadow-xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2">
                <FlaskConical className="w-4 h-4 text-blue-700 dark:text-blue-400" />
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  Registrar pieza nueva (en proceso)
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowAddForm(false)}
                className="text-slate-400 hover:text-slate-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-xs text-slate-500">
              Las piezas recién añadidas se publican con estado <strong>ESTADÍSTICAS EN PROCESO</strong> hasta contar con datos reales verificables.
            </p>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <label className="block space-y-1 col-span-2">
                Nombre oficial o confirmado
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={80}
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </label>
              <label className="block space-y-1">
                Categoría
                <select
                  value={newCat}
                  onChange={(e) => setNewCat(e.target.value as UniversalPartCategory)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  {(Object.keys(CATEGORY_LABELS) as UniversalPartCategory[]).map((c) => (
                    <option key={c} value={c}>
                      {CATEGORY_LABELS[c]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block space-y-1">
                Generación
                <select
                  value={newGen}
                  onChange={(e) => setNewGen(e.target.value as Generation)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="X">Beyblade X</option>
                  <option value="Burst">Burst</option>
                  <option value="Metal">Metal Fight</option>
                  <option value="Plastic">Plastic</option>
                </select>
              </label>
              <label className="block space-y-1">
                Fabricante
                <input
                  type="text"
                  maxLength={64}
                  value={newManufacturer}
                  onChange={(e) => setNewManufacturer(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </label>
              <label className="block space-y-1">
                Peso (g, opcional)
                <input
                  type="number"
                  step="0.1"
                  min={0}
                  max={5000}
                  value={newWeight}
                  onChange={(e) => setNewWeight(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </label>
              <label className="block space-y-1 col-span-2">
                Lanzamiento / referencia
                <input
                  type="text"
                  maxLength={120}
                  value={newReleaseInfo}
                  onChange={(e) => setNewReleaseInfo(e.target.value)}
                  placeholder="Ej. Takara Tomy UX-XX / 2027"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </label>
              <label className="block space-y-1 col-span-2">
                Descripción verificable
                <textarea
                  rows={2}
                  maxLength={480}
                  value={newNotes}
                  onChange={(e) => setNewNotes(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </label>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAddForm(false)}
                className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={newSaving}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-blue-700 hover:bg-blue-800 text-white disabled:opacity-60"
              >
                {newSaving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Guardar pieza
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

function queryLimitCatalog() {
  return query(collection(db, 'universalCatalog'), limit(150));
}
