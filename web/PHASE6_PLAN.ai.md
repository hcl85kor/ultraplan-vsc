## PHASE 6 PLAN (ai-lang, grep-safe)

> Cognitive Node Map — web/ Phase 6 Closure Sprint. Compressed English. See PHASE6_PLAN_ko.md for human doc.
> Written 2026-04-16. Predecessor: Phase 5 COMPLETE commit 71b230f.

---

### 0. Context

Phase 5 closeout commit (71b230f) was observed to already include complete implementations of phases 6.0 through 10.2 (per NOTES.md 2026-04-11 sections + 13 passing e2e scripts under `scripts/e2e/phase6_*.py`..`phase10_*.py`). The `PHASE 5 COMPLETE` section incorrectly listed phases 6.0–10.2 items as "Phase 6 candidates".

Phase 6 is redefined as **Closure Sprint**: finish the 3 real Phase 5 carryovers + write the missing doc artifacts.

---

### 1. Discovery Audit (performed 2026-04-16)

All 13 phase6–10 e2e scripts classify as **implemented + passing**:

  phase6_thinking_submenu.py     6/6 PASS   set:node:thinkingBudget + NodeContextMenu 🧠 submenu
  phase6_investigate.py          5/5 PASS   tools/investigate.ts (Haiku + read-only subset)
  phase6_pin_warmer.py           8/8 PASS   cache:warm WS + useCacheWarmer + 📌 toggle
  phase7_global_search.py        11/11 PASS SearchModal + search.ts (runSearch extracted)
  phase7_copy_paste.py           5/5 PASS   nodes:paste + clipboard state + Cmd+C/V
  phase7_session_search_tool.py  5/5 PASS   tools/sessionSearch.ts (READ_ONLY_TOOLS)
  phase8_export_import.py        14/14 PASS /api/sessions/:id/export + /import (JSON + MD)
  phase9_bundle_and_validation.py 9/9 PASS  /export-all + /import-bundle + validator
  phase9_branch_indicator.py     3/3 PASS   getSiblingIndex + .ctx-chain__sibling badge
  phase9_templates.py            7/7 PASS   localStorage cnm_templates_v1 + ⭐ button
  phase9_keybinds_editor.py      7/7 PASS   keybinds.ts + KeybindsModal.tsx
  phase10_auto_compress.py       6/6 PASS   compressWithHaiku + set:session:autoCompress
  phase10_multi_select.py        6/6 PASS   selectedNodeIds: Set + toggleSelected/selectRange

Real unimplemented carryovers:
  (a) session:deleted WS broadcast          →  6.0-A
  (b) client error log endpoint             →  6.0-B
  (c) Phase 5 UI manual E2E sweep           →  6.0-C
  (d) doc reconciliation                    →  6.1

---

### 2. Scope

IN (Phase 6):
  6.0-A  session:deleted WS broadcast
  6.0-B  POST /api/client-errors + store.pushError forwarding
  6.0-C  re-run 5 phase5_*.py e2e scripts via CDP Chrome
  6.1    PHASE6_PLAN.ai.md + _ko.md + NOTES.md ✅ PHASE 6 COMPLETE section

OUT (Phase 7+):
  Cmd+Shift+V Live reference (skipped per phase7 notes)
  MCP custom server support
  Workspace view
  Embedding-based semantic search
  Cache statistics UI / Claude noise detection

---

### 3. Implementation record (execution log, 2026-04-16)

#### 3.1 Phase 6.0-A — session:deleted WS broadcast (commit aa11715)

server/src/server.ts  app.delete handler:
  await removeSession(id)
  for (const ws of wss.clients) if (OPEN) sendJson(ws, {type:'session:deleted', sessionId})
  res.json({ok:true})

client/src/useWS.ts switch msg.type add:
  case 'session:deleted':
    if currentSession.id === deletedId → setSession(null) + pushError({code:'session_deleted', message:'현재 세션이 삭제되었습니다.'})

Probe: temp/probe_session_deleted.py
  POST /api/sessions → WS connect → DELETE → receive {type:'session:deleted', sessionId}
  → PASS

Risk R5 (WS on closed socket) addressed: readyState === OPEN guard matches existing sendJson pattern.

#### 3.2 Phase 6.0-B — client error log endpoint (commit b5e3302)

server/src/server.ts  add POST /api/client-errors:
  body {message, context?, stack?, url?, ts?}
  length-cap: message 2000, stack 4000, url 500, context 200
  logError({source:'client', ...}) → appends to errors.log
  res.status(204).end()

client/src/store.ts  pushError rewritten:
  pushError builds ErrorEntry → set errors
  if code !== 'ws_disconnected':
    fetch('/api/client-errors', {...}).catch(()=>{})  # fire-and-forget, never throws

Probe: curl POST → 204 → errors.log line with source:"client" + message
  → PASS

Risk R6 (feedback loop) addressed:
  (1) .catch swallows fetch failures
  (2) ws_disconnected filter prevents infinite retry when server is down
  (3) server-side length cap prevents OOM

#### 3.3 Phase 6.0-C — Phase 5 E2E sweep (no commit)

CDP Chromium launched on port 9222 via actual Google Chrome 147.
5 Playwright scripts re-run against current commit:

  phase5_1_ui.py              PASS  (F6 ✅ F1_menu ✅ F1_label ✅)
  phase5_1_ask.py             PASS  (Haiku override triggers runtime ask, new nodes appear)
  phase5_2_thinking.py        PASS  (6/6 — visible/toggle/budget/badge/panel/no_error)
  phase5_2_strict_followup.py PASS  (follow-up w/ thinking ON — signature preserved)
  phase5_3_session_crud.py    PASS  (7/7 — create/autoselect/api/ui/sort/deleted/cleared)

Total: 26 sub-tests PASS, 0 FAIL.

CDP chrome.exe kept alive at temp/chrome-cdp user-data-dir for reuse.

#### 3.4 Phase 6.1 — Documentation

  PHASE6_PLAN.ai.md  (this file)
  PHASE6_PLAN_ko.md  (Korean summary)
  NOTES.md           append ## ✅ PHASE 6 COMPLETE section

---

### 4. Risk register (applied)

  R1  tsx watch silent reload (4-S #1)   → manual server restart performed after each server edit (6.0-A, 6.0-B)
  R2  tsc pass ≠ done (4-S #13)          → real-env probe (WS recv + HTTP 204 + errors.log tail) per sub-phase
  R3  risks as deferred items (4-S #14)  → each risk mapped to mitigation in §3
  R4  dual-doc gap (4-S #15)             → §3.4 requires both .ai.md and _ko.md
  R5  WS on closed socket                → readyState guard in loop
  R6  error log feedback loop            → .catch + ws_disconnected filter + length cap
  R7  delete vs active ask race          → existing activeAborts handled (no change needed)
  R8  historyBuilder thinking regression → Phase 6 touches zero historyBuilder lines; phase5_2_strict_followup re-passed
  R9  stale NOTES misleads future phase  → NOTES append explicitly corrects Phase 5 backlog

---

### 5. Execution checkpoints (all ✅)

6.0-A
  [x] server.ts app.delete broadcasts session:deleted with readyState guard
  [x] useWS.ts case 'session:deleted' clears currentSession + pushError
  [x] tsc --noEmit server + client pass
  [x] manual server restart (killed + spawned fresh)
  [x] probe_session_deleted.py PASS
  [x] phase5_3_session_crud.py T3_deleted + T3_cleared PASS (covered in 6.0-C)
  [x] commit aa11715

6.0-B
  [x] POST /api/client-errors handler (length caps)
  [x] store.pushError fetch forwarding (ws_disconnected filter, .catch)
  [x] tsc --noEmit pass
  [x] manual server restart
  [x] curl probe → 204 + errors.log line with source:"client"
  [x] ws_disconnected does NOT appear in errors.log (filter verified by grep)
  [x] commit b5e3302

6.0-C
  [x] stack running: server 18901, Vite 5173
  [x] CDP Chrome on 9222 (user Chrome 147.0.7727.56)
  [x] 5 phase5_*.py scripts → 26/26 PASS
  [x] no commit (verification only)

6.1
  [x] PHASE6_PLAN.ai.md written (this file)
  [ ] PHASE6_PLAN_ko.md written
  [ ] NOTES.md ✅ PHASE 6 COMPLETE appended with explicit Phase 5 backlog correction
  [ ] commit "web: Phase 6.1 — plan docs + NOTES.md reconciliation"

---

### 6. Deferred / open

  Phase 7+ candidates: Live reference (re-evaluate), MCP custom servers, workspace view,
                       embedding semantic search, cache stats UI, Claude noise detection
  errors.log rotation: defer until growth observed
  PII in client-error url: not stripped (app is local-only, URL has no secrets)
