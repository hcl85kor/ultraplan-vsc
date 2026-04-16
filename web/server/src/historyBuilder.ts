// Node graph → Anthropic Messages[] builder.
// Deterministic: byte-identical output given the same (session, targetNodeId).
// No timestamps, no UUIDs, no floating-point positions in output strings.

import { countTokens } from '@anthropic-ai/tokenizer';
import type {
  GraphNode,
  Session,
  AnthropicMessage,
  ContentBlock,
} from './types.js';

export interface BuiltHistory {
  messages: AnthropicMessage[];
  includedNodeIds: string[];
  skippedNodeIds: string[];   // frozen or archived
  summarizedNodeIds: string[];
  approxTokens: number;
}

/**
 * Walk the parent chain from targetNodeId back to the root, then materialize
 * it into an Anthropic Messages array, respecting node state.
 *
 * - active     → included verbatim
 * - frozen     → excluded (skipped entirely)
 * - archived   → excluded (skipped entirely) — includes auto-archived ancestors
 *                whose content was absorbed by a downstream summary
 * - summarized → included as "[SUMMARY]: <summary>" at its position in the path.
 *                Walk continues past it to the root — the summary covers only
 *                the linear branch up to the nearest fork (not shared ancestors
 *                above the fork), so we still want root-side context included.
 *
 * A 'question' node becomes role: 'user'; anything else becomes 'assistant'.
 */
export function buildHistory(
  session: Session,
  targetNodeId: string | null,
): BuiltHistory {
  const byId = new Map<string, GraphNode>();
  for (const n of session.nodes) byId.set(n.id, n);

  // 1. Walk parent chain all the way to root. Summarized nodes are included
  //    inline (as [SUMMARY]) but do NOT terminate the walk — their summary
  //    only covers the linear branch up to the nearest fork, so shared root
  //    context above the fork still needs to be included.
  const path: GraphNode[] = [];
  let current: GraphNode | undefined = targetNodeId ? byId.get(targetNodeId) : undefined;
  const seen = new Set<string>();
  while (current) {
    if (seen.has(current.id)) break; // cycle guard
    seen.add(current.id);
    path.unshift(current);
    current = current.parentId ? byId.get(current.parentId) : undefined;
  }

  // 2. Project into Messages
  const messages: AnthropicMessage[] = [];
  const includedNodeIds: string[] = [];
  const skippedNodeIds: string[] = [];
  const summarizedNodeIds: string[] = [];

  for (const node of path) {
    if (node.state === 'archived' || node.state === 'frozen') {
      skippedNodeIds.push(node.id);
      continue;
    }
    const role: 'user' | 'assistant' = node.type === 'question' ? 'user' : 'assistant';

    // Summary overrides everything — it's meant to REPLACE the turn content.
    if (node.state === 'summarized' && node.summary) {
      messages.push({ role, content: `[SUMMARY]: ${node.summary}` });
      summarizedNodeIds.push(node.id);
      includedNodeIds.push(node.id);
      continue;
    }

    // CRITICAL: when this assistant node has persisted assistantContent (thinking
    // present), we MUST feed the full ContentBlock array back verbatim. Dropping
    // thinking/redacted_thinking blocks or mutating their signature/data fields
    // causes Anthropic API 400 "signature verification failed" on the next turn.
    if (
      role === 'assistant' &&
      node.assistantContent &&
      node.assistantContent.length > 0
    ) {
      messages.push({ role, content: node.assistantContent });
      includedNodeIds.push(node.id);
      continue;
    }

    // Phase 10.1: prefer aiText (ai-lang compressed) for text-only assistant
    // answers when it exists. Original text is preserved on disk; we only use
    // the compressed form when replaying history to save tokens.
    if (role === 'assistant' && node.aiText && node.aiText.length > 0) {
      messages.push({ role, content: node.aiText });
      includedNodeIds.push(node.id);
      continue;
    }

    messages.push({ role, content: node.text });
    includedNodeIds.push(node.id);
  }

  // 3. Merge consecutive same-role messages (Anthropic requires alternation).
  //    Must handle mix of string and ContentBlock[] content.
  function toBlocks(content: string | ContentBlock[]): ContentBlock[] {
    if (typeof content === 'string') return [{ type: 'text', text: content }];
    return content;
  }
  const merged: AnthropicMessage[] = [];
  for (const m of messages) {
    const last = merged[merged.length - 1];
    if (last && last.role === m.role) {
      // Both string → concatenate string (cheaper, no block array).
      if (typeof last.content === 'string' && typeof m.content === 'string') {
        last.content = last.content + '\n\n' + m.content;
      } else {
        // At least one side is blocks → merge as blocks, preserving thinking etc.
        last.content = [...toBlocks(last.content), ...toBlocks(m.content)];
      }
    } else {
      merged.push({ ...m });
    }
  }

  // 4. Real token count via @anthropic-ai/tokenizer (Claude's actual BPE).
  // Korean and code are massively under-counted by the 4-char heuristic, so
  // we always use the real tokenizer for preview accuracy.
  const approxTokens = merged.reduce((n, m) => {
    const s = typeof m.content === 'string' ? m.content : JSON.stringify(m.content);
    return n + countTokens(s);
  }, 0);

  return {
    messages: merged,
    includedNodeIds,
    skippedNodeIds,
    summarizedNodeIds,
    approxTokens,
  };
}

/**
 * Append a new user turn to a built history and return a new array.
 * Does NOT mutate input.
 */
export function appendUserTurn(
  history: AnthropicMessage[],
  text: string,
): AnthropicMessage[] {
  const last = history[history.length - 1];
  if (last && last.role === 'user') {
    const existing = typeof last.content === 'string' ? last.content : '';
    return [
      ...history.slice(0, -1),
      { role: 'user', content: existing + '\n\n' + text },
    ];
  }
  return [...history, { role: 'user', content: text }];
}
