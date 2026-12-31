import type { PrivateCombo, PublicProfile, TrainingLog } from '../types/beylab';

export type SyncScope = 'profile.public' | 'combos.read' | 'style.read' | 'stats.aggregate';

export interface PortableSyncPayload {
  protocol: 'beylab-sync/v1';
  sourceApp: string;
  exportedAtIso: string;
  sourceOrigin: string;
  scopes: SyncScope[];
  data: {
    profile?: {
      username: string;
      experienceLevel: string;
      preferredGeneration: string;
    } | null;
    goals?: string;
    preferredGeneration?: string;
    combos?: Array<{
      name: string;
      generation: string;
      archetype: string;
      blade: string;
      ratchet: string;
      bit: string;
      wins: number;
      losses: number;
    }>;
    stats?: {
      totalCombos: number;
      matchesLogged: number;
      wins: number;
      winRatePct: number;
    };
  };
}

export interface LinkedExternalApp {
  id: string;
  name: string;
  protocol: string;
  summary: string;
  linkedAtIso: string;
  origin?: string;
}

export interface SyncPresetApp {
  id: string;
  name: string;
  shortDesc: string;
  defaultScopes: SyncScope[];
}

export const COMPATIBLE_APP_PRESETS: SyncPresetApp[] = [
  {
    id: 'nexus-ia',
    name: 'Nexus IA',
    shortDesc: 'Perfil, estilo, objetivos y combos deportivos.',
    defaultScopes: ['profile.public', 'style.read', 'combos.read', 'stats.aggregate'],
  },
  {
    id: 'beyblade-stats',
    name: 'Apps de torneos y stats',
    shortDesc: 'Resumen de victorias y combos de torneo.',
    defaultScopes: ['profile.public', 'combos.read', 'stats.aggregate'],
  },
  {
    id: 'beylab-companion',
    name: 'BEYLAB X (otro dispositivo)',
    shortDesc: 'Comparte tu ficha deportiva pública y combos.',
    defaultScopes: ['profile.public', 'style.read', 'combos.read', 'stats.aggregate'],
  },
];

export const LINKED_APPS_STORAGE_KEY = 'beylab_linked_apps_v1';
export const CODE_PREFIX = 'BLX-';
export const HASH_PARAM = 'beylab';

const DEFAULT_ALL_SCOPES: Record<SyncScope, boolean> = {
  'profile.public': true,
  'combos.read': true,
  'style.read': true,
  'stats.aggregate': true,
};

export function buildSyncPayload({
  profile,
  combos,
  logs,
  scopes = DEFAULT_ALL_SCOPES,
  sourceApp = 'BEYLAB X',
}: {
  profile: PublicProfile | null;
  combos: PrivateCombo[];
  logs: TrainingLog[];
  scopes?: Record<SyncScope, boolean>;
  sourceApp?: string;
}): PortableSyncPayload {
  const matchLogs = logs.filter((l) => l.outcome === 'victoria' || l.outcome === 'derrota');
  const wins = matchLogs.filter((l) => l.outcome === 'victoria').length;
  const data: PortableSyncPayload['data'] = {};
  const activeScopes: SyncScope[] = [];

  if (scopes['profile.public']) {
    activeScopes.push('profile.public');
    data.profile = profile
      ? {
          username: profile.username,
          experienceLevel: profile.experienceLevel,
          preferredGeneration: profile.preferredGeneration,
        }
      : null;
  }
  if (scopes['style.read']) {
    activeScopes.push('style.read');
    data.goals = profile?.sportsGoals || '';
    data.preferredGeneration = profile?.preferredGeneration || 'X';
  }
  if (scopes['combos.read']) {
    activeScopes.push('combos.read');
    // Keep portable link compact while preserving top combos
    data.combos = combos.slice(0, 20).map((c) => ({
      name: c.name,
      generation: c.generation,
      archetype: c.archetype,
      blade: c.blade,
      ratchet: c.ratchet,
      bit: c.bit,
      wins: c.wins,
      losses: c.losses,
    }));
  }
  if (scopes['stats.aggregate']) {
    activeScopes.push('stats.aggregate');
    data.stats = {
      totalCombos: combos.length,
      matchesLogged: matchLogs.length,
      wins,
      winRatePct: matchLogs.length > 0 ? Math.round((wins / matchLogs.length) * 100) : 0,
    };
  }

  return {
    protocol: 'beylab-sync/v1',
    sourceApp,
    exportedAtIso: new Date().toISOString(),
    sourceOrigin: typeof window !== 'undefined' ? window.location.origin : '',
    scopes: activeScopes,
    data,
  };
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(b64url: string): Uint8Array {
  const padded = b64url.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  const binary = atob(padded + '='.repeat(padLen));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function encodeSyncCode(payload: PortableSyncPayload): string {
  const json = JSON.stringify(payload);
  const bytes = new TextEncoder().encode(json);
  return `${CODE_PREFIX}${bytesToBase64Url(bytes)}`;
}

export function buildShareableSyncLink(payload: PortableSyncPayload): string {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const code = encodeSyncCode(payload);
  // Put payload in hash fragment so it never touches server logs
  return `${origin}/vincular#${HASH_PARAM}=${code}`;
}

export interface DecodeSyncResult {
  ok: true;
  sourceApp: string;
  protocol: string;
  sourceOrigin?: string;
  summary: string;
  fields: string[];
  payload: Record<string, unknown>;
}

export interface DecodeSyncFailure {
  ok: false;
  error: string;
}

function summarizePayload(parsed: {
  sourceApp?: unknown;
  protocol?: unknown;
  sourceOrigin?: unknown;
  data?: Record<string, unknown>;
}): DecodeSyncResult {
  const sourceApp =
    typeof parsed.sourceApp === 'string' && parsed.sourceApp.trim()
      ? parsed.sourceApp.trim().slice(0, 60)
      : 'App compatible';
  const protocol =
    typeof parsed.protocol === 'string' && parsed.protocol.trim()
      ? parsed.protocol.trim().slice(0, 40)
      : 'beylab-sync/v1';
  const sourceOrigin =
    typeof parsed.sourceOrigin === 'string' && parsed.sourceOrigin.startsWith('http')
      ? parsed.sourceOrigin.slice(0, 120)
      : undefined;

  const data = parsed.data && typeof parsed.data === 'object' ? parsed.data : {};
  const parts: string[] = [];
  const fields: string[] = [];

  if (data.profile && typeof data.profile === 'object') {
    const u = (data.profile as { username?: unknown }).username;
    parts.push(typeof u === 'string' && u ? `Perfil: ${u}` : 'Perfil público');
    fields.push('Perfil');
  }
  if (typeof data.preferredGeneration === 'string' && data.preferredGeneration) {
    parts.push(`Gen ${data.preferredGeneration}`);
    fields.push('Estilo');
  }
  if (Array.isArray(data.combos)) {
    parts.push(`${data.combos.length} combos`);
    fields.push('Combos');
  }
  if (data.stats && typeof data.stats === 'object') {
    const m = (data.stats as { matchesLogged?: unknown }).matchesLogged;
    parts.push(typeof m === 'number' ? `${m} partidas` : 'Estadísticas');
    fields.push('Estadísticas');
  }

  return {
    ok: true,
    sourceApp,
    protocol,
    sourceOrigin,
    summary: parts.length > 0 ? parts.join(' · ') : 'Ficha deportiva lista para vincular',
    fields: fields.length > 0 ? fields : ['Datos deportivos'],
    payload: data,
  };
}

export function decodeSyncInput(rawInput: string): DecodeSyncResult | DecodeSyncFailure {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return { ok: false, error: 'Pega un enlace o código de vínculo.' };
  }

  let candidate = trimmed;

  // 1) Full URL containing #beylab=... or ?beylab=...
  if (trimmed.includes(`${HASH_PARAM}=`)) {
    const idx = trimmed.indexOf(`${HASH_PARAM}=`);
    const after = trimmed.slice(idx + HASH_PARAM.length + 1);
    candidate = decodeURIComponent(after.split('&')[0].split('#')[0]);
  }

  // 2) Short code BLX-...
  if (candidate.startsWith(CODE_PREFIX)) {
    try {
      const encoded = candidate.slice(CODE_PREFIX.length);
      const jsonText = new TextDecoder().decode(base64UrlToBytes(encoded));
      const parsed = JSON.parse(jsonText) as Record<string, unknown>;
      if (!parsed || typeof parsed !== 'object' || !parsed.data || typeof parsed.data !== 'object') {
        return { ok: false, error: 'El código no contiene datos válidos para vincular.' };
      }
      return summarizePayload(parsed as {
        sourceApp?: unknown;
        protocol?: unknown;
        sourceOrigin?: unknown;
        data?: Record<string, unknown>;
      });
    } catch {
      return { ok: false, error: 'El enlace o código está incompleto. Pide uno nuevo e inténtalo otra vez.' };
    }
  }

  // 3) Plain JSON fallback for developer/manual compatibility
  try {
    const parsed = JSON.parse(candidate) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object' || !parsed.data || typeof parsed.data !== 'object') {
      return { ok: false, error: 'El paquete no tiene el formato compatible (falta "data").' };
    }
    return summarizePayload(parsed as {
      sourceApp?: unknown;
      protocol?: unknown;
      sourceOrigin?: unknown;
      data?: Record<string, unknown>;
    });
  } catch {
    return {
      ok: false,
      error: 'No reconocimos ese enlace o código. Copia el enlace completo desde la otra app compatible.',
    };
  }
}

export function extractIncomingSyncFromLocation(): DecodeSyncResult | null {
  if (typeof window === 'undefined') return null;
  const hash = window.location.hash || '';
  const search = window.location.search || '';
  const source = hash.includes(`${HASH_PARAM}=`)
    ? hash
    : search.includes(`${HASH_PARAM}=`)
      ? search
      : '';
  if (!source) return null;
  const decoded = decodeSyncInput(source);
  return decoded.ok ? decoded : null;
}

export function clearIncomingSyncFromLocation() {
  if (typeof window === 'undefined') return;
  if (window.location.hash.includes(`${HASH_PARAM}=`)) {
    window.history.replaceState(null, '', window.location.pathname + window.location.search);
  }
}

export function loadLinkedApps(): LinkedExternalApp[] {
  try {
    const raw = localStorage.getItem(LINKED_APPS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is LinkedExternalApp =>
        Boolean(item && typeof item.id === 'string' && typeof item.name === 'string')
    );
  } catch {
    return [];
  }
}

export function saveLinkedApp(decoded: DecodeSyncResult): LinkedExternalApp[] {
  const existing = loadLinkedApps();
  const nextEntry: LinkedExternalApp = {
    id: `link-${Date.now()}`,
    name: decoded.sourceApp,
    protocol: decoded.protocol,
    summary: decoded.summary,
    linkedAtIso: new Date().toISOString(),
    origin: decoded.sourceOrigin,
  };
  const filtered = existing.filter(
    (a) => a.name.toLowerCase() !== nextEntry.name.toLowerCase()
  );
  const updated = [nextEntry, ...filtered].slice(0, 12);
  try {
    localStorage.setItem(LINKED_APPS_STORAGE_KEY, JSON.stringify(updated));
  } catch {
    // Ignore storage quota issues
  }
  return updated;
}

export function removeLinkedApp(id: string): LinkedExternalApp[] {
  const updated = loadLinkedApps().filter((a) => a.id !== id);
  try {
    localStorage.setItem(LINKED_APPS_STORAGE_KEY, JSON.stringify(updated));
  } catch {
    // Ignore storage quota issues
  }
  return updated;
}
