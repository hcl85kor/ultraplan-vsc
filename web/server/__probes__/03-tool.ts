// Probe 03 — tool_use roundtrip.
// Success: model issues tool_use for Glob, we respond with tool_result,
// model returns final end_turn text.

import { callMessages } from '../src/api.js';
import type { ToolDefinition, AnthropicMessage, ContentBlock } from '../src/types.js';

const tools: ToolDefinition[] = [
  {
    name: 'Glob',
    description: 'Find files matching a glob pattern. Returns newline-separated paths.',
    input_schema: {
      type: 'object',
      properties: {
        pattern: { type: 'string', description: 'Glob pattern, e.g. **/*.ts' },
      },
      required: ['pattern'],
    },
  },
];

async function main() {
  const messages: AnthropicMessage[] = [
    {
      role: 'user',
      content:
        'Use the Glob tool to find all TypeScript files with pattern "**/*.ts". ' +
        'Then tell me how many you found.',
    },
  ];

  console.log('[03-tool] turn 1...');
  const r1 = await callMessages({
    model: 'claude-sonnet-4-6',
    max_tokens: 512,
    messages,
    tools,
    tool_choice: { type: 'auto' },
  });
  console.log('[03-tool] r1.stop_reason:', r1.stop_reason);

  const toolUse = r1.content.find(b => b.type === 'tool_use');
  if (!toolUse || toolUse.type !== 'tool_use') {
    throw new Error(
      `expected tool_use in turn 1, got: ${JSON.stringify(r1.content, null, 2)}`,
    );
  }
  console.log('[03-tool] tool:', toolUse.name, 'input:', toolUse.input);

  // Fake tool result
  const fakeResult = 'src/a.ts\nsrc/b.ts\nsrc/c.ts';
  messages.push({ role: 'assistant', content: r1.content });
  messages.push({
    role: 'user',
    content: [
      {
        type: 'tool_result',
        tool_use_id: toolUse.id,
        content: fakeResult,
      } as ContentBlock,
    ],
  });

  console.log('[03-tool] turn 2...');
  const r2 = await callMessages({
    model: 'claude-sonnet-4-6',
    max_tokens: 512,
    messages,
    tools,
    tool_choice: { type: 'auto' },
  });
  console.log('[03-tool] r2.stop_reason:', r2.stop_reason);
  const finalText = r2.content
    .filter(b => b.type === 'text')
    .map(b => (b.type === 'text' ? b.text : ''))
    .join('');
  console.log('[03-tool] final text:', finalText);

  if (r2.stop_reason !== 'end_turn') {
    throw new Error(`expected end_turn in turn 2, got ${r2.stop_reason}`);
  }
  if (!finalText.includes('3')) {
    console.warn('[03-tool] ⚠️  final text did not mention count "3" — still PASS');
  }
  console.log('[03-tool] ✅ PASS');
}

main().catch(err => {
  console.error('[03-tool] ❌ FAIL:', err.message);
  process.exit(1);
});
