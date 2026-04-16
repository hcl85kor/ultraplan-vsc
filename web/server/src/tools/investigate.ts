// Investigate — context-firewall sub-agent tool.
//
// Runs a Haiku-backed mini-loop with a read-only tool subset (Read/Glob/Grep/WebFetch)
// and returns only a compressed ai-lang summary. The sub-agent's raw tool outputs
// never enter the main thread's context, preventing context pollution from large
// file reads or wide greps.
//
// Model: Haiku 4.5 (cheap + fast, good at focused extraction).
// Max turns: 6. Beyond that, returns an exceeded-budget error.
// Tools: Read, Glob, Grep, WebFetch only. Write/Edit/Bash/TodoWrite excluded.

import { callMessages } from '../api.js';
import { toolRead } from './read.js';
import { toolGlob } from './glob.js';
import { toolGrep } from './grep.js';
import { toolWebFetch } from './webfetch.js';
import { TOOLS } from './index.js';
import type {
  AnthropicMessage,
  ContentBlock,
  SystemBlock,
  ToolDefinition,
} from '../types.js';
import type { ToolContext, ToolResult } from './index.js';

const SUBAGENT_SYSTEM = `You are an investigation sub-agent inside a larger system. The main assistant delegated a read-only investigation task to you. Your output will REPLACE the raw tool evidence in the main assistant's context — they will see ONLY your final summary, never your tool calls.

## Your job
1. Read the task carefully.
2. Use your read-only tools (Read, Glob, Grep, WebFetch) to gather evidence.
3. Return a compressed ai-lang summary with concrete findings.

## Tool rules
- You have Read, Glob, Grep, WebFetch only. No Write/Edit/Bash/TodoWrite.
- Prefer Grep + Glob before Read. Read only when you need specific line content.
- Do NOT re-read the same file twice. Do NOT re-grep the same pattern.
- If the task is unanswerable with your tools, say so concisely.

## Output style (strict)
- English only. Never Korean, never other languages.
- ai-lang compressed:
  - drop articles (the/a/an), drop filler
  - abbreviate (cfg/impl/req/fn/pkg/db/auth/docs)
  - arrows (→ ⇒), separators (· / + & |), marks (✓ ✗ ≥ ≤ ≠)
  - short clauses, key-value lines, no full sentences
- Preserve VERBATIM: file paths, function/class names, numeric values, error codes, version strings, API endpoints, line numbers.
- Drop: pleasantries, meta-talk, restating the task, "sure I'll help".
- Envelope: 3-15 dense lines. No preamble, no trailing remarks.

## Output format examples

Example A (find function usages):
  fn foo() defined: src/utils.ts:42 · 18 lines
  callers (4): src/main.ts:88 · src/main.ts:131 · test/main.test.ts:22 · test/main.test.ts:60
  all sites pass single arg (string) · no default value

Example B (answer architectural question):
  auth flow: /api/login → issue JWT (15m) + refresh (7d) → httpOnly cookie
  refresh: /api/auth/refresh rotates both · rejects stale refresh (jti replay check in src/auth/jti-store.ts:18)
  logout: /api/logout revokes refresh by jti + clears cookie
  no CSRF token: relies on SameSite=strict cookie attr

Example C (unanswerable):
  no matches for "retry_backoff" in src/ · not exported from any module
  package.json deps (grep) show no known retry lib (p-retry / async-retry) absent

Start investigating now. Return the summary and stop.`;

const SUBAGENT_TOOL_NAMES = new Set(['Read', 'Glob', 'Grep', 'WebFetch']);

/** Build the filtered tool definitions for the sub-agent, re-placing
 *  cache_control on the last tool for prompt-cache breakpoint benefit. */
function buildSubagentTools(): ToolDefinition[] {
  const filtered = TOOLS.filter(t => SUBAGENT_TOOL_NAMES.has(t.name)).map(t => {
    const { cache_control: _cc, ...rest } = t;
    return { ...rest } as ToolDefinition;
  });
  if (filtered.length > 0) {
    filtered[filtered.length - 1] = {
      ...filtered[filtered.length - 1],
      cache_control: { type: 'ephemeral', ttl: '1h' },
    };
  }
  return filtered;
}

/** Internal runner — read-only tools, no permission gate, no main-thread emit. */
async function runSubagentTool(
  name: string,
  input: Record<string, unknown>,
  ctx: ToolContext,
): Promise<ToolResult> {
  switch (name) {
    case 'Read':     return toolRead(input, ctx);
    case 'Glob':     return toolGlob(input, ctx);
    case 'Grep':     return toolGrep(input, ctx);
    case 'WebFetch': return toolWebFetch(input, ctx);
    default:
      return { content: `Sub-agent cannot call tool: ${name}`, is_error: true };
  }
}

export async function toolInvestigate(
  input: Record<string, unknown>,
  ctx: ToolContext,
): Promise<ToolResult> {
  const task = String(input.task ?? '').trim();
  if (!task) return { content: 'Investigate: task is required', is_error: true };

  const maxTurns = 6;
  const system: SystemBlock[] = [
    {
      type: 'text',
      text: SUBAGENT_SYSTEM,
      cache_control: { type: 'ephemeral', ttl: '1h' },
    },
  ];
  const tools = buildSubagentTools();

  const messages: AnthropicMessage[] = [
    { role: 'user', content: `TASK:\n${task}\n\nInvestigate with your tools and return the ai-lang summary.` },
  ];

  const toolCallLog: string[] = [];

  for (let turn = 0; turn < maxTurns; turn++) {
    const resp = await callMessages({
      model: 'claude-haiku-4-5-20251001',
      max_tokens: 4096,
      system,
      messages,
      tools,
      tool_choice: { type: 'auto' },
    });

    messages.push({ role: 'assistant', content: resp.content });

    if (resp.stop_reason !== 'tool_use') {
      // Terminal turn — extract text blocks as summary.
      const finalText = resp.content
        .filter((b): b is { type: 'text'; text: string } => b.type === 'text')
        .map(b => b.text)
        .join('\n')
        .trim();

      if (!finalText) {
        return {
          content: `Investigate returned no text after ${turn + 1} turns. Calls: ${toolCallLog.join(' · ') || '(none)'}.`,
          is_error: true,
        };
      }

      // Prefix with a compact trace of what the sub-agent did so the main
      // assistant can judge confidence without seeing raw outputs.
      const header = `[Investigate · Haiku · ${turn + 1} turn${turn === 0 ? '' : 's'} · ${toolCallLog.length} tool call${toolCallLog.length === 1 ? '' : 's'}]`;
      return { content: `${header}\n${finalText}` };
    }

    // Execute tool calls and feed results back.
    const toolResults: ContentBlock[] = [];
    for (const block of resp.content) {
      if (block.type !== 'tool_use') continue;
      const result = await runSubagentTool(block.name, block.input, ctx);
      toolCallLog.push(block.name);
      toolResults.push({
        type: 'tool_result',
        tool_use_id: block.id,
        content: result.content,
        is_error: result.is_error,
      });
    }
    messages.push({ role: 'user', content: toolResults });
  }

  return {
    content: `Investigate exceeded ${maxTurns} turns. Partial calls: ${toolCallLog.join(' · ')}.`,
    is_error: true,
  };
}
