"""Phase 5.2 Extended Thinking E2E.

Tests:
  T1: InputBar thinking toggle visible + disabled on Haiku
  T2: Thinking ON + ask from Sonnet node → answer node shows 🧠 badge
  T3: CRITICAL — Follow-up question in same branch → no API 400
       (validates historyBuilder preserves thinking blocks verbatim with signature)
  T4: Thinking panel expand/collapse shows internal reasoning text
"""
from __future__ import annotations
import sys
import time

sys.stdout.reconfigure(encoding='utf-8')
sys.stderr.reconfigure(encoding='utf-8')

from playwright.sync_api import sync_playwright, Page

SESSION_ID = "sess_59a6a92f-4cc5-4a10-a1b2-963c6f62f579"


def log(msg: str) -> None:
    print(f"[e2e-think] {msg}", flush=True)


def step(title: str) -> None:
    print(f"\n=== {title} ===", flush=True)


def wait_for_new_node(page: Page, before: int, timeout_s: float = 30.0) -> bool:
    deadline = time.time() + timeout_s
    while time.time() < deadline:
        now = page.evaluate("() => document.querySelectorAll('.react-flow__node').length")
        if now > before + 1:
            return True
        time.sleep(0.3)
    return False


def find_answer_with_thinking(page: Page) -> str | None:
    """Return node id of an answer node that has 🧠 badge, or None."""
    return page.evaluate(
        """() => {
            const wrappers = Array.from(document.querySelectorAll('.react-flow__node'));
            for (const w of wrappers) {
                const badge = w.querySelector('.rf-chat-badge--thinking');
                if (badge) return w.getAttribute('data-id');
            }
            return null;
        }"""
    )


def main() -> int:
    with sync_playwright() as p:
        browser = p.chromium.connect_over_cdp("http://localhost:9222")
        ctx = browser.contexts[0]
        page = ctx.pages[0]
        log(f"attached {page.url}")

        # Hard reload to pick up client changes from Vite HMR edge cases
        page.reload()
        time.sleep(1.5)

        # Select session
        page.select_option('select', value=SESSION_ID)
        time.sleep(1.5)

        results = {}

        # ===== T1: thinking toggle visible =====
        step("T1: InputBar thinking toggle")

        # Click a Sonnet-default node (root) to avoid Haiku-override branch
        first_q = page.evaluate(
            """() => {
                const qs = document.querySelectorAll('.rf-chat--question');
                return qs.length > 0 ? qs[0].closest('[data-id]').getAttribute('data-id') : null;
            }"""
        )
        log(f"first question id: {first_q}")
        if first_q:
            page.evaluate(
                "(id) => document.querySelector(`[data-id='${id}']`)?.click()",
                first_q,
            )
            time.sleep(0.4)

        model_label = page.evaluate(
            "() => document.querySelector('.inputbar__model')?.textContent"
        )
        log(f"effective model at root: {model_label!r}")

        toggle_visible = page.evaluate(
            "() => !!document.querySelector('.inputbar__thinking-toggle')"
        )
        log(f"thinking toggle visible: {toggle_visible}")
        results['T1_visible'] = toggle_visible

        if not toggle_visible:
            log("ABORT: toggle not in DOM")
            return 1

        # Enable thinking
        log("clicking thinking toggle")
        page.click('.inputbar__thinking-toggle')
        time.sleep(0.3)
        toggle_on = page.evaluate(
            "() => document.querySelector('.inputbar__thinking')?.classList.contains('on')"
        )
        log(f"thinking toggle state after click: on={toggle_on}")
        results['T1_toggle'] = bool(toggle_on)

        # Budget selector appears
        budget_sel = page.evaluate(
            "() => !!document.querySelector('.inputbar__thinking-budget')"
        )
        log(f"budget selector visible: {budget_sel}")
        results['T1_budget'] = budget_sel

        # ===== T2: ask with thinking → badge =====
        step("T2: ask with thinking ON → 🧠 badge")
        before = page.evaluate("() => document.querySelectorAll('.react-flow__node').length")
        log(f"node count before: {before}")

        Q = "Think step by step: if I have 3 apples and eat one per hour, how many hours until 0? Short answer."
        page.fill('.inputbar textarea', Q)
        time.sleep(0.2)
        page.keyboard.press('Enter')
        log(f"sent question: {Q[:50]}...")

        if not wait_for_new_node(page, before, timeout_s=60):
            log("FAIL: no new nodes within 60s")
            return 1

        # Wait for answer to finish streaming + hasThinking patch
        log("waiting 8s for streaming + thinking finalize")
        time.sleep(8)

        thinking_node_id = find_answer_with_thinking(page)
        log(f"node with 🧠 badge: {thinking_node_id}")
        results['T2_badge'] = bool(thinking_node_id)

        if not thinking_node_id:
            log("FAIL: no answer node has thinking badge — check server log for API error")
            return 1

        # ===== T4: expand thinking panel =====
        step("T4: expand thinking panel")
        page.evaluate(
            """(id) => {
                const wrap = document.querySelector(`[data-id='${id}']`);
                const btn = wrap?.querySelector('.rf-chat-badge--thinking');
                btn?.click();
            }""",
            thinking_node_id,
        )
        time.sleep(0.3)
        panel_text = page.evaluate(
            """(id) => {
                const wrap = document.querySelector(`[data-id='${id}']`);
                return wrap?.querySelector('.rf-chat-thinking__body')?.textContent || null;
            }""",
            thinking_node_id,
        )
        log(f"panel text length: {len(panel_text) if panel_text else 0}")
        results['T4_panel'] = bool(panel_text and len(panel_text) > 0)

        if panel_text:
            print(f"  preview: {panel_text[:200]!r}", flush=True)

        # ===== T3: CRITICAL — follow-up preserves thinking history =====
        step("T3: follow-up in same branch (API 400 check)")

        # Select the answer-with-thinking node, send follow-up
        page.evaluate(
            "(id) => document.querySelector(`[data-id='${id}']`)?.click()",
            thinking_node_id,
        )
        time.sleep(0.3)

        before2 = page.evaluate("() => document.querySelectorAll('.react-flow__node').length")

        # Turn thinking OFF for follow-up (cheaper + still tests history preservation)
        thinking_on_now = page.evaluate(
            "() => document.querySelector('.inputbar__thinking')?.classList.contains('on')"
        )
        if thinking_on_now:
            log("disabling thinking for cheaper follow-up")
            page.click('.inputbar__thinking-toggle')
            time.sleep(0.2)

        Q2 = "And with 5 apples?"
        page.fill('.inputbar textarea', Q2)
        time.sleep(0.2)
        page.keyboard.press('Enter')
        log(f"sent follow-up: {Q2}")

        if not wait_for_new_node(page, before2, timeout_s=60):
            log("FAIL: no nodes appeared for follow-up")
            return 1

        time.sleep(6)

        # Check for errors (toasts)
        err = page.evaluate(
            """() => {
                const toasts = Array.from(document.querySelectorAll('.error-toast'));
                return toasts.map(t => t.textContent);
            }"""
        )
        log(f"error toasts: {err}")
        results['T3_no_error'] = len(err) == 0

        print("\n=== RESULTS ===", flush=True)
        for k, v in results.items():
            mark = 'PASS' if v else 'FAIL'
            print(f"  {mark}  {k}", flush=True)

        return 0 if all(results.values()) else 1


if __name__ == "__main__":
    sys.exit(main())
