// Zustand store for session graph state.
// Graph nodes are kept here; React Flow nodes are derived in Canvas.tsx.

import { create } from 'zustand';
import type { GraphNode, Session, PermRequest, ContextPreviewData } from './types';

const TEMPLATES_LS_KEY = 'cnm_templates_v1';

function loadTemplates(): NodeTemplate[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(TEMPLATES_LS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveTemplates(templates: NodeTemplate[]): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(TEMPLATES_LS_KEY, JSON.stringify(templates));
  } catch {
    // ignore quota errors silently
  }
}

/** Multi-root copy implementation. Pulled out of the store action so the
 *  single and multi entry points can share it without TS self-reference issues. */
function copyNodesImpl(
  set: (partial: Partial<StoreState>) => void,
  nodeIds: string[],
  withDescendants: boolean,
): number {
  const st = useStore.getState();
  const session = st.currentSession;
  if (!session || nodeIds.length === 0) return 0;

  const roots = nodeIds
    .map((id) => session.nodes.find((n) => n.id === id))
    .filter((n): n is GraphNode => !!n);
  if (roots.length === 0) return 0;

  const byParent = new Map<string, GraphNode[]>();
  for (const n of session.nodes) {
    if (!n.parentId) continue;
    const arr = byParent.get(n.parentId) ?? [];
    arr.push(n);
    byParent.set(n.parentId, arr);
  }

  // Collect the union: each root + its descendants. Roots get parentId=null.
  // De-dup so a node selected as both root and descendant of another root
  // appears once (the root form takes precedence — first iteration wins).
  const collectedById = new Map<string, GraphNode>();
  const rootIds: string[] = [];

  for (const root of roots) {
    if (collectedById.has(root.id)) continue;
    collectedById.set(root.id, { ...root, parentId: null });
    rootIds.push(root.id);

    if (withDescendants) {
      const stack: string[] = [root.id];
      const seen = new Set<string>([root.id]);
      while (stack.length) {
        const cur = stack.pop()!;
        for (const child of byParent.get(cur) ?? []) {
          if (seen.has(child.id)) continue;
          seen.add(child.id);
          if (!collectedById.has(child.id)) {
            collectedById.set(child.id, { ...child });
          }
          stack.push(child.id);
        }
      }
    }
  }

  const collected = Array.from(collectedById.values());
  set({
    clipboard: {
      sourceSessionId: session.id,
      rootIds,
      nodes: collected,
      withDescendants,
    },
  });
  return collected.length;
}

export interface ContextMenuState {
  nodeId: string;
  x: number;
  y: number;
}
export interface DeleteConfirmState {
  nodeId: string;
}

/** Persistent template — stored in localStorage. */
export interface NodeTemplate {
  id: string;
  name: string;
  text: string;
  createdAt: string;
}

/** In-memory clipboard for cross-session node copy/paste.
 *  The `nodes` array is a subtree snapshot — single-root form has root at
 *  index 0 with parentId=null. Multi-root (forest) has multiple roots whose
 *  parentId is set to null; the server's nodes:paste handler detects them
 *  via the rootIds array. Pasting regenerates IDs (server-side) and re-parents
 *  the roots to the target selection.
 *  `sourceSessionId` is informational. `rootIds` lists the original root ids
 *  in the source session (for display). */
export interface ClipboardState {
  sourceSessionId: string;
  rootIds: string[];
  nodes: GraphNode[];
  withDescendants: boolean;
}
export interface ErrorEntry {
  id: string;
  code: string;
  message: string;
  ts: number;
}

interface StoreState {
  currentSession: Session | null;
  selectedNodeId: string | null;
  /** Phase 10.2: multi-select set. ALWAYS contains selectedNodeId when one is set
   *  (the "primary" selection). Cleared when setSession runs. Updated by:
   *  - setSelected(id) → { id } (single)
   *  - toggleSelected(id) → add or remove
   *  - selectRange(toId) → fill from selectedNodeId's parent chain to toId
   *  - clearMultiSelection() → just primary stays */
  selectedNodeIds: Set<string>;
  pendingPermission: PermRequest | null;
  wsConnected: boolean;

  // Phase 4 UI state
  contextPreviewOpen: boolean;
  contextPreviewData: ContextPreviewData | null;
  archiveOpen: boolean;
  deleteConfirm: DeleteConfirmState | null;
  contextMenu: ContextMenuState | null;
  errors: ErrorEntry[];
  searchOpen: boolean;
  keybindsOpen: boolean;
  clipboard: ClipboardState | null;
  templates: NodeTemplate[];

  // Actions
  setSession: (s: Session | null) => void;
  setSelected: (id: string | null) => void;
  toggleSelected: (id: string) => void;
  selectRange: (toId: string) => void;
  clearMultiSelection: () => void;
  upsertNode: (node: GraphNode) => void;
  /** Patch the currentSession with arbitrary fields. Used by session:update WS event. */
  updateSessionPatch: (patch: Record<string, unknown>) => void;
  appendText: (id: string, chunk: string) => void;
  appendThinking: (id: string, chunk: string) => void;
  updateNodePatch: (id: string, patch: Partial<GraphNode>) => void;
  recordToolUse: (nodeId: string, toolUseId: string, name: string, input: Record<string, unknown>) => void;
  recordToolResult: (nodeId: string, toolUseId: string, result: string, status: 'ok' | 'error') => void;
  setPermRequest: (req: PermRequest | null) => void;
  setWsConnected: (connected: boolean) => void;

  // Phase 4 actions
  toggleContextPreview: () => void;
  setContextPreviewData: (d: ContextPreviewData | null) => void;
  toggleArchive: () => void;
  setDeleteConfirm: (d: DeleteConfirmState | null) => void;
  setContextMenu: (m: ContextMenuState | null) => void;
  removeNodeLocal: (id: string, withChildren: boolean) => void;
  toggleSearch: () => void;
  setSearchOpen: (v: boolean) => void;
  setKeybindsOpen: (v: boolean) => void;
  /** Returns the number of nodes copied (0 = failed). */
  copyNodeToClipboard: (nodeId: string, withDescendants: boolean) => number;
  /** Multi-root copy: takes a set of node ids and snapshots each + descendants
   *  into a single clipboard payload (forest). Returns total node count. */
  copyNodesToClipboard: (nodeIds: string[], withDescendants: boolean) => number;
  clearClipboard: () => void;
  addTemplate: (name: string, text: string) => void;
  removeTemplate: (id: string) => void;

  // Error feedback
  pushError: (entry: Omit<ErrorEntry, 'id' | 'ts'>) => void;
  dismissError: (id: string) => void;
  clearErrors: () => void;
}

// dev-only window hook for E2E inspection
declare global {
  interface Window {
    __cnmStore?: unknown;
  }
}

export const useStore = create<StoreState>((set) => ({
  currentSession: null,
  selectedNodeId: null,
  selectedNodeIds: new Set<string>(),
  pendingPermission: null,
  wsConnected: false,

  contextPreviewOpen: false,
  contextPreviewData: null,
  archiveOpen: false,
  deleteConfirm: null,
  contextMenu: null,
  errors: [],
  searchOpen: false,
  keybindsOpen: false,
  clipboard: null,
  templates: loadTemplates(),

  setSession: (s) =>
    set({
      currentSession: s,
      selectedNodeId: null,
      selectedNodeIds: new Set<string>(),
      contextPreviewData: null,
    }),

  setSelected: (id) =>
    set({
      selectedNodeId: id,
      selectedNodeIds: id ? new Set([id]) : new Set<string>(),
    }),

  toggleSelected: (id) =>
    set((st) => {
      const next = new Set(st.selectedNodeIds);
      if (next.has(id)) {
        next.delete(id);
        // If we removed the primary, pick another (any remaining) or null
        if (st.selectedNodeId === id) {
          const remaining = next.size > 0 ? next.values().next().value ?? null : null;
          return { selectedNodeId: remaining, selectedNodeIds: next };
        }
        return { selectedNodeIds: next };
      }
      next.add(id);
      // Promote to primary if none yet
      return {
        selectedNodeId: st.selectedNodeId ?? id,
        selectedNodeIds: next,
      };
    }),

  selectRange: (toId) =>
    set((st) => {
      if (!st.currentSession || !st.selectedNodeId) {
        // Fall back to single-select
        return {
          selectedNodeId: toId,
          selectedNodeIds: new Set([toId]),
        };
      }
      // Walk parent chain from toId up — if we hit selectedNodeId, the range
      // is the chain between them. If not, fall back to additive select.
      const byId = new Map(st.currentSession.nodes.map((n) => [n.id, n] as const));
      const path: string[] = [];
      let cur: string | null = toId;
      const seen = new Set<string>();
      while (cur) {
        if (seen.has(cur)) break;
        seen.add(cur);
        path.push(cur);
        if (cur === st.selectedNodeId) break;
        const node = byId.get(cur);
        cur = node?.parentId ?? null;
      }
      const reachedAnchor = path[path.length - 1] === st.selectedNodeId;
      if (reachedAnchor) {
        const next = new Set(st.selectedNodeIds);
        for (const id of path) next.add(id);
        return { selectedNodeIds: next, selectedNodeId: toId };
      }
      // Anchor not on the same lineage — additive add toId
      const next = new Set(st.selectedNodeIds);
      next.add(toId);
      return { selectedNodeIds: next, selectedNodeId: toId };
    }),

  clearMultiSelection: () =>
    set((st) => ({
      selectedNodeIds: st.selectedNodeId ? new Set([st.selectedNodeId]) : new Set<string>(),
    })),

  upsertNode: (node) =>
    set((st) => {
      if (!st.currentSession) return {};
      const nodes = [...st.currentSession.nodes];
      const idx = nodes.findIndex((n) => n.id === node.id);
      if (idx >= 0) nodes[idx] = { ...nodes[idx], ...node };
      else nodes.push(node);
      return { currentSession: { ...st.currentSession, nodes } };
    }),

  updateSessionPatch: (patch) =>
    set((st) => {
      if (!st.currentSession) return {};
      return { currentSession: { ...st.currentSession, ...patch } };
    }),

  appendText: (id, chunk) =>
    set((st) => {
      if (!st.currentSession) return {};
      const nodes = st.currentSession.nodes.map((n) =>
        n.id === id ? { ...n, text: n.text + chunk } : n,
      );
      return { currentSession: { ...st.currentSession, nodes } };
    }),

  appendThinking: (id, chunk) =>
    set((st) => {
      if (!st.currentSession) return {};
      const nodes = st.currentSession.nodes.map((n) =>
        n.id === id
          ? {
              ...n,
              hasThinking: true,
              thinkingText: (n.thinkingText ?? '') + chunk,
            }
          : n,
      );
      return { currentSession: { ...st.currentSession, nodes } };
    }),

  updateNodePatch: (id, patch) =>
    set((st) => {
      if (!st.currentSession) return {};
      const nodes = st.currentSession.nodes.map((n) =>
        n.id === id ? { ...n, ...patch } : n,
      );
      return { currentSession: { ...st.currentSession, nodes } };
    }),

  recordToolUse: (nodeId, toolUseId, name, input) =>
    set((st) => {
      if (!st.currentSession) return {};
      const nodes = st.currentSession.nodes.map((n) => {
        if (n.id !== nodeId) return n;
        const toolUses = [...(n.toolUses ?? [])];
        const existing = toolUses.find((t) => t.toolUseId === toolUseId);
        if (existing) {
          const idx2 = toolUses.indexOf(existing);
          toolUses[idx2] = {
            ...existing,
            ...(name ? { name } : {}),
            input: { ...existing.input, ...input },
          };
        } else {
          toolUses.push({ toolUseId, name, input });
        }
        return { ...n, toolUses };
      });
      return { currentSession: { ...st.currentSession, nodes } };
    }),

  recordToolResult: (nodeId, toolUseId, result, status) =>
    set((st) => {
      if (!st.currentSession) return {};
      const nodes = st.currentSession.nodes.map((n) => {
        if (n.id !== nodeId) return n;
        const toolUses = (n.toolUses ?? []).map((t) =>
          t.toolUseId === toolUseId ? { ...t, result, status } : t,
        );
        return { ...n, toolUses };
      });
      return { currentSession: { ...st.currentSession, nodes } };
    }),

  setPermRequest: (req) => set({ pendingPermission: req }),

  setWsConnected: (connected) => set({ wsConnected: connected }),

  toggleContextPreview: () =>
    set((st) => ({ contextPreviewOpen: !st.contextPreviewOpen })),

  setContextPreviewData: (d) => set({ contextPreviewData: d }),

  toggleArchive: () => set((st) => ({ archiveOpen: !st.archiveOpen })),

  setDeleteConfirm: (d) => set({ deleteConfirm: d }),

  setContextMenu: (m) => set({ contextMenu: m }),

  toggleSearch: () => set((st) => ({ searchOpen: !st.searchOpen })),
  setSearchOpen: (v) => set({ searchOpen: v }),
  setKeybindsOpen: (v) => set({ keybindsOpen: v }),

  copyNodeToClipboard: (nodeId: string, withDescendants: boolean): number => {
    return copyNodesImpl(set, [nodeId], withDescendants);
  },

  copyNodesToClipboard: (nodeIds: string[], withDescendants: boolean): number => {
    return copyNodesImpl(set, nodeIds, withDescendants);
  },

  clearClipboard: () => set({ clipboard: null }),

  addTemplate: (name, text) =>
    set((st) => {
      const tpl: NodeTemplate = {
        id: `tpl_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        name: name.trim() || 'Untitled',
        text,
        createdAt: new Date().toISOString(),
      };
      const next = [...st.templates, tpl];
      saveTemplates(next);
      return { templates: next };
    }),

  removeTemplate: (id) =>
    set((st) => {
      const next = st.templates.filter((t) => t.id !== id);
      saveTemplates(next);
      return { templates: next };
    }),

  removeNodeLocal: (id, withChildren) =>
    set((st) => {
      if (!st.currentSession) return {};
      const toRemove = new Set<string>([id]);
      if (withChildren) {
        const byParent = new Map<string, string[]>();
        for (const n of st.currentSession.nodes) {
          if (n.parentId) {
            const arr = byParent.get(n.parentId) ?? [];
            arr.push(n.id);
            byParent.set(n.parentId, arr);
          }
        }
        const stack = [id];
        while (stack.length) {
          const cur = stack.pop()!;
          for (const child of byParent.get(cur) ?? []) {
            if (!toRemove.has(child)) {
              toRemove.add(child);
              stack.push(child);
            }
          }
        }
      }
      const nodes = st.currentSession.nodes.filter((n) => !toRemove.has(n.id));
      return {
        currentSession: { ...st.currentSession, nodes },
        selectedNodeId: st.selectedNodeId && toRemove.has(st.selectedNodeId) ? null : st.selectedNodeId,
      };
    }),

  pushError: (entry) => {
    const full: ErrorEntry = {
      id: `err_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      ts: Date.now(),
      ...entry,
    };
    set((st) => ({ errors: [...st.errors, full] }));
    // Phase 6.0-B: forward to server for persistent log.
    // Skip ws_disconnected — server is unreachable by definition.
    // Fire-and-forget; swallow failures so logging never cascades.
    if (full.code !== 'ws_disconnected') {
      fetch('/api/client-errors', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: full.message,
          context: full.code,
          url: typeof window !== 'undefined' ? window.location.href : '',
          ts: new Date(full.ts).toISOString(),
        }),
      }).catch(() => {});
    }
  },

  dismissError: (id) =>
    set((st) => ({ errors: st.errors.filter((e) => e.id !== id) })),

  clearErrors: () => set({ errors: [] }),
}));

// Expose store on window for E2E inspection (harmless in production — read-only)
if (typeof window !== 'undefined') {
  window.__cnmStore = useStore;
}

// Available models for per-branch override (all share the same OAuth cred).
export const AVAILABLE_MODELS: { id: string; label: string; short: string }[] = [
  { id: 'claude-sonnet-4-6',        label: 'Sonnet 4.6', short: 'sonnet' },
  { id: 'claude-opus-4-6',          label: 'Opus 4.6',   short: 'opus'   },
  { id: 'claude-haiku-4-5-20251001', label: 'Haiku 4.5',  short: 'haiku'  },
];

export function modelShortLabel(modelId: string): string {
  const hit = AVAILABLE_MODELS.find((m) => m.id === modelId);
  return hit ? hit.short : modelId;
}

// Walk parent chain from startId, return first explicit model override.
// Falls back to session.model. Matches server's findEffectiveModel.
export function findEffectiveModel(
  session: Session | null,
  startId: string | null,
): string {
  if (!session) return '';
  if (!startId) return session.model;
  const byId = new Map(session.nodes.map((n) => [n.id, n] as const));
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

// Walk parent chain for thinkingBudget. Returns 0 if no override (off).
// Mirrors server findEffectiveThinkingBudget.
export function findEffectiveThinkingBudget(
  session: Session | null,
  startId: string | null,
): number {
  if (!session || !startId) return 0;
  const byId = new Map(session.nodes.map((n) => [n.id, n] as const));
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

// Budget options for per-branch thinking override.
export const THINKING_BUDGETS: { value: number; label: string }[] = [
  { value: 0, label: 'Off' },
  { value: 1024, label: '1k' },
  { value: 4096, label: '4k' },
  { value: 16384, label: '16k' },
];

// Walk parentId chain from target to root, return root→target order.
// Returns [] if session/target missing. Cycle-safe.
export function getAncestorChain(
  session: Session | null,
  targetId: string | null,
): GraphNode[] {
  if (!session || !targetId) return [];
  const byId = new Map(session.nodes.map((n) => [n.id, n] as const));
  const chain: GraphNode[] = [];
  const seen = new Set<string>();
  let cur: string | null = targetId;
  while (cur) {
    if (seen.has(cur)) break;
    seen.add(cur);
    const node = byId.get(cur);
    if (!node) break;
    chain.push(node);
    cur = node.parentId;
  }
  return chain.reverse();
}

// True if node has 2+ children (fork point). Used by breadcrumb to mark branches.
export function isForkPoint(session: Session | null, nodeId: string): boolean {
  if (!session) return false;
  let count = 0;
  for (const n of session.nodes) {
    if (n.parentId === nodeId) {
      count++;
      if (count >= 2) return true;
    }
  }
  return false;
}

/** For a child node, return its 1-based position among its siblings (under the
 *  same parentId, in the order they appear in session.nodes), plus the total
 *  sibling count. Returns null if the node has no parent or no siblings.
 *  Used by ContextPreview to show "branch 2/4" at fork points. */
export function getSiblingIndex(
  session: Session | null,
  childId: string,
): { index: number; total: number } | null {
  if (!session) return null;
  const child = session.nodes.find((n) => n.id === childId);
  if (!child || !child.parentId) return null;
  const siblings = session.nodes.filter((n) => n.parentId === child.parentId);
  if (siblings.length <= 1) return null;
  const idx = siblings.findIndex((n) => n.id === childId);
  if (idx === -1) return null;
  return { index: idx + 1, total: siblings.length };
}
