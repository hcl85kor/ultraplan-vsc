"""Phase 7.2 Cross-session copy/paste E2E.

Tests:
  T1: Select a node → Cmd+C → clipboard populated (toast visible)
  T2: Cmd+V pastes at current selection → new nodes appear with new IDs
  T3: Pasted nodes have new UUIDs (not the old ones)
  T4: Tree structure preserved (parent-child relationships intact, IDs rewritten)
  T5: Cross-session: switch to other session → Cmd+V → paste succeeds in new session
  T6: Paste cleanup — delete pasted nodes to keep session clean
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
OTHER_SESSION_ID = "sess_3f6a7bc1-9174-486e-9343-913a0c84cae7"


def log(msg):
    print(f"[e2e-cp] {msg}", flush=True)


def step(title):
    print(f"\n=== {title} ===", flush=True)


def api_get(sid):
    r = urllib.request.urlopen(f'http://localhost:18901/api/sessions/{sid}').read()
    return json.loads(r.decode('utf-8'))


def api_delete_node(page: Page, sid: str, node_id: str, with_children: bool):
    page.evaluate(
        """async ({sid, nid, wc}) => {
            return new Promise((resolve) => {
                const ws = new WebSocket('ws://localhost:18901');
                ws.onopen = () => {
                    ws.send(JSON.stringify({
                        type: 'node:delete',
                        sessionId: sid,
                        nodeId: nid,
                        withChildren: wc,
                    }));
                };
                ws.onmessage = (ev) => {
                    const m = JSON.parse(ev.data);
                    if (m.type === 'node:delete:result') { ws.close(); resolve(m); }
                };
                setTimeout(() => resolve(null), 10000);
            });
        }""",
        {"sid": sid, "nid": node_id, "wc": with_children},
    )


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

        # ===== Setup: pick a small leaf-ish node for copy =====
        # Find any question node
        target_id = page.evaluate(
            """() => {
                const qs = document.querySelectorAll('.rf-chat--question');
                if (qs.length < 2) return null;
                // Use the 2nd question so it likely has a parent answer/question above
                return qs[1].closest('[data-id]').getAttribute('data-id');
            }"""
        )
        log(f"copy target (question node): {target_id}")
        if not target_id:
            log("ABORT: need at least 2 question nodes")
            return 1

        # Select it
        page.evaluate("(id) => document.querySelector(`[data-id='${id}']`)?.click()", target_id)
        time.sleep(0.4)

        # ===== T1: Cmd+C copies =====
        step("T1: Cmd+C copies to clipboard")
        before_count = len(api_get(SESSION_ID)['nodes'])
        log(f"session nodes before: {before_count}")

        page.keyboard.press('Control+c')
        time.sleep(0.4)

        # Check clipboard via error toast ("copy_ok") or via evaluating zustand state
        toasts = page.evaluate(
            "() => Array.from(document.querySelectorAll('.error-toast')).map(t => t.textContent)"
        )
        log(f"toasts after copy: {toasts}")
        has_copy_toast = any('복사됨' in t for t in toasts)
        results['T1_toast'] = has_copy_toast

        # ===== T2: Cmd+V pastes =====
        step("T2: Cmd+V pastes at selection")

        # Select a DIFFERENT node as paste parent (so we can tell pasted nodes apart)
        paste_parent_id = page.evaluate(
            """() => {
                const qs = document.querySelectorAll('.rf-chat--question');
                // Use first (different from target which was 2nd)
                return qs.length > 0 ? qs[0].closest('[data-id]').getAttribute('data-id') : null;
            }"""
        )
        log(f"paste parent: {paste_parent_id}")
        page.evaluate("(id) => document.querySelector(`[data-id='${id}']`)?.click()", paste_parent_id)
        time.sleep(0.3)

        page.keyboard.press('Control+v')
        time.sleep(1.5)

        after_count = len(api_get(SESSION_ID)['nodes'])
        delta = after_count - before_count
        log(f"session nodes after paste: {after_count} (delta {delta})")
        results['T2_count_up'] = delta >= 1

        # ===== T3: new IDs (not same as target_id) =====
        step("T3: pasted nodes have fresh IDs")
        session = api_get(SESSION_ID)
        new_nodes = [n for n in session['nodes'] if n.get('parentId') == paste_parent_id]
        log(f"nodes under paste_parent: {[n['id'] for n in new_nodes][:5]}")
        # Find the one that corresponds to our paste (text matches original target)
        orig = next((n for n in session['nodes'] if n['id'] == target_id), None)
        log(f"original target text: {orig.get('text', '')[:60]!r}" if orig else "ABORT")
        pasted_root = next(
            (n for n in new_nodes if n.get('text') == orig.get('text')),
            None,
        )
        log(f"pasted root: {pasted_root['id'] if pasted_root else 'None'}")
        results['T3_new_id'] = pasted_root is not None and pasted_root['id'] != target_id

        # ===== T4: tree structure preserved =====
        step("T4: tree structure preserved")
        if pasted_root:
            # Count descendants of original target_id
            def count_descendants(nodes, root_id):
                by_parent = {}
                for n in nodes:
                    pid = n.get('parentId')
                    if pid:
                        by_parent.setdefault(pid, []).append(n['id'])
                seen = {root_id}
                stack = [root_id]
                count = 0
                while stack:
                    cur = stack.pop()
                    for child in by_parent.get(cur, []):
                        if child in seen:
                            continue
                        seen.add(child)
                        stack.append(child)
                        count += 1
                return count

            orig_desc = count_descendants(session['nodes'], target_id)
            pasted_desc = count_descendants(session['nodes'], pasted_root['id'])
            log(f"original target descendants: {orig_desc}")
            log(f"pasted root descendants: {pasted_desc}")
            results['T4_structure'] = orig_desc == pasted_desc
        else:
            results['T4_structure'] = False

        # ===== CLEANUP within same session: delete pasted root with children =====
        step("CLEANUP: delete pasted subtree from current session")
        if pasted_root:
            api_delete_node(page, SESSION_ID, pasted_root['id'], True)
            time.sleep(0.8)
            final = len(api_get(SESSION_ID)['nodes'])
            log(f"after cleanup, session nodes: {final}")
            if final == before_count:
                log("✓ cleaned up")

        # ===== T5: cross-session paste =====
        step("T5: cross-session paste (switch sessions then paste)")
        other_before = len(api_get(OTHER_SESSION_ID)['nodes'])
        log(f"other session nodes before: {other_before}")

        # Switch to other session
        page.select_option('.topbar select', value=OTHER_SESSION_ID)
        time.sleep(1.5)

        # Clipboard should persist (it's client-side state)
        # Select root-ish area and paste without a parent selection
        page.evaluate("() => { document.querySelector('.react-flow__pane')?.click(); }")
        time.sleep(0.3)

        page.keyboard.press('Control+v')
        time.sleep(1.5)

        other_after = len(api_get(OTHER_SESSION_ID)['nodes'])
        log(f"other session nodes after paste: {other_after} (delta {other_after - other_before})")
        results['T5_cross'] = other_after > other_before

        # Cleanup other session
        if other_after > other_before:
            step("CLEANUP: delete pasted roots from other session")
            other_sess = api_get(OTHER_SESSION_ID)
            # Find new nodes (any with no parentId that weren't there before, or
            # find by text match to original target)
            target_orig = api_get(SESSION_ID)
            target_text = next((n['text'] for n in target_orig['nodes'] if n['id'] == target_id), None)
            roots_to_delete = [
                n['id'] for n in other_sess['nodes']
                if n.get('parentId') is None and n.get('text') == target_text
            ]
            log(f"pasted roots in other session: {roots_to_delete}")
            for rid in roots_to_delete:
                api_delete_node(page, OTHER_SESSION_ID, rid, True)
                time.sleep(0.4)
            final_other = len(api_get(OTHER_SESSION_ID)['nodes'])
            log(f"after cleanup, other session nodes: {final_other}")

        print("\n=== RESULTS ===", flush=True)
        for k, v in results.items():
            print(f"  {'PASS' if v else 'FAIL'}  {k}", flush=True)

        return 0 if all(results.values()) else 1


if __name__ == "__main__":
    sys.exit(main())
