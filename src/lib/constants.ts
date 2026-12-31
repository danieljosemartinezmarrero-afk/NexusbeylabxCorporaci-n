import type {
  CatalogPart,
  ContentType,
  EvidenceStatus,
  ExperienceLevel,
  ForumCategory,
  ModerationStatus,
} from '../types/beylab';

export const HERO_ARENA_IMAGE = '/src/assets/images/beylab_hero_arena_1798662799979.jpg';
export const ATTACK_COMBO_IMAGE = '/src/assets/images/beyblade_attack_combo_1798662800520.jpg';
export const STAMINA_COMBO_IMAGE = '/src/assets/images/beyblade_stamina_combo_1798662799321.jpg';
export const DEFAULT_EMBLEM_IMAGE = '/src/assets/images/beylab_emblem_crest_1798662798867.jpg';

export const EXPERIENCE_LABELS: Record<ExperienceLevel, string> = {
  principiante: 'Principiante',
  intermedio: 'Intermedio',
  avanzado: 'Avanzado',
  competitivo: 'Competitivo',
};

export const CATEGORY_LABELS: Record<ForumCategory, string> = {
  combos: 'Combos y configuraciones',
  estrategia: 'Estrategia y lanzamientos',
  pruebas: 'Resultados de pruebas',
  preguntas: 'Preguntas técnicas',
  generaciones: 'Generaciones y sistemas',
  competicion: 'Competición y torneos',
  experimentos: 'Descubrimientos y experimentos',
};

export const CONTENT_TYPE_LABELS: Record<ContentType, string> = {
  debate: 'Debate',
  pregunta: 'Pregunta',
  configuracion: 'Configuración',
  prueba: 'Prueba',
  guia: 'Guía',
};

export const MODERATION_STATUS_LABELS: Record<ModerationStatus, string> = {
  approved: 'Aprobada',
  pending: 'Pendiente',
  rejected: 'Rechazada',
  needs_review: 'Revisión necesaria',
};

export const EVIDENCE_STATUS_LABELS: Record<EvidenceStatus, string> = {
  observacion: 'Observación inicial',
  hipotesis: 'Hipótesis en prueba',
  conclusion_respaldada: 'Conclusión respaldada',
  contradictorio: 'Datos contradictorios',
  desactualizado: 'Posiblemente desactualizado',
};

export const DEFAULT_STADIUMS = [
  { name: 'Xtreme Stadium (Estándar X)', diameterCm: 43, railAggression: 9, surfaceFriction: 4, pocketDepth: 7 },
  { name: 'Wide Xtreme Stadium', diameterCm: 52, railAggression: 7, surfaceFriction: 5, pocketDepth: 6 },
  { name: 'Drop Attack Stadium', diameterCm: 45, railAggression: 8, surfaceFriction: 4, pocketDepth: 8 },
  { name: 'Burst Standard Stadium', diameterCm: 44, railAggression: 3, surfaceFriction: 5, pocketDepth: 6 },
  { name: 'BB-10 Attack Type (Metal)', diameterCm: 41, railAggression: 5, surfaceFriction: 3, pocketDepth: 7 },
];

export const UNIVERSAL_PARTS_CATALOG: CatalogPart[] = [
  // Beyblade X Blades
  { name: 'Wizard Rod', type: 'Blade', generation: 'X', archetype: 'Resistencia', attack: 25, defense: 72, stamina: 95, weightG: 35.6, notes: 'Excelente distribución de masa exterior para finales por giro.' },
  { name: 'Phoenix Wing', type: 'Blade', generation: 'X', archetype: 'Ataque', attack: 90, defense: 45, stamina: 48, weightG: 38.4, notes: 'Impacto pesado ideal para Over y Xtreme Finish.' },
  { name: 'Cobalt Dragoon', type: 'Blade', generation: 'X', archetype: 'Ataque', attack: 86, defense: 42, stamina: 56, weightG: 37.9, notes: 'Giro izquierdo con alto potencial de robo de giro con Elevate.' },
  { name: 'Shark Edge', type: 'Blade', generation: 'X', archetype: 'Ataque', attack: 92, defense: 28, stamina: 30, weightG: 34.5, notes: 'Perfil bajo agresivo diseñado para golpes ascendentes.' },
  { name: 'Silver Wolf', type: 'Blade', generation: 'X', archetype: 'Resistencia', attack: 32, defense: 74, stamina: 91, weightG: 36.7, notes: 'Anillo libre superior que amortigua impactos frontales.' },
  { name: 'Hells Scythe', type: 'Blade', generation: 'X', archetype: 'Equilibrio', attack: 58, defense: 54, stamina: 76, weightG: 33.1, notes: 'Versátil en estadios estándar para contraataques controlados.' },
  { name: 'Aero Pegasus', type: 'Blade', generation: 'X', archetype: 'Ataque', attack: 88, defense: 48, stamina: 58, weightG: 38.1, notes: 'Fuerza centrífuga elevada y golpes limpios en riel Xtreme.' },
  { name: 'Knight Mail', type: 'Blade', generation: 'X', archetype: 'Defensa', attack: 48, defense: 86, stamina: 62, weightG: 36.5, notes: 'Absorción de retroceso superior en colisiones repetidas.' },
  // Beyblade X Ratchets
  { name: '9-60', type: 'Ratchet', generation: 'X', archetype: 'Resistencia', attack: 35, defense: 70, stamina: 88, weightG: 6.3, notes: 'Baja exposición a Burst y centro de gravedad estable.' },
  { name: '3-60', type: 'Ratchet', generation: 'X', archetype: 'Ataque', attack: 70, defense: 58, stamina: 74, weightG: 6.4, notes: 'Alineación de 3 puntos ideal para Blades ofensivas.' },
  { name: '5-60', type: 'Ratchet', generation: 'X', archetype: 'Equilibrio', attack: 55, defense: 68, stamina: 80, weightG: 6.8, notes: 'Añade masa baja para estabilizar combinaciones pesadas.' },
  { name: '1-60', type: 'Ratchet', generation: 'X', archetype: 'Ataque', attack: 82, defense: 40, stamina: 55, weightG: 6.1, notes: 'Desequilibrio intencional para potencia explosiva y escape de bolsillo.' },
  { name: '7-60', type: 'Ratchet', generation: 'X', archetype: 'Defensa', attack: 45, defense: 84, stamina: 78, weightG: 7.1, notes: 'Buena masa perimetral para resistir embestidas laterales.' },
  // Beyblade X Bits
  { name: 'Ball', type: 'Bit', generation: 'X', archetype: 'Resistencia', attack: 20, defense: 55, stamina: 94, weightG: 2.1, notes: 'Referente en supervivencia y estabilidad de giro.' },
  { name: 'Rush', type: 'Bit', generation: 'X', archetype: 'Ataque', attack: 88, defense: 35, stamina: 56, weightG: 2.0, notes: 'Permite múltiples Xtreme Dash sin agotar energía rápido.' },
  { name: 'Low Flat', type: 'Bit', generation: 'X', archetype: 'Ataque', attack: 95, defense: 25, stamina: 32, weightG: 2.1, notes: 'Velocidad máxima para ataques tempranos de alto riesgo.' },
  { name: 'Hexa', type: 'Bit', generation: 'X', archetype: 'Defensa', attack: 42, defense: 88, stamina: 68, weightG: 2.7, notes: 'Gran resistencia al estallido y recuperación vertical.' },
  { name: 'Elevate', type: 'Bit', generation: 'X', archetype: 'Equilibrio', attack: 58, defense: 60, stamina: 84, weightG: 3.1, notes: 'Excelente LAD en enfrentamientos de giro opuesto.' },
  { name: 'Free Ball', type: 'Bit', generation: 'X', archetype: 'Resistencia', attack: 18, defense: 58, stamina: 96, weightG: 2.2, notes: 'Punta de giro libre para menor fricción en el cierre.' },
  // Legacy Generations (Burst / Metal / Plastic)
  { name: 'Guilty Longinus', type: 'Blade', generation: 'Burst', archetype: 'Ataque', attack: 94, defense: 45, stamina: 38, weightG: 16.5, notes: 'Referente ofensivo de giro izquierdo en DB/BU.' },
  { name: 'Dynamite Belial (F)', type: 'Blade', generation: 'Burst', archetype: 'Resistencia', attack: 44, defense: 78, stamina: 90, weightG: 15.8, notes: 'Alto rendimiento en igualdad de giro y contraataque.' },
  { name: 'Bearing Drift', type: 'Bit', generation: 'Burst', archetype: 'Resistencia', attack: 16, defense: 60, stamina: 97, weightG: 11.4, notes: 'LAD sobresaliente en estadios estándar de Burst.' },
  { name: 'Phantom Orion B:D', type: 'Blade', generation: 'Metal', archetype: 'Resistencia', attack: 30, defense: 70, stamina: 98, weightG: 50.2, notes: 'Rodamiento libre clásico para resistencia pura.' },
  { name: 'Lightning L-Drago', type: 'Blade', generation: 'Metal', archetype: 'Ataque', attack: 88, defense: 40, stamina: 45, weightG: 39.8, notes: 'Clásico giro izquierdo con golpes sucesivos en BB-10.' },
  { name: 'Wolborg MS', type: 'Blade', generation: 'Plastic', archetype: 'Resistencia', attack: 32, defense: 66, stamina: 90, weightG: 34.0, notes: 'Referente de rodamiento en la era HMS.' },
];

export const TOURNAMENTS_FEED = [
  {
    title: 'Liga Abierta Xtreme Regional',
    format: 'Deck 3v3 · Eliminación Suiza',
    generation: 'X',
    dateLabel: 'Sábado 16 ene 2027',
    notes: 'Estadios Xtreme estándar oficiales. Solo configuraciones aprobadas sin modificaciones.',
  },
  {
    title: 'Copa Clásica Multi-Generación',
    format: 'Formato por bloques · Metal y Burst',
    generation: 'Mixta',
    dateLabel: 'Domingo 24 ene 2027',
    notes: 'Comparativa técnica de estadios clásicos y sistemas de giro opuesto.',
  },
  {
    title: 'Encuentro de Laboratorio y Pruebas',
    format: 'Sesión abierta de registro de datos',
    generation: 'X',
    dateLabel: 'Sábado 30 ene 2027',
    notes: 'Enfocado en recopilar resultados consistentes para validar hipótesis comunitarias.',
  },
];

export const NEWS_FEED = [
  {
    title: 'Actualización de metodología de pruebas en riel Xtreme',
    category: 'Laboratorio',
    dateLabel: 'Diciembre 2026',
    summary: 'Se recomienda registrar un mínimo de 15 lanzamientos por combinación antes de clasificar patrones como conclusión respaldada.',
  },
  {
    title: 'Arquitectura pública sin mensajería privada en vigor',
    category: 'Seguridad',
    dateLabel: 'Diciembre 2026',
    summary: 'Todas las conversaciones comunitarias permanecen públicas y moderadas por IA con revisión humana para proteger a menores.',
  },
  {
    title: 'Separación estricta entre personalización IA y aprendizaje general',
    category: 'Privacidad',
    dateLabel: 'Diciembre 2026',
    summary: 'Cada jugador decide por separado si su historial alimenta su entrenador privado y si aporta datos desidentificados al sistema.',
  },
];

export const SIMULATOR_STADIUM_NAME = 'Xtreme Stadium (Estándar X)' as const;

export const SIMULATOR_REFERENCE_COMBOS = [
  {
    id: 'ref-standard',
    label: 'COMBO 1 — CONFIGURACIÓN ESTÁNDAR',
    exactName: 'Wizard Rod 160 Extra',
    role: 'Referencia',
    description:
      'Combo de referencia estándar para estudiar el comportamiento de otras configuraciones.',
    verificationNote:
      'Nombre conservado exactamente según especificación hasta confirmar nomenclatura/compatibilidad en la biblioteca de Beyblade X.',
  },
  {
    id: 'ref-attack',
    label: 'COMBO 2 — CONFIGURACIÓN DE ATAQUE',
    exactName: 'AeroPegasus 160 Elevate',
    role: 'Ataque',
    description:
      'Configuración ofensiva para estudiar enfrentamientos de ataque contra la configuración estándar.',
    verificationNote:
      'Nombre conservado exactamente según especificación hasta confirmar nomenclatura/compatibilidad en la biblioteca de Beyblade X.',
  },
  {
    id: 'ref-balance',
    label: 'COMBO 3 — CONFIGURACIÓN DE EQUILIBRIO',
    exactName: 'SupraSupirion 150 Low Point',
    role: 'Equilibrio',
    description:
      'Configuración de equilibrio para comparar comportamiento frente al combo estándar.',
    verificationNote:
      'Nombre conservado exactamente según especificación hasta confirmar nomenclatura/compatibilidad en la biblioteca de Beyblade X.',
  },
] as const;
