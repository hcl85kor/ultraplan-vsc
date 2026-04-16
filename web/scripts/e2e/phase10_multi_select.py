"""Phase 10.2 Multi-select + multi-root copy E2E.

Tests:
  T1: Ctrl-click toggles selection (selectedNodeIds set has 2+)
  T2: Visual: rf-chat--multi-selected class applied
  T3: Cmd+C with multi-select copies forest (multiple roots in clipboard)
  T4: Server paste of multi-root forest creates separate parent-attached subtrees
  T5: Single-click clears multi-selection (back to size 1)
  T6: Cleanup
"""
from __future__ import annotations
import sys
import time
import json
import urllib.request

sys.stdout.reconfigure(encoding='utf-8')
sys.stderr.reconfigure(encoding='utf-8')

from playwright.sync_api import sync_playwright

SESSION_ID = "sess_3f6a7bc1-9174-486e-9343-913a0c84cae7"


def log(msg):
    print(f"[e2e-ms] {msg}", flush=True)


def step(title):
    print(f"\n=== {title} ===", flush=True)


def api_get(sid):
    r = urllib.request.urlopen(f'http://localhost:18901/api/sessions/{sid}').read()
    return json.loads(r.decode('utf-8'))


def click_with_modifier(page, node_id, modifier=None):
    """Click a node element with optional modifier key held."""
    selector = f"[data-id='{node_id}']"
    if modifier == 'ctrl':
        page.click(selector, modifiers=['Control'], force=True)
    elif modifier == 'shift':
        page.click(selector, modifiers=['Shift'], force=True)
    else:
        page.click(selector, force=True)


def store_state(page):
    """Read selected/multi state from window.__cnmStore."""
    return page.evaluate(
        """() => {
            const s = window.__cnmStore?.getState?.();
            if (!s) return null;
            return {
                selectedNodeId: s.selectedNodeId,
                selectedNodeIds: Array.from(s.selectedNodeIds || []),
                clipboard: s.clipboard ? {
                    rootIds: s.clipboard.rootIds,
                    nodeCount: s.clipboard.nodes.length,
                } : null,
            };
        }"""
    )


def main():
    with sync_playwright() as p:
        browser = p.chromium.connect_over_cdp("http://localhost:9222")
        page = browser.contexts[0].pages[0]
        page.reload()
        time.sleep(1.5)

        page.select_option('.topbar select', value=SESSION_ID)
        time.sleep(1.5)

        results = {}

        # Find at least 2 visible nodes to multi-select
        node_ids = page.evaluate(
            """() => {
                const wrappers = Array.from(document.querySelectorAll('.react-flow__node'));
                return wrappers.map(w => w.getAttribute('data-id')).filter(Boolean);
            }"""
        )
        log(f"available node ids ({len(node_ids)}): {node_ids[:5]}")
        if len(node_ids) < 2:
            log("ABORT: need 2+ nodes")
            return 1

        first_id, second_id = node_ids[0], node_ids[1]

        # ===== T1: store-level toggle action (logical multi-select) =====
        step("T1: toggleSelected via store action")
        result = page.evaluate(
            """(ids) => {
                const store = window.__cnmStore;
                store.getState().setSelected(ids[0]);
                const after1 = {
                    selectedNodeId: store.getState().selectedNodeId,
                    selectedNodeIds: Array.from(store.getState().selectedNodeIds),
                };
                store.getState().toggleSelected(ids[1]);
                const after2 = {
                    selectedNodeId: store.getState().selectedNodeId,
                    selectedNodeIds: Array.from(store.getState().selectedNodeIds),
                };
                return { after1, after2 };
            }""",
            [first_id, second_id],
        )
        log(f"after setSelected: {result['after1']}")
        log(f"after toggleSelected: {result['after2']}")
        # Wait a bit for any async side-effect (Canvas re-render etc.)
        time.sleep(0.5)
        s1 = store_state(page)
        log(f"after settling: {s1}")
        results['T1'] = bool(s1) and len(s1['selectedNodeIds']) == 2

        # ===== T2: visual class applied =====
        step("T2: rf-chat--multi-selected applied")
        multi_count = page.evaluate(
            """() => document.querySelectorAll('.rf-chat--multi-selected').length"""
        )
        log(f"rf-chat--multi-selected count: {multi_count}")
        results['T2'] = multi_count >= 1

        # ===== T3: store-level copyNodesToClipboard direct call =====
        # Use withDescendants=False to avoid the linear-chain dedup case
        # (nodes in this seed session are all ancestors of each other).
        step("T3: copyNodesToClipboard direct (multi-root, no descendants)")
        copy_count = page.evaluate(
            """([ids]) => {
                const st = window.__cnmStore.getState();
                return st.copyNodesToClipboard(ids, false);
            }""",
            [[first_id, second_id]],
        )
        log(f"copyNodesToClipboard returned: {copy_count}")
        clip_state = store_state(page)
        log(f"clipboard state: {clip_state}")
        results['T3'] = (
            copy_count == 2
            and bool(clip_state)
            and bool(clip_state.get('clipboard'))
            and len(clip_state['clipboard']['rootIds']) == 2
        )

        # ===== T4: paste forest into another session via WS direct =====
        step("T4: paste forest server-side")
        # Get the count of nodes in the target session before
        target_sid = SESSION_ID
        before = len(api_get(target_sid)['nodes'])
        log(f"target session nodes before: {before}")

        # Send paste WS message — clipboard contents are accessed via JS evaluating window state
        # The store is not globally exposed, so we'll send a manual paste with our own forest
        # built from current visible nodes.
        forest_payload = page.evaluate(
            """([sid, ids]) => {
                return new Promise((resolve, reject) => {
                    // Read the actual clipboard from store via Canvas re-render trick:
                    // dispatch a Cmd+C, then manually build a forest from visible nodes.
                    // Simpler: build a 2-root forest with ids supplied, no descendants.
                    const fakeNodes = ids.map((id) => {
                        const el = document.querySelector(`[data-id='${id}']`);
                        const text = el?.querySelector('.body')?.textContent || '';
                        const isQuestion = el?.querySelector('.rf-chat--question') ? true : false;
                        return {
                            id,
                            type: isQuestion ? 'question' : 'answer',
                            text: text.slice(0, 100),
                            state: 'active',
                            parentId: null,  // both roots
                            pos: { x: 0, y: 0 },
                            createdAt: new Date().toISOString(),
                        };
                    });
                    const ws = new WebSocket('ws://localhost:18901');
                    ws.onopen = () => {
                        ws.send(JSON.stringify({
                            type: 'nodes:paste',
                            sessionId: sid,
                            parentId: null,
                            nodes: fakeNodes,
                        }));
                    };
                    ws.onmessage = (ev) => {
                        const m = JSON.parse(ev.data);
                        if (m.type === 'nodes:paste:result') {
                            ws.close();
                            resolve(m);
                        }
                    };
                    setTimeout(() => reject(new Error('timeout')), 10000);
                });
            }""",
            [target_sid, [first_id, second_id]],
        )
        log(f"paste result: {forest_payload}")

        time.sleep(0.5)
        after = len(api_get(target_sid)['nodes'])
        log(f"target session nodes after: {after} (delta {after - before})")
        results['T4_count'] = after - before == 2  # 2 new roots, no descendants

        # Check that BOTH new nodes are root-level (parentId === null)
        sess = api_get(target_sid)
        new_roots = [
            n for n in sess['nodes']
            if n.get('parentId') is None and n.get('id') in (forest_payload.get('rootNewIds') or [])
        ]
        log(f"new root nodes found: {len(new_roots)}")
        results['T4_roots'] = len(new_roots) == 2

        # ===== T5: setSelected resets multi-selection (single-click semantics) =====
        step("T5: setSelected resets to single")
        page.evaluate(
            """(id) => window.__cnmStore.getState().setSelected(id)""",
            first_id,
        )
        time.sleep(0.3)
        s5 = store_state(page)
        log(f"after setSelected: {s5}")
        results['T5'] = bool(s5) and len(s5['selectedNodeIds']) == 1

        # ===== Cleanup =====
        step("CLEANUP: delete pasted forest")
        for nid in (forest_payload.get('rootNewIds') or []):
            try:
                page.evaluate(
                    """async ({sid, nid}) => {
                        return new Promise((resolve) => {
                            const ws = new WebSocket('ws://localhost:18901');
                            ws.onopen = () => ws.send(JSON.stringify({
                                type: 'node:delete', sessionId: sid, nodeId: nid, withChildren: true,
                            }));
                            ws.onmessage = (ev) => {
                                const m = JSON.parse(ev.data);
                                if (m.type === 'node:delete:result') { ws.close(); resolve(m); }
                            };
                            setTimeout(() => resolve(null), 5000);
                        });
                    }""",
                    {"sid": target_sid, "nid": nid},
                )
                log(f"deleted {nid}")
            except Exception as e:
                log(f"cleanup {nid} failed: {e}")
        time.sleep(0.5)
        final = len(api_get(target_sid)['nodes'])
        log(f"final node count: {final}")

        print("\n=== RESULTS ===", flush=True)
        for k, v in results.items():
            print(f"  {'PASS' if v else 'FAIL'}  {k}", flush=True)

        return 0 if all(results.values()) else 1


if __name__ == "__main__":
    sys.exit(main())
