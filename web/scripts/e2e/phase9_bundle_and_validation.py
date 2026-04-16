"""Phase 9.1 + 9.2 E2E.

9.1: JSON bundle export/import
9.2: Import payload validation (reject malformed)

Tests:
  T1: GET /api/sessions/export-all returns bundle JSON
  T2: Bundle has { version, exportedAt, sessionCount, sessions[] }
  T3: POST /api/sessions/import-bundle with the same bundle creates N new sessions
  T4: Each imported session has "(imported)" suffix
  T5: Validation — POST /api/sessions/import with {} (no nodes) → 400
  T6: Validation — POST with orphan parentId → 400
  T7: Validation — POST with invalid state → 400
  T8: Cleanup: delete imported sessions
"""
from __future__ import annotations
import sys
import json
import urllib.request
import urllib.error

sys.stdout.reconfigure(encoding='utf-8')
sys.stderr.reconfigure(encoding='utf-8')


def log(msg):
    print(f"[e2e-bv] {msg}", flush=True)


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
    try:
        r = urllib.request.urlopen(req)
        return r.status, json.loads(r.read().decode('utf-8'))
    except urllib.error.HTTPError as e:
        body = e.read().decode('utf-8')
        try:
            body = json.loads(body)
        except Exception:
            pass
        return e.code, body


def api_delete(path):
    req = urllib.request.Request(f'http://localhost:18901{path}', method='DELETE')
    return urllib.request.urlopen(req).read()


def main():
    results = {}

    # ===== T1+T2: bundle export =====
    step("T1+T2: GET /api/sessions/export-all")
    raw, headers = api_get('/api/sessions/export-all')
    bundle = json.loads(raw.decode('utf-8'))
    log(f"Content-Type: {headers.get('Content-Type')}")
    log(f"Content-Disposition: {headers.get('Content-Disposition')}")
    log(f"bundle keys: {list(bundle.keys())}")
    log(f"version: {bundle.get('version')}")
    log(f"sessionCount: {bundle.get('sessionCount')}")

    results['T1_content_type'] = 'application/json' in (headers.get('Content-Type') or '')
    results['T1_attachment'] = 'attachment' in (headers.get('Content-Disposition') or '')
    results['T2_shape'] = (
        bundle.get('version') == 1
        and isinstance(bundle.get('exportedAt'), str)
        and isinstance(bundle.get('sessions'), list)
        and bundle.get('sessionCount') == len(bundle['sessions'])
    )

    original_count_before_import = bundle['sessionCount']

    # ===== T3+T4: import-bundle =====
    step("T3+T4: POST /api/sessions/import-bundle")
    status, resp = api_post_json('/api/sessions/import-bundle', bundle)
    log(f"response: {resp}")
    results['T3_status'] = status == 200
    results['T3_count'] = resp.get('count') == original_count_before_import

    imported_ids = [s['id'] for s in resp.get('sessions', [])]
    imported_names = [s['name'] for s in resp.get('sessions', [])]
    log(f"imported ids: {imported_ids}")
    log(f"imported names: {imported_names}")
    results['T4_suffix'] = all('(imported)' in n for n in imported_names)

    # ===== T5-T7: validation =====
    step("T5: POST import with {} → 400")
    status, resp = api_post_json('/api/sessions/import', {})
    log(f"status={status}, resp={resp}")
    results['T5_reject_empty'] = status == 400 and 'nodes' in str(resp).lower()

    step("T6: POST import with orphan parentId → 400")
    bad_payload = {
        'id': 'sess_fake',
        'name': 'bad',
        'cwd': '.',
        'permMode': 'default',
        'model': 'claude-sonnet-4-6',
        'nodes': [
            {
                'id': 'q_x',
                'type': 'question',
                'text': 'hi',
                'state': 'active',
                'parentId': 'q_GHOST',  # orphan
                'pos': {'x': 0, 'y': 0},
                'createdAt': '2026-04-11T00:00:00Z',
            },
        ],
        'edges': [],
        'createdAt': '2026-04-11T00:00:00Z',
        'updatedAt': '2026-04-11T00:00:00Z',
    }
    status, resp = api_post_json('/api/sessions/import', bad_payload)
    log(f"status={status}, resp={resp}")
    results['T6_reject_orphan'] = status == 400 and 'orphan' in str(resp).lower()

    step("T7: POST import with invalid state → 400")
    bad2 = {
        'id': 'sess_fake',
        'name': 'bad',
        'cwd': '.',
        'permMode': 'default',
        'model': 'claude-sonnet-4-6',
        'nodes': [
            {
                'id': 'q_x',
                'type': 'question',
                'text': 'hi',
                'state': 'INVALID_STATE',
                'parentId': None,
                'pos': {'x': 0, 'y': 0},
                'createdAt': '2026-04-11T00:00:00Z',
            },
        ],
        'edges': [],
        'createdAt': '2026-04-11T00:00:00Z',
        'updatedAt': '2026-04-11T00:00:00Z',
    }
    status, resp = api_post_json('/api/sessions/import', bad2)
    log(f"status={status}, resp={resp}")
    results['T7_reject_state'] = status == 400 and 'state' in str(resp).lower()

    # ===== Cleanup =====
    step("CLEANUP: delete imported sessions")
    for sid in imported_ids:
        try:
            api_delete(f'/api/sessions/{sid}')
            log(f"deleted {sid}")
        except Exception as e:
            log(f"cleanup {sid} failed: {e}")

    print("\n=== RESULTS ===", flush=True)
    for k, v in results.items():
        print(f"  {'PASS' if v else 'FAIL'}  {k}", flush=True)

    return 0 if all(results.values()) else 1


if __name__ == "__main__":
    sys.exit(main())
