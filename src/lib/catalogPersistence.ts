import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { db } from './firebase';
import type { ChatCatalogUpdate } from '../types/beylab';

function normalizeCatalogId(gen: string, name: string): string {
  return (
    `${gen}-${name}`
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 64) || `part-${Date.now()}`
  );
}

/**
 * Safely creates or updates a Beyblade part in Firestore `universalCatalog`.
 * Strict integrity policy:
 * - Parts without confirmed stats from >= 2 trusted sources are ALWAYS saved
 *   as `statsStatus: 'en_proceso'` with `officialStats: null` (no 100% AI-generated stats).
 * - Preserves existing `sampleCount`, `experimentalStats`, `realStats`, and immutable `name`/`generation`.
 */
export async function upsertVerifiedCatalogPartFromChat(
  item: ChatCatalogUpdate
): Promise<ChatCatalogUpdate> {
  const partId = normalizeCatalogId(item.generation, item.name);
  const ref = doc(db, 'universalCatalog', partId);
  const nowIso = new Date().toISOString();

  // Only allow verified official stats when backed by >= 2 distinct HTTPS sources
  const distinctUrls = Array.from(
    new Set((item.sourceUrls || []).filter((u) => /^https?:\/\//i.test(u)))
  ).slice(0, 10);

  const hasReliableSources = distinctUrls.length >= 2;
  const hasAnyMetric = Boolean(
    item.officialStats &&
      (typeof item.officialStats.attack === 'number' ||
        typeof item.officialStats.defense === 'number' ||
        typeof item.officialStats.stability === 'number' ||
        typeof item.officialStats.stamina === 'number')
  );

  const allowVerifiedStats = hasReliableSources && hasAnyMetric;

  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const existing = snap.data() as Record<string, unknown>;
      const existingUrls = Array.isArray(existing.sourceUrls)
        ? (existing.sourceUrls as string[]).filter((u) => typeof u === 'string')
        : [];
      const mergedUrls = Array.from(new Set([...existingUrls, ...distinctUrls])).slice(0, 10);
      const existingSampleCount =
        typeof existing.sampleCount === 'number' && Number.isFinite(existing.sampleCount)
          ? Math.max(0, Math.round(existing.sampleCount))
          : 0;

      const updatedStatsStatus = allowVerifiedStats
        ? 'disponibles'
        : existing.statsStatus === 'disponibles'
          ? 'disponibles'
          : 'en_proceso';

      const updatedOfficialStats = allowVerifiedStats
        ? item.officialStats
        : (existing.officialStats ?? null);

      const updatedEvidenceLevel = allowVerifiedStats
        ? mergedUrls.length >= 3
          ? 'respaldado_multiples_pruebas'
          : 'datos_iniciales'
        : typeof existing.evidenceLevel === 'string'
          ? existing.evidenceLevel
          : 'sin_datos_suficientes';

      const payload: Record<string, unknown> = {
        name: String(existing.name || item.name).slice(0, 80),
        category: existing.category || item.category,
        generation: existing.generation || item.generation,
        compatibilitySystem: String(
          existing.compatibilitySystem || item.compatibilitySystem || 'Beyblade X'
        ).slice(0, 64),
        archetype: existing.archetype || item.archetype || 'Sin clasificar',
        weightG:
          typeof item.weightG === 'number' && item.weightG > 0
            ? item.weightG
            : (existing.weightG ?? null),
        releaseInfo: String(item.releaseInfo || existing.releaseInfo || 'Por confirmar').slice(0, 120),
        manufacturer: String(existing.manufacturer || item.manufacturer || 'Por confirmar').slice(0, 64),
        variantLabel: String(existing.variantLabel || item.variantLabel || 'Estándar').slice(0, 80),
        notes: String(item.notes || existing.notes || 'Pieza en revisión de fuentes.').slice(0, 500),
        statsStatus: updatedStatsStatus,
        evidenceLevel: updatedEvidenceLevel,
        sampleCount: existingSampleCount,
        conditionsNote: String(
          existing.conditionsNote || 'Pendiente de pruebas controladas de laboratorio.'
        ).slice(0, 240),
        variabilityNote: String(
          existing.variabilityNote || 'Sin suficientes mediciones para calcular dispersión.'
        ).slice(0, 240),
        lastUpdatedIso: nowIso,
        verificationStatus: allowVerifiedStats
          ? 'fuente_verificable'
          : (existing.verificationStatus || item.verificationStatus || 'pendiente_verificacion'),
        sourceUrls: mergedUrls,
        officialStats: updatedOfficialStats,
        experimentalStats: existing.experimentalStats ?? null,
        realStats: existing.realStats ?? null,
        aiEstimateStats: null, // Never save 100% AI-generated stats as facts
        duplicateFlag: Boolean(existing.duplicateFlag),
        contradictionFlag: Boolean(existing.contradictionFlag),
        outlierIgnoredCount:
          typeof existing.outlierIgnoredCount === 'number'
            ? Math.max(0, Math.round(existing.outlierIgnoredCount))
            : 0,
        isCommunityAdded: Boolean(existing.isCommunityAdded),
        updatedAt: serverTimestamp(),
      };

      await setDoc(ref, payload);
      return {
        ...item,
        id: partId,
        statsStatus: updatedStatsStatus as 'en_proceso' | 'disponibles',
        officialStats: updatedOfficialStats as ChatCatalogUpdate['officialStats'],
        sourceUrls: mergedUrls,
        trustedSourceCount: mergedUrls.length,
        appliedStatus: allowVerifiedStats ? 'updated' : 'skipped',
        appliedMessage: allowVerifiedStats
          ? 'Estadísticas actualizadas en el catálogo con fuentes confiables.'
          : 'Ya existía en el catálogo; aún sin estadísticas confirmadas por varias fuentes.',
      };
    }

    const createPayload: Record<string, unknown> = {
      name: item.name.trim().slice(0, 80),
      category: item.category,
      generation: item.generation,
      compatibilitySystem: (item.compatibilitySystem || 'Beyblade X (BX/UX/CX)').slice(0, 64),
      archetype: item.archetype || 'Sin clasificar',
      weightG: typeof item.weightG === 'number' && item.weightG > 0 ? item.weightG : null,
      releaseInfo: (item.releaseInfo || 'Lanzamiento detectado en fuentes públicas').slice(0, 120),
      manufacturer: (item.manufacturer || 'Por confirmar').slice(0, 64),
      variantLabel: (item.variantLabel || 'Estándar').slice(0, 80),
      notes: (
        item.notes ||
        'Añadida por el Especialista IA. Sin estadísticas generadas hasta confirmar varias fuentes confiables.'
      ).slice(0, 500),
      statsStatus: allowVerifiedStats ? 'disponibles' : 'en_proceso',
      evidenceLevel: allowVerifiedStats ? 'datos_iniciales' : 'sin_datos_suficientes',
      sampleCount: 0,
      conditionsNote: allowVerifiedStats
        ? 'Datos contrastados en múltiples fuentes públicas.'
        : 'Sin estadísticas confirmadas todavía (cero estadísticas inventadas).',
      variabilityNote: allowVerifiedStats
        ? 'Pendiente de contrastar con pruebas reales de comunidad.'
        : 'Esperando confirmación de varias fuentes confiables.',
      lastUpdatedIso: nowIso,
      verificationStatus: allowVerifiedStats ? 'fuente_verificable' : item.verificationStatus,
      sourceUrls: distinctUrls,
      officialStats: allowVerifiedStats ? item.officialStats : null,
      experimentalStats: null,
      realStats: null,
      aiEstimateStats: null,
      duplicateFlag: false,
      contradictionFlag: false,
      outlierIgnoredCount: 0,
      isCommunityAdded: false,
      updatedAt: serverTimestamp(),
    };

    await setDoc(ref, createPayload);
    return {
      ...item,
      id: partId,
      statsStatus: allowVerifiedStats ? 'disponibles' : 'en_proceso',
      officialStats: allowVerifiedStats ? item.officialStats : null,
      sourceUrls: distinctUrls,
      trustedSourceCount: distinctUrls.length,
      appliedStatus: 'added',
      appliedMessage: allowVerifiedStats
        ? 'Nueva pieza añadida al catálogo con estadísticas verificadas.'
        : 'Nueva pieza añadida como "Sin estadísticas" hasta confirmar varias fuentes confiables.',
    };
  } catch {
    return {
      ...item,
      id: partId,
      statsStatus: allowVerifiedStats ? 'disponibles' : 'en_proceso',
      officialStats: allowVerifiedStats ? item.officialStats : null,
      sourceUrls: distinctUrls,
      trustedSourceCount: distinctUrls.length,
      appliedStatus: 'error',
      appliedMessage: 'No se pudo guardar en Firestore ahora mismo (sin conexión o sin permiso).',
    };
  }
}
