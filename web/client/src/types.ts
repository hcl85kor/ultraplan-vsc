// Frontend types — mirror server/src/types.ts subset needed for rendering.

export type NodeState = 'active' | 'frozen' | 'archived' | 'summarized';
export type PermMode = 'plan' | 'default' | 'acceptEdits';
export type GraphNodeType = 'question' | 'answer' | 'concept' | 'note' | 'reference';

export interface ToolUseRecord {
  toolUseId: string;
  name: string;
  input: Record<string, unknown>;
  result?: string;
  status?: 'ok' | 'error' | 'denied';
}

export interface GraphNode {
  id: string;
  type: GraphNodeType;
  text: string;
  state: NodeState;
  summary?: string;
  parentId: string | null;
  pos: { x: number; y: number };
  pinned?: boolean;
  toolUses?: ToolUseRecord[];
  createdAt: string;
  archivedBySummarize?: string;
  /** Per-branch model override. null/undefined = inherit (parent chain → session.model). */
  model?: string | null;
  /** Per-branch extended-thinking budget. null/undefined/0 = inherit / off. */
  thinkingBudget?: number | null;
  /** Whether this answer node has thinking blocks in its persisted content.
   *  Client uses this flag (set by server on node:update) to render 🧠 badge.
   *  We don't persist the full ContentBlock array on the client for rendering. */
  hasThinking?: boolean;
  /** Extracted thinking text(s) joined for display. Populated by server on node
   *  update when thinking blocks exist. Kept separate from `text` (final answer). */
  thinkingText?: string;
  /** ai-lang compressed version of assistant text (Phase 10.1). Present only
   *  for answer nodes that were compressed. historyBuilder uses it in place
   *  of text when available. UI shows 🗜️ badge when present. */
  aiText?: string;
}

export interface GraphEdge {
  id: string;
  source: string;
  target: string;
  type: 'conversation' | 'link';
  label?: string;
}

export interface Session {
  id: string;
  name: string;
  cwd: string;
  permMode: PermMode;
  model: string;
  nodes: GraphNode[];
  edges: GraphEdge[];
  createdAt: string;
  updatedAt: string;
  /** Phase 10.1 opt-in: auto-compress every assistant text answer. */
  autoCompress?: boolean;
}

export interface SessionSummary {
  id: string;
  name: string;
  cwd: string;
  permMode: PermMode;
  model: string;
  nodeCount: number;
  updatedAt: string;
}

// Server → client WS events (minimal subset)
export interface PermRequest {
  requestId: string;
  tool: string;
  input: Record<string, unknown>;
}

// Context preview (frozen verification panel — Phase 4)
export interface ContextPreviewMessage {
  role: 'user' | 'assistant';
  content: string;
  nodeId: string;
  state: NodeState;
}
export interface LastUsage {
  at: string;
  input_tokens: number;
  cache_creation_input_tokens: number;
  cache_read_input_tokens: number;
  output_tokens: number;
}

export interface ContextPreviewData {
  targetNodeId: string | null;
  messages: ContextPreviewMessage[];
  includedNodeIds: string[];
  skippedNodeIds: string[];
  summarizedNodeIds: string[];
  approxTokens: number;
  systemTokens: number;
  cacheHitRate: number;
  lastUsage: LastUsage | null;
}
