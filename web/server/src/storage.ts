// Session persistence — atomic JSON writes to data/sessions/{id}.json.

import fs from 'fs/promises';
import path from 'path';
import type { Session } from './types.js';

const SESSIONS_DIR = path.join(process.cwd(), 'data', 'sessions');

async function ensureDir() {
  await fs.mkdir(SESSIONS_DIR, { recursive: true });
}

export async function saveSession(session: Session): Promise<void> {
  await ensureDir();
  const tmpPath = path.join(SESSIONS_DIR, `${session.id}.tmp.json`);
  const finalPath = path.join(SESSIONS_DIR, `${session.id}.json`);
  await fs.writeFile(tmpPath, JSON.stringify(session, null, 2), 'utf8');
  await fs.rename(tmpPath, finalPath);
}

export async function loadSession(sessionId: string): Promise<Session> {
  const p = path.join(SESSIONS_DIR, `${sessionId}.json`);
  const raw = await fs.readFile(p, 'utf8');
  return JSON.parse(raw) as Session;
}

export async function deleteSession(sessionId: string): Promise<void> {
  const p = path.join(SESSIONS_DIR, `${sessionId}.json`);
  try {
    await fs.unlink(p);
  } catch {
    // ignore missing
  }
}

export async function listSessions(): Promise<Session[]> {
  try {
    await ensureDir();
    const files = await fs.readdir(SESSIONS_DIR);
    const sessions = await Promise.all(
      files
        .filter(f => f.endsWith('.json') && !f.endsWith('.tmp.json'))
        .map(f => loadSession(f.replace('.json', ''))),
    );
    return sessions.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  } catch {
    return [];
  }
}

// NOTE: createDebouncedSaver was removed in Phase 4-S.1 (2026-04-11).
// It captured stale session references and overwrote subsequent immediate saves,
// causing delete/summarize to intermittently "undo". Use sessionManager.updateSession
// or sessionManager.mutateSession instead — they are write-through and safe.
