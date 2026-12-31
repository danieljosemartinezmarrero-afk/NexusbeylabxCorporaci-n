import crypto from 'node:crypto';

export interface DiscoveredCatalogItem {
  id: string;
  name: string;
  category: 'Blade' | 'Ratchet' | 'Bit' | 'Bey' | 'Launcher' | 'Stadium' | 'Accessory';
  generation: 'X' | 'Burst' | 'Metal' | 'Plastic';
  compatibilitySystem: string;
  archetype: 'Ataque' | 'Defensa' | 'Resistencia' | 'Equilibrio' | 'Sin clasificar';
  weightG: number | null;
  releaseInfo: string;
  manufacturer: string;
  variantLabel: string;
  notes: string;
  statsStatus: 'en_proceso' | 'disponibles';
  evidenceLevel:
    | 'sin_datos_suficientes'
    | 'datos_iniciales'
    | 'datos_experimentales'
    | 'respaldado_multiples_pruebas'
    | 'alta_confianza';
  sampleCount: number;
  conditionsNote: string;
  variabilityNote: string;
  lastUpdatedIso: string;
  verificationStatus: 'confirmado_oficial' | 'fuente_verificable' | 'pendiente_verificacion';
  sourceUrls: string[];
  officialStats: {
    attack?: number | null;
    defense?: number | null;
    stability?: number | null;
    stamina?: number | null;
    spinDurationSec?: number | null;
    mobility?: number | null;
    control?: number | null;
    consistency?: number | null;
    collisionBehavior?: string;
  } | null;
  experimentalStats: null;
  realStats: null;
  aiEstimateStats: null;
  duplicateFlag: boolean;
  contradictionFlag: boolean;
  outlierIgnoredCount: number;
  isCommunityAdded: boolean;
}

export interface CatalogDiscoveryJob {
  jobId: string;
  ownerUid: string;
  status: 'running' | 'completed' | 'failed';
  startedAtIso: string;
  completedAtIso?: string;
  fromCache?: boolean;
  error?: string;
  discoveredCount?: number;
  sources?: Array<{ url: string; title?: string }>;
  honestyNote?: string;
  items?: DiscoveredCatalogItem[];
}

const jobsById = new Map<string, CatalogDiscoveryJob>();
const latestJobByUser = new Map<string, string>();
const MAX_JOBS = 80;

function trimJobs() {
  while (jobsById.size > MAX_JOBS) {
    const oldest = jobsById.keys().next().value;
    if (!oldest) break;
    jobsById.delete(oldest);
  }
}

export function createCatalogJob(ownerUid: string): CatalogDiscoveryJob {
  trimJobs();
  const job: CatalogDiscoveryJob = {
    jobId: `cat-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`,
    ownerUid,
    status: 'running',
    startedAtIso: new Date().toISOString(),
  };
  jobsById.set(job.jobId, job);
  latestJobByUser.set(ownerUid, job.jobId);
  return job;
}

export function completeCatalogJob(
  jobId: string,
  payload: {
    items: DiscoveredCatalogItem[];
    sources: Array<{ url: string; title?: string }>;
    honestyNote: string;
    fromCache: boolean;
  }
): CatalogDiscoveryJob | null {
  const job = jobsById.get(jobId);
  if (!job) return null;
  job.status = 'completed';
  job.completedAtIso = new Date().toISOString();
  job.fromCache = payload.fromCache;
  job.items = payload.items;
  job.discoveredCount = payload.items.length;
  job.sources = payload.sources;
  job.honestyNote = payload.honestyNote;
  return job;
}

export function failCatalogJob(jobId: string, error: string): CatalogDiscoveryJob | null {
  const job = jobsById.get(jobId);
  if (!job) return null;
  job.status = 'failed';
  job.completedAtIso = new Date().toISOString();
  job.error = error;
  return job;
}

export function getCatalogJobForUser(ownerUid: string, jobId: string): CatalogDiscoveryJob | null {
  const job = jobsById.get(jobId);
  if (!job || job.ownerUid !== ownerUid) return null;
  return job;
}

export function getLatestCatalogJobForUser(ownerUid: string): CatalogDiscoveryJob | null {
  const jobId = latestJobByUser.get(ownerUid);
  if (!jobId) return null;
  return getCatalogJobForUser(ownerUid, jobId);
}
