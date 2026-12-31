import type { ActiveTab } from '../types/beylab';

// Clean, PII-free SPA URL routes synchronized with History API
export const TAB_TO_PATH: Record<ActiveTab, string> = {
  overview: '/',
  assistant: '/asistente',
  profile: '/perfil',
  training: '/entrenador',
  lab: '/catalogo',
  community: '/comunidad',
  team: '/equipos',
  live: '/torneos',
  simulator: '/simulador',
  learning: '/aprendizaje',
  moderation: '/moderacion',
};

const PATH_TO_TAB: Record<string, ActiveTab> = Object.fromEntries(
  Object.entries(TAB_TO_PATH).map(([tab, path]) => [path, tab as ActiveTab])
) as Record<string, ActiveTab>;

// Also accept helpful Spanish/English alias paths without leaking private info
PATH_TO_TAB['/laboratorio'] = 'lab';
PATH_TO_TAB['/entrenamiento'] = 'training';
PATH_TO_TAB['/live'] = 'live';
PATH_TO_TAB['/panel'] = 'overview';
PATH_TO_TAB['/chat'] = 'assistant';
PATH_TO_TAB['/ia'] = 'assistant';
PATH_TO_TAB['/vincular'] = 'overview';

export function resolveTabFromPath(pathname: string): ActiveTab {
  const clean = pathname.replace(/\/+$/, '').toLowerCase() || '/';
  return PATH_TO_TAB[clean] || 'overview';
}

export function getPathForTab(tab: ActiveTab): string {
  return TAB_TO_PATH[tab] || '/';
}
