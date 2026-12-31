export type Generation = 'X' | 'Burst' | 'Metal' | 'Plastic';
export type GenerationFilter = Generation | 'Mixta';
export type ExperienceLevel = 'principiante' | 'intermedio' | 'avanzado' | 'competitivo';
export type Archetype = 'Ataque' | 'Defensa' | 'Resistencia' | 'Equilibrio';
export type ModerationStatus = 'approved' | 'pending' | 'rejected' | 'needs_review';
export type AvatarStatus = 'none' | ModerationStatus;
export type ForumCategory =
  | 'combos'
  | 'estrategia'
  | 'pruebas'
  | 'preguntas'
  | 'generaciones'
  | 'competicion'
  | 'experimentos';
export type ContentType = 'debate' | 'pregunta' | 'configuracion' | 'prueba' | 'guia';
export type EvidenceStatus =
  | 'observacion'
  | 'hipotesis'
  | 'conclusion_respaldada'
  | 'contradictorio'
  | 'desactualizado';

export interface PublicProfile {
  uid: string;
  username: string;
  bio?: string;
  country?: string;
  experienceLevel: ExperienceLevel;
  preferredGeneration: GenerationFilter;
  avatarMediaId?: string;
  avatarStatus: AvatarStatus;
  sportsGoals?: string;
  showPublicCountry: boolean;
  isBanned: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PrivateSettings {
  uid: string;
  allowPersonalizedAI: boolean;
  allowCollectiveLearning: boolean;
  voiceEnabled: boolean;
  encryptedVaultCiphertext?: string;
  encryptedVaultIv?: string;
  encryptedVaultTag?: string;
  encryptionAlg: 'aes-256-gcm' | 'none';
  minorSafetyAcknowledged: boolean;
  updatedAt?: unknown;
}

export interface PrivateCombo {
  id: string;
  ownerId: string;
  name: string;
  generation: Generation;
  archetype: Archetype;
  blade: string;
  ratchet: string;
  bit: string;
  stadium?: string;
  isFavorite: boolean;
  isExperimental: boolean;
  notes?: string;
  wins: number;
  losses: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface TrainingLog {
  id: string;
  ownerId: string;
  sessionType: 'combate' | 'fisico' | 'teorico' | 'video' | 'experimento';
  title: string;
  generation: Generation;
  comboSignature?: string;
  opponentCombo?: string;
  stadiumType?: string;
  outcome: 'victoria' | 'derrota' | 'empate' | 'practica';
  finishType: 'xtreme' | 'over' | 'burst' | 'spin' | 'none';
  observations?: string;
  contributedAnonymously: boolean;
  createdAt?: unknown;
}

export interface OwnedPart {
  id: string;
  ownerId: string;
  partName: string;
  partType: 'Blade' | 'Ratchet' | 'Bit' | 'Bey' | 'Stadium' | 'Launcher';
  generation: Generation;
  quantity: number;
  condition: 'nuevo' | 'competitivo' | 'entrenamiento' | 'desgastado';
  createdAt?: unknown;
}

export interface AiMemory {
  id: string;
  ownerId: string;
  focusArea: string;
  recommendation: string;
  strengths?: string;
  weaknesses?: string;
  sourceContext: 'coach' | 'video' | 'simulator' | 'progression';
  createdAt?: unknown;
}

export interface CustomStadium {
  id: string;
  ownerId: string;
  name: string;
  diameterCm: number;
  railAggression: number;
  surfaceFriction: number;
  pocketDepth: number;
  notes?: string;
  createdAt?: unknown;
}

export interface ForumPost {
  id: string;
  authorId: string;
  authorUsername: string;
  authorLevel: ExperienceLevel;
  title: string;
  content: string;
  category: ForumCategory;
  generation: GenerationFilter;
  contentType: ContentType;
  comboSignature?: string;
  mediaId?: string;
  moderationStatus: ModerationStatus;
  moderationReason?: string;
  replyCount: number;
  helpfulCount: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ForumReply {
  id: string;
  postId: string;
  authorId: string;
  authorUsername: string;
  content: string;
  moderationStatus: ModerationStatus;
  moderationReason?: string;
  createdAt?: unknown;
}

export interface ModerationQueueItem {
  id: string;
  ownerId: string;
  ownerUsername: string;
  itemType: 'avatar' | 'forum_image' | 'forum_post' | 'forum_reply';
  targetId?: string;
  parentPostId?: string;
  status: ModerationStatus;
  aiReason: string;
  aiFlags?: string;
  previewText?: string;
  appealReason?: string;
  appealRequested: boolean;
  reviewedBy?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ContentReport {
  id: string;
  reporterId: string;
  targetType: 'post' | 'reply' | 'profile' | 'moderation_decision';
  targetId: string;
  reason:
    | 'acoso'
    | 'datos_personales'
    | 'contenido_inapropiado'
    | 'contacto_privado'
    | 'spam_estafa'
    | 'fuera_de_tema'
    | 'apelacion';
  details?: string;
  status: 'open' | 'reviewing' | 'resolved' | 'dismissed';
  resolutionNote?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ModerationAuditLog {
  id: string;
  actorId: string;
  action:
    | 'approve_item'
    | 'reject_item'
    | 'delete_post'
    | 'delete_reply'
    | 'ban_user'
    | 'unban_user'
    | 'resolve_report'
    | 'dismiss_report';
  targetType: string;
  targetId: string;
  note?: string;
  createdAt?: unknown;
}

export interface CollectiveKnowledge {
  id: string;
  comboSignature: string;
  generation: Generation;
  blade?: string;
  ratchet?: string;
  bit?: string;
  stadiumType: string;
  sampleCount: number;
  winCount: number;
  burstCount: number;
  overCount: number;
  xtremeCount: number;
  spinCount: number;
  evidenceStatus: EvidenceStatus;
  aiSynthesis?: string;
  updatedAt?: unknown;
}

export interface CatalogPart {
  name: string;
  type: 'Blade' | 'Ratchet' | 'Bit';
  generation: Generation;
  archetype: Archetype;
  attack: number;
  defense: number;
  stamina: number;
  weightG: number;
  notes: string;
}

export type UniversalPartCategory =
  | 'Blade'
  | 'Ratchet'
  | 'Bit'
  | 'Bey'
  | 'Launcher'
  | 'Stadium'
  | 'Accessory';

export type CatalogStatsStatus = 'en_proceso' | 'disponibles';

export type CatalogEvidenceLevel =
  | 'sin_datos_suficientes'
  | 'datos_iniciales'
  | 'datos_experimentales'
  | 'respaldado_multiples_pruebas'
  | 'alta_confianza';

export interface PartMetricProfile {
  attack?: number | null;
  defense?: number | null;
  stability?: number | null;
  stamina?: number | null;
  spinDurationSec?: number | null;
  mobility?: number | null;
  control?: number | null;
  consistency?: number | null;
  collisionBehavior?: string;
}

export interface UniversalCatalogPart {
  id: string;
  name: string;
  category: UniversalPartCategory;
  generation: Generation;
  compatibilitySystem: string;
  archetype: Archetype | 'Sin clasificar';
  weightG: number | null;
  releaseInfo: string;
  manufacturer: string;
  variantLabel: string;
  notes: string;
  statsStatus: CatalogStatsStatus;
  evidenceLevel: CatalogEvidenceLevel;
  sampleCount: number;
  conditionsNote: string;
  variabilityNote: string;
  lastUpdatedIso: string;
  verificationStatus: 'confirmado_oficial' | 'fuente_verificable' | 'pendiente_verificacion';
  sourceUrls: string[];
  officialStats: PartMetricProfile | null;
  experimentalStats: PartMetricProfile | null;
  realStats: PartMetricProfile | null;
  aiEstimateStats: PartMetricProfile | null;
  duplicateFlag: boolean;
  contradictionFlag: boolean;
  outlierIgnoredCount: number;
  isCommunityAdded?: boolean;
}

export interface CatalogDiscoveryJobResponse {
  job: {
    jobId: string;
    status: 'running' | 'completed' | 'failed';
    startedAtIso: string;
    completedAtIso?: string;
    fromCache?: boolean;
    error?: string;
    discoveredCount?: number;
    sources?: GroundedSourceLink[];
    honestyNote?: string;
    items?: UniversalCatalogPart[];
  } | null;
}

export type TeamEmblemKey = 'rotor' | 'shield' | 'apex' | 'orbit' | 'bolt' | 'crest';
export type TeamSlotRole = 'titular' | 'suplente';
export type TeamSharedCategory =
  | 'combo'
  | 'configuracion'
  | 'estadistica'
  | 'resultado'
  | 'video'
  | 'analisis'
  | 'progreso'
  | 'experimento'
  | 'estrategia'
  | 'anuncio';
export type TeamTournamentFormat =
  | '2v2'
  | '4v4'
  | '5v5'
  | 'eliminacion_directa'
  | 'fase_grupos'
  | 'liga_temporada';

export interface Team {
  id: string;
  name: string;
  emblemKey: TeamEmblemKey;
  description?: string;
  adminUid: string;
  starterLimit: 4 | 5;
  substituteLimit: number;
  starterCount: number;
  subCount: number;
  privacyMode: 'publico_stats' | 'solo_equipo';
  totalMatches: number;
  wins: number;
  losses: number;
  tournamentsPlayed: number;
  championships: number;
  seasonLabel: string;
  achievements?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface TeamMember {
  uid: string;
  username: string;
  experienceLevel: ExperienceLevel;
  role: TeamSlotRole;
  isTeamAdmin: boolean;
  status: 'activo' | 'salio' | 'retirado';
  joinedAt?: unknown;
  updatedAt?: unknown;
}

export interface TeamInvitation {
  id: string;
  teamId: string;
  teamName: string;
  teamEmblemKey: string;
  adminUid: string;
  adminUsername: string;
  invitedUid: string;
  invitedUsername: string;
  slotRole: TeamSlotRole;
  compositionSnapshot: string;
  slotsAvailable: number;
  conditions: string;
  status: 'pendiente' | 'aceptada' | 'rechazada' | 'invalidada';
  statusNote?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface TeamVote {
  id: string;
  teamId: string;
  kind: 'nombre' | 'emblema';
  title: string;
  status: 'abierta' | 'cerrada';
  options: string[];
  createdByUid: string;
  winnerOption?: string;
  createdAt?: unknown;
  closedAt?: unknown;
}

export interface TeamVoteBallot {
  voterUid: string;
  choice: string;
  createdAt?: unknown;
}

export interface TeamSharedItem {
  id: string;
  teamId: string;
  ownerUid: string;
  ownerUsername: string;
  category: TeamSharedCategory;
  title: string;
  summary: string;
  comboSignature?: string;
  generation?: GenerationFilter;
  verifiedSource: 'verificado' | 'manual' | 'estimacion';
  createdAt?: unknown;
}

export interface TeamAiPlan {
  id: string;
  teamId: string;
  createdByUid: string;
  focusArea: string;
  summary: string;
  dataBasisNote: string;
  createdAt?: unknown;
}

export interface TeamTournament {
  id: string;
  title: string;
  organizerType: 'oficial' | 'comunitario';
  format: TeamTournamentFormat;
  requiredStarters: 2 | 4 | 5;
  maxSubstitutes: number;
  rulesSummary: string;
  seasonLabel: string;
  startDateLabel: string;
  status: 'abierto' | 'en_curso' | 'finalizado';
  championTeamName?: string;
  createdByUid: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface TeamTournamentEntry {
  teamId: string;
  teamName: string;
  registeredByUid: string;
  wins: number;
  losses: number;
  points: number;
  registeredAt?: unknown;
}

export interface TeamTournamentMatch {
  id: string;
  roundLabel: string;
  teamAId: string;
  teamAName: string;
  teamBId: string;
  teamBName: string;
  scoreA: number;
  scoreB: number;
  winnerTeamId?: string;
  sourceType: 'oficial' | 'comunitario' | 'manual';
  status: 'programado' | 'finalizado';
  createdAt?: unknown;
}

export interface SystemNotification {
  id: string;
  recipientUid: string;
  kind: 'invitacion' | 'salida_miembro' | 'retiro_miembro' | 'votacion_cerrada' | 'plaza_llena' | 'torneo';
  title: string;
  message: string;
  read: boolean;
  createdAt?: unknown;
}

export type LiveTournamentCategory =
  | 'oficial'
  | 'tienda'
  | 'comunidad'
  | 'local'
  | 'regional'
  | 'nacional'
  | 'internacional';

export type LiveVerificationStatus =
  | 'confirmado'
  | 'anunciado'
  | 'pendiente_verificacion'
  | 'finalizado';

export interface LiveTournament {
  id: string;
  name: string;
  organizer: string;
  category: LiveTournamentCategory;
  verificationStatus: LiveVerificationStatus;
  locationLabel: string;
  distanceKmApprox: number | null;
  dateLabel: string;
  timeLabel: string;
  modality: string;
  generation: string;
  stadiumType: string;
  rulesSummary: string;
  requirements: string;
  registrationInfo: string;
  registrationUrl: string;
  sourceNote: string;
  savedAtIso?: string;
}

export interface GroundedSourceLink {
  url: string;
  title?: string;
}

export interface LiveSearchResponse {
  searchAreaLabel: string;
  searchedAtIso: string;
  tournaments: LiveTournament[];
  sources: GroundedSourceLink[];
  honestyNote: string;
}

export interface TournamentTrainingPlan {
  focusArea: string;
  rulesVerificationStatus: 'verificadas' | 'parciales' | 'no_disponibles';
  rulesMissingNotice: string;
  timelineSummary: string;
  recommendedCombos: string[];
  excludedOrRestrictedNotice: string;
  launchDrills: string[];
  matchStrategies: string[];
  simulationExercises: string[];
  physicalPrep: string[];
  progressChecks: string[];
  opponentNotes: string;
  simulatorCompatible: boolean;
}

export type LaunchAngle = 'recto' | 'inclinado';
export type LauncherSide = 'izquierdo' | 'derecho';

export interface BattleKeyframe {
  t: number;
  x: number;
  y: number;
  spin: number;
  speed: number;
  stability: number;
}

export interface BattleCollision {
  t: number;
  x: number;
  y: number;
  intensity: number;
  note: string;
}

export interface BattleSimulationResult {
  stadium: 'Xtreme Stadium (Estándar X)';
  seedUsed: number;
  durationSec: number;
  outcome:
    | 'xtreme_a'
    | 'xtreme_b'
    | 'over_a'
    | 'over_b'
    | 'burst_a'
    | 'burst_b'
    | 'spin_a'
    | 'spin_b'
    | 'empate';
  outcomeLabel: string;
  winnerSide: 'A' | 'B' | 'empate';
  beyA: BattleKeyframe[];
  beyB: BattleKeyframe[];
  collisions: BattleCollision[];
  analysis: {
    estimatedTrajectories: string;
    observedBehaviors: string[];
    advantagesA: string[];
    disadvantagesA: string[];
    advantagesB: string[];
    disadvantagesB: string[];
    influencingFactors: string[];
    possibleOutcomes: string[];
    nextTestRecommendations: string[];
    modelUncertaintyNote: string;
  };
}

export interface SavedBattleSimulation {
  id: string;
  ownerId: string;
  comboA: string;
  launchAngleA: LaunchAngle;
  launcherSideA: LauncherSide;
  comboB: string;
  launchAngleB: LaunchAngle;
  launcherSideB: LauncherSide;
  stadium: 'Xtreme Stadium (Estándar X)';
  seedUsed: number;
  outcome: string;
  outcomeLabel: string;
  winnerSide: 'A' | 'B' | 'empate';
  durationSec: number;
  resultJson: BattleSimulationResult;
  realOutcomeNote?: string;
  realOutcomeMatched?: boolean;
  sharedToTeam?: boolean;
  sharedToForum?: boolean;
  createdAtIso: string;
}

export interface SimulatorQuotaSnapshot {
  dateKey: string;
  used: number;
  remaining: number;
  limit: number;
  resetsAtIso: string;
  inFlight: boolean;
}

export type ChatPersona = 'beyblade' | 'fitness';
export type ChatStorageConsent = 'unknown' | 'granted' | 'declined';

export interface ChatCatalogUpdate {
  id: string;
  name: string;
  category: UniversalPartCategory;
  generation: Generation;
  compatibilitySystem: string;
  archetype: Archetype | 'Sin clasificar';
  weightG: number | null;
  releaseInfo: string;
  manufacturer: string;
  variantLabel: string;
  notes: string;
  statsStatus: CatalogStatsStatus;
  evidenceLevel: CatalogEvidenceLevel;
  verificationStatus: 'confirmado_oficial' | 'fuente_verificable' | 'pendiente_verificacion';
  sourceUrls: string[];
  officialStats: PartMetricProfile | null;
  trustedSourceCount: number;
  appliedStatus?: 'added' | 'updated' | 'skipped' | 'error';
  appliedMessage?: string;
}

export interface ChatExerciseItem {
  name: string;
  setsReps: string;
  purpose: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  createdAtIso: string;
  sources?: GroundedSourceLink[];
  catalogUpdates?: ChatCatalogUpdate[];
  exercises?: ChatExerciseItem[];
  usedWebSearch?: boolean;
  memoryDegraded?: boolean;
}

export interface ChatSessionState {
  messages: ChatMessage[];
  memorySummary: string;
  storageConsent: ChatStorageConsent;
  storageFullWarned?: boolean;
}

export type ActiveTab =
  | 'overview'
  | 'assistant'
  | 'community'
  | 'lab'
  | 'training'
  | 'learning'
  | 'live'
  | 'simulator'
  | 'team'
  | 'profile'
  | 'moderation';
