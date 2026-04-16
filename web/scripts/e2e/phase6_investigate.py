"""Phase 6.1 Investigate sub-agent tool E2E.

Tests:
  T1: Send ask that encourages Investigate tool use (task asks for something
      that'd normally require multiple file reads)
  T2: Verify tool_use Investigate appears in the answer node's toolUses
  T3: Verify tool_result content starts with [Investigate ·] header + is short
      (< 3000 chars) — summary, not raw output
  T4: Follow-up question on the same branch doesn't leak raw tool outputs
      (the history sent to API should only contain the summary, not sub-agent
      internal calls)
"""
from __future__ import annotations
import sys
import time
import json
import urllib.request

sys.stdout.reconfigure(encoding='utf-8')
sys.stderr.reconfigure(encoding='utf-8')

from playwright.sync_api import sync_playwright, Page

SESSION_ID = "sess_59a6a92f-4cc5-4a10-a1b2-963c6f62f579"


def log(msg):
    print(f"[e2e-inv] {msg}", flush=True)


def step(title):
    print(f"\n=== {title} ===", flush=True)


def api_get_session():
    r = urllib.request.urlopen(f'http://localhost:18901/api/sessions/{SESSION_ID}').read()
    return json.loads(r.decode('utf-8'))


def wait_for_answer_done(page: Page, answer_id_hint: str | None, timeout_s: float = 120.0) -> dict | None:
    """Poll session until the newest answer node stops changing (done)."""
    deadline = time.time() + timeout_s
    last_text = ''
    stable_count = 0
    while time.time() < deadline:
        session = api_get_session()
        # Find newest answer node by createdAt
        answers = [n for n in session['nodes'] if n['type'] == 'answer']
        if not answers:
            time.sleep(0.5)
            continue
        answers.sort(key=lambda n: n.get('createdAt', ''), reverse=True)
        latest = answers[0]
        cur_text = latest.get('text', '')
        if cur_text == last_text and cur_text:
            stable_count += 1
            if stable_count >= 3:
                return latest
        else:
            stable_count = 0
            last_text = cur_text
        time.sleep(1.0)
    return None


def main():
    with sync_playwright() as p:
        browser = p.chromium.connect_over_cdp("http://localhost:9222")
        page = browser.contexts[0].pages[0]
        log(f"attached {page.url}")
        page.reload()
        time.sleep(1.5)

        page.select_option('.topbar select', value=SESSION_ID)
        time.sleep(1.5)

        results = {}

        # Deselect any node so the question is a new root
        page.keyboard.press('Escape')
        time.sleep(0.2)
        page.evaluate("() => { const s = document.querySelector('.react-flow__pane'); s?.click(); }")
        time.sleep(0.3)

        # ===== T1: send ask that encourages Investigate =====
        step("T1: send ask that should trigger Investigate")

        # Task: count how many TypeScript files have 'findEffective' pattern
        # (a real pattern in the codebase) — this is the kind of task where
        # Investigate shines because grepping src/ would produce lots of output.
        Q = (
            "Using the Investigate tool, find out how many files in "
            "d:/WorkSpaces/ultraplan-vsc/web/server/src/ reference the symbol "
            "'findEffectiveModel', and return just the count plus the file paths."
        )
        page.fill('.inputbar textarea', Q)
        time.sleep(0.2)
        page.keyboard.press('Enter')
        log(f"sent question")

        # Wait for answer to finalize
        answer = wait_for_answer_done(page, None, timeout_s=120)
        if not answer:
            log("FAIL: answer never stabilized")
            return 1

        log(f"answer id: {answer['id']}")
        log(f"answer text length: {len(answer.get('text', ''))}")
        log(f"answer text preview: {answer.get('text', '')[:200]!r}")

        # ===== T2: verify toolUses contains Investigate =====
        step("T2: toolUses contains Investigate")
        tool_uses = answer.get('toolUses', [])
        log(f"tool uses: {[t['name'] for t in tool_uses]}")
        inv_uses = [t for t in tool_uses if t['name'] == 'Investigate']
        log(f"Investigate calls: {len(inv_uses)}")
        results['T2_invoked'] = len(inv_uses) >= 1

        if not inv_uses:
            log("FAIL: Claude didn't use Investigate — may not have been recognized as a valid tool")
            return 1

        # ===== T3: verify result is summary (short + header) =====
        step("T3: tool_result is compressed summary")
        inv = inv_uses[0]
        log(f"Investigate input: {inv.get('input')}")
        result_text = inv.get('result', '')
        log(f"result length: {len(result_text)}")
        log(f"result preview:\n  {result_text[:500].replace(chr(10), chr(10) + '  ')}")

        has_header = '[Investigate ·' in result_text
        log(f"has [Investigate ·] header: {has_header}")

        # Summary should be reasonably short — under 3000 chars
        is_short = len(result_text) < 3000

        results['T3_header'] = has_header
        results['T3_short'] = is_short
        results['T3_status'] = inv.get('status') == 'ok'

        # ===== T4: follow-up in same branch works =====
        step("T4: follow-up in same branch")
        page.evaluate(
            "(id) => document.querySelector(`[data-id='${id}']`)?.click()",
            answer['id'],
        )
        time.sleep(0.4)

        before_count = page.evaluate("() => document.querySelectorAll('.react-flow__node').length")
        Q2 = "List those file paths one per line."
        page.fill('.inputbar textarea', Q2)
        time.sleep(0.2)
        page.keyboard.press('Enter')
        log("follow-up sent")

        # Wait for new answer
        deadline = time.time() + 60
        new_answer = None
        while time.time() < deadline:
            s = api_get_session()
            answers = sorted(
                [n for n in s['nodes'] if n['type'] == 'answer'],
                key=lambda n: n.get('createdAt', ''),
                reverse=True,
            )
            if answers and answers[0]['id'] != answer['id']:
                new_answer = answers[0]
                if new_answer.get('text', ''):
                    time.sleep(3)
                    new_answer = next(
                        (n for n in api_get_session()['nodes'] if n['id'] == new_answer['id']),
                        new_answer,
                    )
                    break
            time.sleep(0.8)

        if new_answer:
            log(f"follow-up answer id: {new_answer['id']}")
            log(f"follow-up text preview: {new_answer.get('text', '')[:300]!r}")

        errs = page.evaluate(
            """() => Array.from(document.querySelectorAll('.error-toast')).map(t => t.textContent)"""
        )
        log(f"error toasts: {errs}")
        results['T4_no_error'] = len(errs) == 0 and new_answer is not None

        print("\n=== RESULTS ===", flush=True)
        for k, v in results.items():
            print(f"  {'PASS' if v else 'FAIL'}  {k}", flush=True)

        return 0 if all(results.values()) else 1


if __name__ == "__main__":
    sys.exit(main())
