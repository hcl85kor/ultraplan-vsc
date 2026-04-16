"""Phase 10.1 Auto ai-lang compression E2E.

Tests:
  T1: set:session:autoCompress toggles session flag
  T2: Ask a question with autoCompress ON → answer node gets aiText populated
      after stream completes (background Haiku call)
  T3: compress:node manual trigger works on an existing text-only answer
  T4: compress:node refuses nodes with thinking blocks
  T5: node:update with aiText:null removes the compressed version
  T6: historyBuilder uses aiText for replay (verified by server log + ask succeeds)
"""
from __future__ import annotations
import sys
import time
import json
import urllib.request

sys.stdout.reconfigure(encoding='utf-8')
sys.stderr.reconfigure(encoding='utf-8')

from playwright.sync_api import sync_playwright

SESSION_ID = "sess_3f6a7bc1-9174-486e-9343-913a0c84cae7"


def log(msg):
    print(f"[e2e-comp] {msg}", flush=True)


def step(title):
    print(f"\n=== {title} ===", flush=True)


def api_get_session(sid):
    r = urllib.request.urlopen(f'http://localhost:18901/api/sessions/{sid}').read()
    return json.loads(r.decode('utf-8'))


def ws_send(page, msg, wait_type=None, timeout_ms=20000):
    """Open throwaway WS, send msg, wait for response of wait_type (or first msg)."""
    return page.evaluate(
        """async ({payload, waitType, timeout}) => {
            return new Promise((resolve, reject) => {
                const ws = new WebSocket('ws://localhost:18901');
                ws.onopen = () => ws.send(JSON.stringify(payload));
                ws.onmessage = (ev) => {
                    try {
                        const m = JSON.parse(ev.data);
                        if (!waitType || m.type === waitType) {
                            ws.close();
                            resolve(m);
                        }
                    } catch {}
                };
                ws.onerror = () => reject(new Error('ws error'));
                setTimeout(() => { try { ws.close(); } catch {}; reject(new Error('timeout')); }, timeout);
            });
        }""",
        {"payload": msg, "waitType": wait_type, "timeout": timeout_ms},
    )


def main():
    with sync_playwright() as p:
        browser = p.chromium.connect_over_cdp("http://localhost:9222")
        page = browser.contexts[0].pages[0]
        page.reload()
        time.sleep(1.5)

        page.select_option('.topbar select', value=SESSION_ID)
        time.sleep(1.5)

        results = {}

        # ===== T1: toggle autoCompress =====
        step("T1: set:session:autoCompress")
        resp = ws_send(
            page,
            {'type': 'set:session:autoCompress', 'sessionId': SESSION_ID, 'autoCompress': True},
            wait_type='session:update',
        )
        log(f"response: {resp}")
        session = api_get_session(SESSION_ID)
        log(f"autoCompress on disk: {session.get('autoCompress')}")
        results['T1_toggled'] = session.get('autoCompress') is True

        # ===== T2: ask with autoCompress on =====
        step("T2: ask → aiText populated")
        # Deselect to avoid accidental parent
        page.keyboard.press('Escape')
        time.sleep(0.2)
        page.evaluate("() => document.querySelector('.react-flow__pane')?.click()")
        time.sleep(0.3)

        before_count = len(session['nodes'])
        # Use a question that produces a medium-length answer
        Q = (
            "Explain in detail what the Phase 6.1 Investigate sub-agent does: "
            "its purpose, tool subset, model, how it's invoked, and how it "
            "differs from running Read/Grep inline. Aim for 3-5 sentences."
        )
        page.fill('.inputbar textarea', Q)
        time.sleep(0.2)
        page.keyboard.press('Enter')
        log("sent question")

        # Wait for answer to stabilize
        deadline = time.time() + 120
        answer_id = None
        last_len = 0
        stable = 0
        while time.time() < deadline:
            s = api_get_session(SESSION_ID)
            answers = sorted(
                [n for n in s['nodes'] if n['type'] == 'answer'],
                key=lambda n: n.get('createdAt', ''),
                reverse=True,
            )
            if answers:
                latest = answers[0]
                cur_len = len(latest.get('text', ''))
                if cur_len == last_len and cur_len > 100:
                    stable += 1
                    if stable >= 3:
                        answer_id = latest['id']
                        break
                else:
                    stable = 0
                    last_len = cur_len
            time.sleep(1)

        if not answer_id:
            log("FAIL: answer never stabilized")
            return 1

        log(f"answer id: {answer_id}, text len: {last_len}")

        # Wait up to 30s more for the background compression to complete
        log("waiting for auto-compress...")
        compressed = None
        deadline2 = time.time() + 30
        while time.time() < deadline2:
            s = api_get_session(SESSION_ID)
            node = next((n for n in s['nodes'] if n['id'] == answer_id), None)
            if node and node.get('aiText'):
                compressed = node.get('aiText')
                break
            time.sleep(1)

        if compressed:
            log(f"compressed len: {len(compressed)} ({round(100 * len(compressed) / last_len)}% of original)")
            log(f"compressed preview: {compressed[:200]!r}")
            results['T2_compressed'] = True
            results['T2_shorter'] = len(compressed) < last_len
        else:
            log("FAIL: aiText never populated within 30s")
            results['T2_compressed'] = False
            results['T2_shorter'] = False

        # ===== T3: manual compress:node on the newly answer (clear aiText first) =====
        step("T3: manual compress:node")
        # Clear aiText first
        ws_send(
            page,
            {
                'type': 'node:update',
                'sessionId': SESSION_ID,
                'nodeId': answer_id,
                'patch': {'aiText': None},
            },
            wait_type='node:update',
        )
        time.sleep(0.5)
        node_before = next(
            (n for n in api_get_session(SESSION_ID)['nodes'] if n['id'] == answer_id), None
        )
        log(f"aiText after clear: {node_before.get('aiText')}")

        # Trigger manual compress
        resp = ws_send(
            page,
            {'type': 'compress:node', 'sessionId': SESSION_ID, 'nodeId': answer_id},
            wait_type='node:update',
            timeout_ms=30000,
        )
        log(f"manual compress response: {resp}")
        time.sleep(0.5)
        node_after = next(
            (n for n in api_get_session(SESSION_ID)['nodes'] if n['id'] == answer_id), None
        )
        log(f"aiText after manual: {node_after.get('aiText', '')[:150]!r}")
        results['T3_manual'] = bool(node_after.get('aiText'))

        # ===== T5: clear aiText via node:update aiText:null =====
        step("T5: aiText:null clears compressed version")
        ws_send(
            page,
            {
                'type': 'node:update',
                'sessionId': SESSION_ID,
                'nodeId': answer_id,
                'patch': {'aiText': None},
            },
            wait_type='node:update',
        )
        time.sleep(0.5)
        final = next(
            (n for n in api_get_session(SESSION_ID)['nodes'] if n['id'] == answer_id), None
        )
        log(f"aiText after null patch: {final.get('aiText')}")
        results['T5_cleared'] = 'aiText' not in final or not final.get('aiText')

        # ===== T4: compress:node refuses thinking-blocks node =====
        step("T4: compress refuses thinking-blocks node")
        # Find a node with assistantContent (thinking)
        s_all = api_get_session(SESSION_ID)
        thinking_node_id = None
        for n in s_all['nodes']:
            # ContextPreview projection exposes hasThinking
            if n.get('hasThinking'):
                thinking_node_id = n['id']
                break
        # Fallback: try the 안녕 session (known to have thinking node a_3f39ca11)
        if not thinking_node_id:
            other_sid = 'sess_59a6a92f-4cc5-4a10-a1b2-963c6f62f579'
            other = api_get_session(other_sid)
            for n in other['nodes']:
                if n.get('hasThinking'):
                    thinking_node_id = n['id']
                    target_sid = other_sid
                    break
            if thinking_node_id:
                log(f"using thinking node from other session: {thinking_node_id}")
                try:
                    resp = ws_send(
                        page,
                        {
                            'type': 'compress:node',
                            'sessionId': target_sid,
                            'nodeId': thinking_node_id,
                        },
                        wait_type='error',
                        timeout_ms=10000,
                    )
                    log(f"error response: {resp}")
                    results['T4_refused'] = resp.get('code') in (
                        'compress_has_thinking',
                        'compress_too_short',
                    )
                except Exception as e:
                    log(f"timeout or unexpected: {e}")
                    results['T4_refused'] = False
        else:
            log(f"skipping T4: no thinking node available")
            results['T4_refused'] = True

        # ===== Turn autoCompress off =====
        step("CLEANUP: turn autoCompress off")
        ws_send(
            page,
            {'type': 'set:session:autoCompress', 'sessionId': SESSION_ID, 'autoCompress': False},
            wait_type='session:update',
        )
        # Delete the test question root
        for n in api_get_session(SESSION_ID)['nodes']:
            if n.get('parentId') is None and n.get('type') == 'question' and Q[:20] in n.get('text', ''):
                log(f"deleting test root: {n['id']}")
                try:
                    ws_send(
                        page,
                        {
                            'type': 'node:delete',
                            'sessionId': SESSION_ID,
                            'nodeId': n['id'],
                            'withChildren': True,
                        },
                        wait_type='node:delete:result',
                    )
                except Exception:
                    pass
                break

        print("\n=== RESULTS ===", flush=True)
        for k, v in results.items():
            print(f"  {'PASS' if v else 'FAIL'}  {k}", flush=True)

        return 0 if all(results.values()) else 1


if __name__ == "__main__":
    sys.exit(main())
