"""Trigger a real ask from the Haiku-override node. Verify via server console log."""
from __future__ import annotations
import sys
import time

sys.stdout.reconfigure(encoding='utf-8')
sys.stderr.reconfigure(encoding='utf-8')

from playwright.sync_api import sync_playwright

HAIKU_NODE_ID = "q_979361e9-c9ce-4da7-b398-3d0751a17119"
QUESTION = "say 'ok' in one word."


def log(msg):
    print(f"[e2e-ask] {msg}", flush=True)


def main():
    with sync_playwright() as p:
        b = p.chromium.connect_over_cdp("http://localhost:9222")
        page = b.contexts[0].pages[0]
        log(f"attached to {page.url}")

        # Verify session loaded
        nc = page.evaluate("() => document.querySelectorAll('.react-flow__node').length")
        log(f"visible nodes: {nc}")
        if nc == 0:
            log("session not loaded — selecting")
            page.select_option('select', value="sess_59a6a92f-4cc5-4a10-a1b2-963c6f62f579")
            time.sleep(1.5)

        # Select the Haiku-override node
        log(f"selecting Haiku-override node {HAIKU_NODE_ID}")
        clicked = page.evaluate(
            """(id) => {
                const el = document.querySelector(`[data-id='${id}']`);
                if (!el) return false;
                el.scrollIntoView({block:'center', inline:'center'});
                el.click();
                return true;
            }""",
            HAIKU_NODE_ID,
        )
        log(f"click result: {clicked}")
        if not clicked:
            log("ABORT: override node not in DOM")
            return 1

        time.sleep(0.5)
        label = page.evaluate("() => document.querySelector('.inputbar__model')?.textContent")
        log(f"inputbar label before ask: {label!r}")
        if 'haiku' not in (label or '').lower():
            log(f"ABORT: expected 'haiku' in label, got {label!r}")
            return 1

        # Type question and press Enter
        log(f"typing question: {QUESTION}")
        page.fill('.inputbar textarea', QUESTION)
        time.sleep(0.2)
        page.keyboard.press('Enter')
        log("Enter pressed — waiting for response")

        # Wait up to 20s for new answer node
        start_count = nc
        for i in range(40):
            time.sleep(0.5)
            new_count = page.evaluate("() => document.querySelectorAll('.react-flow__node').length")
            if new_count > start_count + 1:
                log(f"new nodes appeared after {i*0.5:.1f}s (count {start_count} → {new_count})")
                break
        else:
            log("WARN: no new nodes within 20s")

        # Give it a bit more to finalize
        time.sleep(2)
        final_count = page.evaluate("() => document.querySelectorAll('.react-flow__node').length")
        log(f"final node count: {final_count}")

        return 0


if __name__ == "__main__":
    sys.exit(main())
