// Probe 04 — SSE streaming event coverage.
// Success: see message_start, content_block_start, text_delta, content_block_stop, message_stop.

import { callMessagesStream } from '../src/api.js';

async function main() {
  console.log('[04-stream] streaming Sonnet 4.6...');
  const stream = callMessagesStream({
    model: 'claude-sonnet-4-6',
    max_tokens: 128,
    messages: [{ role: 'user', content: 'Count from 1 to 5, each on a new line.' }],
  });

  const seenTypes = new Set<string>();
  let textConcat = '';
  let eventCount = 0;

  for await (const evt of stream) {
    eventCount++;
    seenTypes.add(evt.type);
    if (evt.type === 'content_block_delta') {
      const delta = (evt as { delta?: { type?: string; text?: string } }).delta;
      if (delta?.type === 'text_delta' && typeof delta.text === 'string') {
        textConcat += delta.text;
      }
    }
  }

  console.log(`[04-stream] events received: ${eventCount}`);
  console.log('[04-stream] event types seen:', [...seenTypes].sort());
  console.log('[04-stream] accumulated text:', JSON.stringify(textConcat));

  const required = [
    'message_start',
    'content_block_start',
    'content_block_delta',
    'content_block_stop',
    'message_delta',
    'message_stop',
  ];
  const missing = required.filter(t => !seenTypes.has(t));
  if (missing.length > 0) {
    throw new Error(`missing event types: ${missing.join(', ')}`);
  }
  if (!textConcat.includes('1') || !textConcat.includes('5')) {
    throw new Error(`expected text to contain "1" and "5", got: ${textConcat}`);
  }
  console.log('[04-stream] ✅ PASS');
}

main().catch(err => {
  console.error('[04-stream] ❌ FAIL:', err.message);
  process.exit(1);
});
