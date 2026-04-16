// Shared types for cognitive-nodemap server.
// Keep deterministic — no timestamps inside anything that feeds historyBuilder.

export type NodeState = 'active' | 'frozen' | 'archived' | 'summarized';
export type PermMode = 'plan' | 'default' | 'acceptEdits';

export type NodeType = 'question' | 'answer' | 'concept' | 'note' | 'reference';

export interface GraphNode {
  id: string;
  type: NodeType;
  text: string;
  state: NodeState;
  summary?: string;
  summaryGeneratedBy?: 'user' | 'claude';
  parentId: string | null;
  pos: { x: number; y: number };
  pinned?: boolean;
  editedByUser?: boolean;
  toolUses?: ToolUseRecord[];
  referenceSource?: { sessionId: string; nodeId: string };
  createdAt: string;
  frozenAt?: string;
  /** ai-lang compressed version of assistant text. When present AND node has
   *  no thinking blocks, historyBuilder feeds this instead of `text` to
   *  future turns — major token savings at the cost of some semantic drift.
   *  Original `text` is preserved for UI display. Only populated for answer
   *  nodes (type='answer'), either automatically (session.autoCompress=true)
   *  or manually via `compress:node` WS action. */
  aiText?: string;
  /** Set to the summarized target's id when this node was auto-archived
   *  because its linear descendant got summarized. Walk stops at fork points
   *  (nodes with 2+ children) to preserve sibling branches. Cleared on restore. */
  archivedBySummarize?: string;
  /** Per-branch model override. null/undefined = inherit from parent chain → session.model.
   *  Full model identifier (e.g., "claude-sonnet-4-6"). */
  model?: string | null;
  /** Per-branch extended-thinking budget. null/undefined/0 = inherit (parent chain → 0 = off).
   *  When > 0 and ≥ 1024, askLoop sends thinking: { type:'enabled', budget_tokens }.
   *  Ignored when effective model is Haiku (auto-disabled with warning). */
  thinkingBudget?: number | null;
  /** Full ContentBlock array from Anthropic response when this answer node contains
   *  thinking / redacted_thinking blocks. Must be preserved verbatim (signature check).
   *  When present, historyBuilder uses this as message.content instead of plain `text`.
   *  Undefined for text-only responses (keeps `text` path intact). */
  assistantContent?: ContentBlock[];
}

export interface ToolUseRecord {
  toolUseId: string;
  name: string;
  input: Record<string, unknown>;
  result?: string;
  status?: 'ok' | 'error' | 'denied';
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
  /** When true, every completed assistant answer (text-only, no thinking) is
   *  automatically ai-lang compressed by a background Haiku call after the
   *  stream finishes. The compression populates node.aiText, which historyBuilder
   *  then uses in place of text for future turns. Opt-in (default false). */
  autoCompress?: boolean;
}

// ──────── Anthropic API types (minimal subset) ────────

export type CacheControl =
  | { type: 'ephemeral' }
  | { type: 'ephemeral'; ttl: '5m' }
  | { type: 'ephemeral'; ttl: '1h' };

export type ContentBlock =
  | { type: 'text'; text: string; cache_control?: CacheControl }
  | { type: 'image'; source: { type: 'base64'; media_type: string; data: string } }
  | { type: 'tool_use'; id: string; name: string; input: Record<string, unknown> }
  | { type: 'tool_result'; tool_use_id: string; content: string | ContentBlock[]; is_error?: boolean }
  | { type: 'thinking'; thinking: string; signature: string }
  | { type: 'redacted_thinking'; data: string };

export interface AnthropicMessage {
  role: 'user' | 'assistant';
  content: string | ContentBlock[];
}

export interface SystemBlock {
  type: 'text';
  text: string;
  cache_control?: CacheControl;
}

export interface ToolDefinition {
  name: string;
  description: string;
  input_schema: Record<string, unknown>;
  cache_control?: CacheControl;
}

export interface MessagesRequest {
  model: string;
  max_tokens: number;
  system?: SystemBlock[];
  messages: AnthropicMessage[];
  tools?: ToolDefinition[];
  tool_choice?: { type: 'auto' | 'any' | 'tool' | 'none'; name?: string };
  stream?: boolean;
  temperature?: number;
  stop_sequences?: string[];
  /** Extended thinking. When set, model emits thinking blocks before final answer.
   *  budget_tokens ≥ 1024. Not supported on Haiku models. */
  thinking?: { type: 'enabled'; budget_tokens: number };
}

export interface Usage {
  input_tokens: number;
  cache_creation_input_tokens?: number;
  cache_read_input_tokens?: number;
  output_tokens: number;
}

export interface MessagesResponse {
  id: string;
  type: 'message';
  role: 'assistant';
  content: ContentBlock[];
  model: string;
  stop_reason: 'end_turn' | 'max_tokens' | 'stop_sequence' | 'tool_use' | null;
  stop_sequence: string | null;
  usage: Usage;
}
