"""Phase 9.3 ContextPreview branch indicator E2E.

Tests:
  T1: Open ContextPreview on a node whose ancestor chain has a fork
  T2: Verify ctx-chain__sibling badge appears for fork-children
  T3: Verify badge format "N/M"
"""
from __future__ import annotations
import sys
import time

sys.stdout.reconfigure(encoding='utf-8')
sys.stderr.reconfigure(encoding='utf-8')

from playwright.sync_api import sync_playwright

SESSION_ID = "sess_59a6a92f-4cc5-4a10-a1b2-963c6f62f579"


def main():
    with sync_playwright() as p:
        browser = p.chromium.connect_over_cdp("http://localhost:9222")
        page = browser.contexts[0].pages[0]
        page.reload()
        time.sleep(1.5)
        page.select_option('.topbar select', value=SESSION_ID)
        time.sleep(1.5)

        results = {}

        # Open context preview
        is_open = page.evaluate("() => !!document.querySelector('.ctx-preview')")
        if not is_open:
            page.keyboard.press('Control+i')
            time.sleep(0.4)
            is_open = page.evaluate("() => !!document.querySelector('.ctx-preview')")
        print(f"[e2e-bi] preview open: {is_open}", flush=True)

        # Click the deepest answer node we can find
        target_id = page.evaluate("""() => {
            const wrappers = Array.from(document.querySelectorAll('.react-flow__node'));
            // Pick the last one (likely deepest in dagre layout)
            const last = wrappers[wrappers.length - 1];
            return last?.getAttribute('data-id');
        }""")
        print(f"[e2e-bi] target: {target_id}", flush=True)

        page.evaluate("(id) => document.querySelector(`[data-id='${id}']`)?.click()", target_id)
        time.sleep(0.6)

        chain = page.evaluate(
            """() => Array.from(document.querySelectorAll('.ctx-chain__item')).map(b => ({
                text: b.textContent,
                hasSiblings: b.classList.contains('ctx-chain__item--has-siblings'),
                siblingBadge: b.querySelector('.ctx-chain__sibling')?.textContent,
            }))"""
        )
        print(f"[e2e-bi] chain ({len(chain)} items):", flush=True)
        for i, item in enumerate(chain):
            print(f"  [{i}] {item}", flush=True)

        # Check at least one item has a sibling badge (indicating it's part of a fork)
        with_sibling = [c for c in chain if c.get('siblingBadge')]
        print(f"[e2e-bi] items with sibling badge: {len(with_sibling)}", flush=True)
        results['T1_chain'] = len(chain) > 0
        results['T2_has_sibling_badge'] = len(with_sibling) > 0

        if with_sibling:
            badge = with_sibling[0]['siblingBadge']
            print(f"[e2e-bi] first sibling badge text: {badge!r}", flush=True)
            # Should match pattern "N/M"
            import re
            results['T3_format'] = bool(re.match(r'\s*\d+/\d+\s*', badge or ''))
        else:
            results['T3_format'] = False

        print("\n=== RESULTS ===", flush=True)
        for k, v in results.items():
            print(f"  {'PASS' if v else 'FAIL'}  {k}", flush=True)

        return 0 if all(results.values()) else 1


if __name__ == "__main__":
    sys.exit(main())
