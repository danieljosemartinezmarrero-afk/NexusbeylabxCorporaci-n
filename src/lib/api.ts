import { auth } from './firebase';

async function getBearerHeaders(): Promise<Record<string, string>> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Debes iniciar sesión para realizar esta operación.');
  }
  const token = await user.getIdToken();
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
  };
}

async function postJson<T>(url: string, body: unknown): Promise<T> {
  const headers = await getBearerHeaders();
  const res = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `Error del servidor (${res.status}).`);
  }
  return data;
}

export interface ModerationApiResult {
  status: 'approved' | 'pending' | 'rejected' | 'needs_review';
  confidence: number;
  safeForMinors: boolean;
  generalReason: string;
  flags: string[];
  isOffTopic?: boolean;
  piiDetected?: boolean;
  fingerprint?: string;
}

export interface EncryptedEnvelope {
  ciphertext: string;
  iv: string;
  tag: string;
  alg: 'aes-256-gcm';
}

export interface CoachAdviceResponse {
  focusArea: string;
  summary: string;
  recommendedCombos: string[];
  trainingDrills: string[];
  launchTips: string[];
  strengths: string[];
  weaknesses: string[];
  evidenceNote: string;
}

export interface LearningSynthesisResponse {
  evidenceStatus:
    | 'observacion'
    | 'hipotesis'
    | 'conclusion_respaldada'
    | 'contradictorio'
    | 'desactualizado';
  synthesis: string;
  keyPatterns: string[];
  contradictionsDetected: string;
  recommendedNextTests: string[];
}

export interface VideoAnalysisResponse {
  focusArea: string;
  technicalFeedback: string;
  adjustments: string[];
  drillSuggestion: string;
}

export interface TeamCoachAdviceResponse {
  focusArea: string;
  summary: string;
  complementarity: string[];
  collectiveWeaknesses: string[];
  groupDrills: string[];
  roleAssignments: string[];
  matchupStrategies: string[];
  tournamentReadinessNote: string;
  dataBasisNote: string;
}

async function getJson<T>(url: string): Promise<T> {
  const headers = await getBearerHeaders();
  const res = await fetch(url, { method: 'GET', headers });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `Error del servidor (${res.status}).`);
  }
  return data;
}

export interface SimulatorJobResponse {
  job: {
    jobId: string;
    status: 'running' | 'completed' | 'failed';
    startedAtIso: string;
    completedAtIso?: string;
    error?: string;
    result?: {
      simulation: import('../types/beylab').BattleSimulationResult;
      quota: import('../types/beylab').SimulatorQuotaSnapshot;
      requestEcho: {
        comboA: string;
        launchAngleA: 'recto' | 'inclinado';
        launcherSideA: 'izquierdo' | 'derecho';
        comboB: string;
        launchAngleB: 'recto' | 'inclinado';
        launcherSideB: 'izquierdo' | 'derecho';
      };
    };
  } | null;
  quota: import('../types/beylab').SimulatorQuotaSnapshot;
}

export const api = {
  moderateImage(imageBase64: string, mimeType: 'image/jpeg' | 'image/png' | 'image/webp', context: 'avatar' | 'forum') {
    return postJson<ModerationApiResult>('/api/moderate/image', { imageBase64, mimeType, context });
  },
  moderateText(params: { title?: string; content: string; category?: string; kind: 'post' | 'reply' }) {
    return postJson<ModerationApiResult>('/api/moderate/text', params);
  },
  encryptVault(plaintext: string) {
    return postJson<EncryptedEnvelope>('/api/crypto/encrypt', { plaintext });
  },
  decryptVault(envelope: EncryptedEnvelope) {
    return postJson<{ plaintext: string }>('/api/crypto/decrypt', envelope);
  },
  requestCoachAdvice(payload: unknown) {
    return postJson<CoachAdviceResponse>('/api/ai/coach', payload);
  },
  requestTeamCoachAdvice(payload: unknown) {
    return postJson<TeamCoachAdviceResponse>('/api/ai/team-coach', payload);
  },
  synthesizeLearning(payload: unknown) {
    return postJson<LearningSynthesisResponse>('/api/learning/synthesize', payload);
  },
  analyzeVideoNotes(payload: unknown) {
    return postJson<VideoAnalysisResponse>('/api/ai/video-notes', payload);
  },
  searchLiveTournaments(payload: unknown) {
    return postJson<import('../types/beylab').LiveSearchResponse>('/api/live/tournaments', payload);
  },
  requestTournamentTrainingPlan(payload: unknown) {
    return postJson<import('../types/beylab').TournamentTrainingPlan>('/api/live/training-plan', payload);
  },
  getSimulatorQuota() {
    return getJson<import('../types/beylab').SimulatorQuotaSnapshot>('/api/simulator/quota');
  },
  startBattleSimulation(payload: unknown) {
    return postJson<{
      jobId: string;
      status: 'running';
      quota: import('../types/beylab').SimulatorQuotaSnapshot;
    }>('/api/simulator/generate', payload);
  },
  getSimulatorJob(jobId: string) {
    return getJson<SimulatorJobResponse>(`/api/simulator/job/${encodeURIComponent(jobId)}`);
  },
  getLatestSimulatorJob() {
    return getJson<SimulatorJobResponse>('/api/simulator/latest-job');
  },
  submitSimulatorFeedback(payload: unknown) {
    return postJson<{ ok: boolean; totalSamples: number; matchRatePct: number }>(
      '/api/simulator/feedback',
      payload
    );
  },
  startCatalogDiscovery(payload: {
    generation: 'X' | 'Burst' | 'Metal' | 'Plastic' | 'todas';
    queryFocus?: string;
    knownPartNames?: string[];
    forceRefresh?: boolean;
  }) {
    return postJson<{ jobId: string; status: 'running' }>('/api/catalog/discover', payload);
  },
  getCatalogJob(jobId: string) {
    return getJson<import('../types/beylab').CatalogDiscoveryJobResponse>(
      `/api/catalog/job/${encodeURIComponent(jobId)}`
    );
  },
  getLatestCatalogJob() {
    return getJson<import('../types/beylab').CatalogDiscoveryJobResponse>(
      '/api/catalog/latest-job'
    );
  },
  chatBeyblade(payload: {
    message: string;
    history: Array<{ role: 'user' | 'assistant'; text: string }>;
    memorySummary: string;
    memoryDegraded: boolean;
    droppedCount: number;
    forceCatalogSearch: boolean;
    playerContext: {
      playerLevel: string;
      preferredGeneration: string;
      sportsGoals: string;
      knownCombos: string[];
    };
  }) {
    return postJson<{
      replyText: string;
      sources: import('../types/beylab').GroundedSourceLink[];
      catalogUpdates: import('../types/beylab').ChatCatalogUpdate[];
      usedWebSearch: boolean;
    }>('/api/chat/beyblade', payload);
  },
  chatFitness(payload: {
    message: string;
    history: Array<{ role: 'user' | 'assistant'; text: string }>;
    memorySummary: string;
    memoryDegraded: boolean;
    droppedCount: number;
    playerContext: {
      playerLevel: string;
      playStyle: string;
      sportsGoals: string;
    };
  }) {
    return postJson<{
      replyText: string;
      exercises: import('../types/beylab').ChatExerciseItem[];
    }>('/api/chat/fitness', payload);
  },
};
