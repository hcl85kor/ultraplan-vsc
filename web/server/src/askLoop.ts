// The main ask loop: build history → call Claude (stream) → on tool_use, run tool
// → append tool_result → call again → repeat until end_turn.
// Emits WS events at every step so the client can render streaming output.

import { callMessagesStream, type SseEvent } from './api.js';
import { TOOLS, runTool, type ToolContext } from './tools/index.js';
import { COGNITIVE_NODE_MAP_SYSTEM } from './systemPrompt.js';
import type {
  AnthropicMessage,
  ContentBlock,
  SystemBlock,
  ToolUseRecord,
} from './types.js';

export interface AskLoopEmit {
  append(nodeId: string, chunk: string): void;
  thinking(nodeId: string, chunk: string): void;
  toolUseStart(nodeId: string, toolUseId: string, tool: string): void;
  toolUseInput(nodeId: string, toolUseId: string, input: Record<string, unknown>): void;
  toolResult(nodeId: string, toolUseId: string, result: string, isError: boolean): void;
  usage(usage: unknown): void;
  done(nodeId: string, finalBlocks?: ContentBlock[]): void;
  error(nodeId: string, message: string): void;
}

export interface AskLoopParams {
  model: string;
  history: AnthropicMessage[];
  newUserText: string;
  answerNodeId: string;
  toolCtx: ToolContext;
  emit: AskLoopEmit;
  signal?: AbortSignal;
  maxTurns?: number;
  /** Extended thinking budget in tokens. Must be ≥ 1024. Ignored on Haiku. */
  thinkingBudget?: number;
}

interface AccumulatingBlock {
  type: 'text' | 'tool_use' | 'thinking' | 'redacted_thinking';
  text?: string;
  id?: string;
  name?: string;
  inputJson?: string;
  thinking?: string;
  signature?: string;
  data?: string;
}

function isHaikuModel(model: string): boolean {
  return model.includes('haiku');
}

/**
 * Build the system blocks with a cache breakpoint on the main prompt.
 * Billing text (if needed) is injected automatically in api.ts.
 */
export function buildSystemBlocks(): SystemBlock[] {
  return [
    {
      type: 'text',
      text: COGNITIVE_NODE_MAP_SYSTEM,
      cache_control: { type: 'ephemeral', ttl: '1h' },
    },
  ];
}

/**
 * Mark the last message of a history array with cache_control so Anthropic caches
 * the [system, tools, ...history] prefix. Next call with the same prefix gets
 * cache_read instead of fresh input processing. 5m ephemeral — rolls forward naturally
 * as conversation progresses (old cache entries expire, new prefix takes over).
 *
 * Leaves string-content messages intact if history is empty.
 */
export function markHistoryLastForCache(history: AnthropicMessage[]): AnthropicMessage[] {
  if (history.length === 0) return history;
  const last = history[history.length - 1];
  const cacheControl = { type: 'ephemeral' as const };
  let newContent: string | ContentBlock[];
  if (typeof last.content === 'string') {
    newContent = [
      { type: 'text', text: last.content, cache_control: cacheControl },
    ];
  } else {
    // Already a block array — find the last text block and add cache_control to it.
    const blocks = last.content.slice();
    let marked = false;
    for (let i = blocks.length - 1; i >= 0; i--) {
      if (blocks[i].type === 'text') {
        blocks[i] = { ...(blocks[i] as { type: 'text'; text: string }), cache_control: cacheControl };
        marked = true;
        break;
      }
    }
    if (!marked) {
      // Fallback: append an empty text block with the marker.
      blocks.push({ type: 'text', text: '', cache_control: cacheControl });
    }
    newContent = blocks;
  }
  return [...history.slice(0, -1), { role: last.role, content: newContent }];
}

/**
 * Main ask loop. Calls Claude once, handles any tool_use round-trips,
 * loops until end_turn or maxTurns.
 */
export async function runAskLoop(params: AskLoopParams): Promise<void> {
  const { model, history, newUserText, answerNodeId, toolCtx, emit, signal } = params;
  const maxTurns = params.maxTurns ?? 10;

  // Resolve thinking budget. Auto-disable on Haiku (API rejects thinking there).
  let effectiveThinking: { type: 'enabled'; budget_tokens: number } | undefined;
  if (params.thinkingBudget && params.thinkingBudget >= 1024) {
    if (isHaikuModel(model)) {
      emit.error(
        answerNodeId,
        `Extended thinking not supported on Haiku — disabled for this request.`,
      );
    } else {
      effectiveThinking = { type: 'enabled', budget_tokens: params.thinkingBudget };
    }
  }

  // Build the working messages array: history (last msg marked for caching) + new user turn.
  // Caching strategy: [system 1h] [tools 1h] [history ... last 5m] [new fresh]
  // Next call's history grows by 2 (prev q + prev a); the old cache prefix is still a hit
  // for everything up to it, only the newest turn pays fresh input cost.
  const cachedHistory = markHistoryLastForCache(history);
  const messages: AnthropicMessage[] = [
    ...cachedHistory,
    { role: 'user', content: newUserText },
  ];

  const toolUseRecords: ToolUseRecord[] = [];

  for (let turn = 0; turn < maxTurns; turn++) {
    if (signal?.aborted) {
      emit.error(answerNodeId, 'Aborted');
      return;
    }

    const stream = callMessagesStream({
      model,
      max_tokens: 4096,
      system: buildSystemBlocks(),
      messages,
      tools: TOOLS,
      tool_choice: { type: 'auto' },
      ...(effectiveThinking ? { thinking: effectiveThinking } : {}),
    });

    // Accumulate content blocks as they stream in.
    const blocks: AccumulatingBlock[] = [];
    let stopReason: string | null = null;
    let finalUsage: unknown = null;

    for await (const evt of stream as AsyncIterable<SseEvent>) {
      if (signal?.aborted) {
        emit.error(answerNodeId, 'Aborted');
        return;
      }
      switch (evt.type) {
        case 'content_block_start': {
          const cb = (evt as unknown as { index: number; content_block: ContentBlock })
            .content_block;
          if (cb.type === 'text') {
            blocks.push({ type: 'text', text: '' });
          } else if (cb.type === 'tool_use') {
            blocks.push({
              type: 'tool_use',
              id: cb.id,
              name: cb.name,
              inputJson: '',
            });
            emit.toolUseStart(answerNodeId, cb.id, cb.name);
          } else if (cb.type === 'thinking') {
            blocks.push({ type: 'thinking', thinking: '', signature: '' });
          } else if (cb.type === 'redacted_thinking') {
            blocks.push({ type: 'redacted_thinking', data: cb.data ?? '' });
          }
          break;
        }
        case 'content_block_delta': {
          const { index, delta } = evt as unknown as {
            index: number;
            delta: {
              type: string;
              text?: string;
              partial_json?: string;
              thinking?: string;
              signature?: string;
            };
          };
          const blk = blocks[index];
          if (!blk) break;
          if (delta.type === 'text_delta' && delta.text) {
            blk.text = (blk.text ?? '') + delta.text;
            emit.append(answerNodeId, delta.text);
          } else if (delta.type === 'input_json_delta' && delta.partial_json) {
            blk.inputJson = (blk.inputJson ?? '') + delta.partial_json;
          } else if (delta.type === 'thinking_delta' && delta.thinking) {
            blk.thinking = (blk.thinking ?? '') + delta.thinking;
            emit.thinking(answerNodeId, delta.thinking);
          } else if (delta.type === 'signature_delta' && delta.signature) {
            blk.signature = (blk.signature ?? '') + delta.signature;
          }
          break;
        }
        case 'content_block_stop': {
          const { index } = evt as unknown as { index: number };
          const blk = blocks[index];
          if (blk?.type === 'tool_use' && blk.id && blk.name) {
            let input: Record<string, unknown> = {};
            try {
              input = blk.inputJson ? JSON.parse(blk.inputJson) : {};
            } catch (e) {
              emit.error(
                answerNodeId,
                `tool_use ${blk.name}: invalid input JSON — ${
                  e instanceof Error ? e.message : String(e)
                }`,
              );
            }
            emit.toolUseInput(answerNodeId, blk.id, input);
            (blk as AccumulatingBlock & { parsedInput: Record<string, unknown> }).parsedInput = input;
          }
          break;
        }
        case 'message_delta': {
          const { delta, usage } = evt as unknown as {
            delta?: { stop_reason?: string };
            usage?: unknown;
          };
          if (delta?.stop_reason) stopReason = delta.stop_reason;
          if (usage) finalUsage = usage;
          break;
        }
        case 'message_stop':
        case 'ping':
        case 'message_start':
          break;
        default:
          break;
      }
    }

    if (finalUsage) emit.usage(finalUsage);

    // Convert accumulated blocks into assistant message content.
    // CRITICAL: thinking/redacted_thinking blocks must be preserved verbatim
    // (signature + data) or Anthropic API will reject the next turn as
    // signature-verification failure. See 5.2 risk list.
    const assistantContent: ContentBlock[] = blocks
      .map((b): ContentBlock | null => {
        if (b.type === 'text') {
          return { type: 'text', text: b.text ?? '' };
        }
        if (b.type === 'tool_use') {
          const parsed =
            (b as AccumulatingBlock & { parsedInput?: Record<string, unknown> })
              .parsedInput ?? {};
          return {
            type: 'tool_use',
            id: b.id ?? '',
            name: b.name ?? '',
            input: parsed,
          };
        }
        if (b.type === 'thinking') {
          return {
            type: 'thinking',
            thinking: b.thinking ?? '',
            signature: b.signature ?? '',
          };
        }
        if (b.type === 'redacted_thinking') {
          return { type: 'redacted_thinking', data: b.data ?? '' };
        }
        return null;
      })
      .filter((b): b is ContentBlock => b !== null);

    messages.push({ role: 'assistant', content: assistantContent });

    // If no tool_use, we're done for this turn. Hand the final blocks to
    // the caller so it can persist thinking blocks into node.assistantContent.
    if (stopReason !== 'tool_use') {
      emit.done(answerNodeId, assistantContent);
      return;
    }

    // Execute tool_use blocks and collect tool_result blocks.
    const toolResults: ContentBlock[] = [];
    for (const b of assistantContent) {
      if (b.type !== 'tool_use') continue;
      const result = await runTool(b.name, b.input, toolCtx);
      toolResults.push({
        type: 'tool_result',
        tool_use_id: b.id,
        content: result.content,
        is_error: result.is_error,
      });
      toolUseRecords.push({
        toolUseId: b.id,
        name: b.name,
        input: b.input,
        result: result.content,
        status: result.is_error ? 'error' : 'ok',
      });
      emit.toolResult(answerNodeId, b.id, result.content, Boolean(result.is_error));
    }

    // Feed tool results back as a user turn, then loop.
    messages.push({ role: 'user', content: toolResults });
  }

  emit.error(answerNodeId, `Exceeded maxTurns (${maxTurns}) without reaching end_turn.`);
}
