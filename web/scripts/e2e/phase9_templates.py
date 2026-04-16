"""Phase 9.4 Node templates E2E.

Tests:
  T1: Click ⭐ → templates panel opens
  T2: Empty state visible when no templates
  T3: Save current text as template → appears in panel
  T4: Click template → fills inputbar textarea
  T5: Delete template → removed from panel
  T6: localStorage persistence (panel state survives reload)
"""
from __future__ import annotations
import sys
import time

sys.stdout.reconfigure(encoding='utf-8')
sys.stderr.reconfigure(encoding='utf-8')

from playwright.sync_api import sync_playwright

SESSION_ID = "sess_3f6a7bc1-9174-486e-9343-913a0c84cae7"


def main():
    with sync_playwright() as p:
        browser = p.chromium.connect_over_cdp("http://localhost:9222")
        page = browser.contexts[0].pages[0]
        page.reload()
        time.sleep(1.5)

        # Clear any existing templates
        page.evaluate("() => localStorage.removeItem('cnm_templates_v1')")
        page.reload()
        time.sleep(1.5)
        page.select_option('.topbar select', value=SESSION_ID)
        time.sleep(1)

        results = {}

        # ===== T1: open templates panel =====
        print("\n=== T1: open ⭐ panel ===", flush=True)
        page.click('.inputbar__templates-toggle')
        time.sleep(0.3)
        is_open = page.evaluate(
            "() => !!document.querySelector('.inputbar__templates-panel')"
        )
        print(f"panel open: {is_open}", flush=True)
        results['T1'] = is_open

        # ===== T2: empty state =====
        print("\n=== T2: empty state ===", flush=True)
        empty = page.evaluate(
            "() => !!document.querySelector('.inputbar__templates-empty')"
        )
        print(f"empty marker visible: {empty}", flush=True)
        results['T2'] = empty

        # ===== T3: save current text as template =====
        print("\n=== T3: save template ===", flush=True)
        # Mock window.prompt
        page.evaluate("() => { window.prompt = () => 'My Test Template' }")
        # Type something in inputbar
        page.fill('.inputbar textarea', 'Hello, this is a test prompt for template saving.')
        time.sleep(0.2)
        # Reopen panel (closed when textarea is focused? probably still open)
        is_still_open = page.evaluate(
            "() => !!document.querySelector('.inputbar__templates-panel')"
        )
        if not is_still_open:
            page.click('.inputbar__templates-toggle')
            time.sleep(0.3)
        page.click('.inputbar__templates-save')
        time.sleep(0.5)

        # Reopen if closed
        if not page.evaluate("() => !!document.querySelector('.inputbar__templates-panel')"):
            page.click('.inputbar__templates-toggle')
            time.sleep(0.3)

        items = page.evaluate(
            """() => Array.from(document.querySelectorAll('.inputbar__templates-item')).map(el => ({
                name: el.querySelector('strong')?.textContent,
                preview: el.querySelector('.inputbar__templates-preview')?.textContent,
            }))"""
        )
        print(f"items after save: {items}", flush=True)
        results['T3'] = len(items) >= 1 and any(i['name'] == 'My Test Template' for i in items)

        # Check localStorage persistence
        ls_value = page.evaluate("() => localStorage.getItem('cnm_templates_v1')")
        print(f"localStorage value: {ls_value!r}", flush=True)
        results['T3_ls'] = ls_value and 'My Test Template' in ls_value

        # ===== T4: click template applies it =====
        print("\n=== T4: click template applies text ===", flush=True)
        # Clear textarea first
        page.fill('.inputbar textarea', '')
        time.sleep(0.2)
        # Reopen panel
        if not page.evaluate("() => !!document.querySelector('.inputbar__templates-panel')"):
            page.click('.inputbar__templates-toggle')
            time.sleep(0.3)
        page.click('.inputbar__templates-apply')
        time.sleep(0.4)
        textarea_value = page.evaluate(
            "() => document.querySelector('.inputbar textarea').value"
        )
        print(f"textarea value after apply: {textarea_value!r}", flush=True)
        results['T4'] = 'Hello, this is a test' in textarea_value

        # ===== T5: delete template =====
        print("\n=== T5: delete template ===", flush=True)
        if not page.evaluate("() => !!document.querySelector('.inputbar__templates-panel')"):
            page.click('.inputbar__templates-toggle')
            time.sleep(0.3)
        page.click('.inputbar__templates-delete')
        time.sleep(0.4)
        items_after = page.evaluate(
            "() => document.querySelectorAll('.inputbar__templates-item').length"
        )
        print(f"items after delete: {items_after}", flush=True)
        results['T5'] = items_after == 0

        # ===== T6: persistence after reload =====
        print("\n=== T6: localStorage persistence ===", flush=True)
        # Add a template via store
        page.evaluate(
            """() => {
                const tpls = [{
                    id: 'tpl_persist',
                    name: 'Persistent',
                    text: 'survives reload',
                    createdAt: new Date().toISOString(),
                }];
                localStorage.setItem('cnm_templates_v1', JSON.stringify(tpls));
            }"""
        )
        page.reload()
        time.sleep(1.5)
        page.select_option('.topbar select', value=SESSION_ID)
        time.sleep(1)
        page.click('.inputbar__templates-toggle')
        time.sleep(0.3)
        items_loaded = page.evaluate(
            """() => Array.from(document.querySelectorAll('.inputbar__templates-item strong')).map(el => el.textContent)"""
        )
        print(f"loaded after reload: {items_loaded}", flush=True)
        results['T6'] = 'Persistent' in items_loaded

        # Cleanup
        page.evaluate("() => localStorage.removeItem('cnm_templates_v1')")

        print("\n=== RESULTS ===", flush=True)
        for k, v in results.items():
            print(f"  {'PASS' if v else 'FAIL'}  {k}", flush=True)

        return 0 if all(results.values()) else 1


if __name__ == "__main__":
    sys.exit(main())
