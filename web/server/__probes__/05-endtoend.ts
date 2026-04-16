// Probe 05 — end-to-end WebSocket ask flow.
// Requires server running on port 18901.
// 1. Create a session via HTTP
// 2. Connect WS
// 3. Send ask → collect streamed events → verify final text
// 4. Send a second ask with tool use → verify tool_use flow

import WebSocket from 'ws';

const HTTP = 'http://localhost:18901';
const WS_URL = 'ws://localhost:18901';

interface WsEvent {
  type: string;
  [key: string]: unknown;
}

async function createSession() {
  const res = await fetch(`${HTTP}/api/sessions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      name: 'e2e-test',
      cwd: process.cwd(),
      permMode: 'acceptEdits', // auto-allow tool use for this probe
      model: 'claude-sonnet-4-6',
    }),
  });
  if (!res.ok) throw new Error(`Create session: ${res.status} ${await res.text()}`);
  return res.json() as Promise<{ id: string }>;
}

async function ask(
  sessionId: string,
  parentNodeId: string | null,
  text: string,
): Promise<{ events: WsEvent[]; answerText: string; answerId: string }> {
  const ws = new WebSocket(WS_URL);
  await new Promise<void>(resolve => ws.once('open', () => resolve()));

  const events: WsEvent[] = [];
  let answerText = '';
  let answerId = '';
  let resolveDone!: () => void;
  const done = new Promise<void>(resolve => { resolveDone = resolve; });

  ws.on('message', raw => {
    const evt = JSON.parse(raw.toString()) as WsEvent;
    events.push(evt);
    if (evt.type === 'node:create' && evt.nodeType === 'answer') {
      answerId = evt.id as string;
    }
    if (evt.type === 'node:append' && evt.id === answerId) {
      answerText += evt.chunk as string;
    }
    if (evt.type === 'node:done' && evt.id === answerId) {
      resolveDone();
    }
    if (evt.type === 'error') {
      console.error('[05-e2e] server error:', evt);
      resolveDone();
    }
  });

  ws.send(JSON.stringify({ type: 'ask', sessionId, parentNodeId, text }));

  await done;
  ws.close();
  return { events, answerText, answerId };
}

async function main() {
  console.log('[05-e2e] creating session...');
  const sess = await createSession();
  console.log('[05-e2e] session id:', sess.id);

  console.log('[05-e2e] turn 1: plain text...');
  const r1 = await ask(sess.id, null, 'Reply with exactly: PROBE_OK');
  console.log('[05-e2e] r1.answerText:', JSON.stringify(r1.answerText));
  console.log('[05-e2e] r1 event types:', [...new Set(r1.events.map(e => e.type))]);
  if (!r1.answerText.includes('PROBE_OK')) {
    throw new Error('turn 1 did not include PROBE_OK');
  }
  console.log('[05-e2e] ✅ turn 1 PASS');

  console.log('[05-e2e] turn 2: tool use...');
  const r2 = await ask(
    sess.id,
    r1.answerId,
    'Use Glob to find package.json in the current directory and tell me if you found it.',
  );
  console.log('[05-e2e] r2.answerText:', JSON.stringify(r2.answerText));
  const toolEvents = r2.events.filter(
    e => e.type === 'node:tool_use' || e.type === 'node:tool_result',
  );
  console.log('[05-e2e] r2 tool events:', toolEvents.length);
  if (toolEvents.length === 0) {
    throw new Error('turn 2 did not issue any tool calls');
  }
  console.log('[05-e2e] ✅ turn 2 PASS');

  console.log('[05-e2e] ✅ END-TO-END PASS');
}

main().catch(err => {
  console.error('[05-e2e] ❌ FAIL:', err.message);
  process.exit(1);
});
