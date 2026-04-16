"""Phase 5.3 Session CRUD E2E.

Tests:
  T1: Create new session → appears in dropdown + auto-selected
  T2: Rename current session → list shows new name
  T3: Delete the just-created test session → removed from list
  T4: Verify sort order is updatedAt desc (most recent first)
"""
from __future__ import annotations
import sys
import time
import urllib.request
import json

sys.stdout.reconfigure(encoding='utf-8')
sys.stderr.reconfigure(encoding='utf-8')

from playwright.sync_api import sync_playwright, Page


def log(msg):
    print(f"[e2e-crud] {msg}", flush=True)


def step(title):
    print(f"\n=== {title} ===", flush=True)


def api_list():
    r = urllib.request.urlopen('http://localhost:18901/api/sessions').read().decode('utf-8')
    return json.loads(r)


def options_text(page: Page) -> list[dict]:
    return page.evaluate(
        """() => Array.from(document.querySelectorAll('.topbar select option'))
            .filter(o => o.value)
            .map(o => ({ id: o.value, text: o.textContent }))"""
    )


def main():
    with sync_playwright() as p:
        browser = p.chromium.connect_over_cdp("http://localhost:9222")
        page = browser.contexts[0].pages[0]
        log(f"attached {page.url}")

        page.reload()
        time.sleep(1.5)

        results = {}

        # ===== T1: Create new session =====
        step("T1: create new session")
        before = api_list()
        log(f"sessions before: {len(before)}")

        # Mock window.prompt and dialogs — we use the modal instead
        page.click('.topbar button:has-text("+ 새 세션")')
        time.sleep(0.4)

        # Fill in NewSessionModal
        test_name = f"crud-test-{int(time.time())}"
        page.fill('.perm-modal input[placeholder*="리팩토링"]', test_name)
        time.sleep(0.2)
        page.click('.perm-modal button.allow')
        time.sleep(1.5)

        after = api_list()
        log(f"sessions after: {len(after)}")
        new_session = next((s for s in after if s['name'] == test_name), None)
        log(f"new session: {new_session}")
        results['T1_created'] = bool(new_session) and len(after) == len(before) + 1

        if not new_session:
            log("ABORT: new session not found in API")
            return 1

        new_id = new_session['id']

        # Verify the new session is selected in dropdown
        current_value = page.evaluate("() => document.querySelector('.topbar select').value")
        log(f"dropdown current value: {current_value}")
        results['T1_autoselect'] = current_value == new_id

        # ===== T2: Rename current session =====
        step("T2: rename current session")
        rename_target = f"{test_name}-renamed"

        # Mock window.prompt
        page.evaluate(f"window.prompt = () => '{rename_target}'")
        page.click('.topbar button[title="현재 세션 이름 변경"]')
        time.sleep(1.5)

        # Verify API reflects new name
        after2 = api_list()
        renamed = next((s for s in after2 if s['id'] == new_id), None)
        log(f"renamed entry: {renamed}")
        results['T2_api'] = bool(renamed) and renamed['name'] == rename_target

        # Verify dropdown UI reflects new name
        opts = options_text(page)
        matching = [o for o in opts if new_id in o['id']]
        log(f"dropdown option for renamed: {matching}")
        results['T2_ui'] = bool(matching) and rename_target in matching[0]['text']

        # ===== T4: sort order =====
        step("T4: sort order (updatedAt desc)")
        sorted_list = api_list()
        # The just-renamed session should be at the top (most recent update)
        log(f"first two in list: {[s['name'] for s in sorted_list[:2]]}")
        results['T4_sort'] = sorted_list[0]['id'] == new_id

        # ===== T3: Delete session =====
        step("T3: delete the test session")

        # Make sure the test session is currently selected (it should be)
        current = page.evaluate("() => document.querySelector('.topbar select').value")
        if current != new_id:
            log(f"selecting test session for delete (was {current})")
            page.select_option('.topbar select', value=new_id)
            time.sleep(0.5)

        page.click('.topbar button[title="현재 세션 삭제"]')
        time.sleep(0.3)

        # Confirm modal
        modal_visible = page.evaluate(
            "() => !!document.querySelector('.perm-modal h2')?.textContent.includes('세션 삭제')"
        )
        log(f"delete confirm modal visible: {modal_visible}")

        # Click the "삭제" button (deny-styled)
        page.click('.perm-modal button.deny')
        time.sleep(1.5)

        after3 = api_list()
        deleted = not any(s['id'] == new_id for s in after3)
        log(f"session deleted from API: {deleted}")
        results['T3_deleted'] = deleted

        # Verify current session is cleared
        current_session_state = page.evaluate(
            "() => document.querySelector('.topbar select').value"
        )
        log(f"dropdown value after delete: {current_session_state!r}")
        results['T3_cleared'] = current_session_state == ''

        print("\n=== RESULTS ===", flush=True)
        for k, v in results.items():
            mark = 'PASS' if v else 'FAIL'
            print(f"  {mark}  {k}", flush=True)

        return 0 if all(results.values()) else 1


if __name__ == "__main__":
    sys.exit(main())
