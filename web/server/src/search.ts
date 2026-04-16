// Core search logic. Extracted from server.ts so that tools/ can import it
// without creating a circular dep through server.ts → tools/index.ts → tool → server.ts.

import { listAllSessions } from './sessionManager.js';

export interface SearchHit {
  sessionId: string;
  sessionName: string;
  nodeId: string;
  nodeType: 'question' | 'answer' | 'concept' | 'note' | 'reference';
  nodeState: 'active' | 'frozen' | 'archived' | 'summarized';
  snippet: string;      // up to ~160 chars centered on first match
  matchIndex: number;   // position in the source text
  field: 'text' | 'summary';
}

export interface SearchOptions {
  /** Case-insensitive substring to search. Required. */
  query: string;
  /** Max hits in the returned array. Default 100. Pass smaller values for
   *  tool usage to keep Claude context small. */
  limit?: number;
  /** Exclude these session ids from the scan. Used by SessionSearch tool to
   *  skip the current session (or include it selectively). */
  excludeSessionIds?: string[];
}

export interface SearchResult {
  hits: SearchHit[];
  query: string;
  scanned: { sessions: number; nodes: number };
  truncated: boolean;
}

export async function runSearch(opts: SearchOptions): Promise<SearchResult> {
  const q = opts.query.trim();
  const limit = opts.limit ?? 100;
  const exclude = new Set(opts.excludeSessionIds ?? []);
  if (!q) {
    return { hits: [], query: '', scanned: { sessions: 0, nodes: 0 }, truncated: false };
  }
  const qLower = q.toLowerCase();
  const sessions = await listAllSessions();
  const hits: SearchHit[] = [];
  let nodeCount = 0;
  let scannedSessions = 0;

  for (const session of sessions) {
    if (exclude.has(session.id)) continue;
    scannedSessions++;
    for (const node of session.nodes) {
      nodeCount++;
      const candidates: Array<{ field: 'text' | 'summary'; value: string }> = [];
      if (node.text) candidates.push({ field: 'text', value: node.text });
      if (node.summary) candidates.push({ field: 'summary', value: node.summary });
      for (const c of candidates) {
        const idx = c.value.toLowerCase().indexOf(qLower);
        if (idx === -1) continue;
        const before = Math.max(0, idx - 80);
        const after = Math.min(c.value.length, idx + q.length + 80);
        let snippet = c.value.slice(before, after);
        if (before > 0) snippet = '…' + snippet;
        if (after < c.value.length) snippet = snippet + '…';
        hits.push({
          sessionId: session.id,
          sessionName: session.name,
          nodeId: node.id,
          nodeType: node.type,
          nodeState: node.state,
          snippet,
          matchIndex: idx,
          field: c.field,
        });
      }
    }
  }

  return {
    hits: hits.slice(0, limit),
    query: q,
    scanned: { sessions: scannedSessions, nodes: nodeCount },
    truncated: hits.length > limit,
  };
}
