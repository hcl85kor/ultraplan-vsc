// Probe 01 — OAuth auth + billing header smoke test.
// Success criteria: 200 response from Sonnet 4.6 with non-empty text.

import { callMessages } from '../src/api.js';

async function main() {
  console.log('[01-auth] calling Sonnet 4.6 with "say hello in one word"...');
  const res = await callMessages({
    model: 'claude-sonnet-4-6',
    max_tokens: 64,
    messages: [{ role: 'user', content: 'say hello in one word' }],
  });
  const text = res.content
    .filter(b => b.type === 'text')
    .map(b => (b.type === 'text' ? b.text : ''))
    .join('');
  console.log('[01-auth] response:', text);
  console.log('[01-auth] stop_reason:', res.stop_reason);
  console.log('[01-auth] usage:', res.usage);
  if (!text) throw new Error('empty response');
  console.log('[01-auth] ✅ PASS');
}

main().catch(err => {
  console.error('[01-auth] ❌ FAIL:', err.message);
  process.exit(1);
});
