import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { requireAuth, type AuthenticatedRequest } from './server/auth.ts';
import { withTtlCache } from './server/cache.ts';
import {
  completeCatalogJob,
  createCatalogJob,
  failCatalogJob,
  getCatalogJobForUser,
  getLatestCatalogJobForUser,
  type DiscoveredCatalogItem,
} from './server/catalogJobs.ts';
import {
  decryptSensitiveData,
  encryptSensitiveData,
  hashModerationFingerprint,
} from './server/crypto.ts';
import {
  analyzeVideoFrameOrNotes,
  discoverNearbyTournamentsWithSearch,
  discoverNewBeybladePartsWithSearch,
  generateBattleSimulation,
  generatePersonalizedCoachAdvice,
  generateTeamCoachAdvice,
  generateTournamentTrainingPlan,
  moderateForumTextWithAI,
  moderateImageWithAI,
  runBeybladeAssistantChat,
  runFitnessTrainerChat,
  synthesizeCollectiveKnowledge,
} from './server/gemini.ts';
import { scanTextForPiiAndSafety } from './server/piiGuard.ts';
import {
  appendCalibrationFeedback,
  commitGenerationSuccess,
  completeSimulationJob,
  createSimulationJob,
  failSimulationJob,
  getCalibrationSummaryForMatchup,
  getLatestSimulationJobForUser,
  getQuotaSnapshot,
  getSimulationJobForUser,
  releaseGenerationOnError,
  tryAcquireGenerationSlot,
} from './server/simulatorQuota.ts';

const app = express();
const PORT = Number(process.env.PORT || 3000);

app.disable('x-powered-by');
app.use(express.json({ limit: '4mb' }));

// Security headers suitable for iframe hosting (no X-Frame-Options)
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

const ImageModerationSchema = z.object({
  imageBase64: z.string().min(32).max(2_500_000),
  mimeType: z.enum(['image/jpeg', 'image/png', 'image/webp']),
  context: z.enum(['avatar', 'forum']),
});

const TextModerationSchema = z.object({
  title: z.string().max(120).optional(),
  content: z.string().min(2).max(2400),
  category: z.string().max(48).optional(),
  kind: z.enum(['post', 'reply']),
});

const EncryptSchema = z.object({
  plaintext: z.string().max(8000),
});

const DecryptSchema = z.object({
  ciphertext: z.string().min(1).max(16000),
  iv: z.string().min(1).max(128),
  tag: z.string().min(1).max(128),
  alg: z.literal('aes-256-gcm'),
});

const CoachSchema = z.object({
  playerLevel: z.string().max(32),
  preferredGeneration: z.string().max(24),
  sportsGoals: z.string().max(240),
  ownedParts: z.array(z.string().max(80)).max(60),
  privateCombos: z
    .array(
      z.object({
        name: z.string().max(64),
        generation: z.string().max(16),
        archetype: z.string().max(24),
        blade: z.string().max(64),
        ratchet: z.string().max(48),
        bit: z.string().max(48),
        wins: z.number().int().min(0),
        losses: z.number().int().min(0),
      })
    )
    .max(25),
  recentLogs: z
    .array(
      z.object({
        sessionType: z.string().max(24),
        outcome: z.string().max(24),
        finishType: z.string().max(24),
        stadiumType: z.string().max(64),
        observations: z.string().max(400),
      })
    )
    .max(20),
  collectiveMeta: z
    .array(
      z.object({
        comboSignature: z.string().max(160),
        generation: z.string().max(16),
        stadiumType: z.string().max(64),
        sampleCount: z.number().int().min(0),
        winRatePct: z.number().min(0).max(100),
        evidenceStatus: z.string().max(40),
      })
    )
    .max(20),
});

const LearningSynthSchema = z.object({
  comboSignature: z.string().min(2).max(160),
  generation: z.enum(['X', 'Burst', 'Metal', 'Plastic']),
  stadiumType: z.string().min(2).max(64),
  sampleCount: z.number().int().min(1).max(1_000_000),
  winCount: z.number().int().min(0).max(1_000_000),
  burstCount: z.number().int().min(0).max(1_000_000),
  overCount: z.number().int().min(0).max(1_000_000),
  xtremeCount: z.number().int().min(0).max(1_000_000),
  spinCount: z.number().int().min(0).max(1_000_000),
  existingSummaries: z.array(z.string().max(400)).max(5),
});

const VideoNotesSchema = z.object({
  observations: z.string().min(4).max(1000),
  generation: z.enum(['X', 'Burst', 'Metal', 'Plastic']),
  comboSignature: z.string().min(2).max(160),
  stadiumType: z.string().min(2).max(64),
  imageBase64: z.string().max(2_500_000).optional(),
  imageMimeType: z.enum(['image/jpeg', 'image/png', 'image/webp']).optional(),
});

const TeamCoachSchema = z.object({
  teamName: z.string().min(2).max(48),
  starterLimit: z.number().int().min(4).max(5),
  seasonLabel: z.string().max(32),
  teamStats: z.object({
    totalMatches: z.number().int().min(0),
    wins: z.number().int().min(0),
    losses: z.number().int().min(0),
    tournamentsPlayed: z.number().int().min(0),
  }),
  members: z
    .array(
      z.object({
        username: z.string().max(32),
        role: z.enum(['titular', 'suplente']),
        experienceLevel: z.string().max(24),
      })
    )
    .max(10),
  authorizedSharedItems: z
    .array(
      z.object({
        ownerUsername: z.string().max(32),
        category: z.string().max(24),
        title: z.string().max(100),
        summary: z.string().max(800),
        comboSignature: z.string().max(160).optional(),
        verifiedSource: z.string().max(24),
      })
    )
    .max(30),
  targetTournamentFormat: z.string().max(48).optional(),
});

const LiveTournamentSearchSchema = z.object({
  areaQuery: z.string().max(120).optional().default(''),
  approxLat: z.number().min(-90).max(90).optional(),
  approxLng: z.number().min(-180).max(180).optional(),
  radiusKm: z.number().int().min(5).max(5000).default(100),
  preferredTypes: z.array(z.string().max(32)).max(8).default([]),
  preferredGeneration: z.string().max(24).default('X'),
});

const TournamentTrainingPlanSchema = z.object({
  tournament: z.object({
    name: z.string().min(2).max(120),
    dateLabel: z.string().max(60),
    modality: z.string().max(64),
    generation: z.string().max(32),
    stadiumType: z.string().max(80),
    rulesSummary: z.string().max(480),
    verificationStatus: z.string().max(32),
  }),
  playerSuppliedRules: z.string().max(1200).default(''),
  playerLevel: z.string().max(32),
  sportsGoals: z.string().max(240),
  ownedParts: z.array(z.string().max(80)).max(60),
  privateCombos: z
    .array(
      z.object({
        name: z.string().max(64),
        generation: z.string().max(16),
        blade: z.string().max(64),
        ratchet: z.string().max(48),
        bit: z.string().max(48),
        archetype: z.string().max(24),
      })
    )
    .max(20),
  recentSimulations: z
    .array(
      z.object({
        comboA: z.string().max(100),
        comboB: z.string().max(100),
        outcomeLabel: z.string().max(80),
        winnerSide: z.string().max(16),
      })
    )
    .max(10)
    .default([]),
});

const SimulatorGenerateSchema = z.object({
  acceptedWarning: z.literal(true),
  comboA: z.string().min(3).max(100),
  launchAngleA: z.enum(['recto', 'inclinado']),
  launcherSideA: z.enum(['izquierdo', 'derecho']),
  comboB: z.string().min(3).max(100),
  launchAngleB: z.enum(['recto', 'inclinado']),
  launcherSideB: z.enum(['izquierdo', 'derecho']),
  seed: z.number().int().min(1).max(999999).optional(),
  tournamentContext: z.string().max(240).optional(),
});

const SimulatorFeedbackSchema = z.object({
  simulationId: z.string().min(2).max(80),
  comboA: z.string().min(2).max(100),
  comboB: z.string().min(2).max(100),
  simulatedOutcome: z.string().min(2).max(48),
  realOutcome: z.string().min(2).max(48),
  notes: z.string().max(400).default(''),
});

const CatalogDiscoverSchema = z.object({
  generation: z.enum(['X', 'Burst', 'Metal', 'Plastic', 'todas']).default('X'),
  queryFocus: z.string().max(120).optional().default(''),
  knownPartNames: z.array(z.string().max(80)).max(80).optional().default([]),
  forceRefresh: z.boolean().optional().default(false),
});

const ChatTurnSchema = z.object({
  role: z.enum(['user', 'assistant']),
  text: z.string().min(1).max(3000),
});

const BeybladeChatSchema = z.object({
  message: z.string().min(1).max(2000),
  history: z.array(ChatTurnSchema).max(30).default([]),
  memorySummary: z.string().max(1600).default(''),
  memoryDegraded: z.boolean().default(false),
  droppedCount: z.number().int().min(0).max(10000).default(0),
  forceCatalogSearch: z.boolean().default(false),
  playerContext: z.object({
    playerLevel: z.string().max(32).default('intermedio'),
    preferredGeneration: z.string().max(24).default('X'),
    sportsGoals: z.string().max(240).default(''),
    knownCombos: z.array(z.string().max(120)).max(20).default([]),
  }),
});

const FitnessChatSchema = z.object({
  message: z.string().min(1).max(2000),
  history: z.array(ChatTurnSchema).max(30).default([]),
  memorySummary: z.string().max(1600).default(''),
  memoryDegraded: z.boolean().default(false),
  droppedCount: z.number().int().min(0).max(10000).default(0),
  playerContext: z.object({
    playerLevel: z.string().max(32).default('intermedio'),
    playStyle: z.string().max(64).default('Equilibrio'),
    sportsGoals: z.string().max(240).default(''),
  }),
});

// Explicit architecture policy endpoint — confirms zero private messaging
app.get('/api/policy/safety', (_req, res) => {
  res.json({
    privateMessagingEnabled: false,
    publicCommunityOnly: true,
    encryptionAlgorithm: 'aes-256-gcm',
    minorProtectionByDesign: true,
  });
});

// Public open-interoperability discovery manifest (zero user PII)
// Allows compatible apps (e.g., Nexus IA) to discover BEYLAB X's opt-in sync protocol.
app.get(['/api/sync/manifest', '/.well-known/beylab-sync.json'], (_req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.json({
    protocol: 'beylab-sync/v1',
    appName: 'BEYLAB X',
    shortName: 'BEYLAB X',
    updateMode: 'web-auto-update',
    requiresAppStore: false,
    publicScopes: ['profile.public', 'combos.read', 'style.read', 'stats.aggregate'],
    neverShares: ['email', 'password', 'encryptedVault', 'privateMessages'],
    messageBridge: {
      broadcastChannel: 'beylab-sync-v1',
      requestEvent: 'beylab-sync:request',
      responseEvent: 'beylab-sync:payload',
    },
    compatibleExamples: ['Nexus IA'],
  });
});

app.post('/api/moderate/image', requireAuth, async (req: AuthenticatedRequest, res) => {
  const parsed = ImageModerationSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Formato de imagen inválido o demasiado grande.' });
    return;
  }

  try {
    const cleanBase64 = parsed.data.imageBase64.replace(/^data:image\/[a-zA-Z]+;base64,/, '');
    const result = await moderateImageWithAI(
      cleanBase64,
      parsed.data.mimeType,
      parsed.data.context
    );
    const fingerprint = hashModerationFingerprint(`${req.user!.uid}:${Date.now()}:${parsed.data.context}`);
    res.json({ ...result, fingerprint });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Error en moderación de imagen.';
    res.status(502).json({ error: msg });
  }
});

app.post('/api/moderate/text', requireAuth, async (req: AuthenticatedRequest, res) => {
  const parsed = TextModerationSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'El texto no cumple con la longitud permitida.' });
    return;
  }

  // Layer 1: Deterministic PII, credentials & anti-private-messaging guardrail
  const combined = `${parsed.data.title || ''}\n${parsed.data.content}`;
  const piiScan = scanTextForPiiAndSafety(combined);
  if (piiScan.blocked) {
    res.json({
      status: 'rejected',
      confidence: 0.99,
      safeForMinors: !piiScan.flags.includes('riesgo_seguridad_menores'),
      isOffTopic: false,
      piiDetected: true,
      generalReason: piiScan.reason,
      flags: piiScan.flags,
    });
    return;
  }

  try {
    // Layer 2: Gemini AI semantic moderation (distinguishes healthy debate from abuse)
    const aiResult = await moderateForumTextWithAI(parsed.data);
    if (piiScan.needsReview && aiResult.status === 'approved') {
      res.json({
        ...aiResult,
        status: 'needs_review',
        generalReason: piiScan.reason,
        flags: [...aiResult.flags, ...piiScan.flags],
      });
      return;
    }
    res.json(aiResult);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Error en moderación de contenido.';
    res.status(502).json({ error: msg });
  }
});

app.post('/api/crypto/encrypt', requireAuth, (req: AuthenticatedRequest, res) => {
  const parsed = EncryptSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Datos inválidos para cifrado.' });
    return;
  }
  try {
    const envelope = encryptSensitiveData(parsed.data.plaintext, req.user!.uid);
    res.json(envelope);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Error al cifrar la información.';
    res.status(500).json({ error: msg });
  }
});

app.post('/api/crypto/decrypt', requireAuth, (req: AuthenticatedRequest, res) => {
  const parsed = DecryptSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Formato de sobre cifrado inválido.' });
    return;
  }
  try {
    const plaintext = decryptSensitiveData(parsed.data, req.user!.uid);
    res.json({ plaintext });
  } catch {
    res.status(400).json({
      error:
        'No se pudieron descifrar estos datos privados con tu cuenta actual o la clave de cifrado cambió.',
    });
  }
});

app.post('/api/ai/coach', requireAuth, async (req: AuthenticatedRequest, res) => {
  const parsed = CoachSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Contexto de entrenamiento inválido.' });
    return;
  }
  try {
    const advice = await generatePersonalizedCoachAdvice(parsed.data);
    res.json(advice);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Error al consultar al entrenador IA.';
    res.status(502).json({ error: msg });
  }
});

app.post('/api/learning/synthesize', requireAuth, async (req: AuthenticatedRequest, res) => {
  const parsed = LearningSynthSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Datos agregados inválidos.' });
    return;
  }
  try {
    const synthesis = await synthesizeCollectiveKnowledge(parsed.data);
    res.json(synthesis);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Error al sintetizar conocimiento colectivo.';
    res.status(502).json({ error: msg });
  }
});

app.post('/api/ai/video-notes', requireAuth, async (req: AuthenticatedRequest, res) => {
  const parsed = VideoNotesSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Datos de análisis técnico inválidos.' });
    return;
  }
  try {
    const cleanImage = parsed.data.imageBase64
      ? parsed.data.imageBase64.replace(/^data:image\/[a-zA-Z]+;base64,/, '')
      : undefined;
    const analysis = await analyzeVideoFrameOrNotes({
      observations: parsed.data.observations,
      generation: parsed.data.generation,
      comboSignature: parsed.data.comboSignature,
      stadiumType: parsed.data.stadiumType,
      imageBase64: cleanImage,
      imageMimeType: parsed.data.imageMimeType,
    });
    res.json(analysis);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Error al analizar las notas técnicas.';
    res.status(502).json({ error: msg });
  }
});

app.post('/api/ai/team-coach', requireAuth, async (req: AuthenticatedRequest, res) => {
  const parsed = TeamCoachSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Datos de entrenamiento grupal inválidos.' });
    return;
  }
  try {
    const advice = await generateTeamCoachAdvice(parsed.data);
    res.json(advice);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Error al generar estrategia de equipo.';
    res.status(502).json({ error: msg });
  }
});

// BEYLAB X LIVE: Grounded real-world nearby tournament search (never stores exact coordinates)
app.post('/api/live/tournaments', requireAuth, async (req: AuthenticatedRequest, res) => {
  const parsed = LiveTournamentSearchSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Parámetros de búsqueda de torneos inválidos.' });
    return;
  }
  const hasArea = parsed.data.areaQuery.trim().length >= 2;
  const hasCoords =
    typeof parsed.data.approxLat === 'number' && typeof parsed.data.approxLng === 'number';
  if (!hasArea && !hasCoords) {
    res.status(400).json({
      error: 'Activa tu ubicación voluntariamente o escribe una ciudad/región para buscar torneos.',
    });
    return;
  }
  try {
    // Coarsen coordinates to ~1km precision so exact home location is never forwarded or logged
    const approxLat = hasCoords ? Math.round(parsed.data.approxLat! * 100) / 100 : undefined;
    const approxLng = hasCoords ? Math.round(parsed.data.approxLng! * 100) / 100 : undefined;
    const cacheKey = `live:${parsed.data.areaQuery.trim().toLowerCase()}:${approxLat ?? 'na'}:${approxLng ?? 'na'}:${parsed.data.radiusKm}:${parsed.data.preferredGeneration}:${[...parsed.data.preferredTypes].sort().join(',')}`;
    const { data: result, fromCache } = await withTtlCache(
      cacheKey,
      15 * 60 * 1000,
      () =>
        discoverNearbyTournamentsWithSearch({
          areaQuery: parsed.data.areaQuery.trim(),
          approxLat,
          approxLng,
          radiusKm: parsed.data.radiusKm,
          preferredTypes: parsed.data.preferredTypes,
          preferredGeneration: parsed.data.preferredGeneration,
        })
    );
    res.json({ ...result, fromCache });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Error buscando torneos reales cercanos.';
    res.status(502).json({ error: msg });
  }
});

app.post('/api/live/training-plan', requireAuth, async (req: AuthenticatedRequest, res) => {
  const parsed = TournamentTrainingPlanSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Datos del torneo o perfil inválidos.' });
    return;
  }
  try {
    const plan = await generateTournamentTrainingPlan(parsed.data);
    res.json(plan);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Error generando plan adaptado al torneo.';
    res.status(502).json({ error: msg });
  }
});

// BEYLAB X BATTLE SIMULATOR BETA: Server-authoritative 3/day quota & async job execution
app.get('/api/simulator/quota', requireAuth, (req: AuthenticatedRequest, res) => {
  res.json(getQuotaSnapshot(req.user!.uid));
});

app.get('/api/simulator/latest-job', requireAuth, (req: AuthenticatedRequest, res) => {
  const job = getLatestSimulationJobForUser(req.user!.uid);
  const quota = getQuotaSnapshot(req.user!.uid);
  res.json({ job, quota });
});

app.get('/api/simulator/job/:jobId', requireAuth, (req: AuthenticatedRequest, res) => {
  const job = getSimulationJobForUser(req.user!.uid, req.params.jobId);
  if (!job) {
    res.status(404).json({ error: 'Solicitud de simulación no encontrada.' });
    return;
  }
  res.json({ job, quota: getQuotaSnapshot(req.user!.uid) });
});

app.post('/api/simulator/generate', requireAuth, (req: AuthenticatedRequest, res) => {
  const parsed = SimulatorGenerateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error:
        'Debes aceptar la advertencia de rendimiento y configurar ambos combos y variables de lanzamiento válidas.',
    });
    return;
  }

  const uid = req.user!.uid;
  const reservation = tryAcquireGenerationSlot(uid);
  if (!reservation.allowed) {
    res.status(429).json({
      error: reservation.reason,
      quota: reservation.quota,
    });
    return;
  }

  const job = createSimulationJob(uid);
  const calibrationNote = getCalibrationSummaryForMatchup(
    parsed.data.comboA,
    parsed.data.comboB
  );

  // Execute asynchronously so client can keep state if user switches tab or experiences slow device;
  // Quota is ONLY committed if generation completes cleanly (never charged on error!).
  void (async () => {
    try {
      const simulation = await generateBattleSimulation({
        comboA: parsed.data.comboA.trim(),
        launchAngleA: parsed.data.launchAngleA,
        launcherSideA: parsed.data.launcherSideA,
        comboB: parsed.data.comboB.trim(),
        launchAngleB: parsed.data.launchAngleB,
        launcherSideB: parsed.data.launcherSideB,
        seed: parsed.data.seed,
        calibrationNote,
        tournamentContext: parsed.data.tournamentContext,
      });
      const updatedQuota = commitGenerationSuccess(uid);
      completeSimulationJob(job.jobId, {
        simulation,
        quota: updatedQuota,
        requestEcho: {
          comboA: parsed.data.comboA.trim(),
          launchAngleA: parsed.data.launchAngleA,
          launcherSideA: parsed.data.launcherSideA,
          comboB: parsed.data.comboB.trim(),
          launchAngleB: parsed.data.launchAngleB,
          launcherSideB: parsed.data.launcherSideB,
        },
      });
    } catch (err) {
      releaseGenerationOnError(uid);
      const msg =
        err instanceof Error
          ? err.message
          : 'Ocurrió un error técnico al generar la batalla. No se descontó tu simulación.';
      failSimulationJob(job.jobId, msg);
    }
  })();

  res.status(202).json({
    jobId: job.jobId,
    status: 'running',
    quota: reservation.quota,
  });
});

app.post('/api/simulator/feedback', requireAuth, (req: AuthenticatedRequest, res) => {
  const parsed = SimulatorFeedbackSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Datos de comparación real inválidos.' });
    return;
  }
  const summary = appendCalibrationFeedback(parsed.data);
  res.json({ ok: true, ...summary });
});

// UNIVERSAL SMART CATALOG: Asynchronous AI discovery job with 6-hour safe TTL cache
app.get('/api/catalog/latest-job', requireAuth, (req: AuthenticatedRequest, res) => {
  res.json({ job: getLatestCatalogJobForUser(req.user!.uid) });
});

app.get('/api/catalog/job/:jobId', requireAuth, (req: AuthenticatedRequest, res) => {
  const job = getCatalogJobForUser(req.user!.uid, req.params.jobId);
  if (!job) {
    res.status(404).json({ error: 'Trabajo de actualización del catálogo no encontrado.' });
    return;
  }
  res.json({ job });
});

app.post('/api/catalog/discover', requireAuth, (req: AuthenticatedRequest, res) => {
  const parsed = CatalogDiscoverSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Parámetros de actualización del catálogo inválidos.' });
    return;
  }
  const job = createCatalogJob(req.user!.uid);
  const cacheKey = `catalog:${parsed.data.generation}:${parsed.data.queryFocus.trim().toLowerCase()}`;

  void (async () => {
    try {
      const loader = () =>
        discoverNewBeybladePartsWithSearch({
          generation: parsed.data.generation,
          queryFocus: parsed.data.queryFocus.trim(),
          knownPartNames: parsed.data.knownPartNames,
        });
      const { data: result, fromCache } = parsed.data.forceRefresh
        ? { data: await loader(), fromCache: false }
        : await withTtlCache(cacheKey, 6 * 60 * 60 * 1000, loader);

      const nowIso = new Date().toISOString();
      const normalized: DiscoveredCatalogItem[] = result.items.map((it) => {
        const slug = `${it.generation}-${it.name}`
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '')
          .slice(0, 64);
        const hasOfficial = Boolean(it.officialStats);
        return {
          id: slug || `part-${Date.now()}`,
          name: it.name,
          category: it.category,
          generation: it.generation,
          compatibilitySystem: it.compatibilitySystem,
          archetype: it.archetype,
          weightG: it.weightG,
          releaseInfo: it.releaseInfo,
          manufacturer: it.manufacturer,
          variantLabel: it.variantLabel,
          notes: it.notes,
          statsStatus: hasOfficial ? 'disponibles' : 'en_proceso',
          evidenceLevel: hasOfficial ? 'datos_iniciales' : 'sin_datos_suficientes',
          sampleCount: 0,
          conditionsNote: 'Pendiente de pruebas controladas de laboratorio.',
          variabilityNote: 'Sin suficientes mediciones para calcular dispersión.',
          lastUpdatedIso: nowIso,
          verificationStatus: it.verificationStatus,
          sourceUrls: it.sourceUrls,
          officialStats: it.officialStats,
          experimentalStats: null,
          realStats: null,
          aiEstimateStats: null,
          duplicateFlag: false,
          contradictionFlag: false,
          outlierIgnoredCount: 0,
          isCommunityAdded: false,
        };
      });

      completeCatalogJob(job.jobId, {
        items: normalized,
        sources: result.sources,
        honestyNote: result.honestyNote,
        fromCache,
      });
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Error buscando nuevas piezas verificadas para el catálogo.';
      failCatalogJob(job.jobId, msg);
    }
  })();

  res.status(202).json({ jobId: job.jobId, status: 'running' });
});

// DUAL SPECIALIZED CONVERSATIONAL AI ASSISTANTS (Beyblade Specialist + Physical Trainer)
app.post('/api/chat/beyblade', requireAuth, async (req: AuthenticatedRequest, res) => {
  const parsed = BeybladeChatSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Mensaje inválido para el asistente de Beyblade.' });
    return;
  }
  try {
    const result = await runBeybladeAssistantChat({
      message: parsed.data.message.trim(),
      history: parsed.data.history,
      memorySummary: parsed.data.memorySummary,
      memoryDegraded: parsed.data.memoryDegraded,
      droppedCount: parsed.data.droppedCount,
      forceCatalogSearch: parsed.data.forceCatalogSearch,
      playerContext: parsed.data.playerContext,
    });
    res.json(result);
  } catch (err) {
    const msg =
      err instanceof Error
        ? err.message
        : 'Error al conversar con el especialista de Beyblade.';
    res.status(502).json({ error: msg });
  }
});

app.post('/api/chat/fitness', requireAuth, async (req: AuthenticatedRequest, res) => {
  const parsed = FitnessChatSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Mensaje inválido para el entrenador físico.' });
    return;
  }
  try {
    const result = await runFitnessTrainerChat({
      message: parsed.data.message.trim(),
      history: parsed.data.history,
      memorySummary: parsed.data.memorySummary,
      memoryDegraded: parsed.data.memoryDegraded,
      droppedCount: parsed.data.droppedCount,
      playerContext: parsed.data.playerContext,
    });
    res.json(result);
  } catch (err) {
    const msg =
      err instanceof Error
        ? err.message
        : 'Error al conversar con el entrenador físico.';
    res.status(502).json({ error: msg });
  }
});

// Explicitly reject any hypothetical private messaging routes with 403
app.all(
  ['/api/messages*', '/api/dm*', '/api/chat/private*', '/api/inbox*'],
  (_req, res) => {
    res.status(403).json({
      error:
        'La mensajería privada está deshabilitada permanentemente en BEYLAB X para proteger a toda la comunidad y a los menores de edad.',
    });
  }
);

async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';
  const distDir = path.resolve(process.cwd(), 'dist');

  if (!isProd) {
    const { createServer } = await import('vite');
    const vite = await createServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[BEYLAB X] Servidor activo en http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('[BEYLAB X] Error iniciando servidor:', err);
  process.exit(1);
});
