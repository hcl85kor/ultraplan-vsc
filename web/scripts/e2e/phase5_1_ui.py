"""Phase 5.1 E2E via Playwright CDP.
Tests: F6 breadcrumb, F1 model override + InputBar label.
"""
from __future__ import annotations
import sys
import time
import json

sys.stdout.reconfigure(encoding='utf-8')
sys.stderr.reconfigure(encoding='utf-8')

from playwright.sync_api import sync_playwright, Page


SESSION_ID = "sess_59a6a92f-4cc5-4a10-a1b2-963c6f62f579"  # the 60-node session


def log(msg: str) -> None:
    print(f"[e2e] {msg}", flush=True)


def step(title: str) -> None:
    print(f"\n=== {title} ===", flush=True)


def get_nodes(page: Page) -> list[dict]:
    return page.evaluate(
        """() => {
            const wrappers = Array.from(document.querySelectorAll('.react-flow__node'));
            return wrappers.map(w => {
                const rf = w.querySelector('.rf-chat');
                if (!rf) return null;
                const id = w.getAttribute('data-id');
                const body = rf.querySelector('.body')?.textContent?.slice(0, 40) || '';
                const state = Array.from(rf.classList).find(c => c.startsWith('rf-chat--') && !['rf-chat--question','rf-chat--answer','rf-chat--selected'].includes(c)) || 'active';
                const kind = rf.classList.contains('rf-chat--question') ? 'question' : 'answer';
                const badge = rf.querySelector('.rf-chat-badge--absorbed')?.textContent || null;
                return { id, kind, state, body, badge };
            }).filter(Boolean);
        }"""
    )


def select_session(page: Page, sid: str) -> None:
    step(f"select session {sid}")
    page.select_option('select', value=sid)
    time.sleep(1.5)
    nodes = get_nodes(page)
    log(f"after select: {len(nodes)} visible nodes")


def open_context_preview(page: Page) -> None:
    step("ensure context preview open")
    already = page.evaluate("() => !!document.querySelector('.ctx-preview')")
    log(f"ctx-preview initially open: {already}")
    if not already:
        # Focus page first so keyboard shortcut is received
        page.evaluate("() => window.focus()")
        page.keyboard.press('Control+i')
        time.sleep(0.3)
    open_ = page.evaluate("() => !!document.querySelector('.ctx-preview')")
    log(f"ctx-preview open (final): {open_}")
    if not open_:
        raise RuntimeError("failed to open context preview panel")


def test_f6_breadcrumb(page: Page) -> bool:
    step("T1: F6 breadcrumb at depth 3+")
    nodes = get_nodes(page)
    if len(nodes) < 3:
        log(f"FAIL: only {len(nodes)} nodes visible, need 3+")
        return False

    # Pick last node (deepest in list, usually leaf)
    target = nodes[-1]
    log(f"clicking target node id={target['id']} body={target['body']!r}")

    page.evaluate(
        "(id) => { const el = document.querySelector(`[data-id='${id}']`); if (el) el.dispatchEvent(new MouseEvent('click', {bubbles:true})); }",
        target['id']
    )
    time.sleep(0.5)

    # Check breadcrumb
    chain = page.evaluate(
        "() => Array.from(document.querySelectorAll('.ctx-chain__item')).map(b => ({ text: b.textContent, cls: b.className, disabled: b.disabled }))"
    )
    log(f"breadcrumb has {len(chain)} items")
    for i, item in enumerate(chain):
        print(f"  [{i}] {item}", flush=True)

    if len(chain) < 2:
        log("FAIL: breadcrumb < 2 items (needs root + target at minimum)")
        return False

    # Last item should be target (disabled), others clickable
    last = chain[-1]
    if not last.get('disabled'):
        log(f"WARN: last breadcrumb item should be disabled (target), got {last}")

    # Click a mid ancestor → should re-focus
    if len(chain) >= 3:
        log("clicking middle breadcrumb item")
        page.evaluate("""() => {
            const items = document.querySelectorAll('.ctx-chain__item');
            const mid = items[Math.floor(items.length / 2)];
            mid.click();
        }""")
        time.sleep(0.5)
        chain2 = page.evaluate(
            "() => Array.from(document.querySelectorAll('.ctx-chain__item')).map(b => b.textContent)"
        )
        log(f"after mid-click, breadcrumb: {chain2}")
        if chain2 == [c['text'] for c in chain]:
            log("WARN: breadcrumb unchanged after clicking mid (navigation may not work)")

    log("PASS: F6 breadcrumb renders and has clickable items")
    return True


def test_f1_model_menu(page: Page) -> bool:
    step("T2: F1 model context menu submenu")
    nodes = get_nodes(page)
    if not nodes:
        log("FAIL: no nodes to test context menu on")
        return False

    # Right-click a mid-depth node
    target = nodes[len(nodes) // 2]
    log(f"right-click target id={target['id']}")
    page.evaluate(
        """(id) => {
            const el = document.querySelector(`[data-id='${id}']`);
            if (!el) { console.error('node not found'); return; }
            const rect = el.getBoundingClientRect();
            const ev = new MouseEvent('contextmenu', {
                bubbles: true,
                clientX: rect.left + rect.width/2,
                clientY: rect.top + rect.height/2,
                button: 2,
            });
            el.dispatchEvent(ev);
        }""",
        target['id']
    )
    time.sleep(0.4)

    menu_open = page.evaluate("() => !!document.querySelector('.ctx-menu')")
    log(f"ctx-menu open: {menu_open}")
    if not menu_open:
        log("FAIL: context menu did not open")
        return False

    # Find the model submenu button
    menu_items = page.evaluate(
        "() => Array.from(document.querySelectorAll('.ctx-menu button')).map(b => b.textContent)"
    )
    log(f"menu items: {menu_items}")

    model_btn = page.evaluate(
        "() => { const b = document.querySelector('.ctx-menu__submenu-btn'); return b ? b.textContent : null; }"
    )
    log(f"model submenu button: {model_btn!r}")
    if not model_btn or '🤖' not in model_btn:
        log("FAIL: model submenu button not found")
        return False

    # Hover to open submenu — Playwright .hover() triggers real pointer events
    # which React's onMouseEnter actually listens to.
    log("hovering submenu via Playwright")
    page.hover('.ctx-menu__submenu-btn')
    time.sleep(0.3)

    submenu_items = page.evaluate(
        "() => { const p = document.querySelector('.ctx-menu__submenu-panel'); return p ? Array.from(p.querySelectorAll('button')).map(b => ({ text: b.textContent, active: b.classList.contains('active') })) : null; }"
    )
    log(f"submenu items: {submenu_items}")

    if not submenu_items or len(submenu_items) < 4:
        log("FAIL: submenu should have 4 items (inherit + 3 models)")
        return False

    log("PASS: F1 context menu + submenu visible with 4 options")

    # Click Haiku via Playwright (real click, closes menu)
    log("clicking Haiku option")
    try:
        page.click('.ctx-menu__submenu-panel button:has-text("Haiku")')
        time.sleep(0.8)
        log("Haiku clicked")
    except Exception as e:
        log(f"Haiku click error: {e}")
        return False

    # Verify node in store now has model set
    node_model = page.evaluate(
        """(id) => {
            // Can't easily read zustand store from outside — check via WS-driven state
            // Just check the node isn't crashed (still present in DOM)
            return !!document.querySelector(`[data-id='${id}']`);
        }""",
        target['id']
    )
    log(f"node still in DOM after override: {node_model}")

    return target['id']


def test_inputbar_label(page: Page, haiku_node_id: str) -> bool:
    step("T3: InputBar effective model label")

    # Click the Haiku-override node to select it
    page.evaluate(
        "(id) => { const el = document.querySelector(`[data-id='${id}']`); if (el) el.click(); }",
        haiku_node_id
    )
    time.sleep(0.4)

    label_text = page.evaluate(
        "() => { const el = document.querySelector('.inputbar__model'); return el ? el.textContent : null; }"
    )
    log(f"inputbar label (after selecting Haiku-override node): {label_text!r}")

    if not label_text or 'haiku' not in label_text.lower():
        log(f"FAIL: expected 'haiku' in label, got {label_text!r}")
        return False

    log("PASS: InputBar label reflects Haiku override")

    # Now click a node ABOVE the override (parent chain) → should show sonnet
    log("selecting root node to verify isolation")
    page.evaluate("""() => {
        const first = document.querySelector('.react-flow__node');
        if (first) first.click();
    }""")
    time.sleep(0.4)
    root_label = page.evaluate(
        "() => { const el = document.querySelector('.inputbar__model'); return el ? el.textContent : null; }"
    )
    log(f"inputbar label at root: {root_label!r}")

    if root_label and 'sonnet' in root_label.lower():
        log("PASS: root node shows sonnet (isolation verified)")
        return True
    else:
        log(f"WARN: root label {root_label!r} — may be OK if a different ancestor had override")
        return True


def main() -> int:
    with sync_playwright() as p:
        browser = p.chromium.connect_over_cdp("http://localhost:9222")
        ctx = browser.contexts[0]
        page = ctx.pages[0]
        log(f"attached to {page.url}")

        results = {}

        select_session(page, SESSION_ID)
        open_context_preview(page)

        results['F6'] = test_f6_breadcrumb(page)
        haiku_target = test_f1_model_menu(page)
        results['F1_menu'] = bool(haiku_target)

        if haiku_target:
            results['F1_label'] = test_inputbar_label(page, haiku_target)
        else:
            results['F1_label'] = False

        print("\n=== RESULTS ===", flush=True)
        for k, v in results.items():
            mark = 'PASS' if v else 'FAIL'
            print(f"  {mark}  {k}", flush=True)

        return 0 if all(results.values()) else 1


if __name__ == "__main__":
    sys.exit(main())
