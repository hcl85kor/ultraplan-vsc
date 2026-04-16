"""Phase 6.2 Pin + Cache Warmer E2E.

Tests:
  T1: NodeContextMenu shows 📌 pin toggle
  T2: Click pin → node.pinned === true persisted on disk + 📌 badge appears
  T3: Directly invoke cache:warm via WebSocket → server logs a warm call +
      lastUsage reflects cache_read bump
  T4: Unpin removes badge and blocks future warms
  T5: Stress: Unpinned node → warm returns 'not_pinned' skip
"""
from __future__ import annotations
import sys
import time
import json
import asyncio
import urllib.request

sys.stdout.reconfigure(encoding='utf-8')
sys.stderr.reconfigure(encoding='utf-8')

from playwright.sync_api import sync_playwright, Page

SESSION_ID = "sess_59a6a92f-4cc5-4a10-a1b2-963c6f62f579"


def log(msg):
    print(f"[e2e-pin] {msg}", flush=True)


def step(title):
    print(f"\n=== {title} ===", flush=True)


def api_get_session():
    r = urllib.request.urlopen(f'http://localhost:18901/api/sessions/{SESSION_ID}').read()
    return json.loads(r.decode('utf-8'))


def right_click_node(page: Page, node_id: str):
    page.evaluate(
        """(id) => {
            const el = document.querySelector(`[data-id='${id}']`);
            if (!el) return;
            el.scrollIntoView({block:'center', inline:'center'});
            const rect = el.getBoundingClientRect();
            el.dispatchEvent(new MouseEvent('contextmenu', {
                bubbles: true,
                clientX: rect.left + rect.width/2,
                clientY: rect.top + rect.height/2,
                button: 2,
            }));
        }""",
        node_id,
    )


def ws_send(page: Page, msg: dict) -> None:
    """Send a message over the existing client WebSocket via page context."""
    page.evaluate(
        """(json) => {
            // The client's useWS stores the ws in a ref, not accessible from outside.
            // Instead, open a throwaway WS. Same origin, cheap.
            return new Promise((resolve, reject) => {
                const ws = new WebSocket('ws://localhost:18901');
                ws.onopen = () => { ws.send(json); };
                ws.onmessage = (ev) => {
                    try {
                        const parsed = JSON.parse(ev.data);
                        if (parsed.type === 'cache:warm:result') {
                            ws.close();
                            resolve(parsed);
                        }
                    } catch {}
                };
                ws.onerror = (e) => { reject(new Error('ws error')); };
                setTimeout(() => { try { ws.close(); } catch {}; reject(new Error('timeout')); }, 15000);
            });
        }""",
        json.dumps(msg),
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

        # Pick a question node (any non-archived)
        target_id = page.evaluate(
            """() => {
                const q = document.querySelector('.rf-chat--question');
                return q ? q.closest('[data-id]').getAttribute('data-id') : null;
            }"""
        )
        log(f"target node: {target_id}")
        if not target_id:
            log("ABORT: no question node")
            return 1

        # ===== T1: pin toggle visible =====
        step("T1: 📌 pin toggle in context menu")
        right_click_node(page, target_id)
        time.sleep(0.3)

        btns = page.evaluate(
            "() => Array.from(document.querySelectorAll('.ctx-menu button')).map(b => b.textContent)"
        )
        log(f"menu items: {btns}")
        has_pin = any('📌' in b for b in btns)
        results['T1'] = has_pin

        # ===== T2: click pin → persist =====
        step("T2: click pin → persist")
        page.evaluate("""() => {
            const btns = document.querySelectorAll('.ctx-menu button');
            for (const b of btns) {
                if (b.textContent.includes('📌') && b.textContent.includes('고정')) {
                    b.click();
                    return;
                }
            }
        }""")
        time.sleep(0.8)

        session = api_get_session()
        node = next((n for n in session['nodes'] if n['id'] == target_id), None)
        log(f"node.pinned on disk: {node.get('pinned') if node else None}")
        results['T2_disk'] = bool(node and node.get('pinned'))

        # Check DOM badge
        has_badge = page.evaluate(
            """(id) => {
                const wrap = document.querySelector(`[data-id='${id}']`);
                return !!wrap?.querySelector('.rf-chat-badge--pinned');
            }""",
            target_id,
        )
        log(f"📌 badge in DOM: {has_badge}")
        results['T2_badge'] = has_badge

        # ===== T3: invoke cache:warm directly =====
        step("T3: invoke cache:warm → check usage")
        result = page.evaluate(
            """async ({sid, nid}) => {
                return new Promise((resolve, reject) => {
                    const ws = new WebSocket('ws://localhost:18901');
                    ws.onopen = () => {
                        ws.send(JSON.stringify({
                            type: 'cache:warm',
                            sessionId: sid,
                            nodeId: nid,
                        }));
                    };
                    ws.onmessage = (ev) => {
                        const m = JSON.parse(ev.data);
                        if (m.type === 'cache:warm:result') {
                            ws.close();
                            resolve(m);
                        }
                    };
                    ws.onerror = () => reject(new Error('ws error'));
                    setTimeout(() => reject(new Error('timeout')), 20000);
                });
            }""",
            {"sid": SESSION_ID, "nid": target_id},
        )
        log(f"warm result: {json.dumps(result, indent=2)[:500]}")
        results['T3_responded'] = bool(result and result.get('type') == 'cache:warm:result')
        results['T3_has_usage'] = 'usage' in (result or {})
        if result and result.get('usage'):
            usage = result['usage']
            cache_read = usage.get('cache_read_input_tokens', 0)
            log(f"cache_read: {cache_read}, fresh: {usage.get('input_tokens')}, create: {usage.get('cache_creation_input_tokens')}")
            # We expect cache_read > 0 since we've already had asks against this session
            results['T3_cache_read'] = cache_read > 0

        # ===== T4: unpin blocks future warm =====
        step("T4: unpin → blocks warm")
        right_click_node(page, target_id)
        time.sleep(0.3)
        page.evaluate("""() => {
            const btns = document.querySelectorAll('.ctx-menu button');
            for (const b of btns) {
                if (b.textContent.includes('📌') && b.textContent.includes('해제')) {
                    b.click();
                    return;
                }
            }
        }""")
        time.sleep(0.8)

        session2 = api_get_session()
        node2 = next((n for n in session2['nodes'] if n['id'] == target_id), None)
        log(f"after unpin, node.pinned: {node2.get('pinned')}")
        results['T4_unpinned'] = not node2.get('pinned')

        # Verify warm now returns skipped='not_pinned'
        result2 = page.evaluate(
            """async ({sid, nid}) => {
                return new Promise((resolve, reject) => {
                    const ws = new WebSocket('ws://localhost:18901');
                    ws.onopen = () => {
                        ws.send(JSON.stringify({
                            type: 'cache:warm',
                            sessionId: sid,
                            nodeId: nid,
                        }));
                    };
                    ws.onmessage = (ev) => {
                        const m = JSON.parse(ev.data);
                        if (m.type === 'cache:warm:result') {
                            ws.close();
                            resolve(m);
                        }
                    };
                    setTimeout(() => reject(new Error('timeout')), 10000);
                });
            }""",
            {"sid": SESSION_ID, "nid": target_id},
        )
        log(f"warm after unpin: {result2}")
        results['T5_skipped'] = result2.get('skipped') == 'not_pinned'

        print("\n=== RESULTS ===", flush=True)
        for k, v in results.items():
            print(f"  {'PASS' if v else 'FAIL'}  {k}", flush=True)

        return 0 if all(results.values()) else 1


if __name__ == "__main__":
    sys.exit(main())
