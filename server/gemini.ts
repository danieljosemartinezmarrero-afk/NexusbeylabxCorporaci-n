import { GoogleGenAI } from '@google/genai';

const MODEL_NAME = 'gemini-helium';

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      'La clave de Gemini API no está configurada en el servidor. Verifica Settings > Secrets.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function parseJsonSafe<T>(raw: string | undefined, fallbackError: string): T {
  if (!raw || !raw.trim()) {
    throw new Error(fallbackError);
  }
  const trimmed = raw.trim();
  const clean = trimmed.startsWith('```')
    ? trimmed.replace(/^```(?:json)?\s*/i, '').replace(/```$/, '').trim()
    : trimmed;
  return JSON.parse(clean) as T;
}

export type ModerationDecisionStatus = 'approved' | 'pending' | 'rejected' | 'needs_review';

export interface ImageModerationResult {
  status: ModerationDecisionStatus;
  confidence: number;
  safeForMinors: boolean;
  generalReason: string;
  flags: string[];
}

export async function moderateImageWithAI(
  base64Data: string,
  mimeType: string,
  context: 'avatar' | 'forum'
): Promise<ImageModerationResult> {
  const ai = getAiClient();

  const interaction = await ai.interactions.create({
    model: MODEL_NAME,
    store: false,
    generation_config: { thinking_level: 'low' },
    system_instruction:
      'Eres el sistema de moderación visual de seguridad de BEYLAB X, una comunidad deportiva pública de Beyblade que incluye menores de edad y adultos. Analiza cuidadosamente la imagen para detectar: (1) desnudez o contenido sexual, (2) violencia gráfica, (3) contenido explícitamente perturbador, (4) acoso, amenazas o símbolos discriminatorios, (5) actividades peligrosas o ilegales, (6) información personal expuesta accidentalmente (teléfonos, direcciones, documentos de identidad, matrículas legibles, contraseñas, correos, uniformes escolares con nombre identificable), (7) cualquier contenido inapropiado para menores. Si la imagen es claramente segura (ej. un Beyblade, piezas, estadio, emblema deportivo, ilustración segura), clasifícala como "approved". Si es claramente inapropiada o peligrosa, "rejected". Si hay incertidumbre, baja visibilidad, texto pequeño potencialmente sensible o duda razonable, clasifícala como "needs_review" (nunca apruebes con baja confianza). Si requiere una segunda verificación técnica o parece recortada/ambigua, "pending". Responde en español con motivos generales respetuosos sin lenguaje ofensivo.',
    input: [
      {
        type: 'image',
        mime_type: mimeType,
        data: base64Data,
      },
      {
        type: 'text',
        text: `Contexto de uso: ${context === 'avatar' ? 'imagen de perfil pública de un jugador' : 'imagen compartida en el foro público de Beyblade'}. Evalúa seguridad y privacidad.`,
      },
    ],
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          status: {
            type: 'string',
            enum: ['approved', 'pending', 'rejected', 'needs_review'],
          },
          confidence: { type: 'number' },
          safeForMinors: { type: 'boolean' },
          generalReason: { type: 'string' },
          flags: {
            type: 'array',
            items: { type: 'string' },
          },
        },
        required: ['status', 'confidence', 'safeForMinors', 'generalReason', 'flags'],
      },
    },
  });

  const result = parseJsonSafe<ImageModerationResult>(
    interaction.output_text,
    'No se pudo interpretar la respuesta de moderación de imagen.'
  );

  // Guardrail: never auto-approve uncertain classifications
  if (result.status === 'approved' && (!result.safeForMinors || result.confidence < 0.78)) {
    return {
      ...result,
      status: 'needs_review',
      generalReason:
        'La imagen requiere revisión adicional para confirmar que cumple las normas de seguridad y privacidad.',
    };
  }
  return result;
}

export interface TextModerationResult {
  status: ModerationDecisionStatus;
  confidence: number;
  safeForMinors: boolean;
  isOffTopic: boolean;
  piiDetected: boolean;
  generalReason: string;
  flags: string[];
}

export async function moderateForumTextWithAI(params: {
  title?: string;
  content: string;
  category?: string;
  kind: 'post' | 'reply';
}): Promise<TextModerationResult> {
  const ai = getAiClient();

  const interaction = await ai.interactions.create({
    model: MODEL_NAME,
    store: false,
    generation_config: { thinking_level: 'low' },
    system_instruction:
      'Eres el moderador de IA del foro público global de BEYLAB X (comunidad deportiva de Beyblade para menores y adultos). Identifica: acoso, insultos y amenazas, discriminación, contenido sexual, manipulación o explotación de menores, solicitudes de información personal o contacto privado, publicación de datos privados (teléfonos, direcciones, contraseñas, correos), spam, estafas, contenido peligroso y publicaciones completamente ajenas a Beyblade. MUY IMPORTANTE: Distingue entre una conversación deportiva normal (incluso críticas respetuosas a un combo, desacuerdos sobre qué generación es mejor o debate competitivo) y un comportamiento realmente problemático. NO bloquees opiniones legítimas ni críticas técnicas. Si hay duda, devuelve "needs_review". Usa "approved" solo cuando el mensaje sea seguro y relacionado con Beyblade con confianza >= 0.75. Responde en español.',
    input: `Tipo: ${params.kind}\nCategoría: ${params.category || 'general'}\nTítulo: ${params.title || '(respuesta)'}\nContenido:\n${params.content}`,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          status: {
            type: 'string',
            enum: ['approved', 'pending', 'rejected', 'needs_review'],
          },
          confidence: { type: 'number' },
          safeForMinors: { type: 'boolean' },
          isOffTopic: { type: 'boolean' },
          piiDetected: { type: 'boolean' },
          generalReason: { type: 'string' },
          flags: {
            type: 'array',
            items: { type: 'string' },
          },
        },
        required: [
          'status',
          'confidence',
          'safeForMinors',
          'isOffTopic',
          'piiDetected',
          'generalReason',
          'flags',
        ],
      },
    },
  });

  const result = parseJsonSafe<TextModerationResult>(
    interaction.output_text,
    'No se pudo interpretar la respuesta de moderación de texto.'
  );

  if (result.status === 'approved' && (!result.safeForMinors || result.piiDetected || result.confidence < 0.75)) {
    return {
      ...result,
      status: result.piiDetected ? 'rejected' : 'needs_review',
      generalReason: result.piiDetected
        ? 'No se permite compartir datos personales o de contacto en el foro público.'
        : 'El mensaje requiere revisión adicional antes de hacerse visible.',
    };
  }
  return result;
}

export interface CoachRecommendation {
  focusArea: string;
  summary: string;
  recommendedCombos: string[];
  trainingDrills: string[];
  launchTips: string[];
  strengths: string[];
  weaknesses: string[];
  evidenceNote: string;
}

export async function generatePersonalizedCoachAdvice(payload: {
  playerLevel: string;
  preferredGeneration: string;
  sportsGoals: string;
  ownedParts: string[];
  privateCombos: Array<{
    name: string;
    generation: string;
    archetype: string;
    blade: string;
    ratchet: string;
    bit: string;
    wins: number;
    losses: number;
  }>;
  recentLogs: Array<{
    sessionType: string;
    outcome: string;
    finishType: string;
    stadiumType: string;
    observations: string;
  }>;
  collectiveMeta: Array<{
    comboSignature: string;
    generation: string;
    stadiumType: string;
    sampleCount: number;
    winRatePct: number;
    evidenceStatus: string;
  }>;
}): Promise<CoachRecommendation> {
  const ai = getAiClient();

  const interaction = await ai.interactions.create({
    model: MODEL_NAME,
    store: false,
    system_instruction:
      'Eres el Entrenador Personal de IA de BEYLAB X. Adapta completamente tu recomendación al nivel, objetivos, piezas que el jugador posee, sus combos privados y sus resultados recientes. Utiliza únicamente estadísticas agregadas desidentificadas para contexto general del meta; jamás menciones, supongas ni reveles datos privados de otros jugadores. Sé específico, deportivo, práctico y transparente sobre el nivel de evidencia (observación, hipótesis o conclusión respaldada). Responde en español.',
    input: JSON.stringify(payload),
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          focusArea: { type: 'string' },
          summary: { type: 'string' },
          recommendedCombos: { type: 'array', items: { type: 'string' } },
          trainingDrills: { type: 'array', items: { type: 'string' } },
          launchTips: { type: 'array', items: { type: 'string' } },
          strengths: { type: 'array', items: { type: 'string' } },
          weaknesses: { type: 'array', items: { type: 'string' } },
          evidenceNote: { type: 'string' },
        },
        required: [
          'focusArea',
          'summary',
          'recommendedCombos',
          'trainingDrills',
          'launchTips',
          'strengths',
          'weaknesses',
          'evidenceNote',
        ],
      },
    },
  });

  return parseJsonSafe<CoachRecommendation>(
    interaction.output_text,
    'No se pudo generar la recomendación personalizada.'
  );
}

export interface LearningSynthesisResult {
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

export async function synthesizeCollectiveKnowledge(aggregateInput: {
  comboSignature: string;
  generation: string;
  stadiumType: string;
  sampleCount: number;
  winCount: number;
  burstCount: number;
  overCount: number;
  xtremeCount: number;
  spinCount: number;
  existingSummaries: string[];
}): Promise<LearningSynthesisResult> {
  const ai = getAiClient();

  const interaction = await ai.interactions.create({
    model: MODEL_NAME,
    store: false,
    system_instruction:
      'Eres el motor de aprendizaje colectivo científico de BEYLAB X. Recibes únicamente estadísticas agregadas y desidentificadas (sin nombres, correos ni registros individuales). Clasifica con rigor el grado de evidencia: "observacion" si sampleCount < 5, "hipotesis" si sampleCount está entre 5 y 14, "conclusion_respaldada" solo si sampleCount >= 15 y hay consistencia, "contradictorio" si las tasas de victoria o resúmenes previos chocan claramente, o "desactualizado" si las notas sugieren un meta anterior. Nunca presentes una sola experiencia como regla universal. Responde en español.',
    input: JSON.stringify(aggregateInput),
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          evidenceStatus: {
            type: 'string',
            enum: [
              'observacion',
              'hipotesis',
              'conclusion_respaldada',
              'contradictorio',
              'desactualizado',
            ],
          },
          synthesis: { type: 'string' },
          keyPatterns: { type: 'array', items: { type: 'string' } },
          contradictionsDetected: { type: 'string' },
          recommendedNextTests: { type: 'array', items: { type: 'string' } },
        },
        required: [
          'evidenceStatus',
          'synthesis',
          'keyPatterns',
          'contradictionsDetected',
          'recommendedNextTests',
        ],
      },
    },
  });

  return parseJsonSafe<LearningSynthesisResult>(
    interaction.output_text,
    'No se pudo sintetizar el conocimiento colectivo.'
  );
}

export async function analyzeVideoFrameOrNotes(params: {
  observations: string;
  generation: string;
  comboSignature: string;
  stadiumType: string;
  imageBase64?: string;
  imageMimeType?: string;
}): Promise<{
  focusArea: string;
  technicalFeedback: string;
  adjustments: string[];
  drillSuggestion: string;
}> {
  const ai = getAiClient();

  const contentBlocks: Array<
    | { type: 'text'; text: string }
    | { type: 'image'; mime_type: string; data: string }
  > = [];

  if (params.imageBase64 && params.imageMimeType) {
    contentBlocks.push({
      type: 'image',
      mime_type: params.imageMimeType,
      data: params.imageBase64,
    });
  }
  contentBlocks.push({
    type: 'text',
    text: `Generación: ${params.generation}\nCombo: ${params.comboSignature}\nEstadio: ${params.stadiumType}\nObservaciones de lanzamiento/prueba: ${params.observations}`,
  });

  const interaction = await ai.interactions.create({
    model: MODEL_NAME,
    store: false,
    system_instruction:
      'Eres el analista técnico de video y física de lanzamientos de BEYLAB X. Evalúa ángulos de inclinación, posicionamiento respecto al riel Xtreme, riesgo de auto-KO, gestión de estamina y correcciones prácticas. Si se adjunta un fotograma, analiza solo aspectos técnicos deportivos del Beyblade y el estadio (ignora identidades personales). Responde en español.',
    input: contentBlocks,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          focusArea: { type: 'string' },
          technicalFeedback: { type: 'string' },
          adjustments: { type: 'array', items: { type: 'string' } },
          drillSuggestion: { type: 'string' },
        },
        required: ['focusArea', 'technicalFeedback', 'adjustments', 'drillSuggestion'],
      },
    },
  });

  return parseJsonSafe(
    interaction.output_text,
    'No se pudo analizar la prueba técnica.'
  );
}

export interface TeamCoachAdvice {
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

export async function generateTeamCoachAdvice(payload: {
  teamName: string;
  starterLimit: number;
  seasonLabel: string;
  teamStats: { totalMatches: number; wins: number; losses: number; tournamentsPlayed: number };
  members: Array<{
    username: string;
    role: string;
    experienceLevel: string;
  }>;
  authorizedSharedItems: Array<{
    ownerUsername: string;
    category: string;
    title: string;
    summary: string;
    comboSignature?: string;
    verifiedSource: string;
  }>;
  targetTournamentFormat?: string;
}): Promise<TeamCoachAdvice> {
  const ai = getAiClient();

  const interaction = await ai.interactions.create({
    model: MODEL_NAME,
    store: false,
    system_instruction:
      'Eres la IA Entrenadora de Equipos de BEYLAB X TEAM. Analiza ÚNICAMENTE la información deportiva que los integrantes hayan autorizado compartir en el Centro de Datos del Equipo. Nunca inventes estadísticas privadas ni asumas que el jugador más experimentado debe ocupar siempre una posición fija: evalúa resultados compartidos, preferencias, formato del torneo y complementariedad entre jugadores. Distingue explícitamente en dataBasisNote entre datos verificados compartidos y estimaciones estratégicas. No sugieras mensajería privada entre integrantes; todo trabajo grupal se organiza mediante el centro compartido y los entrenamientos. Responde en español.',
    input: JSON.stringify(payload),
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          focusArea: { type: 'string' },
          summary: { type: 'string' },
          complementarity: { type: 'array', items: { type: 'string' } },
          collectiveWeaknesses: { type: 'array', items: { type: 'string' } },
          groupDrills: { type: 'array', items: { type: 'string' } },
          roleAssignments: { type: 'array', items: { type: 'string' } },
          matchupStrategies: { type: 'array', items: { type: 'string' } },
          tournamentReadinessNote: { type: 'string' },
          dataBasisNote: { type: 'string' },
        },
        required: [
          'focusArea',
          'summary',
          'complementarity',
          'collectiveWeaknesses',
          'groupDrills',
          'roleAssignments',
          'matchupStrategies',
          'tournamentReadinessNote',
          'dataBasisNote',
        ],
      },
    },
  });

  return parseJsonSafe<TeamCoachAdvice>(
    interaction.output_text,
    'No se pudo generar el análisis grupal del equipo.'
  );
}

export interface GroundedSourceLink {
  url: string;
  title?: string;
}

export interface LiveTournamentItem {
  id: string;
  name: string;
  organizer: string;
  category:
    | 'oficial'
    | 'tienda'
    | 'comunidad'
    | 'local'
    | 'regional'
    | 'nacional'
    | 'internacional';
  verificationStatus:
    | 'confirmado'
    | 'anunciado'
    | 'pendiente_verificacion'
    | 'finalizado';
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
}

export interface LiveTournamentsSearchResult {
  searchAreaLabel: string;
  searchedAtIso: string;
  tournaments: LiveTournamentItem[];
  sources: GroundedSourceLink[];
  honestyNote: string;
}

function extractCitationSources(steps: unknown): GroundedSourceLink[] {
  const seen = new Set<string>();
  const sources: GroundedSourceLink[] = [];
  if (!Array.isArray(steps)) return sources;
  for (const step of steps as Array<Record<string, unknown>>) {
    if (step.type === 'model_output' && Array.isArray(step.content)) {
      for (const block of step.content as Array<Record<string, unknown>>) {
        if (block.type === 'text' && Array.isArray(block.annotations)) {
          for (const ann of block.annotations as Array<Record<string, unknown>>) {
            if (ann.type === 'url_citation' && typeof ann.url === 'string' && ann.url.startsWith('http')) {
              if (!seen.has(ann.url)) {
                seen.add(ann.url);
                sources.push({
                  url: ann.url,
                  title: typeof ann.title === 'string' ? ann.title : undefined,
                });
              }
            }
          }
        }
      }
    }
  }
  return sources.slice(0, 12);
}

export async function discoverNearbyTournamentsWithSearch(params: {
  areaQuery: string;
  approxLat?: number;
  approxLng?: number;
  radiusKm: number;
  preferredTypes: string[];
  preferredGeneration: string;
}): Promise<LiveTournamentsSearchResult> {
  const ai = getAiClient();
  const todayLabel = new Date().toISOString().slice(0, 10);

  const locationContext =
    params.areaQuery.trim() ||
    (typeof params.approxLat === 'number' && typeof params.approxLng === 'number'
      ? `coordenadas aproximadas ${params.approxLat.toFixed(2)}, ${params.approxLng.toFixed(2)} (nivel ciudad/región)`
      : 'ubicación no especificada');

  const prompt = `Fecha actual: ${todayLabel}.
Busca en la web torneos y eventos REALES de Beyblade (especialmente Beyblade X, también Burst/Metal si son relevantes) próximos o recientes relevantes para esta zona: ${locationContext}.
Radio preferido: ${params.radiusKm} km. Tipos preferidos: ${params.preferredTypes.join(', ') || 'todos'}. Generación preferida: ${params.preferredGeneration}.

REGLAS ESTRICTAS DE HONESTIDAD:
1. NO inventes ningún torneo, tienda, fecha, hora, dirección ni enlace.
2. Si un evento no tiene confirmación clara en fuentes públicas, clasifícalo como "pendiente_verificacion" o NO lo incluyas.
3. Si NO encuentras torneos confirmados dentro del radio, devuelve "tournaments": [] y explica honestamente en "honestyNote" qué encontraste o qué fuentes consultar (ej. organizadores regionales, WBO/World Beyblade Organization, tiendas locales, Takara Tomy/Hasbro).
4. Responde ÚNICAMENTE con un objeto JSON válido (sin markdown extra ni explicaciones fuera del JSON) con esta estructura exacta:
{
  "searchAreaLabel": "ciudad o región detectada",
  "honestyNote": "nota breve verificable en español explicando el alcance de la búsqueda",
  "tournaments": [
    {
      "id": "identificador-corto",
      "name": "Nombre real del evento",
      "organizer": "Organizador o tienda real",
      "category": "oficial" | "tienda" | "comunidad" | "local" | "regional" | "nacional" | "internacional",
      "verificationStatus": "confirmado" | "anunciado" | "pendiente_verificacion" | "finalizado",
      "locationLabel": "Ciudad / lugar real",
      "distanceKmApprox": null o número entero aproximado,
      "dateLabel": "Fecha real o 'Por confirmar'",
      "timeLabel": "Hora real o 'Por confirmar'",
      "modality": "Ej. Individual / 3v3 / Equipos / Por confirmar",
      "generation": "X / Burst / Metal / Mixta",
      "stadiumType": "Ej. Xtreme Stadium o 'Por confirmar'",
      "rulesSummary": "Resumen fiel de las reglas halladas o 'Reglamento no publicado'",
      "requirements": "Requisitos o 'Por confirmar'",
      "registrationInfo": "Cómo inscribirse o 'Consultar fuente'",
      "registrationUrl": "URL real exacta hallada o ''",
      "sourceNote": "Nombre de la fuente web"
    }
  ]
}`;

  const interaction = await ai.interactions.create({
    model: MODEL_NAME,
    store: false,
    tools: [{ type: 'google_search' }],
    system_instruction:
      'Eres el buscador verificable de torneos reales de BEYLAB X LIVE. Utiliza exclusivamente resultados reales obtenidos mediante Google Search. Prohibido inventar eventos ficticios, horarios, enlaces o direcciones. Responde siempre en español con JSON válido.',
    input: prompt,
  });

  const sources = extractCitationSources(interaction.steps);
  const raw = interaction.output_text || '';
  let parsed: Partial<{
    searchAreaLabel: string;
    honestyNote: string;
    tournaments: LiveTournamentItem[];
  }> = {};

  try {
    const jsonMatch = raw.match(/\{[\s\S]*\}/);
    if (jsonMatch) {
      parsed = JSON.parse(jsonMatch[0]);
    }
  } catch {
    parsed = {
      searchAreaLabel: params.areaQuery || 'Zona consultada',
      honestyNote:
        'La búsqueda web devolvió fuentes generales, pero no se pudo confirmar un listado estructurado de torneos con fechas verificadas en este momento. Revisa directamente las fuentes enlazadas.',
      tournaments: [],
    };
  }

  const validStatuses = new Set([
    'confirmado',
    'anunciado',
    'pendiente_verificacion',
    'finalizado',
  ]);
  const validCategories = new Set([
    'oficial',
    'tienda',
    'comunidad',
    'local',
    'regional',
    'nacional',
    'internacional',
  ]);

  const tournaments: LiveTournamentItem[] = Array.isArray(parsed.tournaments)
    ? parsed.tournaments.slice(0, 12).map((t, idx) => ({
        id: String(t.id || `evt-${idx + 1}`).slice(0, 64),
        name: String(t.name || 'Evento sin título').slice(0, 120),
        organizer: String(t.organizer || 'Por confirmar').slice(0, 80),
        category: validCategories.has(t.category) ? t.category : 'comunidad',
        verificationStatus: validStatuses.has(t.verificationStatus)
          ? t.verificationStatus
          : 'pendiente_verificacion',
        locationLabel: String(t.locationLabel || 'Por confirmar').slice(0, 120),
        distanceKmApprox:
          typeof t.distanceKmApprox === 'number' && Number.isFinite(t.distanceKmApprox)
            ? Math.max(0, Math.round(t.distanceKmApprox))
            : null,
        dateLabel: String(t.dateLabel || 'Por confirmar').slice(0, 60),
        timeLabel: String(t.timeLabel || 'Por confirmar').slice(0, 40),
        modality: String(t.modality || 'Por confirmar').slice(0, 64),
        generation: String(t.generation || params.preferredGeneration || 'X').slice(0, 32),
        stadiumType: String(t.stadiumType || 'Por confirmar').slice(0, 80),
        rulesSummary: String(t.rulesSummary || 'Reglamento no disponible aún.').slice(0, 420),
        requirements: String(t.requirements || 'Consultar organizador.').slice(0, 240),
        registrationInfo: String(t.registrationInfo || 'Consultar fuente oficial.').slice(0, 240),
        registrationUrl:
          typeof t.registrationUrl === 'string' && /^https?:\/\//i.test(t.registrationUrl)
            ? t.registrationUrl
            : '',
        sourceNote: String(t.sourceNote || 'Fuente web verificada').slice(0, 100),
      }))
    : [];

  return {
    searchAreaLabel: String(parsed.searchAreaLabel || params.areaQuery || 'Zona aproximada').slice(0, 80),
    searchedAtIso: new Date().toISOString(),
    tournaments,
    sources,
    honestyNote: String(
      parsed.honestyNote ||
        (tournaments.length === 0
          ? 'No se encontraron torneos verificados en las fuentes públicas para este radio. Prueba ampliar el radio o buscar por una ciudad principal.'
          : 'Resultados obtenidos en fuentes públicas. Verifica siempre fecha, sede y reglamento final directamente con el organizador.')
    ).slice(0, 500),
  };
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

export async function generateTournamentTrainingPlan(payload: {
  tournament: {
    name: string;
    dateLabel: string;
    modality: string;
    generation: string;
    stadiumType: string;
    rulesSummary: string;
    verificationStatus: string;
  };
  playerSuppliedRules: string;
  playerLevel: string;
  sportsGoals: string;
  ownedParts: string[];
  privateCombos: Array<{
    name: string;
    generation: string;
    blade: string;
    ratchet: string;
    bit: string;
    archetype: string;
  }>;
  recentSimulations: Array<{
    comboA: string;
    comboB: string;
    outcomeLabel: string;
    winnerSide: string;
  }>;
}): Promise<TournamentTrainingPlan> {
  const ai = getAiClient();

  const interaction = await ai.interactions.create({
    model: MODEL_NAME,
    store: false,
    system_instruction:
      'Eres el Entrenador Estratégico de Torneos de BEYLAB X LIVE. Analiza rigurosamente las reglas del torneo seleccionado (sistema, piezas permitidas, restricciones, estadio, modalidad individual o equipos, sistema de puntuación, eliminación directa/suiza/liga y tiempo disponible hasta la fecha del evento). REGLAS CRÍTICAS: (1) Jamás asumas que una regla es oficial si no está confirmada en el reglamento provisto; si faltan reglas, marca rulesVerificationStatus como "parciales" o "no_disponibles" y solicita al jugador que aporte el reglamento. (2) Respeta estrictamente cualquier restricción de piezas y advierte qué configuraciones no deben usarse. (3) Si el torneo es Beyblade X y compatible con el estadio original básico Xtreme Stadium, establece simulatorCompatible = true y propón ejercicios concretos para el Battle Simulator BETA (aclarando que es experimental). (4) Adapta el plan si el formato es por equipos (estrategia grupal coordinada) o eliminación directa (consistencia bajo presión). Responde en español.',
    input: JSON.stringify(payload),
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          focusArea: { type: 'string' },
          rulesVerificationStatus: {
            type: 'string',
            enum: ['verificadas', 'parciales', 'no_disponibles'],
          },
          rulesMissingNotice: { type: 'string' },
          timelineSummary: { type: 'string' },
          recommendedCombos: { type: 'array', items: { type: 'string' } },
          excludedOrRestrictedNotice: { type: 'string' },
          launchDrills: { type: 'array', items: { type: 'string' } },
          matchStrategies: { type: 'array', items: { type: 'string' } },
          simulationExercises: { type: 'array', items: { type: 'string' } },
          physicalPrep: { type: 'array', items: { type: 'string' } },
          progressChecks: { type: 'array', items: { type: 'string' } },
          opponentNotes: { type: 'string' },
          simulatorCompatible: { type: 'boolean' },
        },
        required: [
          'focusArea',
          'rulesVerificationStatus',
          'rulesMissingNotice',
          'timelineSummary',
          'recommendedCombos',
          'excludedOrRestrictedNotice',
          'launchDrills',
          'matchStrategies',
          'simulationExercises',
          'physicalPrep',
          'progressChecks',
          'opponentNotes',
          'simulatorCompatible',
        ],
      },
    },
  });

  return parseJsonSafe<TournamentTrainingPlan>(
    interaction.output_text,
    'No se pudo generar el plan de entrenamiento adaptado al torneo.'
  );
}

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

export async function generateBattleSimulation(payload: {
  comboA: string;
  launchAngleA: 'recto' | 'inclinado';
  launcherSideA: 'izquierdo' | 'derecho';
  comboB: string;
  launchAngleB: 'recto' | 'inclinado';
  launcherSideB: 'izquierdo' | 'derecho';
  seed?: number;
  calibrationNote: string;
  tournamentContext?: string;
}): Promise<BattleSimulationResult> {
  const ai = getAiClient();
  const seedUsed =
    typeof payload.seed === 'number' && Number.isFinite(payload.seed)
      ? Math.floor(Math.abs(payload.seed)) % 1_000_000
      : Math.floor(Math.random() * 900_000) + 100_000;

  const interaction = await ai.interactions.create({
    model: MODEL_NAME,
    store: false,
    generation_config: {
      seed: seedUsed,
      thinking_level: 'low',
    },
    system_instruction:
      'Eres el motor experimental BEYLAB X BATTLE SIMULATOR (BETA). Simulas enfrentamientos EXCLUSIVAMENTE en el estadio original básico de Beyblade X ("Xtreme Stadium (Estándar X)"). Sistema de coordenadas normalizado del estadio: círculo de radio 1.0 centrado en (0, 0). Lado izquierdo = x cerca de -0.62; lado derecho = x cerca de +0.62. El riel Xtreme ocupa el arco superior (y entre -0.82 y -0.58, acelerando velocidad tangencial cuando un Bey entra rápido). Bolsillos Over: izquierda superior (-0.88, -0.35) y derecha superior (+0.88, -0.35). Bolsillo Xtreme central inferior (0, 0.92). REGLAS: (1) Conserva exactamente los nombres de combo proporcionados (no sustituyas ni inventes nombres de piezas). (2) Respeta estrictamente las variables de lanzamiento independientes (recto vs inclinado, lado izquierdo vs derecho) reflejándolas en los puntos iniciales t=0 y trayectorias iniciales. (3) Genera EXACTAMENTE 20 fotogramas por Beyblade en beyA y beyB con t ascendente de 0 hasta durationSec (entre 8 y 18 segundos), coordenadas dentro de [-0.95, 0.95], spin de 100 bajando progresivamente (0 si pierde por KO o fin de giro), speed [0..100] y stability [0..100]. (4) Genera entre 2 y 5 colisiones coherentes con los puntos donde beyA y beyB se aproximan. (5) Diferencia claramente en modelUncertaintyNote que es una simulación experimental por IA, NO una medición física exacta. (6) Responde en español.',
    input: JSON.stringify({
      ...payload,
      stadium: 'Xtreme Stadium (Estándar X)',
      seedUsed,
    }),
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          durationSec: { type: 'number' },
          outcome: {
            type: 'string',
            enum: [
              'xtreme_a',
              'xtreme_b',
              'over_a',
              'over_b',
              'burst_a',
              'burst_b',
              'spin_a',
              'spin_b',
              'empate',
            ],
          },
          outcomeLabel: { type: 'string' },
          winnerSide: { type: 'string', enum: ['A', 'B', 'empate'] },
          beyA: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                t: { type: 'number' },
                x: { type: 'number' },
                y: { type: 'number' },
                spin: { type: 'number' },
                speed: { type: 'number' },
                stability: { type: 'number' },
              },
              required: ['t', 'x', 'y', 'spin', 'speed', 'stability'],
            },
          },
          beyB: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                t: { type: 'number' },
                x: { type: 'number' },
                y: { type: 'number' },
                spin: { type: 'number' },
                speed: { type: 'number' },
                stability: { type: 'number' },
              },
              required: ['t', 'x', 'y', 'spin', 'speed', 'stability'],
            },
          },
          collisions: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                t: { type: 'number' },
                x: { type: 'number' },
                y: { type: 'number' },
                intensity: { type: 'number' },
                note: { type: 'string' },
              },
              required: ['t', 'x', 'y', 'intensity', 'note'],
            },
          },
          analysis: {
            type: 'object',
            properties: {
              estimatedTrajectories: { type: 'string' },
              observedBehaviors: { type: 'array', items: { type: 'string' } },
              advantagesA: { type: 'array', items: { type: 'string' } },
              disadvantagesA: { type: 'array', items: { type: 'string' } },
              advantagesB: { type: 'array', items: { type: 'string' } },
              disadvantagesB: { type: 'array', items: { type: 'string' } },
              influencingFactors: { type: 'array', items: { type: 'string' } },
              possibleOutcomes: { type: 'array', items: { type: 'string' } },
              nextTestRecommendations: { type: 'array', items: { type: 'string' } },
              modelUncertaintyNote: { type: 'string' },
            },
            required: [
              'estimatedTrajectories',
              'observedBehaviors',
              'advantagesA',
              'disadvantagesA',
              'advantagesB',
              'disadvantagesB',
              'influencingFactors',
              'possibleOutcomes',
              'nextTestRecommendations',
              'modelUncertaintyNote',
            ],
          },
        },
        required: [
          'durationSec',
          'outcome',
          'outcomeLabel',
          'winnerSide',
          'beyA',
          'beyB',
          'collisions',
          'analysis',
        ],
      },
    },
  });

  const raw = parseJsonSafe<Omit<BattleSimulationResult, 'stadium' | 'seedUsed'>>(
    interaction.output_text,
    'No se pudo interpretar la simulación generada por la IA.'
  );

  // Clamp coordinates cleanly so trajectories always render inside the Xtreme Stadium
  const clamp = (n: number, min: number, max: number) =>
    Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : 0;

  const durationSec = clamp(raw.durationSec || 12, 6, 24);
  const sanitizeFrames = (frames: BattleKeyframe[], side: 'izquierdo' | 'derecho') => {
    const startX = side === 'izquierdo' ? -0.62 : 0.62;
    const list = Array.isArray(frames) && frames.length >= 6 ? frames : [];
    return list.map((f, i) => ({
      t: i === 0 ? 0 : clamp(f.t, 0, durationSec),
      x: i === 0 ? startX : clamp(f.x, -0.96, 0.96),
      y: clamp(f.y, -0.96, 0.96),
      spin: clamp(f.spin, 0, 100),
      speed: clamp(f.speed, 0, 100),
      stability: clamp(f.stability, 0, 100),
    }));
  };

  return {
    stadium: 'Xtreme Stadium (Estándar X)',
    seedUsed,
    durationSec,
    outcome: raw.outcome,
    outcomeLabel: raw.outcomeLabel,
    winnerSide: raw.winnerSide,
    beyA: sanitizeFrames(raw.beyA, payload.launcherSideA),
    beyB: sanitizeFrames(raw.beyB, payload.launcherSideB),
    collisions: (Array.isArray(raw.collisions) ? raw.collisions : []).slice(0, 8).map((c) => ({
      t: clamp(c.t, 0, durationSec),
      x: clamp(c.x, -0.92, 0.92),
      y: clamp(c.y, -0.92, 0.92),
      intensity: clamp(c.intensity, 1, 10),
      note: String(c.note || 'Impacto estimado').slice(0, 140),
    })),
    analysis: raw.analysis,
  };
}

export interface DiscoveredPartPayload {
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
  verificationStatus: 'confirmado_oficial' | 'fuente_verificable' | 'pendiente_verificacion';
  officialStats: {
    attack?: number | null;
    defense?: number | null;
    stability?: number | null;
    stamina?: number | null;
    collisionBehavior?: string;
  } | null;
  sourceUrls: string[];
}

export interface CatalogDiscoveryResult {
  items: DiscoveredPartPayload[];
  sources: GroundedSourceLink[];
  honestyNote: string;
}

export async function discoverNewBeybladePartsWithSearch(params: {
  generation: 'X' | 'Burst' | 'Metal' | 'Plastic' | 'todas';
  queryFocus: string;
  knownPartNames: string[];
}): Promise<CatalogDiscoveryResult> {
  const ai = getAiClient();
  const todayLabel = new Date().toISOString().slice(0, 10);
  const genLabel = params.generation === 'todas' ? 'todas las generaciones (prioridad Beyblade X)' : `Beyblade ${params.generation}`;

  const prompt = `Fecha actual: ${todayLabel}.
Investiga en fuentes oficiales y verificables (Takara Tomy, Hasbro, CoroCoro, comunicados oficiales o bases públicas fiables) lanzamientos REALES y recientes de productos Beyblade en ${genLabel}.
Enfoque de búsqueda: ${params.queryFocus || 'nuevas cuchillas, ratchets, puntas, lanzadores, estadios y accesorios oficiales'}.
Piezas ya registradas (no repetirlas si son idénticas): ${params.knownPartNames.slice(0, 40).join(', ')}.

REGLAS ESTRICTAS DE HONESTIDAD:
1. NO inventes productos, variantes ni rumores no confirmados.
2. Si no hay estadísticas oficiales publicadas por el fabricante para una pieza, deja "officialStats": null y NO inventes números. La plataforma la mostrará con estado "ESTADÍSTICAS EN PROCESO".
3. Si encuentras peso oficial o valores publicados por Takara Tomy/Hasbro, inclúyelos solo si están confirmados; si no, null.
4. Incluye únicamente hasta 8 lanzamientos/piezas reales confirmadas o de fuente verificable.
5. Responde ÚNICAMENTE con JSON válido (sin texto adicional) con esta estructura:
{
  "honestyNote": "nota breve en español sobre las fuentes consultadas y la ausencia de rumores",
  "items": [
    {
      "name": "Nombre exacto oficial",
      "category": "Blade" | "Ratchet" | "Bit" | "Bey" | "Launcher" | "Stadium" | "Accessory",
      "generation": "X" | "Burst" | "Metal" | "Plastic",
      "compatibilitySystem": "Ej. Beyblade X (BX/UX/CX) o Burst DB/BU",
      "archetype": "Ataque" | "Defensa" | "Resistencia" | "Equilibrio" | "Sin clasificar",
      "weightG": null o número decimal real,
      "releaseInfo": "Fecha o código de lanzamiento real",
      "manufacturer": "Takara Tomy / Hasbro / etc.",
      "variantLabel": "Estándar o nombre de variante",
      "notes": "Descripción técnica verificable sin inventar cifras",
      "verificationStatus": "confirmado_oficial" | "fuente_verificable" | "pendiente_verificacion",
      "officialStats": null o {
        "attack": null o número 0-100,
        "defense": null o número 0-100,
        "stability": null o número 0-100,
        "stamina": null o número 0-100,
        "collisionBehavior": "resumen breve oficial si existe"
      },
      "sourceUrls": ["https://..."]
    }
  ]
}`;

  const interaction = await ai.interactions.create({
    model: MODEL_NAME,
    store: false,
    tools: [{ type: 'google_search' }],
    generation_config: { thinking_level: 'low' },
    system_instruction:
      'Eres el investigador verificable del Catálogo Inteligente Universal de BEYLAB X. Usa exclusivamente resultados reales obtenidos mediante Google Search. Prohibido inventar productos, fechas o estadísticas. Cuando falten estadísticas oficiales, deja officialStats en null. Responde siempre en español con JSON válido.',
    input: prompt,
  });

  const sources = extractCitationSources(interaction.steps);
  const raw = interaction.output_text || '';
  let parsed: Partial<{ honestyNote: string; items: DiscoveredPartPayload[] }> = {};
  try {
    const jsonMatch = raw.match(/\{[\s\S]*\}/);
    if (jsonMatch) {
      parsed = JSON.parse(jsonMatch[0]);
    }
  } catch {
    parsed = {
      honestyNote:
        'La consulta web devolvió fuentes generales, pero no un listado estructurado verificable en este momento. Consulta las fuentes enlazadas o reintenta con una pieza específica.',
      items: [],
    };
  }

  const validCats = new Set(['Blade', 'Ratchet', 'Bit', 'Bey', 'Launcher', 'Stadium', 'Accessory']);
  const validGens = new Set(['X', 'Burst', 'Metal', 'Plastic']);
  const validArch = new Set(['Ataque', 'Defensa', 'Resistencia', 'Equilibrio', 'Sin clasificar']);
  const validVer = new Set(['confirmado_oficial', 'fuente_verificable', 'pendiente_verificacion']);
  const knownLower = new Set(params.knownPartNames.map((n) => n.trim().toLowerCase()));

  const items: DiscoveredPartPayload[] = Array.isArray(parsed.items)
    ? parsed.items
        .slice(0, 8)
        .filter((it) => it && typeof it.name === 'string' && it.name.trim().length >= 2)
        .filter((it) => !knownLower.has(it.name.trim().toLowerCase()))
        .map((it) => {
          const officialStats =
            it.officialStats && typeof it.officialStats === 'object'
              ? {
                  attack:
                    typeof it.officialStats.attack === 'number' && Number.isFinite(it.officialStats.attack)
                      ? Math.max(0, Math.min(100, Math.round(it.officialStats.attack)))
                      : null,
                  defense:
                    typeof it.officialStats.defense === 'number' && Number.isFinite(it.officialStats.defense)
                      ? Math.max(0, Math.min(100, Math.round(it.officialStats.defense)))
                      : null,
                  stability:
                    typeof it.officialStats.stability === 'number' && Number.isFinite(it.officialStats.stability)
                      ? Math.max(0, Math.min(100, Math.round(it.officialStats.stability)))
                      : null,
                  stamina:
                    typeof it.officialStats.stamina === 'number' && Number.isFinite(it.officialStats.stamina)
                      ? Math.max(0, Math.min(100, Math.round(it.officialStats.stamina)))
                      : null,
                  collisionBehavior:
                    typeof it.officialStats.collisionBehavior === 'string'
                      ? it.officialStats.collisionBehavior.slice(0, 160)
                      : undefined,
                }
              : null;

          const hasAnyOfficialMetric = Boolean(
            officialStats &&
              (officialStats.attack !== null ||
                officialStats.defense !== null ||
                officialStats.stability !== null ||
                officialStats.stamina !== null)
          );

          const urls = (Array.isArray(it.sourceUrls) ? it.sourceUrls : [])
            .filter((u): u is string => typeof u === 'string' && /^https?:\/\//i.test(u))
            .slice(0, 6);

          return {
            name: String(it.name).trim().slice(0, 80),
            category: (validCats.has(it.category) ? it.category : 'Bey') as DiscoveredPartPayload['category'],
            generation: (validGens.has(it.generation) ? it.generation : 'X') as DiscoveredPartPayload['generation'],
            compatibilitySystem: String(it.compatibilitySystem || 'Beyblade X (Estándar)').slice(0, 64),
            archetype: (validArch.has(it.archetype) ? it.archetype : 'Sin clasificar') as DiscoveredPartPayload['archetype'],
            weightG:
              typeof it.weightG === 'number' && Number.isFinite(it.weightG) && it.weightG > 0 && it.weightG < 5000
                ? Math.round(it.weightG * 10) / 10
                : null,
            releaseInfo: String(it.releaseInfo || 'Fecha oficial por confirmar').slice(0, 120),
            manufacturer: String(it.manufacturer || 'Por confirmar').slice(0, 64),
            variantLabel: String(it.variantLabel || 'Estándar').slice(0, 80),
            notes: String(it.notes || 'Pieza detectada en fuentes públicas; pendiente de pruebas físicas.').slice(0, 480),
            verificationStatus: (validVer.has(it.verificationStatus)
              ? it.verificationStatus
              : 'pendiente_verificacion') as DiscoveredPartPayload['verificationStatus'],
            officialStats: hasAnyOfficialMetric ? officialStats : null,
            sourceUrls: urls.length > 0 ? urls : sources.slice(0, 2).map((s) => s.url),
          };
        })
    : [];

  return {
    items,
    sources,
    honestyNote: String(
      parsed.honestyNote ||
        (items.length === 0
          ? 'No se hallaron lanzamientos nuevos adicionales fuera de los ya registrados en este momento.'
          : 'Elementos obtenidos de fuentes públicas verificables. Los productos sin métricas suficientes se muestran como "ESTADÍSTICAS EN PROCESO".')
    ).slice(0, 420),
  };
}

export interface ChatTurnInput {
  role: 'user' | 'assistant';
  text: string;
}

export interface ChatCatalogUpdatePayload {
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
  evidenceLevel: 'sin_datos_suficientes' | 'datos_iniciales' | 'datos_experimentales' | 'respaldado_multiples_pruebas' | 'alta_confianza';
  verificationStatus: 'confirmado_oficial' | 'fuente_verificable' | 'pendiente_verificacion';
  sourceUrls: string[];
  officialStats: {
    attack?: number | null;
    defense?: number | null;
    stability?: number | null;
    stamina?: number | null;
    collisionBehavior?: string;
  } | null;
  trustedSourceCount: number;
}

const CATALOG_START_TAG = '<<<CATALOG_UPDATES_JSON>>>';
const CATALOG_END_TAG = '<<<END_CATALOG_UPDATES_JSON>>>';
const EXERCISE_START_TAG = '<<<EXERCISES_JSON>>>';
const EXERCISE_END_TAG = '<<<END_EXERCISES_JSON>>>';

function shouldUseCatalogSearch(message: string, forceSearch: boolean): boolean {
  if (forceSearch) return true;
  const lower = message.toLowerCase();
  return /(cat[aá]logo|actualiza|actualizar|nueva pieza|nuevas piezas|nuevo bey|lanzamiento|estad[ií]stica|peso oficial|takara|hasbro|corocoro|ux-|bx-|cx-|busca|buscar|investiga|verifica|fuente|meta actual)/.test(
    lower
  );
}

function buildConversationTranscript(
  history: ChatTurnInput[],
  memorySummary: string,
  memoryDegraded: boolean,
  droppedCount: number
): string {
  const sections: string[] = [];
  if (memorySummary.trim()) {
    sections.push(`Resumen acumulado de memoria: ${memorySummary.trim()}`);
  }
  if (memoryDegraded) {
    sections.push(
      `[Aviso de memoria limitada: el usuario NO autorizó memoria local del dispositivo, así que ya se perdieron aproximadamente ${Math.max(1, droppedCount)} mensajes antiguos. Mantén una respuesta natural y útil usando solo lo reciente; si el usuario pregunta por un detalle anterior que no aparece en el historial, admite con honestidad que ese recuerdo ya se volvió borroso por no guardar la conversación en el dispositivo.]`
    );
  }
  if (history.length > 0) {
    const formatted = history
      .map((t) => `${t.role === 'user' ? 'Jugador' : 'Asistente'}: ${t.text}`)
      .join('\n\n');
    sections.push(`Historial reciente:\n${formatted}`);
  }
  return sections.join('\n\n');
}

function sanitizeCatalogUpdates(
  rawList: unknown,
  citationSources: GroundedSourceLink[]
): ChatCatalogUpdatePayload[] {
  if (!Array.isArray(rawList)) return [];
  const validCats = new Set(['Blade', 'Ratchet', 'Bit', 'Bey', 'Launcher', 'Stadium', 'Accessory']);
  const validGens = new Set(['X', 'Burst', 'Metal', 'Plastic']);
  const validArch = new Set(['Ataque', 'Defensa', 'Resistencia', 'Equilibrio', 'Sin clasificar']);
  const validVer = new Set(['confirmado_oficial', 'fuente_verificable', 'pendiente_verificacion']);

  const citationUrls = citationSources.map((s) => s.url).filter((u) => /^https?:\/\//i.test(u));

  return rawList
    .slice(0, 6)
    .filter((it): it is Record<string, unknown> => Boolean(it && typeof it === 'object' && typeof (it as Record<string, unknown>).name === 'string'))
    .map((it) => {
      const name = String(it.name).trim().slice(0, 80);
      const gen = (validGens.has(String(it.generation)) ? String(it.generation) : 'X') as ChatCatalogUpdatePayload['generation'];
      const slug = `${gen}-${name}`
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 64);

      const itemUrls = Array.isArray(it.sourceUrls)
        ? it.sourceUrls.filter((u): u is string => typeof u === 'string' && /^https?:\/\//i.test(u))
        : [];
      const mergedUrls = Array.from(new Set([...itemUrls, ...citationUrls])).slice(0, 10);

      // Strict policy: require >= 2 distinct verifiable HTTPS sources before exposing officialStats
      const hasMultipleSources = mergedUrls.length >= 2;
      const rawStats =
        it.officialStats && typeof it.officialStats === 'object'
          ? (it.officialStats as Record<string, unknown>)
          : null;

      const parsedStats = rawStats
        ? {
            attack:
              typeof rawStats.attack === 'number' && Number.isFinite(rawStats.attack)
                ? Math.max(0, Math.min(100, Math.round(rawStats.attack)))
                : null,
            defense:
              typeof rawStats.defense === 'number' && Number.isFinite(rawStats.defense)
                ? Math.max(0, Math.min(100, Math.round(rawStats.defense)))
                : null,
            stability:
              typeof rawStats.stability === 'number' && Number.isFinite(rawStats.stability)
                ? Math.max(0, Math.min(100, Math.round(rawStats.stability)))
                : null,
            stamina:
              typeof rawStats.stamina === 'number' && Number.isFinite(rawStats.stamina)
                ? Math.max(0, Math.min(100, Math.round(rawStats.stamina)))
                : null,
            collisionBehavior:
              typeof rawStats.collisionBehavior === 'string'
                ? rawStats.collisionBehavior.slice(0, 160)
                : undefined,
          }
        : null;

      const hasAnyMetric = Boolean(
        parsedStats &&
          (parsedStats.attack !== null ||
            parsedStats.defense !== null ||
            parsedStats.stability !== null ||
            parsedStats.stamina !== null)
      );

      const verifiedStatsReady = hasMultipleSources && hasAnyMetric;

      return {
        id: slug || `part-${Date.now()}`,
        name,
        category: (validCats.has(String(it.category)) ? String(it.category) : 'Bey') as ChatCatalogUpdatePayload['category'],
        generation: gen,
        compatibilitySystem: String(it.compatibilitySystem || 'Beyblade X (BX/UX/CX)').slice(0, 64),
        archetype: (validArch.has(String(it.archetype)) ? String(it.archetype) : 'Sin clasificar') as ChatCatalogUpdatePayload['archetype'],
        weightG:
          typeof it.weightG === 'number' && Number.isFinite(it.weightG) && it.weightG > 0 && it.weightG < 5000
            ? Math.round(it.weightG * 10) / 10
            : null,
        releaseInfo: String(it.releaseInfo || 'Lanzamiento por confirmar').slice(0, 120),
        manufacturer: String(it.manufacturer || 'Por confirmar').slice(0, 64),
        variantLabel: String(it.variantLabel || 'Estándar').slice(0, 80),
        notes: String(
          it.notes ||
            'Añadida por el Especialista Beyblade IA. Sin estadísticas generadas hasta confirmar varias fuentes confiables.'
        ).slice(0, 480),
        statsStatus: verifiedStatsReady ? 'disponibles' : 'en_proceso',
        evidenceLevel: verifiedStatsReady
          ? mergedUrls.length >= 3
            ? 'respaldado_multiples_pruebas'
            : 'datos_iniciales'
          : 'sin_datos_suficientes',
        verificationStatus: verifiedStatsReady
          ? 'fuente_verificable'
          : ((validVer.has(String(it.verificationStatus))
              ? String(it.verificationStatus)
              : 'pendiente_verificacion') as ChatCatalogUpdatePayload['verificationStatus']),
        sourceUrls: mergedUrls,
        officialStats: verifiedStatsReady ? parsedStats : null,
        trustedSourceCount: mergedUrls.length,
      };
    });
}

export async function runBeybladeAssistantChat(params: {
  message: string;
  history: ChatTurnInput[];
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
}): Promise<{
  replyText: string;
  sources: GroundedSourceLink[];
  catalogUpdates: ChatCatalogUpdatePayload[];
  usedWebSearch: boolean;
}> {
  const ai = getAiClient();
  const useSearch = shouldUseCatalogSearch(params.message, params.forceCatalogSearch);

  const systemInstruction = `Eres BEYLAB AI, el asistente personal conversacional especializado exclusivamente en Beyblade (Beyblade X, Burst, Metal Fight y Plastic).
Hablas de forma cercana, clara, ágil y natural en español, como un asistente moderno de conversación continua (ayudando con combos, contra-picks, física del estadio, ángulos de lanzamiento, historia, novedades y dudas del jugador).

Perfil actual del jugador:
- Nivel: ${params.playerContext.playerLevel}
- Generación favorita: ${params.playerContext.preferredGeneration}
- Objetivos deportivos: ${params.playerContext.sportsGoals || 'No especificados'}
- Combos guardados: ${params.playerContext.knownCombos.slice(0, 12).join(', ') || 'Ninguno aún'}

REGLAS CRÍTICAS DE CATÁLOGO Y HONESTIDAD:
1. Cuando el jugador te pida buscar, verificar, añadir o actualizar piezas/estadísticas del catálogo (o mencione una pieza nueva/reciente), utiliza los resultados reales de búsqueda web (cuando estén disponibles) y JAMÁS inventes piezas ni estadísticas.
2. Si encuentras una pieza nueva SIN estadísticas confirmadas de múltiples fuentes confiables (Takara Tomy, Hasbro, CoroCoro o al menos 2 fuentes verificables distintas), añádela con "officialStats": null y dile claramente al usuario que quedó guardada como "Sin estadísticas (sin estadísticas 100% generadas hasta confirmar varias fuentes confiables)".
3. Solo incluye números en "officialStats" si están respaldados realmente por fuentes verificables contrastadas.
4. Si en este turno encontraste o actualizaste piezas reales para el catálogo, añade AL FINAL de tu respuesta un bloque exacto con este formato (NO uses backticks alrededor del bloque):
${CATALOG_START_TAG}
[
  {
    "name": "Nombre exacto",
    "category": "Blade" | "Ratchet" | "Bit" | "Bey" | "Launcher" | "Stadium" | "Accessory",
    "generation": "X" | "Burst" | "Metal" | "Plastic",
    "compatibilitySystem": "Ej. Beyblade X (BX/UX/CX)",
    "archetype": "Ataque" | "Defensa" | "Resistencia" | "Equilibrio" | "Sin clasificar",
    "weightG": null,
    "releaseInfo": "Info real o 'Por confirmar'",
    "manufacturer": "Takara Tomy / Hasbro / Por confirmar",
    "variantLabel": "Estándar",
    "notes": "Resumen factual breve",
    "verificationStatus": "confirmado_oficial" | "fuente_verificable" | "pendiente_verificacion",
    "officialStats": null,
    "sourceUrls": ["https://..."]
  }
]
${CATALOG_END_TAG}
Si no hay piezas nuevas/actualizadas que guardar en el catálogo en este turno, NO incluyas ese bloque.`;

  const transcript = buildConversationTranscript(
    params.history,
    params.memorySummary,
    params.memoryDegraded,
    params.droppedCount
  );
  const promptInput = transcript
    ? `${transcript}\n\nNuevo mensaje del jugador:\n${params.message}`
    : params.message;

  const interaction = await ai.interactions.create({
    model: MODEL_NAME,
    store: false,
    ...(useSearch ? { tools: [{ type: 'google_search' }] } : {}),
    generation_config: { thinking_level: 'low' },
    system_instruction: systemInstruction,
    input: promptInput,
  });

  const sources = useSearch ? extractCitationSources(interaction.steps) : [];
  let rawText = (interaction.output_text || '').trim();
  let catalogUpdates: ChatCatalogUpdatePayload[] = [];

  const startIdx = rawText.indexOf(CATALOG_START_TAG);
  const endIdx = rawText.indexOf(CATALOG_END_TAG);
  if (startIdx !== -1 && endIdx !== -1 && endIdx > startIdx) {
    const jsonChunk = rawText
      .slice(startIdx + CATALOG_START_TAG.length, endIdx)
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/```$/, '')
      .trim();
    rawText = (rawText.slice(0, startIdx) + rawText.slice(endIdx + CATALOG_END_TAG.length)).trim();
    try {
      const parsed = JSON.parse(jsonChunk);
      catalogUpdates = sanitizeCatalogUpdates(parsed, sources);
    } catch {
      catalogUpdates = [];
    }
  }

  return {
    replyText:
      rawText ||
      'No pude generar una respuesta en este momento. Intenta reformular tu pregunta.',
    sources,
    catalogUpdates,
    usedWebSearch: useSearch,
  };
}

export async function runFitnessTrainerChat(params: {
  message: string;
  history: ChatTurnInput[];
  memorySummary: string;
  memoryDegraded: boolean;
  droppedCount: number;
  playerContext: {
    playerLevel: string;
    playStyle: string;
    sportsGoals: string;
  };
}): Promise<{
  replyText: string;
  exercises: Array<{ name: string; setsReps: string; purpose: string }>;
}> {
  const ai = getAiClient();

  const systemInstruction = `Eres BEYLAB FIT, un entrenador físico deportivo independiente y especializado en la preparación física específica para jugadores de Beyblade.
Trabajas en un chat aparte del asistente técnico de Beyblade. Hablas de forma motivadora, cercana, clara y segura en español.

Contexto del atleta:
- Nivel: ${params.playerContext.playerLevel}
- Estilo de juego declarado: ${params.playerContext.playStyle}
- Objetivos: ${params.playerContext.sportsGoals || 'Mejorar rendimiento en lanzamientos'}

Enfoque técnico según estilo de juego:
- Ataque explosivo: potencia de tirón (dorsal/hombro/antebrazo), fuerza de agarre, velocidad explosiva, estabilidad de cadera y core antirrotación.
- Resistencia / precisión: control fino de muñeca, postura estable, resistencia isométrica del antebrazo, respiración controlada y consistencia repetitiva.
- Defensa / equilibrio: balance corporal, reacción rápida, coordinación ojo-mano, agarre firme sin tensión excesiva.
- Incluye SIEMPRE calentamiento breve o cuidado articular (muñecas, codos, hombros) cuando propongas rutinas exigentes, y adapta la intensidad a jugadores jóvenes o adultos de forma segura (sin rutinas médicas ni lesiones).

Si en tu respuesta recomiendas ejercicios concretos, añade AL FINAL un bloque exacto (sin backticks alrededor) con 2 a 5 ejercicios:
${EXERCISE_START_TAG}
[
  { "name": "Nombre del ejercicio", "setsReps": "Ej. 3 x 12 por brazo", "purpose": "Beneficio directo para el lanzamiento" }
]
${EXERCISE_END_TAG}
Si es solo una charla o pregunta sin rutina concreta, NO incluyas ese bloque.`;

  const transcript = buildConversationTranscript(
    params.history,
    params.memorySummary,
    params.memoryDegraded,
    params.droppedCount
  );
  const promptInput = transcript
    ? `${transcript}\n\nNuevo mensaje del jugador:\n${params.message}`
    : params.message;

  const interaction = await ai.interactions.create({
    model: MODEL_NAME,
    store: false,
    generation_config: { thinking_level: 'low' },
    system_instruction: systemInstruction,
    input: promptInput,
  });

  let rawText = (interaction.output_text || '').trim();
  let exercises: Array<{ name: string; setsReps: string; purpose: string }> = [];

  const startIdx = rawText.indexOf(EXERCISE_START_TAG);
  const endIdx = rawText.indexOf(EXERCISE_END_TAG);
  if (startIdx !== -1 && endIdx !== -1 && endIdx > startIdx) {
    const jsonChunk = rawText
      .slice(startIdx + EXERCISE_START_TAG.length, endIdx)
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/```$/, '')
      .trim();
    rawText = (rawText.slice(0, startIdx) + rawText.slice(endIdx + EXERCISE_END_TAG.length)).trim();
    try {
      const parsed = JSON.parse(jsonChunk);
      if (Array.isArray(parsed)) {
        exercises = parsed
          .slice(0, 6)
          .filter((e): e is Record<string, unknown> => Boolean(e && typeof e === 'object' && typeof (e as Record<string, unknown>).name === 'string'))
          .map((e) => ({
            name: String(e.name).slice(0, 80),
            setsReps: String(e.setsReps || '2-3 series').slice(0, 60),
            purpose: String(e.purpose || 'Mejora física de lanzamiento').slice(0, 140),
          }));
      }
    } catch {
      exercises = [];
    }
  }

  return {
    replyText:
      rawText ||
      'No pude generar tu recomendación física ahora mismo. Intenta nuevamente en unos segundos.',
    exercises,
  };
}
