"""Phase 9.5 Keyboard shortcut editor E2E.

Tests:
  T1: Click ⌨️ button → KeybindsModal opens
  T2: 9 actions listed
  T3: Click chord button → enters recording mode
  T4: Press a new chord → override saved to localStorage
  T5: Reset one → override removed
  T6: Persistence: reload → override still active
"""
from __future__ import annotations
import sys
import time
import json

sys.stdout.reconfigure(encoding='utf-8')
sys.stderr.reconfigure(encoding='utf-8')

from playwright.sync_api import sync_playwright


def main():
    with sync_playwright() as p:
        browser = p.chromium.connect_over_cdp("http://localhost:9222")
        page = browser.contexts[0].pages[0]
        page.reload()
        time.sleep(1.5)

        # Clear any existing keybind overrides
        page.evaluate("() => localStorage.removeItem('cnm_keybinds_v1')")
        page.reload()
        time.sleep(1.5)

        results = {}

        # ===== T1: open modal via ⌨️ button =====
        print("\n=== T1: ⌨️ button opens modal ===", flush=True)
        page.click('.toolbar-btn[title="단축키 설정"]')
        time.sleep(0.4)
        is_open = page.evaluate(
            "() => !!document.querySelector('.keybinds-modal')"
        )
        print(f"keybinds modal open: {is_open}", flush=True)
        results['T1'] = is_open

        # ===== T2: 9 actions listed =====
        print("\n=== T2: 9 actions listed ===", flush=True)
        rows = page.evaluate(
            """() => Array.from(document.querySelectorAll('.keybinds-modal__row')).map(r => ({
                label: r.querySelector('strong')?.textContent,
                chord: r.querySelector('.keybinds-modal__chord')?.textContent,
            }))"""
        )
        print(f"rows ({len(rows)}):", flush=True)
        for r in rows:
            print(f"  - {r['label']}: {r['chord']}", flush=True)
        results['T2'] = len(rows) == 9

        # ===== T3: enter recording mode =====
        print("\n=== T3: enter recording mode ===", flush=True)
        # Find the row for 'node.freeze' (default F) and click its chord button
        page.evaluate("""() => {
            const rows = document.querySelectorAll('.keybinds-modal__row');
            for (const r of rows) {
                if (r.querySelector('strong')?.textContent === '프리즈 토글') {
                    r.querySelector('.keybinds-modal__chord').click();
                    return;
                }
            }
        }""")
        time.sleep(0.3)
        recording = page.evaluate(
            "() => !!document.querySelector('.keybinds-modal__chord.recording')"
        )
        print(f"recording state: {recording}", flush=True)
        results['T3'] = recording

        # ===== T4: press a new key (Q) — should save override =====
        print("\n=== T4: press Q to remap ===", flush=True)
        page.keyboard.press('q')
        time.sleep(0.4)

        # Verify override saved
        ls = page.evaluate("() => localStorage.getItem('cnm_keybinds_v1')")
        print(f"localStorage after remap: {ls!r}", flush=True)
        if ls:
            data = json.loads(ls)
            print(f"parsed: {data}", flush=True)
            results['T4_saved'] = 'node.freeze' in data and data['node.freeze'].get('key') == 'q'
        else:
            results['T4_saved'] = False

        # Verify chord button text updated to 'Q'
        new_chord = page.evaluate("""() => {
            const rows = document.querySelectorAll('.keybinds-modal__row');
            for (const r of rows) {
                if (r.querySelector('strong')?.textContent === '프리즈 토글') {
                    return r.querySelector('.keybinds-modal__chord')?.textContent;
                }
            }
            return null;
        }""")
        print(f"new chord text: {new_chord!r}", flush=True)
        results['T4_label'] = new_chord == 'Q'

        # ===== T5: reset one =====
        print("\n=== T5: reset one ===", flush=True)
        page.evaluate("""() => {
            const rows = document.querySelectorAll('.keybinds-modal__row');
            for (const r of rows) {
                if (r.querySelector('strong')?.textContent === '프리즈 토글') {
                    r.querySelector('.keybinds-modal__reset-one')?.click();
                    return;
                }
            }
        }""")
        time.sleep(0.3)
        ls_after = page.evaluate("() => localStorage.getItem('cnm_keybinds_v1')")
        print(f"localStorage after reset: {ls_after!r}", flush=True)
        if ls_after:
            data = json.loads(ls_after)
            results['T5'] = 'node.freeze' not in data
        else:
            results['T5'] = True  # empty / null

        # ===== T6: persistence —reapply override + reload =====
        print("\n=== T6: persistence after reload ===", flush=True)
        page.evaluate("""() => {
            const overrides = { 'node.freeze': { key: 'g' } };
            localStorage.setItem('cnm_keybinds_v1', JSON.stringify(overrides));
        }""")
        page.reload()
        time.sleep(1.5)
        page.click('.toolbar-btn[title="단축키 설정"]')
        time.sleep(0.4)
        loaded_chord = page.evaluate("""() => {
            const rows = document.querySelectorAll('.keybinds-modal__row');
            for (const r of rows) {
                if (r.querySelector('strong')?.textContent === '프리즈 토글') {
                    return r.querySelector('.keybinds-modal__chord')?.textContent;
                }
            }
            return null;
        }""")
        print(f"loaded after reload: {loaded_chord!r}", flush=True)
        results['T6'] = loaded_chord == 'G'

        # Cleanup
        page.evaluate("() => localStorage.removeItem('cnm_keybinds_v1')")

        print("\n=== RESULTS ===", flush=True)
        for k, v in results.items():
            print(f"  {'PASS' if v else 'FAIL'}  {k}", flush=True)

        return 0 if all(results.values()) else 1


if __name__ == "__main__":
    sys.exit(main())
