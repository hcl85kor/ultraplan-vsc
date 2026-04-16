"""Phase 8.1 Session Export/Import E2E.

Tests:
  T1: GET /api/sessions/:id/export?format=json returns full session JSON
  T2: GET /api/sessions/:id/export?format=markdown returns readable markdown
      with headings, session meta, and no thinking blocks
  T3: POST /api/sessions/import accepts a JSON payload → creates new session
      with new session id + new node ids + preserved tree structure
  T4: Imported session's node count matches original
  T5: Imported session name has "(imported)" suffix
  T6: Cleanup: delete the imported session
"""
from __future__ import annotations
import sys
import json
import urllib.request
import urllib.error

sys.stdout.reconfigure(encoding='utf-8')
sys.stderr.reconfigure(encoding='utf-8')

SOURCE_SESSION_ID = "sess_3f6a7bc1-9174-486e-9343-913a0c84cae7"  # small e2e-test session


def log(msg):
    print(f"[e2e-io] {msg}", flush=True)


def step(title):
    print(f"\n=== {title} ===", flush=True)


def api_get(path):
    r = urllib.request.urlopen(f'http://localhost:18901{path}')
    return r.read(), dict(r.headers)


def api_post_json(path, payload):
    req = urllib.request.Request(
        f'http://localhost:18901{path}',
        data=json.dumps(payload).encode('utf-8'),
        headers={'content-type': 'application/json'},
        method='POST',
    )
    r = urllib.request.urlopen(req)
    return json.loads(r.read().decode('utf-8'))


def api_delete(path):
    req = urllib.request.Request(f'http://localhost:18901{path}', method='DELETE')
    return urllib.request.urlopen(req).read()


def main():
    results = {}

    # ===== T1: JSON export =====
    step("T1: JSON export")
    raw, headers = api_get(f'/api/sessions/{SOURCE_SESSION_ID}/export?format=json')
    log(f"Content-Type: {headers.get('Content-Type')}")
    log(f"Content-Disposition: {headers.get('Content-Disposition')}")
    try:
        session = json.loads(raw.decode('utf-8'))
    except Exception as e:
        log(f"FAIL parse: {e}")
        return 1

    log(f"session id: {session['id']}")
    log(f"session name: {session['name']}")
    log(f"node count: {len(session['nodes'])}")
    orig_node_count = len(session['nodes'])
    orig_name = session['name']
    orig_id = session['id']

    results['T1_json_parse'] = session['id'] == SOURCE_SESSION_ID
    results['T1_nodes_present'] = orig_node_count > 0
    results['T1_content_type'] = 'application/json' in (headers.get('Content-Type') or '')
    results['T1_attachment'] = 'attachment' in (headers.get('Content-Disposition') or '')

    # ===== T2: Markdown export =====
    step("T2: Markdown export")
    md_raw, md_headers = api_get(f'/api/sessions/{SOURCE_SESSION_ID}/export?format=markdown')
    md_text = md_raw.decode('utf-8')
    log(f"Content-Type: {md_headers.get('Content-Type')}")
    log(f"markdown length: {len(md_text)}")
    log(f"first 500 chars:\n{md_text[:500]}")

    results['T2_md_content_type'] = 'text/markdown' in (md_headers.get('Content-Type') or '')
    results['T2_has_title'] = md_text.startswith('# ')
    results['T2_has_session_meta'] = '- session id:' in md_text
    # Should NOT contain raw thinking block markers
    results['T2_no_raw_thinking'] = '"type":"thinking"' not in md_text
    # Should have Q/A headings
    results['T2_has_qa'] = '🧑 Q' in md_text or '🤖 A' in md_text

    # ===== T3 + T4: Import the session back =====
    step("T3+T4: import from JSON")
    imported = api_post_json('/api/sessions/import', session)
    log(f"imported session id: {imported['id']}")
    log(f"imported name: {imported['name']}")
    log(f"imported node count: {len(imported['nodes'])}")

    results['T3_new_id'] = imported['id'] != orig_id and imported['id'].startswith('sess_')
    results['T3_new_node_ids'] = all(
        n['id'] != orig_node['id']
        for n, orig_node in zip(imported['nodes'], session['nodes'])
        if n['id']
    )
    results['T4_node_count'] = len(imported['nodes']) == orig_node_count

    # ===== T5: name suffix =====
    step("T5: imported name has (imported) suffix")
    has_suffix = '(imported)' in imported['name']
    log(f"imported name: {imported['name']!r}, has suffix: {has_suffix}")
    results['T5_suffix'] = has_suffix

    # Parent relationships preserved
    orig_with_parents = [n for n in session['nodes'] if n.get('parentId')]
    new_with_parents = [n for n in imported['nodes'] if n.get('parentId')]
    log(f"parent relationships: orig={len(orig_with_parents)}, new={len(new_with_parents)}")
    results['T5_tree_preserved'] = len(orig_with_parents) == len(new_with_parents)

    # ===== Cleanup =====
    step("CLEANUP: delete imported session")
    try:
        api_delete(f'/api/sessions/{imported["id"]}')
        log(f"deleted {imported['id']}")
    except Exception as e:
        log(f"cleanup failed: {e}")

    print("\n=== RESULTS ===", flush=True)
    for k, v in results.items():
        print(f"  {'PASS' if v else 'FAIL'}  {k}", flush=True)

    return 0 if all(results.values()) else 1


if __name__ == "__main__":
    sys.exit(main())
