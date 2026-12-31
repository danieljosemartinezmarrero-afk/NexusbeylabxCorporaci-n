// Lightweight server-side in-memory TTL cache + in-flight deduplication
// ONLY used for non-PII, public/shared read & search responses (catalog discovery, live public search).
// Never store private user vaults, auth tokens, or personal data here.

interface CacheEntry<T> {
  value: T;
  expiresAtMs: number;
  storedAtIso: string;
}

const MAX_ENTRIES = 120;
const store = new Map<string, CacheEntry<unknown>>();
const inFlight = new Map<string, Promise<unknown>>();

function evictExpired(now: number) {
  for (const [k, v] of store.entries()) {
    if (v.expiresAtMs <= now) {
      store.delete(k);
    }
  }
  while (store.size > MAX_ENTRIES) {
    const oldestKey = store.keys().next().value;
    if (oldestKey === undefined) break;
    store.delete(oldestKey);
  }
}

export function getCached<T>(key: string): { value: T; storedAtIso: string } | null {
  const now = Date.now();
  const entry = store.get(key);
  if (!entry) return null;
  if (entry.expiresAtMs <= now) {
    store.delete(key);
    return null;
  }
  return { value: entry.value as T, storedAtIso: entry.storedAtIso };
}

export function setCached<T>(key: string, value: T, ttlMs: number): void {
  const now = Date.now();
  evictExpired(now);
  store.set(key, {
    value,
    expiresAtMs: now + Math.max(1000, ttlMs),
    storedAtIso: new Date(now).toISOString(),
  });
}

export async function withTtlCache<T>(
  key: string,
  ttlMs: number,
  loader: () => Promise<T>
): Promise<{ data: T; fromCache: boolean; cachedAtIso?: string }> {
  const hit = getCached<T>(key);
  if (hit) {
    return { data: hit.value, fromCache: true, cachedAtIso: hit.storedAtIso };
  }

  const pending = inFlight.get(key) as Promise<T> | undefined;
  if (pending) {
    const data = await pending;
    return { data, fromCache: true };
  }

  const promise = loader()
    .then((result) => {
      setCached(key, result, ttlMs);
      return result;
    })
    .finally(() => {
      inFlight.delete(key);
    });

  inFlight.set(key, promise);
  const data = await promise;
  return { data, fromCache: false };
}

export function clearCacheByPrefix(prefix: string): number {
  let removed = 0;
  for (const key of store.keys()) {
    if (key.startsWith(prefix)) {
      store.delete(key);
      removed += 1;
    }
  }
  return removed;
}
