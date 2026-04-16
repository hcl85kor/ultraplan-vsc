"""Phase 7.3 SessionSearch tool E2E.

Tests:
  T1: Send ask that references prior sessions → Claude chooses SessionSearch tool
  T2: Verify tool_use SessionSearch appears in answer toolUses
  T3: Verify tool_result contains [SessionSearch ...] header + session grouping
  T4: Verify the answer cites findings (node ids or session names)
"""
from __future__ import annotations
import sys
import time
import json
import urllib.request

sys.stdout.reconfigure(encoding='utf-8')
sys.stderr.reconfigure(encoding='utf-8')

from playwright.sync_api import sync_playwright, Page

# Use the smaller e2e-test session so 'current session' context is tiny
# and we can see SessionSearch reaching into the larger "안녕" session.
CURRENT_SESSION_ID = "sess_3f6a7bc1-9174-486e-9343-913a0c84cae7"


def log(msg):
    print(f"[e2e-sst] {msg}", flush=True)


def step(title):
    print(f"\n=== {title} ===", flush=True)


def api_get_session(sid):
    r = urllib.request.urlopen(f'http://localhost:18901/api/sessions/{sid}').read()
    return json.loads(r.decode('utf-8'))


def wait_for_answer_done(sid, initial_count, timeout_s=120):
    deadline = time.time() + timeout_s
    last_text = ''
    stable = 0
    while time.time() < deadline:
        session = api_get_session(sid)
        answers = sorted(
            [n for n in session['nodes'] if n['type'] == 'answer'],
            key=lambda n: n.get('createdAt', ''),
            reverse=True,
        )
        if not answers or len(session['nodes']) <= initial_count:
            time.sleep(0.8)
            continue
        latest = answers[0]
        cur = latest.get('text', '')
        if cur == last_text and cur:
            stable += 1
            if stable >= 3:
                return latest
        else:
            stable = 0
            last_text = cur
        time.sleep(1)
    return None


def main():
    with sync_playwright() as p:
        browser = p.chromium.connect_over_cdp("http://localhost:9222")
        page = browser.contexts[0].pages[0]
        log(f"attached {page.url}")
        page.reload()
        time.sleep(1.5)

        page.select_option('.topbar select', value=CURRENT_SESSION_ID)
        time.sleep(1.5)

        # Deselect so ask creates a new root
        page.keyboard.press('Escape')
        time.sleep(0.2)
        page.evaluate("() => document.querySelector('.react-flow__pane')?.click()")
        time.sleep(0.3)

        results = {}
        initial_count = len(api_get_session(CURRENT_SESSION_ID)['nodes'])
        log(f"initial nodes: {initial_count}")

        # ===== T1: send ask that should trigger SessionSearch =====
        step("T1: ask referencing prior sessions")
        Q = (
            "Using the SessionSearch tool, check whether I've discussed "
            "'findEffectiveModel' in any other cognitive-nodemap session. "
            "If yes, tell me which session(s) and give a brief summary."
        )
        page.fill('.inputbar textarea', Q)
        time.sleep(0.2)
        page.keyboard.press('Enter')
        log("sent question")

        answer = wait_for_answer_done(CURRENT_SESSION_ID, initial_count)
        if not answer:
            log("FAIL: answer never stabilized")
            return 1

        log(f"answer id: {answer['id']}")
        log(f"answer text: {answer.get('text', '')[:300]!r}")

        # ===== T2: toolUses contains SessionSearch =====
        step("T2: toolUses contains SessionSearch")
        tool_uses = answer.get('toolUses', [])
        log(f"tool uses: {[t['name'] for t in tool_uses]}")
        ss_uses = [t for t in tool_uses if t['name'] == 'SessionSearch']
        results['T2_invoked'] = len(ss_uses) >= 1

        if not ss_uses:
            log("FAIL: Claude didn't use SessionSearch")
            return 1

        # ===== T3: result has SessionSearch header =====
        step("T3: tool_result contains [SessionSearch ...] header")
        ss = ss_uses[0]
        log(f"SessionSearch input: {ss.get('input')}")
        result_text = ss.get('result', '')
        log(f"result length: {len(result_text)}")
        log(f"result preview:\n  {result_text[:600].replace(chr(10), chr(10) + '  ')}")

        has_header = '[SessionSearch' in result_text
        has_session_label = 'session:' in result_text
        results['T3_header'] = has_header
        results['T3_grouping'] = has_session_label
        results['T3_status'] = ss.get('status') == 'ok'

        # ===== T4: answer cites findings =====
        step("T4: answer references findings")
        answer_text = answer.get('text', '').lower()
        mentions_session = (
            '안녕' in answer_text or 'findeffective' in answer_text or 'server.ts' in answer_text
        )
        log(f"answer mentions findings: {mentions_session}")
        results['T4_cites'] = mentions_session

        # ===== CLEANUP =====
        step("CLEANUP: delete the test question + answer")
        # Find the new root question
        session = api_get_session(CURRENT_SESSION_ID)
        new_roots = [
            n for n in session['nodes']
            if n.get('parentId') is None and n.get('type') == 'question'
        ]
        # Sort by createdAt desc to find latest
        new_roots.sort(key=lambda n: n.get('createdAt', ''), reverse=True)
        if new_roots:
            latest = new_roots[0]
            log(f"deleting latest root: {latest['id']}")
            page.evaluate(
                """async ({sid, nid}) => {
                    return new Promise((resolve) => {
                        const ws = new WebSocket('ws://localhost:18901');
                        ws.onopen = () => ws.send(JSON.stringify({
                            type: 'node:delete', sessionId: sid, nodeId: nid, withChildren: true
                        }));
                        ws.onmessage = (ev) => {
                            const m = JSON.parse(ev.data);
                            if (m.type === 'node:delete:result') { ws.close(); resolve(m); }
                        };
                        setTimeout(() => resolve(null), 10000);
                    });
                }""",
                {"sid": CURRENT_SESSION_ID, "nid": latest['id']},
            )
            time.sleep(0.8)
            final = len(api_get_session(CURRENT_SESSION_ID)['nodes'])
            log(f"after cleanup: {final} nodes")

        print("\n=== RESULTS ===", flush=True)
        for k, v in results.items():
            print(f"  {'PASS' if v else 'FAIL'}  {k}", flush=True)

        return 0 if all(results.values()) else 1


if __name__ == "__main__":
    sys.exit(main())
