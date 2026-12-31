import fs from 'node:fs';
import path from 'node:path';

export const DAILY_SIMULATION_LIMIT = 3;

interface DailyUsageRecord {
  dateKey: string; // YYYY-MM-DD (UTC)
  used: number;
  updatedAtIso: string;
}

interface QuotaStore {
  byUid: Record<string, DailyUsageRecord>;
  calibrationNotes: Array<{
    simulationId: string;
    comboA: string;
    comboB: string;
    simulatedOutcome: string;
    realOutcome: string;
    matched: boolean;
    notes: string;
    recordedAtIso: string;
  }>;
}

export interface SimulationJobState {
  jobId: string;
  uid: string;
  status: 'running' | 'completed' | 'failed';
  startedAtIso: string;
  completedAtIso?: string;
  error?: string;
  result?: unknown;
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const STORE_PATH = path.join(DATA_DIR, 'simulator_quota.json');

const inFlightByUid = new Set<string>();
const jobsById = new Map<string, SimulationJobState>();
const latestJobByUid = new Map<string, string>();

function getUtcDateKey(): string {
  return new Date().toISOString().slice(0, 10);
}

function getNextUtcResetIso(): string {
  const now = new Date();
  const next = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1, 0, 0, 0, 0)
  );
  return next.toISOString();
}

function loadStore(): QuotaStore {
  try {
    if (!fs.existsSync(STORE_PATH)) {
      return { byUid: {}, calibrationNotes: [] };
    }
    const raw = fs.readFileSync(STORE_PATH, 'utf8');
    const parsed = JSON.parse(raw) as Partial<QuotaStore>;
    return {
      byUid: parsed.byUid && typeof parsed.byUid === 'object' ? parsed.byUid : {},
      calibrationNotes: Array.isArray(parsed.calibrationNotes)
        ? parsed.calibrationNotes.slice(-200)
        : [],
    };
  } catch {
    return { byUid: {}, calibrationNotes: [] };
  }
}

function saveStore(store: QuotaStore): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmpPath = `${STORE_PATH}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(store, null, 2), 'utf8');
  fs.renameSync(tmpPath, STORE_PATH);
}

export interface QuotaSnapshot {
  dateKey: string;
  used: number;
  remaining: number;
  limit: number;
  resetsAtIso: string;
  inFlight: boolean;
}

export function getQuotaSnapshot(uid: string): QuotaSnapshot {
  const store = loadStore();
  const today = getUtcDateKey();
  const rec = store.byUid[uid];
  const used = rec && rec.dateKey === today ? Math.min(DAILY_SIMULATION_LIMIT, rec.used) : 0;
  return {
    dateKey: today,
    used,
    remaining: Math.max(0, DAILY_SIMULATION_LIMIT - used),
    limit: DAILY_SIMULATION_LIMIT,
    resetsAtIso: getNextUtcResetIso(),
    inFlight: inFlightByUid.has(uid),
  };
}

export function tryAcquireGenerationSlot(uid: string): {
  allowed: boolean;
  reason?: string;
  quota: QuotaSnapshot;
} {
  const quota = getQuotaSnapshot(uid);
  if (inFlightByUid.has(uid)) {
    return {
      allowed: false,
      reason: 'Ya tienes una simulación en curso. Espera a que termine antes de iniciar otra.',
      quota,
    };
  }
  if (quota.remaining <= 0) {
    return {
      allowed: false,
      reason:
        'Has utilizado las tres generaciones disponibles para hoy. Podrás volver a realizar simulaciones cuando se renueve tu límite.',
      quota,
    };
  }
  inFlightByUid.add(uid);
  return { allowed: true, quota: { ...quota, inFlight: true } };
}

export function commitGenerationSuccess(uid: string): QuotaSnapshot {
  const store = loadStore();
  const today = getUtcDateKey();
  const current = store.byUid[uid];
  const used = current && current.dateKey === today ? current.used : 0;
  store.byUid[uid] = {
    dateKey: today,
    used: Math.min(DAILY_SIMULATION_LIMIT, used + 1),
    updatedAtIso: new Date().toISOString(),
  };
  saveStore(store);
  inFlightByUid.delete(uid);
  return getQuotaSnapshot(uid);
}

export function releaseGenerationOnError(uid: string): QuotaSnapshot {
  inFlightByUid.delete(uid);
  return getQuotaSnapshot(uid);
}

export function createSimulationJob(uid: string): SimulationJobState {
  const jobId = `job_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const job: SimulationJobState = {
    jobId,
    uid,
    status: 'running',
    startedAtIso: new Date().toISOString(),
  };
  jobsById.set(jobId, job);
  latestJobByUid.set(uid, jobId);
  return job;
}

export function completeSimulationJob(jobId: string, result: unknown): void {
  const job = jobsById.get(jobId);
  if (!job) return;
  job.status = 'completed';
  job.completedAtIso = new Date().toISOString();
  job.result = result;
}

export function failSimulationJob(jobId: string, error: string): void {
  const job = jobsById.get(jobId);
  if (!job) return;
  job.status = 'failed';
  job.completedAtIso = new Date().toISOString();
  job.error = error;
}

export function getSimulationJobForUser(uid: string, jobId: string): SimulationJobState | null {
  const job = jobsById.get(jobId);
  if (!job || job.uid !== uid) return null;
  return job;
}

export function getLatestSimulationJobForUser(uid: string): SimulationJobState | null {
  const jobId = latestJobByUid.get(uid);
  if (!jobId) return null;
  return jobsById.get(jobId) || null;
}

export function appendCalibrationFeedback(entry: {
  simulationId: string;
  comboA: string;
  comboB: string;
  simulatedOutcome: string;
  realOutcome: string;
  notes: string;
}): { totalSamples: number; matchRatePct: number } {
  const store = loadStore();
  const matched =
    entry.simulatedOutcome.trim().toLowerCase() === entry.realOutcome.trim().toLowerCase();
  store.calibrationNotes.push({
    simulationId: entry.simulationId.slice(0, 80),
    comboA: entry.comboA.slice(0, 100),
    comboB: entry.comboB.slice(0, 100),
    simulatedOutcome: entry.simulatedOutcome.slice(0, 48),
    realOutcome: entry.realOutcome.slice(0, 48),
    matched,
    notes: entry.notes.slice(0, 400),
    recordedAtIso: new Date().toISOString(),
  });
  if (store.calibrationNotes.length > 200) {
    store.calibrationNotes = store.calibrationNotes.slice(-200);
  }
  saveStore(store);

  const total = store.calibrationNotes.length;
  const matches = store.calibrationNotes.filter((c) => c.matched).length;
  return {
    totalSamples: total,
    matchRatePct: total > 0 ? Math.round((matches / total) * 100) : 0,
  };
}

export function getCalibrationSummaryForMatchup(comboA: string, comboB: string): string {
  const store = loadStore();
  const a = comboA.toLowerCase();
  const b = comboB.toLowerCase();
  const relevant = store.calibrationNotes.filter(
    (c) =>
      (c.comboA.toLowerCase() === a && c.comboB.toLowerCase() === b) ||
      (c.comboA.toLowerCase() === b && c.comboB.toLowerCase() === a)
  );
  if (relevant.length === 0) {
    return 'Sin registros de calibración real todavía para este enfrentamiento.';
  }
  const matches = relevant.filter((c) => c.matched).length;
  return `${relevant.length} comparación(es) con combates reales autorizados (${matches} coincidieron). Últimas notas: ${relevant
    .slice(-2)
    .map((r) => `real=${r.realOutcome} vs sim=${r.simulatedOutcome}`)
    .join('; ')}.`;
}
