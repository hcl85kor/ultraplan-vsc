"""Phase 5.2.6 STRICT follow-up test.

Sends a follow-up question in the same branch as an existing thinking answer,
WITH thinking enabled → Anthropic API runs signature verification on the
previous assistant turn's thinking blocks. If historyBuilder mutates or drops
those blocks, API returns 400.

Prerequisites:
  - There must already be at least one answer node with assistantContent
    containing thinking blocks (e.g., from phase5_2_thinking.py run).
"""
from __future__ import annotations
import sys
import time

sys.stdout.reconfigure(encoding='utf-8')
sys.stderr.reconfigure(encoding='utf-8')

from playwright.sync_api import sync_playwright, Page

SESSION_ID = "sess_59a6a92f-4cc5-4a10-a1b2-963c6f62f579"


def log(msg):
    print(f"[e2e-strict] {msg}", flush=True)


def wait_for_new_node(page: Page, before: int, timeout_s: float = 60.0) -> bool:
    deadline = time.time() + timeout_s
    while time.time() < deadline:
        now = page.evaluate("() => document.querySelectorAll('.react-flow__node').length")
        if now > before + 1:
            return True
        time.sleep(0.3)
    return False


def main():
    with sync_playwright() as p:
        b = p.chromium.connect_over_cdp("http://localhost:9222")
        page = b.contexts[0].pages[0]
        log(f"attached {page.url}")

        page.reload()
        time.sleep(1.5)
        page.select_option('select', value=SESSION_ID)
        time.sleep(1.5)

        # Find an answer node with 🧠 badge
        thinking_node_id = page.evaluate(
            """() => {
                const wrappers = Array.from(document.querySelectorAll('.react-flow__node'));
                for (const w of wrappers) {
                    if (w.querySelector('.rf-chat-badge--thinking')) {
                        return w.getAttribute('data-id');
                    }
                }
                return null;
            }"""
        )
        log(f"found existing thinking node: {thinking_node_id}")
        if not thinking_node_id:
            log("ABORT: no prior thinking node in session — run phase5_2_thinking.py first")
            return 1

        # Select it
        page.evaluate(
            "(id) => document.querySelector(`[data-id='${id}']`)?.click()",
            thinking_node_id,
        )
        time.sleep(0.4)

        # Verify effective model is not Haiku
        model_label = page.evaluate(
            "() => document.querySelector('.inputbar__model')?.textContent"
        )
        log(f"effective model: {model_label!r}")
        if 'haiku' in (model_label or '').lower():
            log("WARN: effective model is Haiku — thinking disabled. Selecting a Sonnet node.")
            return 1

        # Enable thinking
        on_now = page.evaluate(
            "() => document.querySelector('.inputbar__thinking')?.classList.contains('on')"
        )
        if not on_now:
            log("enabling thinking toggle")
            page.click('.inputbar__thinking-toggle')
            time.sleep(0.3)

        # Send follow-up
        before = page.evaluate("() => document.querySelectorAll('.react-flow__node').length")
        log(f"node count before: {before}")
        Q = "Now explain why in one sentence."
        page.fill('.inputbar textarea', Q)
        time.sleep(0.2)
        page.keyboard.press('Enter')
        log(f"sent: {Q}")

        if not wait_for_new_node(page, before, timeout_s=60):
            log("FAIL: no new nodes in 60s")
            return 1

        time.sleep(8)

        # Check for error toasts
        errs = page.evaluate(
            """() => Array.from(document.querySelectorAll('.error-toast')).map(t => t.textContent)"""
        )
        log(f"error toasts: {errs}")

        # Check if new answer has thinking too
        new_thinking = page.evaluate(
            """() => {
                const wrappers = Array.from(document.querySelectorAll('.react-flow__node'));
                for (const w of wrappers) {
                    const badge = w.querySelector('.rf-chat-badge--thinking');
                    if (badge) {
                        const id = w.getAttribute('data-id');
                        return id;
                    }
                }
                return null;
            }"""
        )
        log(f"latest thinking node: {new_thinking}")

        if errs:
            log("FAIL: error toasts present → likely signature verification failure")
            return 1

        log("PASS: follow-up with thinking ON succeeded — historyBuilder preserves signatures correctly")
        return 0


if __name__ == "__main__":
    sys.exit(main())
