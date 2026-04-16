import type { Session, SessionSummary } from './types';

const BASE = '/api';

export async function listSessions(): Promise<SessionSummary[]> {
  const r = await fetch(`${BASE}/sessions`);
  if (!r.ok) throw new Error(`listSessions: ${r.status}`);
  return r.json();
}

export async function loadSession(id: string): Promise<Session> {
  const r = await fetch(`${BASE}/sessions/${id}`);
  if (!r.ok) throw new Error(`loadSession: ${r.status}`);
  return r.json();
}

export async function createSession(params: {
  name?: string;
  cwd: string;
  permMode?: 'plan' | 'default' | 'acceptEdits';
  model?: string;
}): Promise<Session> {
  const r = await fetch(`${BASE}/sessions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(params),
  });
  if (!r.ok) throw new Error(`createSession: ${r.status} ${await r.text()}`);
  return r.json();
}

export async function deleteSessionById(id: string): Promise<void> {
  const r = await fetch(`${BASE}/sessions/${id}`, { method: 'DELETE' });
  if (!r.ok) throw new Error(`deleteSession: ${r.status}`);
}

export async function renameSession(id: string, name: string): Promise<void> {
  const r = await fetch(`${BASE}/sessions/${id}`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name }),
  });
  if (!r.ok) throw new Error(`renameSession: ${r.status} ${await r.text()}`);
}

export interface SearchHit {
  sessionId: string;
  sessionName: string;
  nodeId: string;
  nodeType: 'question' | 'answer' | 'concept' | 'note' | 'reference';
  nodeState: 'active' | 'frozen' | 'archived' | 'summarized';
  snippet: string;
  matchIndex: number;
  field: 'text' | 'summary';
}

export interface SearchResponse {
  hits: SearchHit[];
  query: string;
  scanned: { sessions: number; nodes: number };
  truncated?: boolean;
}

export async function searchAll(query: string): Promise<SearchResponse> {
  const r = await fetch(`${BASE}/search?q=${encodeURIComponent(query)}`);
  if (!r.ok) throw new Error(`searchAll: ${r.status}`);
  return r.json();
}

/** Trigger a browser download of the given session in JSON or Markdown format. */
export function downloadSessionExport(
  id: string,
  format: 'json' | 'markdown',
): void {
  const url = `${BASE}/sessions/${id}/export?format=${format}`;
  // Simplest: open in a new tab — browser honors Content-Disposition
  const a = document.createElement('a');
  a.href = url;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

export async function importSession(jsonText: string): Promise<Session> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch (e) {
    throw new Error(`invalid JSON: ${e instanceof Error ? e.message : String(e)}`);
  }
  const r = await fetch(`${BASE}/sessions/import`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(parsed),
  });
  if (!r.ok) throw new Error(`importSession: ${r.status} ${await r.text()}`);
  return r.json();
}

export function downloadBundleExport(): void {
  const a = document.createElement('a');
  a.href = `${BASE}/sessions/export-all`;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

export async function importBundle(
  jsonText: string,
): Promise<{ count: number; sessions: Array<{ id: string; name: string }> }> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch (e) {
    throw new Error(`invalid JSON: ${e instanceof Error ? e.message : String(e)}`);
  }
  const r = await fetch(`${BASE}/sessions/import-bundle`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(parsed),
  });
  if (!r.ok) throw new Error(`importBundle: ${r.status} ${await r.text()}`);
  return r.json();
}
