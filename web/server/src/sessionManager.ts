// Single source of truth for in-memory session state.
//
// Replaces the old `debouncedSaver` anti-pattern which captured stale
// session references and overwrote subsequent immediate saves.
//
// Rules:
//   1. All write paths go through `updateSession(id, patch)` or `replaceSession(session)`.
//   2. Every write is immediate write-through: cache → disk sync.
//   3. Handlers MUST fetch a fresh reference via `getSession(id)` at the
//      start of each operation. Never capture session objects in closures
//      across async boundaries.
//   4. No debounce. No setTimeout. No "will save later".

import { loadSession as diskLoad, saveSession as diskSave, listSessions as diskList, deleteSession as diskDelete } from './storage.js';
import type { Session } from './types.js';

const cache = new Map<string, Session>();

// Per-session write queue: serializes all writes for a given session id.
// Prevents both the logical race (read-modify-write interleaving on the cache)
// and the disk race (saveSession's tmp-file+rename colliding on concurrent calls).
const writeQueues = new Map<string, Promise<unknown>>();

function queued<T>(id: string, fn: () => Promise<T>): Promise<T> {
  const prev = writeQueues.get(id) ?? Promise.resolve();
  // Run `fn` after prev settles (whether resolved or rejected).
  const next = prev.then(fn, fn);
  // Store a chain that swallows errors so the queue can continue after a failure.
  writeQueues.set(
    id,
    next.catch(() => {}),
  );
  return next;
}

/**
 * Get a session by id. Returns the cached reference if present, otherwise
 * loads from disk and caches. Throws if the session doesn't exist on disk.
 */
export async function getSession(id: string): Promise<Session> {
  const cached = cache.get(id);
  if (cached) return cached;
  const loaded = await diskLoad(id);
  cache.set(id, loaded);
  return loaded;
}

/**
 * Apply a shallow patch and persist immediately (write-through).
 * Serialized per session id so concurrent callers can't interleave.
 */
export async function updateSession(
  id: string,
  patch: Partial<Session>,
): Promise<Session> {
  return queued(id, async () => {
    const current = await getSession(id);
    const next: Session = {
      ...current,
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    cache.set(id, next);
    await diskSave(next);
    return next;
  });
}

/**
 * Apply a mutator function to the current session (for complex mutations
 * like pushing nodes or filtering arrays). Serialized per session id.
 * The mutator receives a shallow clone to avoid aliasing the cached object.
 */
export async function mutateSession(
  id: string,
  mutator: (draft: Session) => void | Promise<void>,
): Promise<Session> {
  return queued(id, async () => {
    const current = await getSession(id);
    const draft: Session = {
      ...current,
      nodes: [...current.nodes],
      edges: [...current.edges],
    };
    await mutator(draft);
    draft.updatedAt = new Date().toISOString();
    cache.set(id, draft);
    await diskSave(draft);
    return draft;
  });
}

/**
 * Replace a full session (used for create). Persists immediately.
 * Serialized per session id.
 */
export async function replaceSession(session: Session): Promise<Session> {
  return queued(session.id, async () => {
    const next: Session = { ...session, updatedAt: new Date().toISOString() };
    cache.set(next.id, next);
    await diskSave(next);
    return next;
  });
}

/**
 * Delete a session entirely (cache + disk).
 */
export async function removeSession(id: string): Promise<void> {
  cache.delete(id);
  await diskDelete(id);
}

/**
 * List all session summaries — always reads from disk so dashboard is fresh.
 */
export async function listAllSessions(): Promise<Session[]> {
  return diskList();
}

/**
 * Invalidate the cache for a session id (forces reload on next get).
 * Use when external code has modified the disk file behind our back.
 */
export function invalidate(id: string): void {
  cache.delete(id);
}

/**
 * Clear the entire cache. Test-only.
 */
export function _clearCache(): void {
  cache.clear();
}
