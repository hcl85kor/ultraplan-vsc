// SessionSearch — Claude-callable full-text search across all sessions.
//
// Wraps the same runSearch() helper that /api/search uses. Returns a compact
// ai-lang formatted summary so Claude can cite prior conversations without
// eating huge amounts of context.
//
// Read-only. No permission gate.
//
// Usage from Claude:
//   { "query": "cache warmer", "excludeCurrent": true, "limit": 10 }

import type { ToolContext, ToolResult } from './index.js';
import { runSearch } from '../search.js';

export async function toolSessionSearch(
  input: Record<string, unknown>,
  ctx: ToolContext,
): Promise<ToolResult> {
  const query = String(input.query ?? '').trim();
  if (!query) {
    return { content: 'SessionSearch: query is required', is_error: true };
  }
  const limit = Math.max(1, Math.min(50, Number(input.limit ?? 15)));
  const excludeCurrent = input.excludeCurrent !== false; // default true

  const result = await runSearch({
    query,
    limit,
    excludeSessionIds: excludeCurrent ? [ctx.sessionId] : [],
  });

  if (result.hits.length === 0) {
    return {
      content: `No matches for "${query}" across ${result.scanned.sessions} session(s), ${result.scanned.nodes} node(s) scanned.`,
    };
  }

  // Group hits by session for cleaner output.
  const bySession = new Map<string, typeof result.hits>();
  for (const h of result.hits) {
    const arr = bySession.get(h.sessionId) ?? [];
    arr.push(h);
    bySession.set(h.sessionId, arr);
  }

  const lines: string[] = [];
  lines.push(
    `[SessionSearch · "${query}" · ${result.hits.length} hit${
      result.hits.length === 1 ? '' : 's'
    } in ${bySession.size} session${bySession.size === 1 ? '' : 's'}${
      result.truncated ? ' · truncated' : ''
    }]`,
  );
  for (const [, sessionHits] of bySession) {
    const first = sessionHits[0];
    lines.push('');
    lines.push(
      `session: ${first.sessionName} (${first.sessionId.slice(0, 12)}…)`,
    );
    for (const hit of sessionHits) {
      const role = hit.nodeType === 'question' ? 'Q' : 'A';
      const state = hit.nodeState === 'active' ? '' : ` · ${hit.nodeState}`;
      const field = hit.field === 'summary' ? ' · [summary]' : '';
      // Collapse internal newlines for compact output
      const snippet = hit.snippet.replace(/\s*\n\s*/g, ' ');
      lines.push(
        `  [${role}${state}${field}] node=${hit.nodeId.slice(0, 12)}… · ${snippet}`,
      );
    }
  }

  return { content: lines.join('\n') };
}
