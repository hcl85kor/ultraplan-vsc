// Cognitive Node Map server — HTTP (express) + WebSocket (ws).
// Port: 18901 (registered in D:/WorkSpaces/tools/port-manager/port-manager.py).

import express from 'express';
import { WebSocketServer, WebSocket } from 'ws';
import http from 'http';
import crypto from 'crypto';
import fs from 'fs/promises';
import { appendFileSync } from 'fs';
import path from 'path';
import os from 'os';

import { countTokens } from '@anthropic-ai/tokenizer';

import { buildHistory } from './historyBuilder.js';
import {
  getSession,
  updateSession,
  mutateSession,
  replaceSession,
  removeSession,
  listAllSessions,
} from './sessionManager.js';
import { PermissionBridge, type PermDecision } from './permissions.js';
import { runAskLoop, buildSystemBlocks, markHistoryLastForCache } from './askLoop.js';
import { callMessages } from './api.js';
import { TOOLS } from './tools/index.js';
import { runSearch } from './search.js';
import { COGNITIVE_NODE_MAP_SYSTEM } from './systemPrompt.js';
import type { Session, GraphNode, PermMode, AnthropicMessage, ToolUseRecord, Usage, ContentBlock } from './types.js';

// System prompt is cached via ephemeral 1h, charged once per hour-bucket and
// read back as cache_read on subsequent calls. Real tokenizer count, not heuristic.
const SYSTEM_PROMPT_TOKENS = countTokens(COGNITIVE_NODE_MAP_SYSTEM);

// Ephemeral per-session cache of the most recent real API usage. Populated
// when the ask handler observes a `usage` event from the stream. Used by
// context:preview to show the user actual (post-call) token accounting
// alongside the pre-call estimate.
interface LastUsage {
  at: string;
  input_tokens: number;
  cache_creation_input_tokens: number;
  cache_read_input_tokens: number;
  output_tokens: number;
}
const lastUsageBySession = new Map<string, LastUsage>();

function normalizeUsage(raw: unknown): LastUsage {
  const u = (raw ?? {}) as Partial<Usage> & { cache_creation_input_tokens?: number; cache_read_input_tokens?: number };
  return {
    at: new Date().toISOString(),
    input_tokens: u.input_tokens ?? 0,
    cache_creation_input_tokens: u.cache_creation_input_tokens ?? 0,
    cache_read_input_tokens: u.cache_read_input_tokens ?? 0,
    output_tokens: u.output_tokens ?? 0,
  };
}

const PORT = 18901;

// ──────── HTTP app ────────

const app = express();
app.use(express.json({ limit: '4mb' }));

// CORS for Vite dev server (5173)
app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') {
    res.sendStatus(204);
    return;
  }
  next();
});

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, port: PORT });
});

app.get('/api/sessions', async (_req, res) => {
  const sessions = await listAllSessions();
  // Sort updatedAt desc — most recently touched first.
  sessions.sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
  res.json(
    sessions.map(s => ({
      id: s.id,
      name: s.name,
      cwd: s.cwd,
      permMode: s.permMode,
      model: s.model,
      nodeCount: s.nodes.length,
      updatedAt: s.updatedAt,
    })),
  );
});

app.patch('/api/sessions/:id', async (req, res) => {
  const { name } = req.body as { name?: string };
  if (!name || !name.trim()) {
    res.status(400).json({ error: 'name is required' });
    return;
  }
  let notFound = false;
  try {
    await mutateSession(req.params.id, draft => {
      if (!draft.id) {
        notFound = true;
        return;
      }
      draft.name = name.trim();
    });
  } catch {
    res.status(404).json({ error: 'not found' });
    return;
  }
  if (notFound) {
    res.status(404).json({ error: 'not found' });
    return;
  }
  res.json({ ok: true });
});

/** Export all sessions as a single JSON bundle.
 *  MUST come BEFORE /api/sessions/:id — otherwise Express matches it as :id="export-all".
 *  Format: { version: 1, exportedAt, sessionCount, sessions: Session[] } */
app.get('/api/sessions/export-all', async (_req, res) => {
  try {
    const sessions = await listAllSessions();
    const bundle = {
      version: 1,
      exportedAt: new Date().toISOString(),
      sessionCount: sessions.length,
      sessions,
    };
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="cognitive-nodemap-bundle-${new Date().toISOString().slice(0, 10)}.json"`,
    );
    res.send(JSON.stringify(bundle, null, 2));
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    res.status(500).json({ error: msg });
  }
});

app.get('/api/sessions/:id', async (req, res) => {
  try {
    const session = await getSession(req.params.id);
    // Project assistantContent → client-friendly hasThinking + thinkingText.
    // Server keeps the full assistantContent on disk for historyBuilder, but
    // client only needs the flag + concatenated text for UI rendering.
    const projected = {
      ...session,
      nodes: session.nodes.map(n => {
        if (!n.assistantContent) return n;
        const thinkingBlocks = n.assistantContent.filter(
          b => b.type === 'thinking',
        ) as Array<{ type: 'thinking'; thinking: string }>;
        if (thinkingBlocks.length === 0) return n;
        return {
          ...n,
          hasThinking: true,
          thinkingText: thinkingBlocks.map(b => b.thinking).join('\n---\n'),
        };
      }),
    };
    res.json(projected);
  } catch {
    res.status(404).json({ error: 'not found' });
  }
});

app.post('/api/sessions', async (req, res) => {
  const { name, cwd, permMode, model } = req.body as {
    name?: string;
    cwd?: string;
    permMode?: PermMode;
    model?: string;
  };
  if (!cwd) {
    res.status(400).json({ error: 'cwd is required' });
    return;
  }
  const now = new Date().toISOString();
  const session: Session = {
    id: `sess_${crypto.randomUUID()}`,
    name: name ?? 'Untitled',
    cwd,
    permMode: permMode ?? 'default',
    model: model ?? 'claude-sonnet-4-6',
    nodes: [],
    edges: [],
    createdAt: now,
    updatedAt: now,
  };
  const created = await replaceSession(session);
  res.json(created);
});

app.delete('/api/sessions/:id', async (req, res) => {
  const id = req.params.id;
  await removeSession(id);
  for (const ws of wss.clients) {
    if (ws.readyState === ws.OPEN) {
      sendJson(ws, { type: 'session:deleted', sessionId: id });
    }
  }
  res.json({ ok: true });
});

// Phase 6.0-B: accept browser-originated error toasts and append to errors.log.
// Body shape: { message, context?, stack?, url?, ts? }. Length-capped server-side.
app.post('/api/client-errors', (req, res) => {
  const body = (req.body ?? {}) as Partial<{
    message: string; context: string; stack: string; url: string; ts: string;
  }>;
  const message = String(body.message ?? '').slice(0, 2000);
  logError({
    source: 'client',
    message,
    context: body.context?.slice(0, 200),
    stack: body.stack?.slice(0, 4000),
    url: body.url?.slice(0, 500),
    ts: body.ts ?? new Date().toISOString(),
  });
  res.status(204).end();
});

app.get('/api/search', async (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  const result = await runSearch({ query: q });
  res.json(result);
});

/** Render a session as a Markdown document. Walks roots → descendants in
 *  DFS order, produces nested headings per turn. Skips thinking blocks
 *  (they're internal reasoning, not meant for sharing). */
function sessionToMarkdown(session: Session): string {
  const byParent = new Map<string | null, GraphNode[]>();
  for (const n of session.nodes) {
    const pid = n.parentId ?? null;
    const arr = byParent.get(pid) ?? [];
    arr.push(n);
    byParent.set(pid, arr);
  }

  const lines: string[] = [];
  lines.push(`# ${session.name}`);
  lines.push('');
  lines.push(`- session id: \`${session.id}\``);
  lines.push(`- cwd: \`${session.cwd}\``);
  lines.push(`- permMode: ${session.permMode}`);
  lines.push(`- model: ${session.model}`);
  lines.push(`- created: ${session.createdAt}`);
  lines.push(`- updated: ${session.updatedAt}`);
  lines.push(`- nodes: ${session.nodes.length}`);
  lines.push('');
  lines.push('---');
  lines.push('');

  function render(node: GraphNode, depth: number): void {
    if (node.state === 'archived') return; // skip archived
    const heading = '#'.repeat(Math.min(6, depth + 2));
    const role = node.type === 'question' ? '🧑 Q' : '🤖 A';
    const stateTag =
      node.state === 'frozen' ? ' (frozen)' :
      node.state === 'summarized' ? ' (summarized)' : '';
    lines.push(`${heading} ${role}${stateTag}`);
    lines.push('');
    if (node.state === 'summarized' && node.summary) {
      lines.push(`> **Summary**: ${node.summary}`);
      lines.push('');
    } else if (node.text) {
      lines.push(node.text);
      lines.push('');
    }
    if (node.toolUses && node.toolUses.length > 0) {
      lines.push(`_Tools: ${node.toolUses.map(t => t.name).join(', ')}_`);
      lines.push('');
    }
    const children = byParent.get(node.id) ?? [];
    for (const c of children) render(c, depth + 1);
  }

  const roots = byParent.get(null) ?? [];
  for (const r of roots) render(r, 0);
  return lines.join('\n');
}

app.get('/api/sessions/:id/export', async (req, res) => {
  const format = typeof req.query.format === 'string' ? req.query.format : 'json';
  try {
    const session = await getSession(req.params.id);
    if (format === 'markdown' || format === 'md') {
      const md = sessionToMarkdown(session);
      res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${encodeURIComponent(session.name)}-${session.id.slice(0, 8)}.md"`,
      );
      res.send(md);
      return;
    }
    // Default: JSON
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${encodeURIComponent(session.name)}-${session.id.slice(0, 8)}.json"`,
    );
    res.send(JSON.stringify(session, null, 2));
  } catch {
    res.status(404).json({ error: 'not found' });
  }
});

app.post('/api/sessions/import-bundle', async (req, res) => {
  try {
    const body = req.body as { version?: number; sessions?: Session[] };
    if (!body || !Array.isArray(body.sessions)) {
      res.status(400).json({ error: 'invalid bundle: expected { sessions: Session[] }' });
      return;
    }
    const imported: Array<{ id: string; name: string }> = [];
    for (const src of body.sessions) {
      if (!src || !Array.isArray(src.nodes)) continue;
      const now = new Date().toISOString();
      const newSessionId = `sess_${crypto.randomUUID()}`;
      const idMap = new Map<string, string>();
      for (const n of src.nodes) {
        if (typeof n?.id !== 'string') continue;
        const prefix = n.type === 'question' ? 'q' : 'a';
        idMap.set(n.id, `${prefix}_${crypto.randomUUID()}`);
      }
      const newNodes: GraphNode[] = src.nodes.map((n: GraphNode) => {
        const newId = idMap.get(n.id)!;
        const newParent = n.parentId && idMap.has(n.parentId)
          ? idMap.get(n.parentId)!
          : null;
        let newArchivedBy: string | undefined;
        if (n.archivedBySummarize && idMap.has(n.archivedBySummarize)) {
          newArchivedBy = idMap.get(n.archivedBySummarize);
        }
        return {
          ...n,
          id: newId,
          parentId: newParent,
          createdAt: now,
          pinned: undefined,
          ...(newArchivedBy
            ? { archivedBySummarize: newArchivedBy }
            : { archivedBySummarize: undefined }),
        };
      });
      const nameSuffix = src.name?.endsWith('(imported)') ? '' : ' (imported)';
      const newSession: Session = {
        id: newSessionId,
        name: (src.name ?? 'Imported') + nameSuffix,
        cwd: src.cwd ?? 'D:/WorkSpaces',
        permMode: src.permMode ?? 'default',
        model: src.model ?? 'claude-sonnet-4-6',
        nodes: newNodes,
        edges: [],
        createdAt: now,
        updatedAt: now,
      };
      await replaceSession(newSession);
      imported.push({ id: newSessionId, name: newSession.name });
    }
    console.log(`[import-bundle] imported ${imported.length} sessions`);
    res.json({ count: imported.length, sessions: imported });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error('[import-bundle] failed:', msg);
    res.status(500).json({ error: msg });
  }
});

/** Validate a session payload for import. Returns null if OK, or an error message. */
function validateSessionPayload(body: unknown): string | null {
  if (!body || typeof body !== 'object') return 'payload must be an object';
  const s = body as Partial<Session>;
  if (!Array.isArray(s.nodes)) return 'missing or invalid "nodes" array';
  for (let i = 0; i < s.nodes.length; i++) {
    const n = s.nodes[i];
    if (!n || typeof n !== 'object') return `nodes[${i}]: not an object`;
    if (typeof n.id !== 'string' || !n.id) return `nodes[${i}]: missing id`;
    if (typeof n.type !== 'string') return `nodes[${i}]: missing type`;
    if (typeof n.text !== 'string') return `nodes[${i}]: text must be a string`;
    if (!['active', 'frozen', 'archived', 'summarized'].includes(n.state ?? ''))
      return `nodes[${i}]: invalid state "${n.state}"`;
    if (n.parentId != null && typeof n.parentId !== 'string')
      return `nodes[${i}]: parentId must be string or null`;
  }
  // Verify parent references: every parentId should resolve to another node in the same payload
  const ids = new Set(s.nodes.map(n => n.id));
  for (const n of s.nodes) {
    if (n.parentId && !ids.has(n.parentId)) {
      return `node ${n.id}: parentId ${n.parentId} not found in payload (orphan)`;
    }
  }
  return null;
}

app.post('/api/sessions/import', async (req, res) => {
  try {
    const body = req.body as Partial<Session>;
    const validationError = validateSessionPayload(body);
    if (validationError) {
      res.status(400).json({ error: `invalid payload: ${validationError}` });
      return;
    }

    // Rewrite IDs: new session id, new node ids, remap parentId + archivedBySummarize.
    const now = new Date().toISOString();
    const newSessionId = `sess_${crypto.randomUUID()}`;
    const nameSuffix = body.name?.endsWith('(imported)') ? '' : ' (imported)';
    const sourceNodes = body.nodes as GraphNode[]; // validated above
    const idMap = new Map<string, string>();
    for (const n of sourceNodes) {
      if (typeof n?.id !== 'string') continue;
      const prefix = n.type === 'question' ? 'q' : 'a';
      idMap.set(n.id, `${prefix}_${crypto.randomUUID()}`);
    }

    const newNodes: GraphNode[] = sourceNodes.map((n: GraphNode) => {
      const newId = idMap.get(n.id)!;
      const newParent = n.parentId && idMap.has(n.parentId)
        ? idMap.get(n.parentId)!
        : null;
      let newArchivedBy: string | undefined;
      if (n.archivedBySummarize && idMap.has(n.archivedBySummarize)) {
        newArchivedBy = idMap.get(n.archivedBySummarize);
      }
      return {
        ...n,
        id: newId,
        parentId: newParent,
        createdAt: now,
        pinned: undefined, // never auto-pin on import
        ...(newArchivedBy
          ? { archivedBySummarize: newArchivedBy }
          : { archivedBySummarize: undefined }),
      };
    });

    const newSession: Session = {
      id: newSessionId,
      name: (body.name ?? 'Imported') + nameSuffix,
      cwd: body.cwd ?? 'D:/WorkSpaces',
      permMode: (body.permMode as PermMode) ?? 'default',
      model: body.model ?? 'claude-sonnet-4-6',
      nodes: newNodes,
      edges: [],
      createdAt: now,
      updatedAt: now,
    };

    const created = await replaceSession(newSession);
    console.log(
      `[import] new session=${created.id} name="${created.name}" nodes=${newNodes.length}`,
    );
    res.json(created);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error('[import] failed:', msg);
    res.status(500).json({ error: msg });
  }
});

// Filesystem browser for the new-session dialog.
app.get('/api/fs/browse', async (req, res) => {
  const requested = (req.query.path as string) || os.homedir();
  try {
    const entries = await fs.readdir(requested, { withFileTypes: true });
    res.json({
      path: requested,
      parent: path.dirname(requested),
      entries: entries
        .filter(e => !e.name.startsWith('.'))
        .map(e => ({
          name: e.name,
          type: e.isDirectory() ? 'dir' : 'file',
          path: path.join(requested, e.name),
        })),
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    res.status(400).json({ error: msg });
  }
});

// ──────── HTTP server + WS ────────

const httpServer = http.createServer(app);
const wss = new WebSocketServer({ server: httpServer });

// ──────── WS message types ────────

interface AskMsg {
  type: 'ask';
  sessionId: string;
  parentNodeId: string | null;
  text: string;
  /** Optional extended-thinking budget for this request. undefined/0 = off.
   *  Must be ≥ 1024 when set. Server also falls back to the parent chain's
   *  per-branch thinkingBudget if this is missing. */
  thinkingBudget?: number;
}
interface NodeUpdateMsg {
  type: 'node:update';
  sessionId: string;
  nodeId: string;
  patch: Partial<GraphNode>;
}
interface PermResponseMsg {
  type: 'perm:response';
  requestId: string;
  decision: PermDecision;
}
interface CancelMsg {
  type: 'cancel';
  sessionId: string;
}
interface ContextPreviewMsg {
  type: 'context:preview';
  sessionId: string;
  targetNodeId: string | null;
}
interface NodeSummarizeMsg {
  type: 'node:summarize';
  sessionId: string;
  nodeId: string;
  manual?: string; // if provided, skip Claude and use this text
}
interface NodeDeleteMsg {
  type: 'node:delete';
  sessionId: string;
  nodeId: string;
  withChildren: boolean;
}
interface SetNodeModelMsg {
  type: 'set:node:model';
  sessionId: string;
  nodeId: string;
  model: string | null; // null = clear override (inherit)
}
interface SetNodeThinkingBudgetMsg {
  type: 'set:node:thinkingBudget';
  sessionId: string;
  nodeId: string;
  thinkingBudget: number | null; // null = clear override (inherit), 0 = off explicitly
}
interface CacheWarmMsg {
  type: 'cache:warm';
  sessionId: string;
  /** Anchor node (usually a pinned one) — history is built up to this node. */
  nodeId: string;
}
interface NodesPasteMsg {
  type: 'nodes:paste';
  sessionId: string;
  /** Where in the target session to attach the pasted subtree root.
   *  null = paste as a new root (no parent). */
  parentId: string | null;
  /** Client-provided subtree snapshot. Root is nodes[0], with parentId=null. */
  nodes: GraphNode[];
}
interface SetSessionAutoCompressMsg {
  type: 'set:session:autoCompress';
  sessionId: string;
  autoCompress: boolean;
}
interface CompressNodeMsg {
  type: 'compress:node';
  sessionId: string;
  nodeId: string;
}
type WsInMsg =
  | AskMsg
  | NodeUpdateMsg
  | PermResponseMsg
  | CancelMsg
  | ContextPreviewMsg
  | NodeSummarizeMsg
  | NodeDeleteMsg
  | SetNodeModelMsg
  | SetNodeThinkingBudgetMsg
  | CacheWarmMsg
  | NodesPasteMsg
  | SetSessionAutoCompressMsg
  | CompressNodeMsg;

function collectDescendants(session: Session, rootId: string): Set<string> {
  const out = new Set<string>([rootId]);
  const byParent = new Map<string, string[]>();
  for (const n of session.nodes) {
    if (n.parentId) {
      const arr = byParent.get(n.parentId) ?? [];
      arr.push(n.id);
      byParent.set(n.parentId, arr);
    }
  }
  const stack = [rootId];
  while (stack.length) {
    const cur = stack.pop()!;
    for (const child of byParent.get(cur) ?? []) {
      if (!out.has(child)) {
        out.add(child);
        stack.push(child);
      }
    }
  }
  return out;
}

/**
 * Collect the linear ancestor chain leading to targetId (inclusive) UP TO —
 * but NOT including — the nearest fork point (ancestor with 2+ children).
 *
 * Why stop at fork: everything above the fork is shared with sibling branches
 * and should NOT be included in this branch's summary. The summary covers only
 * the content that's exclusive to this branch. Shared root context remains
 * active on the canvas and is walked normally by historyBuilder for each branch.
 *
 * Also stops at: previously summarized ancestor (its summary already covers
 * content above), root (parentId is null).
 *
 * Output order: earliest-first to target-last. Each node prefixed with [Q]/[A].
 */
function collectAncestorText(session: Session, targetId: string): string {
  const byId = new Map(session.nodes.map(n => [n.id, n] as const));

  // Compute child count map for fork detection
  const childCount = new Map<string, number>();
  for (const n of session.nodes) {
    if (n.parentId) {
      childCount.set(n.parentId, (childCount.get(n.parentId) ?? 0) + 1);
    }
  }

  const target = byId.get(targetId);
  if (!target) return '';

  const chain: GraphNode[] = [target];
  const seen = new Set<string>([targetId]);

  // Walk up linear ancestors from target's parent, stopping at fork/summarized/root
  let cur: GraphNode | undefined = target.parentId ? byId.get(target.parentId) : undefined;
  while (cur) {
    if (seen.has(cur.id)) break;
    // Stop at fork point (cur has 2+ children) — cur itself is shared, don't include
    if ((childCount.get(cur.id) ?? 0) > 1) break;
    // Stop at previously summarized ancestor — its summary covers earlier content
    if (cur.state === 'summarized' && cur.summary) break;
    seen.add(cur.id);
    chain.unshift(cur);
    cur = cur.parentId ? byId.get(cur.parentId) : undefined;
  }

  return chain
    .filter(n => n.state !== 'frozen' && n.state !== 'archived')
    .map(n => {
      const prefix = n.type === 'question' ? '[Q]' : '[A]';
      return `${prefix} ${n.text}`;
    })
    .join('\n\n');
}

/**
 * Walk parent chain from startId upward, returning the first explicit model
 * override found. If none, returns session.model (default). Cycle-safe.
 * startId=null (asking at root) → session.model.
 */
function findEffectiveModel(session: Session, startId: string | null): string {
  if (!startId) return session.model;
  const byId = new Map(session.nodes.map(n => [n.id, n] as const));
  const seen = new Set<string>();
  let cur: string | null = startId;
  while (cur) {
    if (seen.has(cur)) break;
    seen.add(cur);
    const node = byId.get(cur);
    if (!node) break;
    if (node.model != null) return node.model;
    cur = node.parentId;
  }
  return session.model;
}

/**
 * Walk parent chain from startId, return first explicit thinkingBudget override.
 * Returns 0 if no override found (thinking disabled). Cycle-safe.
 */
function findEffectiveThinkingBudget(
  session: Session,
  startId: string | null,
): number {
  if (!startId) return 0;
  const byId = new Map(session.nodes.map(n => [n.id, n] as const));
  const seen = new Set<string>();
  let cur: string | null = startId;
  while (cur) {
    if (seen.has(cur)) break;
    seen.add(cur);
    const node = byId.get(cur);
    if (!node) break;
    if (node.thinkingBudget != null) return node.thinkingBudget;
    cur = node.parentId;
  }
  return 0;
}

async function summarizeWithClaude(text: string): Promise<string> {
  const prompt = `You compress a conversation prefix (root → target) into an ai-lang summary.

This summary REPLACES the original turns in future requests — Claude will see only this, not the raw messages. Maximum information density per token.

=== ai-lang STYLE (token-efficient compression) ===

LANGUAGE:
- English only. Never Korean, never any other language. Translate if input is Korean. (Korean = 2-3x token waste.)

LEXICAL COMPRESSION:
- Drop articles: the, a, an.
- Drop filler: "in order to", "as a result", "due to the fact that", "it should be noted".
- Abbreviate common nouns/verbs: cfg (config), impl (implementation), req (request), resp (response), fn (function), pkg (package), db (database), auth, docs, repo, deps (dependencies), env, ctx (context), msg (message), ret (return), val (value), ref (reference), err (error).
- Verb-first, subject-implied where obvious.

SYMBOL SUBSTITUTION (use in place of words):
- → flow, causation, "leads to", "becomes", "next"
- ⇒ strong implication, "therefore"
- · separator inside a clause (AND-like, neutral)
- / alternative, OR, "either"
- + addition, inclusion
- & grouping (tight AND)
- | alternation (strong OR)
- ≠ "not equal", "differs from"
- ≥ / ≤ numeric bounds
- × "times", negation of action ("× allowed")
- ✓ / ✗ done / failed / not done

STRUCTURAL COMPRESSION:
- Prefer key-value lines: \`topic: fact1 · fact2 · fact3\`
- Prefer short clause chains: \`verb obj → verb obj → verb obj\`
- Collapse list-of-sentences into single line: \`changes: A · B · C\`
- Use tables only if 3+ rows would otherwise repeat the same columns.
- No full sentences. No subject-verb-object English unless a fact literally demands it.

VERBATIM PRESERVATION (never paraphrase these):
- File paths, function/class/variable names, numeric values, error codes, version strings, API endpoints, hash/id strings, CLI flags, env var names.

DROP ENTIRELY:
- Pleasantries, restating the question, meta-talk, "sure I'll help", "great question", "let me explain".
- "I think", "it seems", "possibly" hedges unless the uncertainty is itself a load-bearing fact.

OUTPUT ENVELOPE:
- 4-10 dense lines total. No preamble, no trailing remarks. Only the compressed summary.

=== FEW-SHOT EXAMPLES ===

Example 1 (bugfix thread):
  bug: getCwd() returns /d/foo on MSYS → Node fs.readFile fails ENOENT
  root cause: Windows path dialect · MSYS uses posix-abs, Node expects drive-letter
  fix: normalizeCwd() in tools/path-util.ts:42 · handles /d/ · /foo · D:/ · relative
  verify: tsc ✓ · manual E2E on Git Bash ✓

Example 2 (design decision):
  decision: raw Anthropic API over Claude Agent SDK
  drivers: full messages[] injection · explicit cache_control per block · PLAN §7 cache strategy needs 4 breakpoints
  tradeoff: re-impl Read/Write/Edit/Bash/Glob/Grep tools ourselves (× free from SDK)
  deployment: lower complexity · no CLI dep

Example 3 (API spec):
  endpoint: POST /v1/messages
  auth: Haiku → x-api-key · Sonnet/Opus → Bearer + billing text
  required: model · max_tokens · messages[]
  optional: system[] · tools[] · tool_choice · stream · temperature
  cache: cache_control per block · ephemeral 5m / 1h · max 4 breakpoints per req

Example 4 (state summary):
  phase: 4-S complete ✓
  stack: sessionManager (cache + write queue) · write-through · no debounce · 8 tools
  open: per-branch model · pin+cache warmer · auto ai-lang compress · sub-agent · multi-session UX
  last verified: S1 persist · S2 delete · S3 summary+fork · S4 error toast · S5 Win real env

Example 5 (tool usage log):
  ran: Read types.ts · Grep findEffective · Edit server.ts:289
  result: added findEffectiveModel helper · wired askLoop · tsc ✓
  next: client NodeContextMenu submenu + InputBar label

=== CONVERSATION PREFIX TO COMPRESS ===

${text}

=== END ===

Output only the ai-lang summary. No preamble.`;
  const messages: AnthropicMessage[] = [{ role: 'user', content: prompt }];
  const resp = await callMessages({
    model: 'claude-haiku-4-5-20251001',
    max_tokens: 512,
    messages,
  });
  const textBlock = resp.content.find((b) => b.type === 'text');
  return textBlock && textBlock.type === 'text' ? textBlock.text.trim() : '';
}

/** Single-turn assistant-answer compression. Unlike summarizeWithClaude
 *  (which merges multi-turn prefixes), this takes ONE assistant message and
 *  rewrites it in ai-lang while preserving the same information. Used by
 *  Phase 10.1 auto-compress. */
async function compressWithHaiku(text: string): Promise<string> {
  if (text.length < 200) return text; // too short to benefit, return as-is

  const prompt = `Rewrite this ONE assistant answer in ai-lang compressed form. You are NOT summarizing a multi-turn conversation — you are compressing a single message.

OUTPUT RULES (strict):
- English only. Translate if input is Korean.
- ai-lang style: drop articles, abbreviate (cfg/impl/req/fn/pkg/db), arrows (→) for flow, separators (· / + & |), marks (✓ ✗ ≥ ≤ ≠).
- Preserve VERBATIM: file paths, function/class/variable names, numeric values, error codes, version strings, API endpoints, CLI flags.
- Preserve information COMPLETENESS: every distinct fact in the original must appear in the compressed version. This is NOT summarization — it is rewriting in a denser notation.
- Drop: pleasantries, meta-talk ("let me explain", "I hope this helps"), hedges, restating the question, tool-use-mentions ("I'll use Grep").
- Keep code blocks verbatim inside triple backticks — do NOT compress code.
- Keep lists as lists (· or - prefix), not paragraphs.
- 50-75% of the original length is a good target. If you can't compress meaningfully, return as-is.
- No preamble, no trailing remarks, no "Here's the compressed version:".

ORIGINAL ANSWER:
${text}

Output only the rewritten version.`;

  const messages: AnthropicMessage[] = [{ role: 'user', content: prompt }];
  try {
    const resp = await callMessages({
      model: 'claude-haiku-4-5-20251001',
      max_tokens: Math.min(4096, Math.max(512, Math.ceil(text.length / 2))),
      messages,
    });
    const textBlock = resp.content.find((b) => b.type === 'text');
    const compressed = textBlock && textBlock.type === 'text' ? textBlock.text.trim() : '';
    // Safety: if compression somehow grew, reject it
    if (!compressed || compressed.length >= text.length * 1.1) {
      return text;
    }
    return compressed;
  } catch (e) {
    console.error('[compress] failed, keeping original:', e instanceof Error ? e.message : String(e));
    return text; // fall back to original on error — never break the conversation
  }
}

const ERR_LOG = path.join(process.cwd(), 'errors.log');
function logError(payload: Record<string, unknown>): void {
  const line = `[${new Date().toISOString()}] ${JSON.stringify(payload)}\n`;
  try { appendFileSync(ERR_LOG, line); } catch {}
  console.error('[error]', payload);
}
function sendJson(ws: WebSocket, payload: Record<string, unknown>): void {
  if (payload.type === 'error') logError(payload);
  if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(payload));
}

wss.on('connection', ws => {
  const perms = new PermissionBridge();
  const activeAborts = new Map<string, AbortController>();

  ws.on('close', () => {
    perms.cancelAll(new Error('WebSocket disconnected'));
    for (const c of activeAborts.values()) c.abort();
    activeAborts.clear();
  });

  ws.on('message', async raw => {
    let msg: WsInMsg;
    try {
      msg = JSON.parse(raw.toString()) as WsInMsg;
    } catch {
      sendJson(ws, { type: 'error', code: 'bad_json', message: 'Invalid JSON' });
      return;
    }

    switch (msg.type) {
      case 'perm:response': {
        perms.respond(msg.requestId, msg.decision);
        return;
      }

      case 'cancel': {
        const ctl = activeAborts.get(msg.sessionId);
        if (ctl) ctl.abort();
        return;
      }

      case 'node:update': {
        try {
          let notFound = false;
          const restoredAncestorIds: string[] = [];
          await mutateSession(msg.sessionId, draft => {
            const node = draft.nodes.find(n => n.id === msg.nodeId);
            if (!node) {
              notFound = true;
              return;
            }
            Object.assign(node, msg.patch);
            // Empty-string sentinel means "delete this field" (JSON.stringify drops undefined).
            // Used by client's "restore original" to clear the summary cleanly.
            if (
              msg.patch &&
              'archivedBySummarize' in msg.patch &&
              !msg.patch.archivedBySummarize
            ) {
              delete node.archivedBySummarize;
            }
            // Null sentinel for aiText clears the compressed version
            if (msg.patch && 'aiText' in msg.patch && !msg.patch.aiText) {
              delete node.aiText;
            }
            const isSummaryClear =
              msg.patch && 'summary' in msg.patch && !msg.patch.summary;
            if (isSummaryClear) {
              delete node.summary;
              delete node.summaryGeneratedBy;
              // Cascade: un-archive all ancestors that were auto-archived by THIS summary.
              // Leave manually-archived nodes alone.
              for (const n of draft.nodes) {
                if (n.archivedBySummarize === msg.nodeId) {
                  n.state = 'active';
                  delete n.archivedBySummarize;
                  restoredAncestorIds.push(n.id);
                }
              }
            }
          });
          if (notFound) {
            sendJson(ws, { type: 'error', code: 'no_node', message: msg.nodeId });
            return;
          }
          sendJson(ws, { type: 'node:update', nodeId: msg.nodeId, patch: msg.patch });
          // Broadcast restore updates for ancestors that came back
          for (const id of restoredAncestorIds) {
            sendJson(ws, {
              type: 'node:update',
              nodeId: id,
              patch: { state: 'active', archivedBySummarize: '' },
            });
          }
        } catch (e) {
          const errMsg = e instanceof Error ? e.message : String(e);
          sendJson(ws, { type: 'error', code: 'update_failed', message: errMsg });
        }
        return;
      }

      case 'context:preview': {
        try {
          const session = await getSession(msg.sessionId);
          // Walk parent chain (same as historyBuilder) and project full per-node info
          // for the UI — including frozen/archived nodes so the user can see what's excluded.
          const byId = new Map(session.nodes.map(n => [n.id, n] as const));
          const path: GraphNode[] = [];
          let cur = msg.targetNodeId ? byId.get(msg.targetNodeId) : undefined;
          const seen = new Set<string>();
          while (cur) {
            if (seen.has(cur.id)) break;
            seen.add(cur.id);
            path.unshift(cur);
            cur = cur.parentId ? byId.get(cur.parentId) : undefined;
          }
          const built = buildHistory(session, msg.targetNodeId);
          const previewMessages = path.map(n => ({
            nodeId: n.id,
            role: (n.type === 'question' ? 'user' : 'assistant') as 'user' | 'assistant',
            state: n.state,
            content:
              n.state === 'summarized' && n.summary
                ? `[SUMMARY]: ${n.summary}`
                : n.text,
          }));
          // Cache estimate: system prompt is ephemeral-1h cached. After first call in
          // the hour-bucket, systemTokens are charged as cache_read instead of full input.
          // Hit rate (estimated) = cached / (cached + fresh) where fresh = history tokens.
          const cacheableTokens = SYSTEM_PROMPT_TOKENS;
          const freshTokens = built.approxTokens;
          const cacheHitRate =
            cacheableTokens + freshTokens > 0
              ? cacheableTokens / (cacheableTokens + freshTokens)
              : 0;

          // Real usage from the last API call for this session (if any).
          // This gives the user ground truth alongside the pre-call estimate.
          const lastUsage = lastUsageBySession.get(msg.sessionId) ?? null;

          sendJson(ws, {
            type: 'context:preview:result',
            targetNodeId: msg.targetNodeId,
            messages: previewMessages,
            includedNodeIds: built.includedNodeIds,
            skippedNodeIds: built.skippedNodeIds,
            summarizedNodeIds: built.summarizedNodeIds,
            approxTokens: built.approxTokens,
            systemTokens: SYSTEM_PROMPT_TOKENS,
            cacheHitRate,
            lastUsage,
          });
        } catch (e) {
          const errMsg = e instanceof Error ? e.message : String(e);
          sendJson(ws, { type: 'error', code: 'preview_failed', message: errMsg });
        }
        return;
      }

      case 'node:summarize': {
        try {
          // Phase 1: read current node text (no write, just cache fetch)
          const snapshot = await getSession(msg.sessionId);
          const target = snapshot.nodes.find(n => n.id === msg.nodeId);
          if (!target) {
            sendJson(ws, { type: 'error', code: 'no_node', message: msg.nodeId });
            return;
          }

          // Phase 2: compute summary (may call Claude API, takes time)
          let summary: string;
          let by: 'user' | 'claude';
          if (msg.manual && msg.manual.trim()) {
            summary = msg.manual.trim();
            by = 'user';
          } else {
            const ancestorText = collectAncestorText(snapshot, msg.nodeId);
            summary = await summarizeWithClaude(ancestorText);
            by = 'claude';
            if (!summary) {
              sendJson(ws, { type: 'error', code: 'summarize_empty', message: 'empty summary' });
              return;
            }
          }

          // Phase 3: write via mutateSession (fresh fetch, not stale snapshot).
          // Also auto-archive the linear ancestor chain up to the nearest fork point —
          // the summary now captures all of them, so they shouldn't clutter the canvas
          // or be re-fed to Claude. historyBuilder also stops at summarized nodes,
          // so this is mainly for visual consolidation. Stops at fork points (2+ children)
          // to preserve sibling branches.
          const patch = { state: 'summarized' as const, summary, summaryGeneratedBy: by };
          let writeNotFound = false;
          const autoArchivedIds: string[] = [];
          await mutateSession(msg.sessionId, draft => {
            const node = draft.nodes.find(n => n.id === msg.nodeId);
            if (!node) {
              writeNotFound = true;
              return;
            }
            Object.assign(node, patch);

            // Build child count map for fork detection
            const childCount = new Map<string, number>();
            for (const n of draft.nodes) {
              if (n.parentId) {
                childCount.set(n.parentId, (childCount.get(n.parentId) ?? 0) + 1);
              }
            }

            // Walk up linear ancestors from target's parent, auto-archive each
            const byId = new Map(draft.nodes.map(n => [n.id, n] as const));
            let cur: GraphNode | undefined = node.parentId ? byId.get(node.parentId) : undefined;
            while (cur) {
              // Stop at fork point (siblings exist)
              if ((childCount.get(cur.id) ?? 0) > 1) break;
              // Stop if we hit an already-archived or already-summarized ancestor
              if (cur.state === 'archived' || cur.state === 'summarized') break;
              cur.state = 'archived';
              cur.archivedBySummarize = msg.nodeId;
              autoArchivedIds.push(cur.id);
              cur = cur.parentId ? byId.get(cur.parentId) : undefined;
            }
          });
          if (writeNotFound) {
            sendJson(ws, { type: 'error', code: 'no_node', message: msg.nodeId });
            return;
          }
          sendJson(ws, { type: 'node:update', nodeId: msg.nodeId, patch });
          // Broadcast individual archive updates for each absorbed ancestor
          for (const id of autoArchivedIds) {
            sendJson(ws, {
              type: 'node:update',
              nodeId: id,
              patch: { state: 'archived', archivedBySummarize: msg.nodeId },
            });
          }
        } catch (e) {
          const errMsg = e instanceof Error ? e.message : String(e);
          sendJson(ws, { type: 'error', code: 'summarize_failed', message: errMsg });
        }
        return;
      }

      case 'node:delete': {
        try {
          let notFound = false;
          let removedIds: string[] = [];
          await mutateSession(msg.sessionId, draft => {
            const target = draft.nodes.find(n => n.id === msg.nodeId);
            if (!target) {
              notFound = true;
              return;
            }
            const toRemove = msg.withChildren
              ? collectDescendants(draft, msg.nodeId)
              : new Set<string>([msg.nodeId]);
            draft.nodes = draft.nodes.filter(n => !toRemove.has(n.id));
            removedIds = Array.from(toRemove);
          });
          if (notFound) {
            sendJson(ws, { type: 'error', code: 'no_node', message: msg.nodeId });
            return;
          }
          sendJson(ws, { type: 'node:delete:result', nodeIds: removedIds });
        } catch (e) {
          const errMsg = e instanceof Error ? e.message : String(e);
          sendJson(ws, { type: 'error', code: 'delete_failed', message: errMsg });
        }
        return;
      }

      case 'set:node:model': {
        try {
          let notFound = false;
          await mutateSession(msg.sessionId, draft => {
            const node = draft.nodes.find(n => n.id === msg.nodeId);
            if (!node) {
              notFound = true;
              return;
            }
            if (msg.model == null) delete node.model;
            else node.model = msg.model;
          });
          if (notFound) {
            sendJson(ws, { type: 'error', code: 'no_node', message: msg.nodeId });
            return;
          }
          sendJson(ws, {
            type: 'node:update',
            nodeId: msg.nodeId,
            patch: { model: msg.model ?? null },
          });
        } catch (e) {
          const errMsg = e instanceof Error ? e.message : String(e);
          sendJson(ws, { type: 'error', code: 'set_model_failed', message: errMsg });
        }
        return;
      }

      case 'set:session:autoCompress': {
        try {
          await mutateSession(msg.sessionId, draft => {
            draft.autoCompress = msg.autoCompress;
          });
          sendJson(ws, {
            type: 'session:update',
            sessionId: msg.sessionId,
            patch: { autoCompress: msg.autoCompress },
          });
          console.log(
            `[autoCompress] session=${msg.sessionId} → ${msg.autoCompress}`,
          );
        } catch (e) {
          const errMsg = e instanceof Error ? e.message : String(e);
          sendJson(ws, { type: 'error', code: 'set_auto_compress_failed', message: errMsg });
        }
        return;
      }

      case 'compress:node': {
        // Manual ai-lang compression trigger — works even when session.autoCompress is off.
        try {
          const snapshot = await getSession(msg.sessionId);
          const target = snapshot.nodes.find(n => n.id === msg.nodeId);
          if (!target) {
            sendJson(ws, { type: 'error', code: 'no_node', message: msg.nodeId });
            return;
          }
          if (target.type !== 'answer') {
            sendJson(ws, { type: 'error', code: 'compress_wrong_type', message: 'only answer nodes can be compressed' });
            return;
          }
          if (target.assistantContent && target.assistantContent.length > 0) {
            sendJson(ws, {
              type: 'error',
              code: 'compress_has_thinking',
              message: 'answer has thinking blocks — compression would break signature verification',
            });
            return;
          }
          if (!target.text || target.text.length < 200) {
            sendJson(ws, {
              type: 'error',
              code: 'compress_too_short',
              message: 'answer too short to meaningfully compress (< 200 chars)',
            });
            return;
          }

          const compressed = await compressWithHaiku(target.text);
          if (!compressed || compressed === target.text) {
            sendJson(ws, {
              type: 'error',
              code: 'compress_no_gain',
              message: 'compression produced no gain',
            });
            return;
          }
          await mutateSession(msg.sessionId, draft => {
            const n = draft.nodes.find(n => n.id === msg.nodeId);
            if (n) n.aiText = compressed;
          });
          sendJson(ws, {
            type: 'node:update',
            nodeId: msg.nodeId,
            patch: { aiText: compressed },
          });
          console.log(
            `[compress] manual node=${msg.nodeId.slice(0, 12)} ${target.text.length}→${compressed.length} chars`,
          );
        } catch (e) {
          const errMsg = e instanceof Error ? e.message : String(e);
          sendJson(ws, { type: 'error', code: 'compress_failed', message: errMsg });
        }
        return;
      }

      case 'cache:warm': {
        // Keeps the [system 1h][tools 1h][history 5m] prefix hot by issuing a
        // minimal call against the anchor node's history. max_tokens=1 makes
        // this essentially free (cache_read on everything, one output token).
        // The response is DISCARDED — no node is created, no mutateSession.
        try {
          const snapshot = await getSession(msg.sessionId);
          const anchor = snapshot.nodes.find(n => n.id === msg.nodeId);
          if (!anchor) {
            sendJson(ws, { type: 'error', code: 'no_node', message: msg.nodeId });
            return;
          }
          // Skip if pin was removed between client tick and server receipt.
          if (!anchor.pinned) {
            sendJson(ws, { type: 'cache:warm:result', nodeId: msg.nodeId, skipped: 'not_pinned' });
            return;
          }

          const built = buildHistory(snapshot, msg.nodeId);
          const cachedHistory = markHistoryLastForCache(built.messages);
          const effectiveModel = findEffectiveModel(snapshot, msg.nodeId);

          // Minimal user turn. "ping" is 1 token and the stop_sequence "." forces
          // immediate termination, but to be safe we also cap max_tokens=1.
          const warmMessages: AnthropicMessage[] = [
            ...cachedHistory,
            { role: 'user', content: 'ping' },
          ];

          const resp = await callMessages({
            model: effectiveModel,
            max_tokens: 1,
            system: buildSystemBlocks(),
            messages: warmMessages,
            tools: TOOLS,
          });

          // Record the usage snapshot so ContextPreview shows cache_read bump.
          if (resp.usage) {
            lastUsageBySession.set(msg.sessionId, normalizeUsage(resp.usage));
          }
          console.log(
            `[warm] session=${snapshot.id} anchor=${msg.nodeId.slice(0, 12)} model=${effectiveModel} ` +
              `cache_read=${resp.usage?.cache_read_input_tokens ?? 0} ` +
              `cache_create=${resp.usage?.cache_creation_input_tokens ?? 0} ` +
              `fresh=${resp.usage?.input_tokens ?? 0}`,
          );

          sendJson(ws, {
            type: 'cache:warm:result',
            nodeId: msg.nodeId,
            usage: resp.usage,
          });
        } catch (e) {
          const errMsg = e instanceof Error ? e.message : String(e);
          console.error('[warm] failed:', errMsg);
          sendJson(ws, {
            type: 'cache:warm:result',
            nodeId: msg.nodeId,
            error: errMsg,
          });
        }
        return;
      }

      case 'nodes:paste': {
        try {
          if (!Array.isArray(msg.nodes) || msg.nodes.length === 0) {
            sendJson(ws, { type: 'error', code: 'paste_empty', message: 'no nodes' });
            return;
          }

          // Step 1: build old→new id map for all pasted nodes.
          const idMap = new Map<string, string>();
          for (const n of msg.nodes) {
            if (typeof n.id !== 'string') continue;
            const prefix = n.type === 'question' ? 'q' : 'a';
            idMap.set(n.id, `${prefix}_${crypto.randomUUID()}`);
          }

          // Step 2: re-materialize with new ids + rewritten parentId +
          // rewritten archivedBySummarize pointer (drop if points outside
          // the pasted forest). Multi-root supported: any node with
          // parentId===null is treated as a root and attached to msg.parentId.
          const now = new Date().toISOString();
          const newRootIds: string[] = [];

          const newNodes: GraphNode[] = msg.nodes.map((n) => {
            const newId = idMap.get(n.id)!;

            // parentId rewrite:
            //   - root (parentId == null) → msg.parentId (attach point in target session)
            //   - non-root → map via idMap (parent must be in the same forest)
            let newParent: string | null;
            if (n.parentId == null) {
              newParent = msg.parentId ?? null;
              newRootIds.push(newId);
            } else if (idMap.has(n.parentId)) {
              newParent = idMap.get(n.parentId)!;
            } else {
              // Orphan: parent not in payload — attach to msg.parentId as fallback root
              newParent = msg.parentId ?? null;
              newRootIds.push(newId);
            }

            // archivedBySummarize rewrite: only if pointer lands inside the
            // pasted forest. Otherwise drop — cross-subtree pointers make
            // no sense in the target session.
            let newArchivedBy: string | undefined;
            if (n.archivedBySummarize && idMap.has(n.archivedBySummarize)) {
              newArchivedBy = idMap.get(n.archivedBySummarize);
            }

            return {
              ...n,
              id: newId,
              parentId: newParent,
              createdAt: now,
              // Clear any pin on paste — paste should not auto-enable warmer
              pinned: undefined,
              ...(newArchivedBy ? { archivedBySummarize: newArchivedBy } : { archivedBySummarize: undefined }),
            };
          });

          // Step 3: insert via mutateSession.
          let pasteError: string | null = null;
          await mutateSession(msg.sessionId, draft => {
            // If parentId was provided, validate it exists in the target session.
            if (msg.parentId) {
              const parent = draft.nodes.find(n => n.id === msg.parentId);
              if (!parent) {
                pasteError = `parent node not found in target session: ${msg.parentId}`;
                return;
              }
            }
            for (const n of newNodes) {
              draft.nodes.push(n);
            }
          });

          if (pasteError) {
            sendJson(ws, { type: 'error', code: 'paste_failed', message: pasteError });
            return;
          }

          // Step 4: broadcast new nodes to client. Emit node:create per node
          // so the existing WS dispatch wires them into the canvas properly.
          for (const n of newNodes) {
            sendJson(ws, {
              type: 'node:create',
              id: n.id,
              parentId: n.parentId,
              nodeType: n.type,
              text: n.text,
              streaming: false,
            });
            // Any non-default fields need a subsequent node:update patch
            // to carry model/thinkingBudget/summary/state/assistantContent/toolUses/etc.
            const patch: Partial<GraphNode> = {};
            if (n.state !== 'active') patch.state = n.state;
            if (n.summary) patch.summary = n.summary;
            if (n.summaryGeneratedBy) patch.summaryGeneratedBy = n.summaryGeneratedBy;
            if (n.archivedBySummarize) patch.archivedBySummarize = n.archivedBySummarize;
            if (n.model != null) patch.model = n.model;
            if (n.thinkingBudget != null) patch.thinkingBudget = n.thinkingBudget;
            if (n.toolUses && n.toolUses.length > 0) patch.toolUses = n.toolUses;
            if (n.assistantContent && n.assistantContent.length > 0) {
              patch.assistantContent = n.assistantContent;
            }
            if (Object.keys(patch).length > 0) {
              sendJson(ws, {
                type: 'node:update',
                nodeId: n.id,
                patch,
              });
            }
          }

          sendJson(ws, {
            type: 'nodes:paste:result',
            rootNewIds: newRootIds,
            // Backwards-compat: keep singular field for old clients
            rootNewId: newRootIds[0],
            count: newNodes.length,
          });
          console.log(
            `[paste] session=${msg.sessionId} parent=${msg.parentId ?? 'root'} count=${newNodes.length} roots=${newRootIds.length}`,
          );
        } catch (e) {
          const errMsg = e instanceof Error ? e.message : String(e);
          console.error('[paste] failed:', errMsg);
          sendJson(ws, { type: 'error', code: 'paste_exception', message: errMsg });
        }
        return;
      }

      case 'set:node:thinkingBudget': {
        try {
          // Reject sub-minimum budgets at the boundary (API min 1024).
          if (
            msg.thinkingBudget != null &&
            msg.thinkingBudget > 0 &&
            msg.thinkingBudget < 1024
          ) {
            sendJson(ws, {
              type: 'error',
              code: 'invalid_thinking_budget',
              message: `budget must be 0 (off) or ≥ 1024, got ${msg.thinkingBudget}`,
            });
            return;
          }
          let notFound = false;
          await mutateSession(msg.sessionId, draft => {
            const node = draft.nodes.find(n => n.id === msg.nodeId);
            if (!node) {
              notFound = true;
              return;
            }
            if (msg.thinkingBudget == null) delete node.thinkingBudget;
            else node.thinkingBudget = msg.thinkingBudget;
          });
          if (notFound) {
            sendJson(ws, { type: 'error', code: 'no_node', message: msg.nodeId });
            return;
          }
          sendJson(ws, {
            type: 'node:update',
            nodeId: msg.nodeId,
            patch: { thinkingBudget: msg.thinkingBudget ?? null },
          });
        } catch (e) {
          const errMsg = e instanceof Error ? e.message : String(e);
          sendJson(ws, { type: 'error', code: 'set_thinking_budget_failed', message: errMsg });
        }
        return;
      }

      case 'ask': {
        try {
          const now = new Date().toISOString();
          const questionId = `q_${crypto.randomUUID()}`;
          const answerId = `a_${crypto.randomUUID()}`;

          const questionNode: GraphNode = {
            id: questionId,
            type: 'question',
            text: msg.text,
            state: 'active',
            parentId: msg.parentNodeId,
            pos: { x: 0, y: 0 },
            createdAt: now,
          };
          const answerNodeStub: GraphNode = {
            id: answerId,
            type: 'answer',
            text: '',
            state: 'active',
            parentId: questionId,
            pos: { x: 0, y: 0 },
            createdAt: now,
            toolUses: [],
          };

          // Commit 1: persist question + answer stub immediately.
          await mutateSession(msg.sessionId, draft => {
            draft.nodes.push(questionNode);
            draft.nodes.push(answerNodeStub);
          });

          sendJson(ws, {
            type: 'node:create',
            id: questionId,
            parentId: msg.parentNodeId,
            nodeType: 'question',
            text: msg.text,
            streaming: false,
          });
          sendJson(ws, {
            type: 'node:create',
            id: answerId,
            parentId: questionId,
            nodeType: 'answer',
            text: '',
            streaming: true,
          });

          // Build history from a fresh snapshot (cache ref).
          const snapshot = await getSession(msg.sessionId);
          const history = buildHistory(snapshot, msg.parentNodeId);

          const ac = new AbortController();
          activeAborts.set(msg.sessionId, ac);

          const toolCtx = {
            cwd: snapshot.cwd,
            sessionId: snapshot.id,
            permMode: snapshot.permMode,
            perms,
            requestPermission: (
              requestId: string,
              tool: string,
              input: Record<string, unknown>,
            ) => {
              sendJson(ws, { type: 'perm:request', requestId, tool, input });
            },
          };

          // Local accumulation during streaming — NOT touching session cache directly.
          // Final commit happens at end (or on tool_result boundaries if desired).
          let accumulatedText = '';
          let accumulatedThinking = '';
          let finalAssistantBlocks: ContentBlock[] | undefined;
          const localToolUses: ToolUseRecord[] = [];

          const effectiveModel = findEffectiveModel(snapshot, msg.parentNodeId);
          // Request-level thinkingBudget wins; falls back to parent-chain walk.
          const effectiveThinkingBudget =
            msg.thinkingBudget ?? findEffectiveThinkingBudget(snapshot, msg.parentNodeId);
          console.log(
            `[ask] session=${snapshot.id} parent=${msg.parentNodeId ?? 'root'} model=${effectiveModel}${
              effectiveModel !== snapshot.model ? ` (override from ${snapshot.model})` : ''
            }${effectiveThinkingBudget ? ` thinking=${effectiveThinkingBudget}` : ''}`,
          );

          await runAskLoop({
            model: effectiveModel,
            history: history.messages,
            newUserText: msg.text,
            answerNodeId: answerId,
            toolCtx,
            signal: ac.signal,
            thinkingBudget: effectiveThinkingBudget || undefined,
            emit: {
              append(_nid, chunk) {
                accumulatedText += chunk;
                sendJson(ws, { type: 'node:append', id: answerId, chunk });
              },
              thinking(_nid, chunk) {
                accumulatedThinking += chunk;
                sendJson(ws, { type: 'node:thinking', id: answerId, chunk });
              },
              toolUseStart(_nid, toolUseId, tool) {
                sendJson(ws, { type: 'node:tool_use', id: answerId, toolUseId, tool });
                localToolUses.push({ toolUseId, name: tool, input: {} });
              },
              toolUseInput(_nid, toolUseId, input) {
                sendJson(ws, { type: 'node:tool_input', id: answerId, toolUseId, input });
                const rec = localToolUses.find(t => t.toolUseId === toolUseId);
                if (rec) rec.input = input;
              },
              toolResult(_nid, toolUseId, result, isError) {
                sendJson(ws, {
                  type: 'node:tool_result',
                  id: answerId,
                  toolUseId,
                  result,
                  status: isError ? 'error' : 'ok',
                });
                const rec = localToolUses.find(t => t.toolUseId === toolUseId);
                if (rec) {
                  rec.result = result;
                  rec.status = isError ? 'error' : 'ok';
                }
              },
              usage(u) {
                sendJson(ws, { type: 'usage', usage: u });
                // Store the most recent real usage for this session so ContextPreview
                // can display ground-truth token counts alongside the estimate.
                lastUsageBySession.set(msg.sessionId, normalizeUsage(u));
              },
              done(_nid, finalBlocks) {
                finalAssistantBlocks = finalBlocks;
                sendJson(ws, { type: 'node:done', id: answerId });
              },
              error(_nid, message) {
                sendJson(ws, { type: 'error', code: 'ask_failed', message });
              },
            },
          });

          activeAborts.delete(msg.sessionId);

          // Decide whether to persist assistantContent verbatim.
          // Only needed when thinking / redacted_thinking blocks are present —
          // historyBuilder needs the full blocks back (signature verification).
          const hasThinking =
            !!finalAssistantBlocks &&
            finalAssistantBlocks.some(
              b => b.type === 'thinking' || b.type === 'redacted_thinking',
            );

          // Commit 2: flush accumulated answer text + tool uses + thinking to session.
          await mutateSession(msg.sessionId, draft => {
            const answer = draft.nodes.find(n => n.id === answerId);
            if (answer) {
              answer.text = accumulatedText;
              answer.toolUses = localToolUses;
              if (hasThinking && finalAssistantBlocks) {
                answer.assistantContent = finalAssistantBlocks;
              }
            }
          });

          // Broadcast the thinking-present flag + concatenated text so the client
          // can render the 🧠 badge + ThinkingPanel without fetching blocks.
          if (hasThinking) {
            sendJson(ws, {
              type: 'node:update',
              nodeId: answerId,
              patch: {
                hasThinking: true,
                thinkingText: accumulatedThinking,
              },
            });
          }

          // Phase 10.1: auto-compress if the session has the flag on AND the
          // answer has no thinking blocks (signature preservation safety).
          // Fire-and-forget background Haiku call — doesn't block the response.
          if (
            !hasThinking &&
            accumulatedText &&
            accumulatedText.length >= 200 &&
            snapshot.autoCompress
          ) {
            void (async () => {
              try {
                const compressed = await compressWithHaiku(accumulatedText);
                if (compressed && compressed !== accumulatedText) {
                  await mutateSession(msg.sessionId, draft => {
                    const answer = draft.nodes.find(n => n.id === answerId);
                    if (answer) answer.aiText = compressed;
                  });
                  sendJson(ws, {
                    type: 'node:update',
                    nodeId: answerId,
                    patch: { aiText: compressed },
                  });
                  console.log(
                    `[compress] auto node=${answerId.slice(0, 12)} ${accumulatedText.length}→${compressed.length} chars (${Math.round(100 * compressed.length / accumulatedText.length)}%)`,
                  );
                }
              } catch (e) {
                console.error('[compress] auto failed:', e instanceof Error ? e.message : String(e));
              }
            })();
          }
        } catch (e) {
          const errMsg = e instanceof Error ? e.message : String(e);
          sendJson(ws, { type: 'error', code: 'ask_exception', message: errMsg });
        }
        return;
      }
    }
  });
});

httpServer.listen(PORT, () => {
  console.log(`[cognitive-nodemap-server] listening on http://localhost:${PORT}`);
  console.log(`[cognitive-nodemap-server] WebSocket on ws://localhost:${PORT}`);
});
