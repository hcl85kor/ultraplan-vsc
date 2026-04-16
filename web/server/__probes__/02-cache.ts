// Probe 02 — prompt caching hit verification.
// Success: 2nd identical call has cache_read_input_tokens > 0.

import { callMessages } from '../src/api.js';
import type { SystemBlock } from '../src/types.js';

// Generate ~3000-token system prompt (above Sonnet 4.6's ~2048 min).
function largeSystemPrompt(): string {
  const base =
    'You are a careful, terse assistant. Respond in one sentence. ';
  const filler =
    'Think before you write. Keep answers focused. Avoid filler. Cite facts precisely. ';
  let text = base;
  while (text.length < 12000) text += filler;
  return text;
}

async function main() {
  const system: SystemBlock[] = [
    {
      type: 'text',
      text: largeSystemPrompt(),
      cache_control: { type: 'ephemeral', ttl: '1h' },
    },
  ];

  console.log('[02-cache] call 1 (creation)...');
  const r1 = await callMessages({
    model: 'claude-sonnet-4-6',
    max_tokens: 32,
    system,
    messages: [{ role: 'user', content: 'What is 2+2?' }],
  });
  console.log('[02-cache] r1.usage:', r1.usage);

  console.log('[02-cache] call 2 (should hit)...');
  const r2 = await callMessages({
    model: 'claude-sonnet-4-6',
    max_tokens: 32,
    system,
    messages: [{ role: 'user', content: 'What is 3+3?' }],
  });
  console.log('[02-cache] r2.usage:', r2.usage);

  const cacheRead = r2.usage.cache_read_input_tokens ?? 0;
  if (cacheRead <= 0) {
    throw new Error(
      `expected cache_read_input_tokens > 0 on second call, got ${cacheRead}`,
    );
  }
  console.log(`[02-cache] ✅ PASS — cache_read=${cacheRead} tokens`);
}

main().catch(err => {
  console.error('[02-cache] ❌ FAIL:', err.message);
  process.exit(1);
});
