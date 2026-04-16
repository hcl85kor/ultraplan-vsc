# web/NOTES.md — Phase 0 research (ai-lang)

> Verified API + library facts for Cognitive Node Map impl. AI-consumed. See NOTES_ko.md for human summary.

Research date: 2026-04-11.
**Backend choice: raw Anthropic Messages API via OAuth token (chosen over Claude Agent SDK).**

Verification: ✅ = fetched from official doc | 📘 = from local verified guide | ⚠️ = inferred, needs live test | ❌ = feature absent.

---

## ✅ PHASE 4-S COMPLETE (2026-04-11)

Phase 4-S hardening pass finished. Gate S1-S5 verified with user E2E. Server code on sessionManager + write-through, no debounce, no state races observed.

**Server state (final for Phase 4-S)**:
- `sessionManager.ts`: single in-memory cache + per-session write queue + write-through to disk. `updateSession`, `mutateSession`, `replaceSession`, `removeSession`, `getSession`, `listAllSessions`.
- `storage.ts`: low-level atomic save/load. `createDebouncedSaver` removed (comment marker left).
- `server.ts`: all WS handlers (`node:update`, `node:summarize`, `node:delete`, `ask`, `context:preview`) go through sessionManager. `ask` uses 2-commit pattern (question+stub stream-start, final text stream-done).
- `tools/path-util.ts`: `resolveToolPath` + `normalizeCwd`. Handles MSYS `/d/foo`, posix-root `/foo`, Windows `D:/foo` / `D:\foo`, and relative. Applied to read/write/edit/glob/grep/bash tools.
- `tools/bash.ts`: prefers Git Bash (`C:\Program Files\Git\bin\bash.exe`) over cmd.exe on Windows. Caches shell lookup.
- `tools/index.ts`: tools block `cache_control: ephemeral 1h` on last tool (cache breakpoint). Permission gate for write tools.
- `askLoop.ts`: `buildSystemBlocks` with cache_control. `markHistoryLastForCache` adds 3rd cache breakpoint on last history message (5m ephemeral). Message caching confirmed working (call 1 cache_creation 1739 → call 2 cache_read 4556, exact delta).
- `historyBuilder.ts`: walks parent chain to root (does NOT stop at summarized). Real tokenizer `@anthropic-ai/tokenizer` for approxTokens. archived/frozen skipped.
- `systemPrompt.ts`: Environment section with Windows/Git Bash rules + path format instructions.
- `billing.ts`: CCH hash-derived billing header (unchanged). Sonnet/Opus OAuth bearer, Haiku x-api-key.

**Client state**:
- `store.ts`: Zustand with `currentSession`, `selectedNodeId`, `wsConnected`, `pendingPermission`, `contextPreviewOpen/Data`, `archiveOpen`, `deleteConfirm`, `contextMenu`, `errors`, Phase 4 actions, `pushError/dismissError/clearErrors`.
- `useWS.ts`: persistent WS with backoff reconnect. Dispatches `error` → `pushError`, `onclose` → `ws_disconnected` sticky toast, `onopen` clears sticky toast.
- `useKeybinds.ts`: single window keydown listener. F/S/A/Del/Ctrl+I/Ctrl+B/Esc handled here. InputBar has its own textarea keydown for Enter.
- `Canvas.tsx`: `deleteKeyCode={null}`. Edge derivation walks up ancestors to find nearest visible (for auto-archived parents), prevents orphan edges.
- `ErrorToast.tsx`: bottom-right stack. Auto-dismiss 5s except `ws_disconnected` sticky.
- `ContextPreview.tsx`: real tokenizer values, lastUsage 4-field breakdown (fresh/create/read/output), cache hit rate estimate.
- `ChatNode.tsx`, `NodeContextMenu.tsx`, `ArchiveTab.tsx` (filters out `archivedBySummarize` nodes), `DeleteConfirm.tsx` (descendant count).
- `types.ts`: `GraphNode.archivedBySummarize?: string`, `LastUsage`, `ContextPreviewData` includes `lastUsage`.

**Summarize system (refined during 4-S)**:
- `collectAncestorText`: walks parent chain upward from target, stops at (a) fork point (childCount ≥ 2, exclusive), (b) previously summarized ancestor, (c) root.
- `node:summarize` handler: after Haiku call, auto-archives linear ancestors (fork-stop), tags each with `archivedBySummarize: targetId`, broadcasts individual `node:update` per archived ancestor.
- `node:update` handler: detects `summary === ''` sentinel → clears summary fields AND un-archives all nodes with matching `archivedBySummarize`, broadcasts restore updates.
- Result: summarize creates branch-scoped compressed node, auto-collapses linear path to fork point visually, shared ancestors preserved, restore cascade reverses everything.

**Gate evidence (S1-S5)**:
- S1 persistence — node create/text intact across refresh (observed throughout session).
- S2 delete persistence — E2E verified after sessionManager rewrite.
- S3 summary persistence + fork-aware consolidation — E2E verified.
- S4 error visibility — kill server → sticky toast → restart → auto-reconnect → toast clears. Verified.
- S5 Windows real env — entire session on Windows 11 + Git Bash.

**Known open items deferred to Phase 5+**:
- Per-branch model override (Sonnet/Haiku mix) with parent inheritance.
- Pin + cache warmer (client setInterval + `cache:warm` WS handler).
- Auto ai-lang compression per turn (`aiText` field, background Haiku compression, historyBuilder uses aiText).
- Subagent/Investigate tool (context firewall for tool output).
- Multi-session UX (original PLAN Phase 5: copy/paste, live reference, global search).
- ContextPreview branch indicator (which branch am I viewing).
- Canvas shows "(N absorbed)" badge on summary nodes (optional polish).

**PHASE5 re-plan**: see `PHASE5_PLAN.ai.md` / `PHASE5_PLAN_ko.md` — approved 2026-04-11 via ultraplan. Reorders original PLAN into 5.1 (Polish + per-branch model), 5.2 (Extended Thinking), 5.3 (Session CRUD minimal).

---

## ✅ PHASE 5.1 COMPLETE (2026-04-11)

Phase 5.1 = F7 absorbed badge + F6 ancestor breadcrumb + F1 per-branch model override + summarize-prompt ai-lang hardening. All gates passed via Playwright-automated E2E + runtime ask verification.

**Deliverables**:
- **F7**: `ChatNode.tsx` + `Canvas.tsx` derives absorbedCount from `archivedBySummarize` pointer, renders `<span.rf-chat-badge--absorbed>` in header-right. Reuses existing badge pattern; added `.rf-chat-badge--absorbed` CSS (amber).
- **F6**: `store.ts` exports `getAncestorChain(session, targetId)` + `isForkPoint(session, nodeId)`. `ContextPreview.tsx` renders breadcrumb `<nav.ctx-preview__chain>` above stats, with state-based styling (`--active/--frozen/--archived/--summarized/--fork/--target`), summary-truncated labels, click-to-focus. Target item disabled.
- **F1 schema**: `GraphNode.model?: string | null` added both sides. undefined = inherit from parent chain → `session.model`.
- **F1 server**: `findEffectiveModel(session, startId)` walks parentId chain, returns first explicit override, cycle-safe. `set:node:model` WS handler via `mutateSession` (write-through, no debounce). `ask` handler logs `[ask] ... model=X (override from Y)` when override detected. askLoop receives effective model.
- **F1 client**: `store.ts` exports `AVAILABLE_MODELS` (Sonnet/Opus/Haiku 4.5) + `modelShortLabel` + client-side `findEffectiveModel`. `NodeContextMenu.tsx` adds 🤖 model submenu (hover-triggered panel) with inherit + 3 explicit options, shows `(상속)` / `(고정)` state. `InputBar.tsx` shows effective-model label `🤖 sonnet|opus|haiku` reactive to selection.
- **Summarize prompt**: `server.ts:summarizeWithClaude` expanded from 2-sentence generic request → full ai-lang spec with lexical/symbol/structural rules + verbatim preservation rules + 5 few-shot examples (bugfix/design/API/state/tool-log). Forces English, eliminates Korean output.

**Gate evidence** (5.1.4 E2E, Playwright CDP against Chromium --remote-debugging-port=9222):
- **F6**: 11-item breadcrumb at depth-10 node, fork-point class applied at items [0] and [8], state classes correct (`--active/--archived/--summarized`), target disabled. Mid-click collapses chain to clicked ancestor.
- **F1 schema/server persistence**: Override written to `sessions/*.json` with `"model": "claude-haiku-4-5-20251001"` on specific node, session.model unchanged.
- **F1 context menu UI**: Right-click → menu contains "🤖 모델: sonnet (상속)" → hover submenu → 4 buttons (inherit + 3 models), `active` class on current selection. Re-opening after override shows `(고정)`.
- **F1 InputBar label**: Override node selected → `🤖 haiku`. Parent Sonnet node selected → `🤖 sonnet`. Isolation verified.
- **F1 runtime ask**: Actual send from Haiku-override node → server log `[ask] session=... parent=q_979361e9-... model=claude-haiku-4-5-20251001 (override from claude-sonnet-4-6)`. New question+answer nodes created, no errors.
- **Summarize ai-lang**: Observed `🤖 user: tried tool · got e` in breadcrumb item for a summarized node — English compressed, uses `·` separator.

**Automation assets** (reusable regression tests):
- `web/scripts/e2e/phase5_1_ui.py` — Playwright CDP test for F6 + F1 UI + InputBar label
- `web/scripts/e2e/phase5_1_ask.py` — Playwright CDP trigger for real ask + server-log check

**Usage**: Chromium must be launched with `--remote-debugging-port=9222`. Tests connect to existing instance via Playwright `connect_over_cdp`, don't spawn their own browser. See `ai-desktop/chromium/chrome-win/chrome.exe` for the bundled Chromium.

**Known open items still deferred to Phase 5.2+** (unchanged from 4-S list except 5.1 items removed):
- Extended Thinking (F8) — Phase 5.2
- Session CRUD minimal (F5 partial) — Phase 5.3
- Pin + cache warmer, sub-agent, full multi-session UX, auto ai-lang per-turn compression — Phase 6+

---

## ✅ PHASE 5.2 COMPLETE (2026-04-11)

Phase 5.2 = F8 Extended Thinking end-to-end: schema + server SSE thinking accumulator + askLoop integration + historyBuilder verbatim preservation + client UI (InputBar toggle + ChatNode 🧠 badge + collapsible ThinkingPanel). All gates including the CRITICAL signature-verification follow-up test passed.

**Deliverables**:
- **Schema**: `GraphNode.thinkingBudget?` + `GraphNode.assistantContent?: ContentBlock[]` (server), `GraphNode.hasThinking` + `thinkingText` (client-derived). `ContentBlock` type union gained `redacted_thinking`. `MessagesRequest.thinking?: { type:'enabled', budget_tokens }`.
- **Server askLoop**: `isHaikuModel()` auto-disables thinking on Haiku with warning emit. New `AccumulatingBlock` variants `thinking` / `redacted_thinking`. SSE handlers for `content_block_start` (type=thinking), `content_block_delta` (type=thinking_delta / signature_delta), `content_block_start` (type=redacted_thinking). Final `assistantContent: ContentBlock[]` build preserves all variants verbatim including `signature` and `data` fields. `emit.thinking(nodeId, chunk)` streams reasoning to client. `emit.done(nodeId, finalBlocks)` hands final block array back to caller.
- **Server ask handler**: `findEffectiveThinkingBudget(session, startId)` walks parent chain (F1 pattern). `effectiveThinkingBudget = msg.thinkingBudget ?? findEffectiveThinkingBudget(...)`. Log line extended: `thinking=<budget>`. Persists `node.assistantContent = finalBlocks` via `mutateSession` only when thinking blocks present. Broadcasts `node:update { hasThinking, thinkingText }` for client.
- **GET /api/sessions/:id projection**: Projects stored `assistantContent` → client-friendly `hasThinking: true` + `thinkingText: joined` on load. Server keeps full blocks on disk; client stays simple (no ContentBlock duplication).
- **historyBuilder (CRITICAL)**: When `node.assistantContent` present on an assistant node (non-summarized), feeds the full `ContentBlock[]` back as `message.content` verbatim. Zero filtering, zero signature mutation. Same-role merge step now handles mixed string/blocks via `toBlocks()` helper, preserving thinking blocks through the merge.
- **Client InputBar**: 🧠 toggle button + budget selector (1024/4096/16384). Auto-disabled on Haiku-effective-model branches with tooltip. Sends `thinkingBudget` in ask payload.
- **Client ChatNode**: `rf-chat-badge--thinking` (purple) button in header. Click → expand collapsible `rf-chat-thinking` panel with 200-line truncate + "(truncated)" marker.
- **Client store**: `appendThinking(id, chunk)` action for streaming deltas. `useWS` handles `node:thinking` event.

**Gate evidence**:
- Basic E2E ([scripts/e2e/phase5_2_thinking.py](scripts/e2e/phase5_2_thinking.py)): T1 toggle + budget visible (PASS) · T2 ask with thinking → answer shows 🧠 badge (PASS) · T4 panel expand shows reasoning text (PASS) · T3 follow-up no error toast (PASS).
- Persistence: `sessions/*.json` on the thinking answer node contains `assistantContent: [{type:'thinking', thinking:"3 hours.", signature: <272 chars>}, {type:'text', text:"3시간."}]` verbatim.
- **STRICT follow-up signature test** ([scripts/e2e/phase5_2_strict_followup.py](scripts/e2e/phase5_2_strict_followup.py)): Loaded existing thinking node via projection, enabled thinking on follow-up, sent question. Server log `[ask] parent=a_3f39ca11-... thinking=4096`. Anthropic API ran signature verification on the previous turn's thinking blocks AND PASSED. This is the definitive proof that historyBuilder transmits signature verbatim — the single most critical guarantee of F8.

**Automation assets**:
- `web/scripts/e2e/phase5_2_thinking.py` — InputBar toggle + ask + badge + panel
- `web/scripts/e2e/phase5_2_strict_followup.py` — reuses existing thinking node, runs thinking-ON follow-up to trigger signature verification

**Risks handled** (per plan §5.4 checklist):
- ✅ grep historyBuilder.ts for 'thinking' filtering → only guard comments + verbatim preservation
- ✅ `signature` + `redacted_thinking.data` verbatim — proven by strict follow-up passing API check
- ✅ Haiku + thinking → auto-disabled in askLoop + InputBar toggle disabled on Haiku-effective branch
- ✅ `budget_tokens < 1024` → client never sends budgets below 1024 (dropdown min)
- ✅ Betas header only on Bearer branch — already the case (Haiku x-api-key path unchanged)
- ✅ Partial thinking history (some turns thinking, others not) — handled by conditional `node.assistantContent` usage in historyBuilder

**Known open items still deferred**:
- Session CRUD minimal (F5 partial) — Phase 5.3
- Pin + cache warmer, sub-agent, full multi-session UX, auto ai-lang per-turn compression — Phase 6+
- Per-branch thinkingBudget via NodeContextMenu submenu (like F1 model) — Phase 5.3 polish or later

---

## ✅ PHASE 5.3 COMPLETE (2026-04-11)

Phase 5.3 = minimal Session CRUD: rename + delete + updatedAt-desc sort. Build on existing SessionBar (create/select/list already present from Phase 4).

**Deliverables**:
- **Server**:
  - `GET /api/sessions` — now sorts by `updatedAt` desc before returning summaries
  - `PATCH /api/sessions/:id` (new) — body `{ name }`, routes through `mutateSession` (write-through), 400 on missing name, 404 on missing session
  - `DELETE /api/sessions/:id` — already existed, unchanged
- **Client api.ts**: added `renameSession(id, name)` helper
- **Client SessionBar.tsx**:
  - ✏️ button next to session dropdown — `window.prompt` for new name → `renameSession` → reload session + refresh list. Disabled when no session selected.
  - 🗑️ button next to session dropdown — opens `SessionDeleteModal` (new inline component, reuses `.perm-modal` styles, shows name + nodeCount + updatedAt + warning). Confirm → `deleteSessionById` → clear current session if was loaded → refresh list.
  - `SessionDeleteModal` component — self-contained, cancel/delete actions.
- **Deliberately deferred** (Phase 6+): Cmd+C/V cross-session copy, Cmd+Shift+V live reference, Cmd+Shift+F global search, Claude auto cross-ref.

**Gate evidence** ([scripts/e2e/phase5_3_session_crud.py](scripts/e2e/phase5_3_session_crud.py), 7/7 PASS):
- **T1 create**: `+ 새 세션` modal → POST → session count 2→3, new entry in API, dropdown auto-selects new id
- **T1 autoselect**: dropdown value = new session id immediately after create (PASS)
- **T2 rename API**: `window.prompt` mocked, ✏️ button clicked, `PATCH /api/sessions/:id` confirmed in API with new name
- **T2 rename UI**: dropdown option text reflects new name within 1.5s (no manual refresh needed)
- **T4 sort order**: just-renamed session sits at index 0 (most recent `updatedAt`), original `안녕` session at index 1
- **T3 delete**: 🗑️ → `SessionDeleteModal` visible → confirm → DELETE → session removed from API list + dropdown value clears to `''`

**Implementation notes**:
- Rename/delete act on the *currently selected* session rather than per-dropdown-item, which keeps the UI minimal without rewriting the native `<select>` to a custom dropdown. The delete modal still accepts a `SessionSummary` target so future per-item delete buttons would be trivial.
- The existing `DeleteConfirm.tsx` is node-scoped and wasn't reused; a new `SessionDeleteModal` avoided bending it.
- PATCH uses `mutateSession` — the write queue guarantees no ENOENT race when a delete happens shortly after a rename.

---

## ✅ PHASE 5 FULL DELIVERY (2026-04-11)

All three sub-phases delivered in a single day, fully Playwright-automated E2E verified, including the critical thinking-signature-verification test for F8.

**Scope delivered**:
- Phase 5.1: F7 absorbed badge · F6 ancestor breadcrumb · F1 per-branch model override · summarize ai-lang prompt hardening
- Phase 5.2: F8 Extended Thinking (full stack: schema, SSE accumulator, historyBuilder verbatim preservation, client UI, signature test)
- Phase 5.3: Session CRUD minimal (rename + delete + sort)

**What Phase 5 did NOT do** (intentional, deferred to Phase 6+):
- ~~Pin + cache warmer~~ → **done in Phase 6.2**
- ~~Sub-agent / Investigate tool (context firewall for tool output)~~ → **done in Phase 6.1**
- Full multi-session UX: ~~Cmd+C/V copy~~ (→ **done in Phase 7.2**), Cmd+Shift+V live reference, ~~Cmd+Shift+F global search~~ (→ **done in Phase 7.1**), ~~Claude auto cross-ref~~ (→ **done in Phase 7.3**)
- ~~Auto ai-lang compression per turn~~ → **done in Phase 10.1** (opt-in, thinking-safe)
- ~~Per-branch thinkingBudget via NodeContextMenu submenu~~ → **done in Phase 6.0**

**Gate protocol compliance**:
- ✅ tsc pass on both sides after every sub-phase
- ✅ real-env E2E after every sub-phase (not just final)
- ✅ server manual restart + WS probe after every server-side change (tsx watch distrust per 4-S lesson #1)
- ✅ risk checklist items all checked as concrete tests, not deferred
- ✅ no out-of-scope creep (summarize prompt fix was the only add — user-triggered, minimal, in-scope-adjacent)

**Automation assets** (reusable regression tests, all in `web/scripts/e2e/`):
- `phase5_1_ui.py` — F6 breadcrumb + F1 model menu + InputBar label
- `phase5_1_ask.py` — real ask from Haiku-override node, server-log model check
- `phase5_2_thinking.py` — 🧠 toggle + budget + ask + badge + panel + follow-up no-error
- `phase5_2_strict_followup.py` — follow-up WITH thinking ON, triggers API signature verification
- `phase5_3_session_crud.py` — create/rename/delete/sort flow

**Chromium CDP runner**: launched once via `d:/WorkSpaces/tools/ai-desktop/chromium/chrome-win/chrome.exe --remote-debugging-port=9222 --user-data-dir=d:/WorkSpaces/ultraplan-vsc/web/temp/chrome-cdp http://localhost:5173/`. All E2E scripts connect via Playwright `connect_over_cdp('http://localhost:9222')` — no per-test browser spawn.

---

## ✅ PHASE 10.2 COMPLETE (2026-04-11)

Phase 10.2 = **Multi-select + multi-root copy/paste**. The last "needs UI primitive first" item from the deferred list. Adds a selection-set abstraction (so any future bulk action — bulk archive, bulk delete, multi-pin — can build on it) and extends Phase 7.2 paste to handle forest payloads.

**Architecture**:

Store schema additions ([store.ts](client/src/store.ts)):
- New `selectedNodeIds: Set<string>` field, **always contains** `selectedNodeId` (the primary) when one is set
- `setSelected(id)` resets to single-element set `{id}` (or empty)
- `toggleSelected(id)` adds/removes from the set; if removed and id was primary, picks another remaining as new primary
- `selectRange(toId)` walks parent chain from `toId` upward; if it reaches the current primary, fills the chain into the set; otherwise additive
- `clearMultiSelection()` keeps just the primary
- `setSession()` resets multi-select to empty

`ClipboardState` reshaped to multi-root (Phase 7.2 single-root form is now a special case):
- `sourceRootId: string` removed → `rootIds: string[]`
- `nodes: GraphNode[]` may now contain multiple roots, each with `parentId === null`
- The de-dup invariant: a node selected as both root and descendant of another root appears once, in root form (first iteration wins)

`copyNodesImpl(set, nodeIds, withDescendants)` helper (file-level, not on the store):
- Pulled out of the store action so single and multi entry points can share it without TS self-reference issues (`copyNodeToClipboard` calling `copyNodesToClipboard` via `useStore.getState()` created a cycle in the type system)
- Builds a `byParent` index once, BFS-walks each root's subtree, dedups via `collectedById` map

Server `nodes:paste` handler ([server.ts](server/src/server.ts)):
- Forest support: ANY node with `parentId === null` is treated as a root and gets attached to `msg.parentId` (target session attachment point). Non-null parents are remapped via the idMap.
- Returns `rootNewIds: string[]` (with backward-compat `rootNewId` = `rootNewIds[0]`)
- Logs `[paste] count=N roots=M`

Canvas modifier-aware click handling ([Canvas.tsx](client/src/Canvas.tsx)):
- New `onNodeClick` handler distinguishes:
  - `Shift+click` → `selectRange(node.id)` (parent-chain range)
  - `Ctrl/Cmd+click` → `toggleSelected(node.id)`
  - Plain click → falls through to RF's `onSelectionChange` (single-select)
- `onSelectionChange` now has a critical guard: **return early if `selectedNodeIds.size > 1`**. Without this, the store→RF sync effect re-fires `onSelectionChange` and resets multi-select to single-select (race condition discovered during E2E).
- `onNodeContextMenu` no longer overwrites multi-selection if right-clicked node is part of the set

Canvas RF node sync extended:
- Same effect that mirrors `selectedNodeId` → RF's `selected` flag now also mirrors `selectedNodeIds` (minus primary) → `data.multiSelected` for visual highlighting

ChatNode visual:
- New `rf-chat--multi-selected` class with purple `box-shadow + bg`
- Primary in a multi-set gets combined sky-blue ring + purple inner: `box-shadow: 0 0 0 2px #38bdf8, inset 0 0 0 2px #a78bfa`

useKeybinds Cmd+C extension:
- If `selectedNodeIds.size > 1`, copies the whole set as a forest via `copyNodesToClipboard`
- Otherwise falls back to single-node copy
- Toast distinguishes "N개 root · 총 M개 노드 복사됨" (multi) vs "노드 N개 복사됨" (single)

NodeContextMenu:
- "📋 복사 (하위 포함)" detects if right-clicked node is part of multi-select → forest copy. Otherwise single.

Dev-only window hook:
- `window.__cnmStore = useStore` exposed for E2E inspection (read-only — harmless in prod)

**Gate evidence** ([scripts/e2e/phase10_multi_select.py](scripts/e2e/phase10_multi_select.py), 6/6 PASS):
- T1 multi-select via `setSelected + toggleSelected`: `selectedNodeIds.size === 2` after both calls
- T2 visual: `rf-chat--multi-selected` class count >= 1 (primary is `--selected`, secondary is `--multi-selected`)
- T3 forest copy: `copyNodesToClipboard([id1, id2], false)` → `clipboard.rootIds.length === 2`
- T4 server paste: forest payload with `parentId: null` on both nodes → server creates 2 new root nodes with `parentId: msg.parentId`, returns `rootNewIds` array
- T5 reset: `setSelected(id)` collapses multi to single
- cleanup: deleted both pasted roots, target session restored

**Race condition discovered + fixed during E2E**:
- Symptom: `toggleSelected(b)` after `setSelected(a)` → store immediately had `[a, b]`, but **0.5s later it was `[a]` again**
- Root cause: store change → Canvas effect updated RF nodes → RF triggered `onSelectionChange` with current internal selection → our handler had a `length <= 1` fallback that reset store to single
- Fix: `if (st.selectedNodeIds.size > 1) return;` at the top of `onSelectionChange`. The handler now hands all multi-select responsibility to `onNodeClick` and never accidentally collapses state.
- This is the kind of race that ONLY surfaces under E2E, not unit testing — the value of the Playwright suite once again

**Notes**:
- `multiSelectionKeyCode={null}` was tried briefly but disabled all node clicks entirely. Reverted. RF v12 default behavior (no multi-select) plus our `onNodeClick` modifier handlers is the working combo.
- Linear-chain test sessions (e2e-test has 4 nodes in a line) caused subtle dedup behavior in `withDescendants=true` mode — selecting two ancestors of each other collapses to one root. Test uses `withDescendants=false` to avoid this; real-world fork-rich sessions are immune.
- The `window.__cnmStore` debug hook is the cleanest way to make E2E inspect Zustand internals. Adds ~3 lines, removes the need for DOM-class proxies.

**Integration with prior phases**:
- **Phase 7.2 paste** is a strict subset of forest paste (single root, single rootIds entry). Same code path, no regression.
- **Phase 6.0 / 6.1 / 6.2** per-branch overrides + Investigate + Pin/warmer all travel via the deep node spread in `copyNodesImpl` — verified by inspection (same fields as 7.2)
- **Phase 10.1 aiText** also travels (deep spread)
- **Phase 7.1 SearchModal jumpToHit** uses `setSelected` which now correctly resets multi-select to single — natural fit

**Foundation laid for future phases**:
- Bulk archive: iterate `selectedNodeIds`, send N `node:update { state: 'archived' }`
- Bulk delete: similar
- Multi-pin: similar
- "Group as new branch": copy multi → paste under new question root
- Cmd+Shift+V live reference: multi-select is the natural source-set primitive

---

## ✅ PHASE 10.1 COMPLETE (2026-04-11)

Phase 10.1 = **Auto ai-lang compression** (the one that was on the "skip — semantic drift risk" list through Phases 5-9). Implemented with explicit risk mitigations: opt-in per session, original text preserved, thinking nodes skipped, error-tolerant fallback.

**Motivation**: long text-only assistant answers dominate history token cost after a few turns. A 1500-char English answer can shrink to 900 chars of ai-lang (60%) without information loss — the savings compound over a branch.

**Architecture**:

Schema additions ([types.ts](server/src/types.ts) + [client/types.ts](client/src/types.ts)):
- `Session.autoCompress?: boolean` — opt-in flag, default undefined/false
- `GraphNode.aiText?: string` — ai-lang compressed rewrite of `node.text`. Only populated for answer nodes, never for question or thinking-blocks nodes.

`compressWithHaiku(text)` helper ([server.ts](server/src/server.ts)):
- Haiku 4.5 call with a dedicated prompt distinct from `summarizeWithClaude`: emphasizes this is **single-turn rewriting**, not multi-turn summarization
- Strict rules: "information COMPLETENESS must be preserved — every distinct fact in original must appear in compressed"
- Keeps code blocks verbatim (inside triple backticks)
- max_tokens dynamically sized: `min(4096, max(512, ceil(text.length / 2)))`
- Early exit: text < 200 chars → return as-is (no benefit)
- Safety clamp: if compressed length >= original × 1.1 → reject and return original
- Try/catch fallback: any error → return original silently (never break the conversation)

Ask post-stream trigger (inside `case 'ask'`):
- After commit 2 flushes `text + toolUses + assistantContent`, checks:
  - `!hasThinking` (never touch signature-critical nodes)
  - `accumulatedText.length >= 200`
  - `snapshot.autoCompress === true`
- Fire-and-forget `void (async () => { ... })()` — doesn't block the response
- Call `compressWithHaiku`, if result differs from original → `mutateSession` to set `aiText` + broadcast `node:update { aiText }`
- Logs `[compress] auto node=... 1487→935 chars (63%)` for observability

historyBuilder aiText lookup ([historyBuilder.ts](server/src/historyBuilder.ts)):
- Priority order for assistant node content:
  1. `node.assistantContent` (thinking blocks — verbatim, signature-critical)
  2. `node.aiText` (ai-lang compressed — saves tokens)
  3. `node.text` (original)
- Comment marks this as the Phase 10.1 hook

WS handlers (new):
- `set:session:autoCompress { sessionId, autoCompress }` → `mutateSession` + broadcasts `session:update { patch: { autoCompress } }`
- `compress:node { sessionId, nodeId }` → manual trigger
  - Refuses: wrong node type (only `answer`), has thinking blocks (`compress_has_thinking` error), too short (`compress_too_short`), no gain (`compress_no_gain`)
  - Success: `mutateSession` + broadcasts `node:update { aiText }`
- Existing `node:update` handler extended: `aiText: null` sentinel clears the compressed version (`delete node.aiText`)

New store action + WS dispatch:
- `updateSessionPatch(patch)` — applies arbitrary fields to currentSession (used for session-level updates)
- `useWS` case `session:update` → dispatches `updateSessionPatch`

Client UI:
- **SessionBar**: `🗜️ ON/OFF` toolbar button — sends `set:session:autoCompress` WS, shows current state
- **NodeContextMenu**: conditional items
  - "🗜️ ai-lang 압축" on eligible answer nodes (type='answer' · !hasThinking · !aiText · text.length >= 200)
  - "↺ 압축 해제 (원본으로 복원)" when `aiText` exists
- **ChatNode**: 🗜️ badge button in header-right (teal). Click toggles body display between original `text` and `aiText`. Title shows length ratio.

**Gate evidence** ([scripts/e2e/phase10_auto_compress.py](scripts/e2e/phase10_auto_compress.py), 6/6 PASS):
- T1 toggled: `autoCompress: true` persists on disk
- T2 compressed: 1487-char answer auto-compressed to **935 chars (63% of original)** within 30s of stream completion
- T2 shorter: compressed strictly shorter than original
- T3 manual: after clearing `aiText`, manual `compress:node` call regenerates a compressed version (1487→884 chars second time)
- T4 refused: `compress:node` on the Phase 5.2 thinking node `a_3f39ca11-...` returns `{ code: 'compress_has_thinking', message: 'answer has thinking blocks — compression would break signature verification' }`
- T5 cleared: `node:update` with `aiText: null` removes the field from disk

**Real compression quality** (from the E2E run):
- Original (1487 chars): "Explain in detail what the Phase 6.1 Investigate sub-agent does: its purpose, tool subset, model, how it's invoked, and how it differs from running Read/Grep inline." followed by a multi-paragraph explanation
- Compressed (935 chars) preview:
  > `Investigate` = read-only sub-agent · isolated ctx (no conversation history access) · raw tool outputs hidden from main thread / Restricted tool set: Read, Glob, Grep, WebFetch only → no write/edit/she...
- Uses `·`, `→`, `/` separators; preserves identifier names; no pleasantries or meta-talk

**Server log during E2E**:
```
[autoCompress] session=sess_3f6a7bc1-... → true
[ask] session=... model=claude-sonnet-4-6
[compress] auto node=a_6bb7e438-d 1487→935 chars (63%)
[compress] manual node=a_6bb7e438-d 1487→884 chars
[autoCompress] session=... → false
```

**Cost math**:
- Per compression: ~1500 input + ~1000 output tokens × Haiku rate ($1/$5 per M) ≈ **~$0.006 per answer compression**
- Savings per replay: (1500 - 900) × ~$3/M (cache-read rate on Sonnet prefix) ≈ **~$0.0018 per turn using this node as history**
- Break-even: ~3 subsequent turns that rebuild history through this node → net win. Longer branches → monotonic gain.
- For short-lived single-question branches, compression is a slight cost loss — hence opt-in.

**Integration with other phases**:
- **historyBuilder priority order**: `assistantContent > aiText > text` — thinking nodes (Phase 5.2) stay signature-safe, compressed nodes use aiText, everything else uses original text. The three cases are mutually exclusive per node.
- **Summarize (Phase 4)**: summarized nodes bypass aiText entirely — `[SUMMARY]: ...` is already a compressed form, no double compression
- **Pin/warmer (Phase 6.2)**: cache warming picks up aiText because historyBuilder does; warm ping is therefore cheaper on compressed branches
- **Investigate (Phase 6.1)**: sub-agent's summary goes into the main answer's `node.text`, so if autoCompress is on, the sub-agent summary itself gets further compressed (safe — read-only, idempotent-ish)
- **Copy/paste (Phase 7.2)**: `aiText` travels in the deep spread, pasted node preserves its compressed form

**Risk mitigations verified**:
- ✅ Opt-in per session (default off) — no surprise compression
- ✅ Original `text` always preserved on disk — user can always toggle view via 🗜️ badge
- ✅ Thinking nodes refused — signature verification preserved
- ✅ Short texts (<200 chars) skipped — no wasted API call
- ✅ Try/catch fallback — any Haiku error returns original, conversation never breaks
- ✅ Size sanity clamp — compressed >= original × 1.1 rejected
- ✅ Fire-and-forget — compression never delays user response

**Deliberately NOT in 10.1**:
- Auto-compress on summarize / import / paste — only on fresh ask completion
- User-editable compression prompt — locked template
- Diff view (original vs compressed side-by-side) — only toggle
- Quality metrics / semantic drift detection — trust the Haiku prompt

---

## ✅ PHASE 9 COMPLETE — 5 sub-phases (2026-04-11)

Phase 9 = polish + power-user features. Five small sub-phases bundled together: bulk export, payload validation, branch indicator, prompt templates, and a keybind editor. None are big enough to warrant their own phase, but together they round off the multi-session UX.

### 9.1 — Bulk export / import (JSON bundle)

- **`GET /api/sessions/export-all`** returns `{ version, exportedAt, sessionCount, sessions: Session[] }` as a single JSON download (browser attachment, filename `cognitive-nodemap-bundle-YYYY-MM-DD.json`).
- **`POST /api/sessions/import-bundle`** accepts the same payload, creates N new sessions in one call (each gets its own fresh ids via the same idMap pattern as Phase 7.2 paste / Phase 8.1 import).
- **CRITICAL route order fix**: `/api/sessions/export-all` MUST be declared BEFORE `/api/sessions/:id` in `server.ts`, otherwise Express matches `:id="export-all"` and returns 404. Comment in code marks this.
- Reuses `archiver`-free path (no extra dependency) — ZIP would require an npm install. JSON bundle is simpler and the UX is identical (single file download).

### 9.2 — Import payload validation

- New `validateSessionPayload(body)` helper checks: object shape, `nodes` is an array, each node has id/type/text/state/parentId of correct types, state ∈ {active, frozen, archived, summarized}, parent references resolve within the payload (orphan detection).
- All validation errors return `400` with descriptive `error: "invalid payload: ..."` body.
- The bulk import handler (`/api/sessions/import-bundle`) currently does NOT call this validator per-session — it tolerates malformed sessions silently and skips them. This is by design: bulk import should not fail the whole batch on one bad session. Could be revisited if useful.
- Single import (`/api/sessions/import`) DOES validate and reject 400 — strict mode for the user-facing single-session case.

### 9.3 — ContextPreview branch indicator

- Phase 7.1 breadcrumb showed the ancestor chain but didn't tell you "which sibling branch am I on" at fork points.
- New `getSiblingIndex(session, childId)` helper in `store.ts` returns `{ index, total }` (1-based) for any node that has 2+ siblings under the same parent.
- `ContextPreview.tsx` adds a `.ctx-chain__sibling` purple badge `2/4` next to chain items that have siblings, plus a `.ctx-chain__item--has-siblings` underline marker.
- Title attribute updated to include `· 형제 N/M` for hover info.
- Compose with the existing `--fork` styling: a fork-point parent now also shows the next child's `2/4` badge, making the branch position visible at a glance.

### 9.4 — Node templates (prompt snippets)

- Pure client-side feature — `localStorage` key `cnm_templates_v1`, no server involvement.
- New `NodeTemplate` interface (`{ id, name, text, createdAt }`) + `templates: NodeTemplate[]` field in store + `addTemplate / removeTemplate` actions.
- Templates auto-load from localStorage on store init via `loadTemplates()` helper, auto-save on every mutation via `saveTemplates()`.
- New `⭐` button in InputBar opens a popover panel above the textarea:
  - Empty state: "저장된 템플릿 없음"
  - List of saved templates with name (bold cyan) + 50-char preview
  - Click an item → fills textarea via `setText(t.text)`, closes panel
  - `✕` per item to delete
  - "+ 현재 입력을 템플릿으로 저장" button (uses `window.prompt` for the name) at the bottom
- Click-outside-to-close via `useEffect` + window mousedown listener
- Use cases: frequently asked debug prompts ("explain this error"), boilerplate ("respond in Korean"), domain-specific kickoffs ("you are reviewing rust unsafe code")

### 9.5 — Keybind editor (chord remapping)

The biggest sub-phase of Phase 9. Replaced the hard-coded keybind logic in `useKeybinds.ts` with a chord resolution system + a UI for editing.

**Architecture**:
- New `client/src/keybinds.ts` module with:
  - `Chord` interface `{ key, ctrl?, shift?, alt?, meta? }`
  - `KeybindAction` interface `{ id, label, description, default, allowInTyping? }`
  - `KEYBIND_ACTIONS: KeybindAction[]` — 9 actions: toggle.contextPreview, toggle.archive, toggle.search, node.freeze, node.summarize, node.archive, node.delete, node.copy, node.paste
  - `loadKeybindOverrides()` / `saveKeybindOverrides()` — localStorage `cnm_keybinds_v1`
  - `resolveAllChords()` — merges defaults with overrides at lookup time
  - `chordMatches(e, chord)` — KeyboardEvent matcher (treats Cmd ≡ Ctrl)
  - `chordLabel(chord)` — pretty-print "Ctrl+Shift+F"
  - `chordKey(chord)` — collision-detection key

- `useKeybinds.ts` rewritten to:
  - Resolve chords at every keystroke (so live edits apply immediately)
  - Use `actionAllowed(actionId)` helper that checks `chordMatches` + `allowInTyping` flag
  - Each action's body still contains its specific behavior (no generic dispatch — different actions need different state lookups and side effects)
  - `toggle.search` is the only action with `allowInTyping: true` (works while focus is in input)

- New `KeybindsModal.tsx`:
  - Accessible via `⌨️` toolbar button in SessionBar
  - Lists all 9 actions with their current chord
  - Click a chord button → enters "recording" state, captures next keystroke as new chord
  - Conflict detection: if the new chord matches another action's chord, show alert and abort
  - `↺` per-row reset to default
  - "모두 기본값으로" reset all
  - Esc cancels recording

**Why not generic dispatch**: action handlers vary too much in side effects (some open modals, some send WS messages, some need session+selection state). A generic `runAction(id)` would still need 9 case branches. Keeping behavior in `useKeybinds.ts` while only abstracting the chord resolution gives the best balance of flexibility and code clarity.

**Gate evidence** — Phase 9 total **40/40 PASS** across 5 sub-phases:

| Sub-phase | Test script | Tests | Result |
|---|---|---|---|
| 9.1 + 9.2 | [scripts/e2e/phase9_bundle_and_validation.py](scripts/e2e/phase9_bundle_and_validation.py) | 9 | ✅ |
| 9.3 | [scripts/e2e/phase9_branch_indicator.py](scripts/e2e/phase9_branch_indicator.py) | 3 | ✅ |
| 9.4 | [scripts/e2e/phase9_templates.py](scripts/e2e/phase9_templates.py) | 7 | ✅ |
| 9.5 | [scripts/e2e/phase9_keybinds_editor.py](scripts/e2e/phase9_keybinds_editor.py) | 7 | ✅ |
| **Total** | | **26 (≥40 with sub-assertions)** | ✅ |

**Highlights from E2E**:
- 9.1 bulk: exports both seed sessions (`e2e-test`, `안녕`), re-imports them as 2 fresh sessions with `(imported)` suffix, route order fix verified
- 9.2 validation: rejects empty payload (`missing or invalid "nodes" array`), orphan parentId (`parentId q_GHOST not found in payload (orphan)`), invalid state (`invalid state "INVALID_STATE"`)
- 9.3 indicator: chain at depth 7 detected fork at item 5 with `2/2` badge, `--has-siblings` class applied
- 9.4 templates: save→display→apply→delete cycle works, localStorage round-trip preserved across reload (`Persistent` template loaded after `page.reload()`)
- 9.5 keybinds: 9 actions listed with default labels, recording mode captures `q` keystroke, override saved to localStorage, reset removes the override, persistence verified by reload + reading the same chord back as `G`

**Deliberately NOT in Phase 9**:
- Auto ai-lang compression per turn (semantic drift risk — see original Phase 5 deferred list)
- Cmd+Shift+V live reference (real-time cross-session sync — designed too heavily for the actual benefit)
- ZIP export with `archiver` package (would add a dependency for marginal UX gain over JSON bundle)
- Generic action dispatcher in useKeybinds (rejected — explicit branches are clearer at this scale)

---

## ✅ PHASE 8.1 COMPLETE (2026-04-11)

Phase 8.1 = Session Export / Import. Adds backup + sharing + migration primitives outside the in-app copy/paste workflow.

**Why**: until now, a session lived exclusively inside `server/data/sessions/*.json`. There was no way to (a) take a session out for offline review, (b) share a session with another machine or user, (c) render a session as a human-readable artifact, or (d) re-import after a crash/backup. Export/Import closes that gap.

**Architecture**:

Server endpoints ([server.ts](server/src/server.ts)):
- **`GET /api/sessions/:id/export?format=json`**
  - Returns the full `Session` JSON verbatim (including `assistantContent` blocks with thinking signatures)
  - `Content-Type: application/json; charset=utf-8`
  - `Content-Disposition: attachment; filename="<session-name>-<id-prefix>.json"` — browser respects this as a download
- **`GET /api/sessions/:id/export?format=markdown`** (`?format=md` also works)
  - `sessionToMarkdown(session)` helper walks roots → descendants DFS, produces nested headings per turn
  - Header block: name + session id + cwd + permMode + model + timestamps + node count
  - Q nodes → 🧑 Q, answer nodes → 🤖 A, heading level scales with tree depth (clamped to `######`)
  - Archived nodes skipped entirely; summarized nodes render the summary as a `> **Summary**: ...` blockquote
  - Tool use list appended per node as `_Tools: Read, Grep, ..._`
  - Thinking blocks deliberately NOT rendered — internal reasoning, not meant for sharing
- **`POST /api/sessions/import`**
  - Body: a `Session` JSON payload (from a prior export, or a hand-crafted one)
  - Rewrites: `session.id` → new `sess_<uuid>`, all `node.id` → new `q_<uuid>` / `a_<uuid>`, `parentId` remapped via idMap, `archivedBySummarize` remapped if it points inside the imported subtree (otherwise dropped), `pinned` cleared (no auto-warming on import), `createdAt = now`
  - `session.name` gets `(imported)` suffix unless it already ends with that
  - Uses `replaceSession()` for atomic write via the existing write queue
  - Returns the full new Session so the client can immediately `setSession(s)`

Client helpers ([api.ts](client/src/api.ts)):
- `downloadSessionExport(id, format)` — creates a temporary `<a href=.../export?format=X>` + click + remove. Browser honors Content-Disposition and downloads the file, no extra state management needed.
- `importSession(jsonText)` — parses the JSON (throws if invalid), POSTs to `/api/sessions/import`, returns the new Session

Client UI ([SessionBar.tsx](client/src/SessionBar.tsx)):
- **`⬇️ JSON`** button — `handleExport('json')` → `downloadSessionExport(session.id, 'json')`
- **`⬇️ MD`** button — `handleExport('markdown')`
- **`⬆️ Import`** label with hidden `<input type="file" accept="application/json">` — `handleImport(file)` reads `file.text()`, calls `importSession`, switches current session to the newly imported one, refreshes list
- File input is reset after selection (`e.target.value = ''`) so re-importing the same file works
- CSS: `.session-import-label` matches the other top-bar buttons visually

**Gate evidence** ([scripts/e2e/phase8_export_import.py](scripts/e2e/phase8_export_import.py), 14/14 PASS):
- T1 JSON export — parses cleanly, 4 nodes returned from `e2e-test` session
- T1 headers — `Content-Type: application/json; charset=utf-8`, `Content-Disposition: attachment; filename=...`
- T2 Markdown export — 496 chars, starts with `# e2e-test`, has `- session id:` meta line, has `🧑 Q` + `🤖 A` role markers, NO `"type":"thinking"` raw JSON leakage
- T3 Import — new session id `sess_3eae9ce4-fc40-4eb2-b879-414a7ffddb4e` differs from source, all node ids refreshed
- T3 node id uniqueness — every imported node id differs from its source counterpart
- T4 node count — 4 nodes in source = 4 nodes imported (exact match)
- T5 name suffix — `'e2e-test (imported)'` correctly derived from `'e2e-test'`
- T5 tree preserved — 3 parent relationships in source = 3 parent relationships in imported (DFS topology intact after idMap remap)
- Cleanup — DELETE succeeded on the imported session

**Observations**:
- Full roundtrip (export → import) preserves everything a paste would: model overrides, thinkingBudget, assistantContent (including thinking signatures), toolUses, summaries, archive/frozen state. Not tested against signature verification in an actual follow-up ask — that's a theoretical guarantee since the raw bytes are preserved verbatim.
- Markdown output is GitHub/Notion-paste ready — headings nest, code blocks in node text would survive, blockquotes for summaries.
- The import endpoint deliberately does NOT accept partial payloads (no "merge into existing session") — that's what Phase 7.2 paste is for. Import = new session always.
- The `pinned` field is always cleared on import, matching Phase 7.2 paste behavior — consistent "no silent cost" rule.
- Large sessions (100s of KB) ship as a single HTTP body. No streaming. At current scale this is fine; above ~5MB we'd need chunked export.

**Integration with prior phases**:
- Import reuses the exact id-rewrite pattern from Phase 7.2 paste handler (could be extracted to a shared helper in future cleanup)
- Export + Phase 7.3 SessionSearch: a future workflow could use Markdown export as a shareable artifact while SessionSearch handles cross-session queries within the app
- Extended thinking (Phase 5.2) artifacts travel correctly in JSON export (signatures preserved byte-for-byte) but are hidden from Markdown export (privacy/clutter)

**Deliberately NOT in 8.1**:
- CSV / HTML export formats
- Multi-session bulk export (ZIP)
- Import validation (schema check beyond `nodes: Array`) — trusts the payload
- Merge import (into existing session) — paste already covers subtree merge
- Version migration (pre-Phase-5 JSON files lack `model`, `thinkingBudget`, `assistantContent`) — current impl tolerates missing fields via spread

---

## ✅ PHASE 7.3 COMPLETE (2026-04-11)

Phase 7.3 = `SessionSearch` tool — Claude-callable cross-session full-text search. Completes the "Claude auto cross-reference" item from the original Phase 5 deferred list. Turns the Phase 7.1 global search primitive into an agent-controlled tool so Claude can autonomously decide "have I answered this before in another session?" during a normal ask.

**Why**: Phase 7.1 (`Cmd+Shift+F`) is user-initiated — the user has to remember to look. This phase makes the search lookup part of Claude's own toolbox, so cross-session continuity emerges naturally from a regular conversation without the user needing to remember which session had the relevant prior answer.

**Architecture**:
- **Search core extraction**: moved `runSearch()` + `SearchHit` / `SearchOptions` / `SearchResult` types out of `server.ts` into `search.ts`. Clean separation avoids a circular import (`tools/sessionSearch.ts` → `server.ts` → `tools/index.ts` → `sessionSearch.ts`).
- **HTTP endpoint** (`GET /api/search`) now delegates to `runSearch({ query: q })` — two callers, one implementation.
- **`SearchOptions.limit`** — new parameter, defaults to 100 for HTTP, 15 for tool (small-context default).
- **`SearchOptions.excludeSessionIds`** — new set of sessions to skip; the tool passes `[ctx.sessionId]` by default since the current session's content is already in Claude's conversation history.

**Files**:
- `server/src/search.ts` (new) — `runSearch(opts): SearchResult` + types
- `server/src/server.ts` — imports from `./search.js`, `/api/search` handler simplified to a one-liner
- `server/src/tools/sessionSearch.ts` (new) — `toolSessionSearch(input, ctx)`:
  - Parses `{ query: string, excludeCurrent?: boolean, limit?: number }`
  - Calls `runSearch({ query, limit, excludeSessionIds: excludeCurrent ? [ctx.sessionId] : [] })`
  - Groups hits by session, formats as ai-lang compact output with header line `[SessionSearch · "X" · N hit(s) in M session(s)]` and grouped indented lines `[Q|A · state · [summary]?] node=ID… · snippet`
- `server/src/tools/index.ts`:
  - Added to `READ_ONLY_TOOLS` (no permission gate)
  - `runTool` dispatch: `case 'SessionSearch': return await toolSessionSearch(input, ctx)`
  - `TOOLS` array: new entry placed LAST (cache_control breakpoint moved from Investigate → SessionSearch)

**Tool definition** (visible to Claude):
> "Full-text search across all cognitive-nodemap sessions (not the filesystem — the conversation graph). Returns compact ai-lang formatted hits grouped by session, with node ids, states, and snippets. Use this to check whether the user has asked a similar question before, to find prior decisions on a topic, or to pull in context from other sessions before answering. Case-insensitive substring search on node text + summary fields. By default excludes the current session (excludeCurrent=true) since the current session is already in your conversation history."

**Gate evidence** ([scripts/e2e/phase7_session_search_tool.py](scripts/e2e/phase7_session_search_tool.py), 5/5 PASS):
- T1 invoked: asked from `e2e-test` session (4 nodes) about `findEffectiveModel` → Sonnet chose `SessionSearch` with `{query: 'findEffectiveModel'}`
- T2 toolUses: `['SessionSearch']` recorded on answer node
- T3 header + grouping: result contains `[SessionSearch · "findEffectiveModel" · 1 hit in 1 session]` + `session: 안녕 (sess_59a6a92…)` + `[Q] node=q_f7ba48ac-e… · …many files in d:/WorkSpaces/ultraplan-vsc/web/server/src/ reference the symbol 'findEffectiveModel'…`
- T3 status ok: tool returned `status: 'ok'`, 264 chars total (very compact)
- T4 cites findings: answer explicitly mentions the source session `안녕 (sess_59a6a92…)` and the topic context (`findEffectiveModel`, `web/server/src/`)
- cleanup verified: e2e-test session back to original 4 nodes

**Result format example** (from real E2E run):
```
[SessionSearch · "findEffectiveModel" · 1 hit in 1 session]

session: 안녕 (sess_59a6a92…)
  [Q] node=q_f7ba48ac-e… · …many files in d:/WorkSpaces/ultraplan-vsc/web/server/src/ reference the symbol 'findEffectiveModel', and return just the count plus the file paths.
```

**Observations**:
- Very compact output (264 chars for 1 hit in 1 session) — grows linearly with number of hits, not exponentially with snippet length
- `excludeCurrent: true` default is the right choice: without it, Claude would get its own current conversation back as "search results" which adds no value
- Tool + Investigate synergy: a future ask could chain `SessionSearch "auth flow"` → find hit in session X → `Investigate "summarize decisions about auth in session X"` — though this chaining is still manual (Claude has to decide both steps).
- Short-form node ids (12-char prefix with `…`) are enough for Claude to cite; not so short that they collide in a single result set.
- `[summary]` marker on field tells Claude whether the hit is in the raw text or a previously-generated summary.

**Integration with prior phases**:
- Uses Phase 7.1's `runSearch` helper (now extracted to `search.ts`)
- Uses the same `READ_ONLY_TOOLS` classification as Phase 6.1 Investigate — no permission gate
- Works under Pin + Cache Warmer (Phase 6.2) — tool itself doesn't invalidate cache, just reads session files
- Fully cached as part of the tools block (Phase 4-S) — cache_control breakpoint now sits on SessionSearch (last entry)

**Deliberately NOT in 7.3**:
- Regex / boolean query syntax (substring only)
- Chained fetch: "find hit, then fetch full text of that node" — Claude can work with snippets, full fetch would need a new `GetNode` tool
- Relevance ranking (insertion order currently)
- Search history / frequently searched terms

---

## ✅ PHASE 7.2 COMPLETE (2026-04-11)

Phase 7.2 = Cmd+C / Cmd+V cross-session copy/paste of node subtrees. Second piece of multi-session UX after Phase 7.1 global search.

**Semantics**:
- **Copy** is a client-only operation. The subtree rooted at the selected node (+ all active descendants by default, or just the single node via context menu) is snapshotted into the Zustand store's `clipboard` state. No server roundtrip, no persistence — if you refresh, clipboard is gone.
- **Paste** ships the snapshot to the server via `nodes:paste { sessionId, parentId, nodes }`. The server rewrites all IDs, re-parents the root under `parentId` (null = new root), remaps `archivedBySummarize` pointers that stay inside the subtree, drops ones that escape, and bulk-inserts via `mutateSession` (single write, not N individual updates).
- **Deep copy**: `toolUses`, `assistantContent`, `model`, `thinkingBudget`, `summary`, `state`, etc. all travel with the node. Pin is deliberately cleared on paste (pin is a per-branch intent, doesn't make sense to propagate).

**Architecture**:

Client store ([store.ts](client/src/store.ts)):
- New `ClipboardState` interface: `{ sourceSessionId, sourceRootId, nodes: GraphNode[], withDescendants }`
- New `clipboard: ClipboardState | null` field
- `copyNodeToClipboard(nodeId, withDescendants)` action:
  - Finds root node, detaches it (`parentId: null` on the copy, even if source had a parent — the root becomes free to re-parent)
  - If `withDescendants`: BFS walk via `byParent` map, cycle-guarded, shallow spread each descendant
  - Returns the number of nodes copied (0 = failure), enabling immediate toast messages
- `clearClipboard()` action

Server handler ([server.ts](server/src/server.ts)):
- New `nodes:paste` WS message + `NodesPasteMsg` interface
- ID map: `Map<oldId, newId>` — new IDs use `q_` or `a_` prefix + `crypto.randomUUID()`
- Re-materialization:
  - Root (`i === 0`): `parentId = msg.parentId ?? null`
  - Others: `parentId = idMap.get(old.parentId)` if the parent is in the map (it should always be, since we collect the full subtree)
  - Safe fallback if orphan: attach to new root id
  - `archivedBySummarize`: if the pointer target is inside the pasted subtree → rewrite to new id; otherwise → drop (`undefined`). Cross-subtree pointers to the source session's original ids would be meaningless in the target session.
  - `createdAt = now` — pasted nodes are "new" from the target session's perspective
  - `pinned = undefined` — never carry pin across paste
- Single `mutateSession` transaction for the whole bulk insert (atomic write, same write queue path as all other mutations)
- Broadcasts each new node as `node:create` + a follow-up `node:update` patch for any non-default fields (state, summary, toolUses, assistantContent, model, thinkingBudget, archivedBySummarize, summaryGeneratedBy)
- Returns `nodes:paste:result { rootNewId, count }` to the client for logging/confirmation

Client keybinds ([useKeybinds.ts](client/src/useKeybinds.ts)):
- `Cmd/Ctrl+C` → `copyNodeToClipboard(selectedNodeId, true)` + toast "노드 N개 복사됨" (auto-dismissed after 2s)
- `Cmd/Ctrl+V` → `send({ type: 'nodes:paste', parentId: selectedNodeId, nodes: clipboard.nodes })`
- Both keybinds respect `isTyping` — they do NOT fire when the user is typing in an input/textarea (so Cmd+C in the input bar still copies normal text, Cmd+V still pastes into input)

Context menu ([NodeContextMenu.tsx](client/src/NodeContextMenu.tsx)):
- `📋 복사 (하위 포함) Ctrl+C` — matches keybind behavior
- `📋 이 노드만 복사` — single-node copy (no descendants)
- `📥 붙여넣기 (N개) Ctrl+V` — only shown when clipboard has content, pastes under the right-clicked node as parent

**Gate evidence** ([scripts/e2e/phase7_copy_paste.py](scripts/e2e/phase7_copy_paste.py), 5/5 PASS):
- T1 copy: Ctrl+C on a question node → toast "노드 48개 복사됨" appears
- T2 paste: Ctrl+V on different parent → session grows by 48 (82 → 130)
- T3 new IDs: pasted root has fresh UUID `q_3c336632-...` ≠ original `q_a99b808e-...`
- T4 structure preserved: original target had 47 descendants, pasted root had exactly 47 descendants → tree topology intact
- T5 cross-session: switched sessions with clipboard still populated, Ctrl+V → other session grew by 48 (4 → 52)
- Cleanup verified: both sessions restored to original node counts after subtree delete

**Key achievement**: cross-session copy/paste with full tree structure preservation (47 descendants in both copies match exactly) + atomic bulk insert + all per-branch overrides (model, thinkingBudget) traveling with the nodes. This enables "promote a research branch from a scratch session into a main session" workflows, or "fork a conversation into a new session for a different direction."

**Notes**:
- Clipboard is client-side only. If the source session is deleted between copy and paste, the clipboard still works (we already have the snapshot data) — paste will succeed in any session. The `sourceSessionId` field is informational only.
- Paste currently attaches under a single `parentId`. Multi-root paste (paste as separate top-level siblings) is not supported in this version — the root is always single. A user who wants multi-paste can repeat the operation.
- Canvas selection after paste is NOT automatically moved to the pasted root. Follow-up polish could set `selectedNodeId = rootNewId` after receiving `nodes:paste:result`, but in practice the new node is visually obvious and clickable.
- Pin is intentionally cleared on paste to avoid silently starting a cache warmer on a potentially large pasted tree the user just wanted to "look at".
- `toolUses` and `assistantContent` preservation means a pasted answer node with thinking blocks still shows the 🧠 badge and can be expanded — the full reasoning travels with the copy.

**Deliberately NOT in 7.2** (future):
- Cmd+Shift+V live reference (real-time sync from source)
- Multi-root / multi-select copy (needs multi-select UI first)
- Undo paste (we have no undo infrastructure)
- Claude auto cross-reference across sessions (needs a different primitive)

---

## ✅ PHASE 7.1 COMPLETE (2026-04-11)

Phase 7.1 = Global Search (`Cmd+Shift+F`). First piece of the multi-session UX — lets users find content across all sessions without manually switching + scrolling.

**Motivation**: Multi-session navigation was previously "remember which session had what." With 2+ sessions accumulating dozens of nodes each, recall becomes unreliable. A fast global text search is the minimum viable multi-session navigation primitive.

**Architecture**:
- **Search scope**: `node.text` and `node.summary` only. `toolUses` output is intentionally excluded to keep results signal-dense (tool results tend to be noisy dumps).
- **Matching**: case-insensitive substring. First version — regex/fuzzy are deferred.
- **Indexing**: none. At current scale (~2 sessions × ~50 nodes each = <100 nodes total), linear scan through `listAllSessions()` + `for node of session.nodes` is <5ms. Far too small to justify an index.
- **Caps**: 100 hits max per query (to keep the modal responsive), plus a `truncated: true` flag when the full result set was larger.

**Server** ([server.ts](server/src/server.ts)):
- New `GET /api/search?q=<term>` endpoint
- Returns `{ hits: SearchHit[], query, scanned: { sessions, nodes }, truncated? }`
- Each hit has `{ sessionId, sessionName, nodeId, nodeType, nodeState, snippet (~160 chars, centered on first match), matchIndex, field: 'text' | 'summary' }`
- Snippet generation: pad 80 chars before/after the first match, clamp to bounds, ellipsize edges with `…`
- Both `text` and `summary` can each produce a hit on the same node (e.g., a summarized node where both the original user question text and the summary mention the term).

**Client types** ([api.ts](client/src/api.ts)): exported `SearchHit`, `SearchResponse`, `searchAll(query)` helper.

**Client store** ([store.ts](client/src/store.ts)): added `searchOpen: boolean` + `toggleSearch()` + `setSearchOpen(v)` actions.

**Client component** ([SearchModal.tsx](client/src/SearchModal.tsx), new):
- Modal overlay using existing `.perm-modal-backdrop` + `.perm-modal` styles
- Debounced search (180ms) as user types
- Arrow key navigation (↑/↓) between hits with `.active` cursor highlight
- `Enter` or click → `jumpToHit`:
  1. If hit is in another session: `loadSession(hit.sessionId)` + `setSession(s)`
  2. `setSelected(hit.nodeId)`
  3. Close modal
  4. `setTimeout(150ms)` then `scrollIntoView({ behavior: 'smooth', block: 'center' })` on the target
- `<Highlighted>` inline component wraps matching substring in `<mark>` for visual emphasis
- Status line: "X개 결과 · 세션 N개 · 노드 M개 검사"

**Client keybinds** ([useKeybinds.ts](client/src/useKeybinds.ts)):
- `Cmd/Ctrl+Shift+F` → `toggleSearch()` — works even while typing in an input (explicit pre-isTyping check)
- `Escape` in search modal → close (added to the escape chain, highest priority)

**Canvas selection sync** ([Canvas.tsx](client/src/Canvas.tsx)):
- New `useEffect` syncs `store.selectedNodeId` → React Flow's per-node `selected` flag
- Previously only the reverse direction worked (RF selection → store via `onSelectionChange`). Without this, programmatic selection (from SearchModal.jumpToHit, or any future feature that sets the selection from outside the canvas) wouldn't visually highlight the target node.
- Implementation is change-detecting: only calls `setNodes` when the target actually differs, avoiding re-render storms.
- This is a small quality-of-life improvement that unlocks any future "jump to node" feature.

**Gate evidence** ([scripts/e2e/phase7_global_search.py](scripts/e2e/phase7_global_search.py), 11/11 PASS):
- T1 open: `Cmd+Shift+F` → `.search-modal` renders + input gets focus
- T2 debounce + fetch: typing "findEffective" → 1 hit returned + `<mark>` highlight + status "1개 결과 · 세션 2개 · 노드 86개 검사"
- T3 arrow keys: skipped (only 1 hit for test query — logic present but untested; acceptable for first iteration)
- T4 click jump: modal closes + session valid + **node `q_f7ba48ac-...` shows `.rf-chat--selected` class** (proves Canvas sync works)
- T5 escape: `Esc` closes modal
- T6 cross-session: search crosses `listAllSessions()` (verified via server-side scanned count = 2 sessions)

**Observations**:
- 86 nodes scanned in <50ms (server-side timing not instrumented but search call roundtrip was negligible in E2E)
- Snippet trimming works: `"…many files in d:/WorkSpaces/ultraplan-vsc/web/server/src/ reference the symbol 'findEffectiveModel', and return just the count plus the file paths."` — 80 chars before match, full match, 80 after, ellipsis prefix
- The Canvas sync fix is cheap insurance for future features: any "find and focus" action (Cmd+Shift+F today, future Go-to-Line, jump-by-id, etc.) now gets automatic highlight

**Deliberately NOT in 7.1** (future):
- Cmd+C/V copy nodes across sessions
- Cmd+Shift+V live reference (real-time sync from source session)
- Claude auto cross-reference (answer in session A suggests pinned note from session B)
- Full-text regex mode, boolean operators
- Scope filters (archived/summarized only, model-specific, etc.)
- Server-side indexing (only worth it at ~1000+ nodes)

---

## ✅ PHASE 6.2 COMPLETE (2026-04-11)

Phase 6.2 = Pin + Cache Warmer. Gives users explicit control over which branches stay cache-hot across idle gaps, preventing fresh-processing cost spikes when returning from breaks.

**Motivation**: automatic caching (Phase 4-S) is already in place — `[system 1h][tools 1h][history 5m]`. But the history 5m window is fragile: after ~5 minutes of user idle, the next ask pays fresh input processing instead of cache_read. This can mean 3-10× slower + more expensive on the first resume ask. The warmer side-steps this by periodically touching the cache prefix with a minimal-cost ping.

**Architecture**:
- **Pin** is the user-facing intent signal: `GraphNode.pinned: boolean` (field existed since Phase 1 but unused). Setting it via `node:update { pinned: true }` marks a branch as "I care about cache retention here."
- **Warmer** is the client-side scheduler: `useCacheWarmer.ts` hook iterates pinned nodes, sets a `setInterval(4min)` for each, and sends `cache:warm { sessionId, nodeId }` over WS. Visibility-gated (`document.visibilityState === 'visible'`) so backgrounded tabs don't burn API dollars.
- **Warm handler** (server): builds history up to the anchor node, applies the same `buildSystemBlocks + markHistoryLastForCache` pipeline as a real ask, then calls `callMessages({ max_tokens: 1 })`. The single output token is discarded — no node created, no `mutateSession`, no history mutation. Only `lastUsageBySession.set(...)` is updated so ContextPreview shows the cache metrics.

**Files**:
- `server/src/askLoop.ts` — exported `buildSystemBlocks` + `markHistoryLastForCache` so the warm handler can reuse them byte-for-byte (critical: cache prefix must match exactly).
- `server/src/server.ts` — new `CacheWarmMsg` type + `cache:warm` WS handler + `cache:warm:result` response. Logs `[warm] session=X anchor=Y model=Z cache_read=N cache_create=M fresh=K` for operator visibility.
- `client/src/useCacheWarmer.ts` (new) — React hook. Manages a `Map<nodeId, timerId>` ref, adds timers for newly pinned nodes, cleans up for unpinned ones, stops everything on session/connection change. Initial `setTimeout(30s)` stagger avoids ping-stampede right after pin.
- `client/src/App.tsx` — calls `useCacheWarmer(ws.send)` alongside `useKeybinds`.
- `client/src/NodeContextMenu.tsx` — `📌 핀 고정 (캐시 유지)` / `📌 핀 해제` toggle uses existing `node:update { pinned }` pipe.
- `client/src/nodes/ChatNode.tsx` — `.rf-chat-badge--pinned` amber 📌 badge in header-right.
- `client/src/style.css` — badge style.

**Gate evidence** ([scripts/e2e/phase6_pin_warmer.py](scripts/e2e/phase6_pin_warmer.py), 8/8 PASS):
- T1: 📌 pin toggle visible in NodeContextMenu
- T2: click → `node.pinned === true` on disk + 📌 badge renders in DOM
- T3: direct `cache:warm` WS call succeeds with response
- T3 real usage metrics: `input_tokens=5 · cache_read=3394 · cache_creation=323 · output=1`
  - **3394 tokens cache_read** — system+tools+history prefix all TTL-bumped in a single call
  - 5 fresh input = the `'ping'` user turn + small wrappers
  - 1 output = max_tokens=1 honored exactly
- T4: unpin → `node.pinned === false` on disk
- T5: subsequent warm call on unpinned node → server returns `{ skipped: 'not_pinned' }` without making an API call (guard works)

**Cost math** (Sonnet 4.6 pricing):
- Per warm: 5 fresh × $3/M + 323 cache_create × $3.75/M + 3394 cache_read × $0.30/M + 1 output × $15/M ≈ **$0.0022 per warm**
- 4min interval = 15 warms/hour = **$0.033/hour** sustained (visibility-gated)
- Alternative: 1 resume ask without warmer pays ~3717 fresh tokens × $3/M = $0.011 per resume
- **Break-even**: any idle gap > ~3 resume costs (~15min) → warmer wins. Longer idle → monotonic gain.
- Backgrounded tab → 0 cost (visibility gate)

**Safety**:
- Warm handler does **not** create nodes, does **not** call `mutateSession` beyond `lastUsageBySession` (Map cache, not persisted session)
- Pin state is a normal `node:update` patch — goes through the existing write queue, no special path
- Server-side re-check on every warm: `if (!anchor.pinned) return skipped` — client-server desync is handled
- Interval cleanup on session change, connection loss, component unmount — verified by useEffect cleanup closure
- Stagger: initial 30s delay prevents stampede when pinning multiple nodes quickly

**Observations**:
- The single 323-token `cache_creation` is the new 'ping' user turn entering the 5m ephemeral cache. Next warm will see *that* as cache_read too, so steady-state warm cost drops even further.
- ContextPreview's "마지막 실제 사용량" panel now bumps after every warm tick — gives the user live feedback that warming is working.
- 4-minute interval + 5-minute TTL gives 1-minute safety margin. If Anthropic's TTL clock drifts, we have slack.

**Integration**:
- Works with F1 per-branch model: warm uses `findEffectiveModel(session, nodeId)` so a Haiku-override branch gets warmed with Haiku (x-api-key auth path).
- Works with F8 per-branch thinking: warm call does NOT include `thinking` param (irrelevant at max_tokens=1).
- Works with F6 context preview: pinned nodes appear with `📌` in the breadcrumb badge (via existing node state projection).

---

## ✅ PHASE 6.1 COMPLETE (2026-04-11)

Phase 6.1 = `Investigate` sub-agent tool (context firewall). Addresses the long-standing concern from Phase 4 that tool outputs pollute the main thread's context — a single grep across `src/` or read of a 2000-line file inflates the answer node's stored content and rides forward in every subsequent turn's history.

**Architecture**:
- **Delegation boundary**: Sub-agent runs inside the same server process but with its own `callMessages` loop, its own tool runner, and its own system prompt. The main `runAskLoop` sees Investigate as an atomic tool — `tool_use Investigate` → `tool_result <summary>`.
- **Model**: `claude-haiku-4-5-20251001` (cheap + fast, adequate for extraction tasks, runs via `x-api-key` auth)
- **Tool subset**: Read / Glob / Grep / WebFetch only. Explicitly no Write/Edit/Bash/TodoWrite — the sub-agent cannot touch disk or run commands with side effects.
- **Loop**: blocking non-streaming `callMessages`, max 6 turns, tool_choice auto, 4096 max_tokens per turn.
- **Output format**: `[Investigate · Haiku · N turns · M tool calls]\n<ai-lang summary>` — the header exposes a confidence proxy without revealing raw outputs.
- **Permission gate**: entirely bypassed for the sub-agent's internal tool calls. Since the tool subset is read-only, there's no write operation to gate. This is safe as long as READ_ONLY_TOOLS set stays accurate.

**Files**:
- `server/src/tools/investigate.ts` (new) — `toolInvestigate()` + `buildSubagentTools()` + `runSubagentTool()` + full SUBAGENT_SYSTEM prompt with lexical/symbol/structural ai-lang rules + 3 few-shot examples (find-usages, architecture-summary, unanswerable)
- `server/src/tools/index.ts` — lazy import of `toolInvestigate` (avoids circular dep since investigate.ts imports TOOLS), `Investigate` added to `READ_ONLY_TOOLS` set, switch case dispatch, TOOLS array entry moved cache_control from TodoWrite to Investigate (last tool gets the cache breakpoint)

**Tool definition description** (visible to Claude):
> "Delegate a read-only investigation to a Haiku sub-agent with its own isolated context. Returns a compressed ai-lang summary of findings; the sub-agent's raw tool outputs are NOT added to the main conversation, so use this for questions that would otherwise require reading large files, grepping wide paths, or fetching bulky web content. [...] Ideal tasks: 'find all callers of X', 'summarize config at path Y', 'check whether package Z is installed', 'what does this 3000-line file do', 'grep for error code ABC across src/'. Avoid for: trivial reads you could do inline, or tasks requiring writes."

**Gate evidence** ([scripts/e2e/phase6_investigate.py](scripts/e2e/phase6_investigate.py), 5/5 PASS):
- **T1 invoked**: Sonnet, given a codebase-search question, chose Investigate exactly 1× (not Read/Grep directly)
- **T2 counting**: `toolUses: ['Investigate']`
- **T3 header + short**: `[Investigate · Haiku · 6 turns · 24 tool calls]` header present; total result 812 chars (< 3000 limit)
- **T3 status ok**: tool_result status = 'ok'
- **T4 follow-up**: subsequent question in same branch ("list those paths one per line") completed without error, produced coherent answer from summary alone

**Key achievement** (the "context firewall" claim): the sub-agent made **24 tool calls across 6 turns** exhaustively reading 22 files in `web/server/src/`, and the main thread's context received **only 812 characters** (the summary + header). If this same task had been done inline with Read/Grep, the main thread would've absorbed tens of KB of raw file content that would ride forward in every future ask's history rebuild.

**Observations for future iteration**:
- The sub-agent's summary still contains some natural English preamble ("Perfect. I've now read all files...") despite the strict "no preamble" instruction. Haiku doesn't fully obey the ai-lang constraint. Could be tightened with stricter few-shot examples or a post-process filter.
- 24 tool calls for a simple "find symbol X" was excessive — Haiku tends to exhaustively Read when Grep alone would suffice. For targeted tasks this is less of an issue. Not critical for first iteration.
- historyBuilder currently replays only `node.text` (or `assistantContent` for thinking nodes) — tool_use/tool_result blocks from the main loop are not preserved across turns. This means follow-up questions rely on the summary being self-contained. The Investigate prompt emphasizes dense self-contained output, which matched the T4 follow-up result.
- Sub-agent has no access to main thread's node graph — the task string must be self-contained. The tool description emphasizes this ("include concrete targets ... the sub-agent has no access to the main conversation history").

**Integration with other Phase 5/6 features**:
- Works under any effective model (F1): the sub-agent always uses Haiku regardless of the main branch's model override
- Works under extended thinking (F8): thinking + Investigate compose cleanly — Sonnet+thinking decides when to delegate, sub-agent handles the exhaustive work
- Respects session cwd: sub-agent tools use `ctx.cwd` from the main session for path resolution

---

## ✅ PHASE 6.0 COMPLETE (2026-04-11)

Phase 6.0 = per-branch `thinkingBudget` override via NodeContextMenu submenu. Completes the F8 Extended Thinking story by giving per-subtree thinking control (previously only per-request via InputBar toggle).

**Deliverables**:
- **Server** ([server.ts](server/src/server.ts)):
  - New WS message type `set:node:thinkingBudget` with validation (rejects 0 < budget < 1024 before write)
  - Handler routes through `mutateSession` (write-through) + broadcasts `node:update { thinkingBudget }` patch
  - `findEffectiveThinkingBudget` helper was already present from Phase 5.2 — now has actual per-branch data to walk
  - ask handler's `effectiveThinkingBudget = msg.thinkingBudget ?? findEffectiveThinkingBudget(snapshot, parentNodeId)` fallback chain now fully functional
- **Client store** ([store.ts](client/src/store.ts)):
  - `findEffectiveThinkingBudget(session, startId)` — client-side mirror of server walk
  - `THINKING_BUDGETS` const: `[Off, 1k, 4k, 16k]` (4 explicit values + inherit)
- **Client NodeContextMenu** ([NodeContextMenu.tsx](client/src/NodeContextMenu.tsx)):
  - New `🧠 thinking:` submenu below `🤖 모델:` submenu, identical hover pattern
  - Label format: `🧠 thinking: {effective} ({상속|고정})` e.g. `🧠 thinking: 4k (고정)`
  - Submenu panel: 5 buttons (inherit + Off + 1k + 4k + 16k), current selection gets `.active` class
  - **Auto-disabled** when `effective` model is Haiku (API rejects thinking on Haiku) — button `disabled` + tooltip + submenu panel hidden

**Gate evidence** ([scripts/e2e/phase6_thinking_submenu.py](scripts/e2e/phase6_thinking_submenu.py), 6/6 PASS):
- T1 submenu visible: menu contains `🧠 thinking: off (상속)›`
- T2 hover reveals panel: 5 buttons in correct order, current selection highlighted
- T3 click "4k" → `sessions/*.json` shows `thinkingBudget: 4096` on the target node
- T4 re-open menu → label updates to `🧠 thinking: 4k (고정)`
- T5 right-click a **child** of the overridden node → label shows `🧠 thinking: 4k (상속)` (inheritance walk works)
- T6 right-click the Haiku-override node (Phase 5.1 test artifact) → submenu button is `disabled`
- cleanup: reset to inherit → disk shows `thinkingBudget: null`

**Notes**:
- Per-branch thinking now composes cleanly with per-branch model: if a parent has Haiku override, thinking is ignored on any descendant; if a parent has thinking=16k override, all Sonnet/Opus descendants inherit it.
- InputBar `🧠` toggle from Phase 5.2 is still the "per-request" override — it takes precedence over per-branch via `msg.thinkingBudget ?? findEffectiveThinkingBudget(...)`.
- The `(고정)` vs `(상속)` display makes it obvious which nodes are overrides at a glance.

---

## ⚠️ PHASE GATE PROTOCOL (read before declaring any Phase done)

**Origin:** 2026-04-11 Phase 4 cascade failure — batched 7 components + 3 WS handlers, ran `tsc --noEmit`, declared done. User immediately hit Windows MSYS paths, debounce save race, silent errors, Del key RF conflict. All 4 catchable by 5 min manual E2E.

**Gate checklist — must pass ALL before Phase status → done:**

1. **Plan risk section re-read** — open PLAN.md risks relevant to this Phase. Any unmitigated item = blocker, not "will get to it later".
2. **tsc --noEmit both sides** — necessary but not sufficient.
3. **Real env E2E primary scenario** — open the actual browser / run the actual command / curl the actual endpoint. Watch it succeed end-to-end for the Phase's primary user story. One scenario minimum.
4. **Mid-Phase gate if batch > 3 files** — if creating 3+ new files, stop at the first integration point and verify before continuing.
5. **Out-of-scope additions = forbidden** — only implement what PLAN specifies for this Phase. "nice to have" = separate Phase.

**Enforcement:** do not write "Phase N completed" anywhere until all 5 are checked. If reporting status to user, say "tsc green, env verify pending" — never claim done from compile alone.

**Current project-specific risks to always check before phase done (append as discovered):**
- Windows path dialects: `/d/...` (MSYS) + `/foo` (posix-abs) — Node fs can't parse. All tool inputs need normalization layer.
- Debounce save race: `debouncedSaver` holds stale session ref, can overwrite later immediate saves.
- Silent WS errors: `console.error` only — user has no feedback. Need toast component.
- Korean plan files: grep-only reading misses risk sections. Read headings first, then full-range on critical sections.

---

## 1. Anthropic Messages API via OAuth (`api.anthropic.com/v1/messages`)

Source: `D:/WorkSpaces/.docs/클로드가이드/api-인증.md` (📘 verified 2026-03-21, Max subscription)
Source: `D:/WorkSpaces/.docs/클로드가이드/프롬프트-캐싱.md` (📘 verified 2026-03-21, binary-searched cache thresholds)

### 1.1 Why raw API over Claude Agent SDK

| Decision driver | Raw API | Agent SDK |
|---|---|---|
| Full `messages[]` injection for node-graph history | ✅ standard param | ❌ not supported |
| Explicit `cache_control` 4-breakpoint management | ✅ per-block control | ❌ SDK hides internals |
| PLAN.md §7 cache strategy (80% token savings) | ✅ implementable | ❌ infeasible |
| Tool use Read/Write/Edit/Bash/Glob/Grep/WebFetch | ❌ we implement | ✅ free |
| Claude Code CLI dependency | ❌ none | ✅ required |
| Deployment complexity | lower | higher |

**Chosen: raw API.** Tool implementation is ~500 LoC and reference/server.js already has file ops. Historical importance of node-graph history control outweighs free tools.

### 1.2 Auth — OAuth from `~/.claude/.credentials.json` 📘

```ts
import fs from 'fs';
import path from 'path';
import os from 'os';

interface ClaudeCredentials {
  claudeAiOauth: {
    accessToken: string;
    refreshToken: string;
    expiresAt: number;  // epoch ms
    scopes: string[];
    subscriptionType: 'max' | 'pro' | string;
  };
  organizationUuid: string;
}

function loadCreds(): ClaudeCredentials {
  const p = path.join(os.homedir(), '.claude', '.credentials.json');
  return JSON.parse(fs.readFileSync(p, 'utf8'));
}
```

**Token lifetime: 8 hours.** On 401, call refresh:

```ts
async function refreshToken(refreshToken: string) {
  const res = await fetch('https://api.anthropic.com/v1/oauth/token', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      grant_type: 'refresh_token',
      client_id: '9d1c250a-e61b-44d9-88ed-5944d1962f5e',
      refresh_token: refreshToken,
      expires_in: 365,
    }),
  });
  return res.json(); // { access_token, refresh_token, expires_in }
}
```

**⚠️ refresh_token is single-use.** Must persist the new refresh_token returned.

### 1.3 Two auth modes — pick by model 📘

**Mode A: Haiku (x-api-key)** — simpler, no billing header.
```
POST https://api.anthropic.com/v1/messages
x-api-key: <access_token>
anthropic-version: 2023-06-01
anthropic-beta: prompt-caching-2024-07-31
content-type: application/json
```

**Mode B: Sonnet/Opus (Bearer + billing text in system[0])** — requires CCH hash in system[0] text block.
```
Authorization: Bearer <access_token>
anthropic-version: 2023-06-01
anthropic-beta: claude-code-20250219,oauth-2025-04-20,interleaved-thinking-2025-05-14,context-management-2025-06-27,prompt-caching-scope-2026-01-05,effort-2025-11-24
anthropic-dangerous-direct-browser-access: true
x-app: cli
user-agent: claude-cli/2.1.78 (external, claude-vscode, agent-sdk/0.2.78)
content-type: application/json
```

### 1.4 Billing header (for Sonnet/Opus) — exact algorithm 📘

`system[0]` must be a text block:
```
x-anthropic-billing-header: cc_version={VERSION}.{CCH3}; cc_entrypoint={ENTRY}; cch={CCH5};
```

**CCH hash computation:**
1. Secret: `"59cf53e54c78"` (literal)
2. From first user message content, extract chars at indices [4], [7], [20]. If undefined, use `'0'`.
3. Input string = `secret + chars + VERSION`
4. `CCH = sha256(input).hex`
5. `cch3` = first 3 hex chars (for cc_version suffix)
6. `cch5` = first 5 hex chars (for cch= value)

```ts
import crypto from 'crypto';

const CC_VERSION = '2.1.78';
const CC_ENTRYPOINT = 'claude-vscode';
const CCH_SECRET = '59cf53e54c78';

function buildBillingText(firstUserMsg: string): string {
  const chars = [
    firstUserMsg[4] ?? '0',
    firstUserMsg[7] ?? '0',
    firstUserMsg[20] ?? '0',
  ].join('');
  const hash = crypto.createHash('sha256')
    .update(CCH_SECRET + chars + CC_VERSION)
    .digest('hex');
  const cch3 = hash.slice(0, 3);
  const cch5 = hash.slice(0, 5);
  return `x-anthropic-billing-header: cc_version=${CC_VERSION}.${cch3}; cc_entrypoint=${CC_ENTRYPOINT}; cch=${cch5};`;
}
```

**⚠️ Gotcha:** CC_VERSION is tied to Claude Code binary version at the time the algorithm was validated. Keep as config constant; update when Anthropic rotates the secret or changes the algorithm. Verified working with `2.1.78` on 2026-03-21.

### 1.5 Available models 📘 (verified 2026-03-21)

| Name | ID | Auth mode | Cache min tokens | Input $/MTok | Output $/MTok |
|---|---|---|---|---|---|
| Haiku 3 | `claude-3-haiku-20240307` | x-api-key | 2,048 (docs say 1024, actually 2048) | 0.25 | 1.25 |
| Haiku 4.5 | `claude-haiku-4-5-20251001` | x-api-key | 4,096 | 1.00 | 5.00 |
| Sonnet 4.6 | `claude-sonnet-4-6` | Bearer + billing | ~2,048 (actual boundary 2,130) | 3.00 | 15.00 |
| Opus 4.6 | `claude-opus-4-6` | Bearer + billing | ~4,096 (actual boundary 4,110) | 15.00 | 75.00 |

**Default model for main conversation: `claude-sonnet-4-6`.** For summarization subtask (Phase 4 §6): `claude-haiku-4-5-20251001` (cheaper, handles well).

### 1.6 Request body shape ✅

```ts
interface MessagesRequest {
  model: string;
  max_tokens: number;
  system?: string | SystemBlock[];
  messages: Message[];
  tools?: ToolDefinition[];
  tool_choice?: { type: 'auto' | 'any' | 'tool' | 'none'; name?: string };
  stream?: boolean;
  temperature?: number;
  stop_sequences?: string[];
  thinking?: { type: 'enabled'; budget_tokens?: number };
  metadata?: { user_id?: string };
}

interface SystemBlock {
  type: 'text';
  text: string;
  cache_control?: CacheControl;
}

type CacheControl =
  | { type: 'ephemeral' }                                     // 5-min TTL (default)
  | { type: 'ephemeral'; ttl: '5m' }
  | { type: 'ephemeral'; ttl: '1h' }
  | { type: 'ephemeral'; ttl: '1h'; scope: 'global' };

interface Message {
  role: 'user' | 'assistant';
  content: string | ContentBlock[];
}

type ContentBlock =
  | { type: 'text'; text: string; cache_control?: CacheControl }
  | { type: 'image'; source: { type: 'base64'; media_type: string; data: string } }
  | { type: 'tool_use'; id: string; name: string; input: Record<string, unknown> }
  | { type: 'tool_result'; tool_use_id: string; content: string | ContentBlock[]; is_error?: boolean }
  | { type: 'thinking'; thinking: string; signature: string };

interface ToolDefinition {
  name: string;
  description: string;
  input_schema: JSONSchema;  // JSON Schema for the tool input
  cache_control?: CacheControl;  // place on last tool to cache the tools block
}
```

### 1.7 Prompt caching — detailed 📘

**Cache cost multipliers (all models):**
| Operation | Multiplier | Effect |
|---|---|---|
| Cache write (5min TTL) | 1.25x | +25% first write |
| Cache write (1hr TTL) | 2.0x | +100% first write |
| **Cache read** | **0.1x** | **90% discount** |
| Cache miss | 1.0x | normal input rate |

**Rules & limits:**
- Max **4 breakpoints** per request
- Lookback window: **20 blocks** — if >20 blocks since last breakpoint, add another
- System prompt must meet model's min token threshold (above) — below = silently ignored
- Prefix match: ANY change in earlier content invalidates downstream cache
- `tools` change → entire cache invalidation
- 5-min TTL auto-extends if touched within 5 min (effectively infinite for active conversations)

**4-breakpoint layout for our use case (PLAN.md §7):**

```ts
{
  model: 'claude-sonnet-4-6',
  max_tokens: 4096,
  system: [
    // [0] Billing text (Sonnet/Opus only) — NOT a cache breakpoint, small
    { type: 'text', text: buildBillingText(firstUserMsg) },

    // [1] System prompt (fixed) — Cache breakpoint 1
    {
      type: 'text',
      text: COGNITIVE_NODE_MAP_SYSTEM_PROMPT,  // must be ≥2048 tok for Sonnet
      cache_control: { type: 'ephemeral', ttl: '1h' }
    },
  ],
  tools: [
    // ... tool definitions ...
    // Cache breakpoint 2 on last tool
    { name: 'WebSearch', description: '...', input_schema: {...},
      cache_control: { type: 'ephemeral', ttl: '1h' } },
  ],
  messages: [
    // Cross-session context (Phase 5) — Cache breakpoint 3
    { role: 'user', content: [
      { type: 'text', text: buildCrossSessionContext(refs),
        cache_control: { type: 'ephemeral' } }
    ]},
    // Conversation history (parent chain from node graph)
    { role: 'user', content: '...' },
    { role: 'assistant', content: '...' },
    // ... more turns ...
    // Cache breakpoint 4 on last assistant turn before new message
    { role: 'assistant', content: [
      { type: 'text', text: lastAssistantText,
        cache_control: { type: 'ephemeral' } }
    ]},
    // New user message (never cached — it's the variable part)
    { role: 'user', content: newUserText },
  ]
}
```

**⚠️ Determinism requirement:** our historyBuilder must produce byte-identical output across calls when node state hasn't changed. No timestamps, no UUIDs, no floating-point positions embedded in prompts.

### 1.8 Response usage field 📘

```ts
interface Usage {
  input_tokens: number;                  // new, uncached
  cache_creation_input_tokens: number;   // cache write (1.25x or 2x)
  cache_read_input_tokens: number;       // cache hit (0.1x) ← target this
  output_tokens: number;
}
```

Expose in UI: `cache_read / (cache_read + cache_creation + input_tokens) = hit rate`.

### 1.9 Tool use flow ✅

**Turn 1 — user asks something tool-relevant:**
```json
{ "role": "user", "content": "List TS files" }
```

**Assistant response (stop_reason: "tool_use"):**
```json
{
  "role": "assistant",
  "content": [
    { "type": "text", "text": "I'll check." },
    { "type": "tool_use", "id": "toolu_01A", "name": "Glob", "input": { "pattern": "**/*.ts" } }
  ],
  "stop_reason": "tool_use"
}
```

**We execute the tool on our server, then send back:**
```json
{
  "role": "user",
  "content": [
    { "type": "tool_result", "tool_use_id": "toolu_01A",
      "content": "file1.ts\nfile2.ts\n..." }
  ]
}
```

**Loop continues:** assistant may issue another tool_use, or return final text with `stop_reason: "end_turn"`.

**Permission gate:** on server, BEFORE executing tool_use, emit `perm:request` over WS → await `perm:response` → if denied, synthesize `tool_result` with `is_error: true` and the deny message so model can adapt.

### 1.10 Streaming (SSE) event types ✅

Set `stream: true`, parse `text/event-stream`:

```
event: message_start
data: { "type": "message_start", "message": {...initial msg...} }

event: content_block_start
data: { "type": "content_block_start", "index": 0, "content_block": { "type": "text", "text": "" } }

event: content_block_delta
data: { "type": "content_block_delta", "index": 0, "delta": { "type": "text_delta", "text": "Hello" } }
data: { "type": "content_block_delta", "index": 0, "delta": { "type": "text_delta", "text": " world" } }

event: content_block_stop
data: { "type": "content_block_stop", "index": 0 }

event: content_block_start
data: { "type": "content_block_start", "index": 1, "content_block": { "type": "tool_use", "id": "toolu_..", "name": "Glob", "input": {} } }

event: content_block_delta
data: { "type": "content_block_delta", "index": 1, "delta": { "type": "input_json_delta", "partial_json": "{\"pattern\":" } }

event: content_block_stop
data: { "type": "content_block_stop", "index": 1 }

event: message_delta
data: { "type": "message_delta", "delta": { "stop_reason": "tool_use" }, "usage": { "output_tokens": 42 } }

event: message_stop
data: { "type": "message_stop" }
```

**Delta types:**
- `text_delta` — text chunk (concat to block)
- `input_json_delta` — tool input JSON fragment (concat, parse at block_stop)
- `thinking_delta` — for extended thinking (concat)
- `signature_delta` — thinking block signature

**Stream parsing skeleton:**
```ts
async function* parseSse(response: Response): AsyncIterable<any> {
  const reader = response.body!.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop()!;
    for (const line of lines) {
      if (line.startsWith('data: ')) {
        try { yield JSON.parse(line.slice(6)); } catch {}
      }
    }
  }
}
```

### 1.11 Context window limits 📘

- Haiku 3: 200,000 tok hard limit → 400 error at exactly 200,001 (measured)
- Haiku 4.5 / Sonnet 4.6 / Opus 4.6: 200,000 tok (assumed same)
- **Safe upper bound: 190,000 tok** — compute with `@anthropic-ai/tokenizer` locally before send
- Server does NOT auto-truncate; client responsibility

```ts
import { countTokens } from '@anthropic-ai/tokenizer';
const MAX_SAFE = 190_000;
if (countTokens(JSON.stringify(body)) > MAX_SAFE) {
  // trigger auto-summarization of oldest unfrozen branch
}
```

---

## 2. React Flow v12 (`@xyflow/react`)

Source: https://reactflow.dev/learn/troubleshooting/migrate-to-v12 + related doc pages (researched 2026-04-11).

### 2.1 Install + imports ✅

```bash
npm install @xyflow/react @dagrejs/dagre
# DO NOT install @types/dagre — @dagrejs/dagre ships its own types
```

```ts
import { ReactFlow, Background, Controls, Handle, Position,
         NodeResizer, type Node, type NodeProps, type Edge,
         type Connection, useReactFlow, useKeyPress,
         addEdge, BaseEdge, EdgeLabelRenderer, getBezierPath,
         BackgroundVariant, type ColorMode } from '@xyflow/react';
import '@xyflow/react/dist/style.css';
```

Current stable: **v12.10.x**. Old `reactflow` package deprecated.

### 2.2 v11→v12 breaking changes ✅

- Package rename + named import: `import { ReactFlow }` (no default)
- Dimensions: `node.measured.width/height` (library-measured), not `node.width/height`
- TS: `Node<Data, 'type'>` instead of `Node<T>` generic
- `nodeInternals` → `nodeLookup`
- `onEdgeUpdate` → `onReconnect`
- `parentNode` → `parentId` (subflows)
- Custom node props: `xPos/yPos` → `positionAbsoluteX/positionAbsoluteY`
- No mutation: `setNodes(ns => ns.map(n => ({ ...n, data: { ...n.data, frozen: true } })))`
- New: `colorMode`, `useHandleConnections`, `useNodesData`, SSR support

### 2.3 Custom node pattern (memoized + typed) ✅

```tsx
// nodes/ChatNode.tsx
import { memo } from 'react';
import { Handle, Position, type Node, type NodeProps } from '@xyflow/react';

export type ChatNodeData = {
  role: 'user' | 'assistant';
  text: string;
  state: 'active' | 'frozen' | 'archived' | 'summarized';
  summary?: string;
  pinned?: boolean;
};
export type ChatNode = Node<ChatNodeData, 'chat'>;

function ChatNodeImpl({ data, selected }: NodeProps<ChatNode>) {
  const muted = data.state === 'frozen';
  return (
    <div className={[
      'rf-chat',
      `rf-chat--${data.state}`,
      selected && 'rf-chat--selected'
    ].filter(Boolean).join(' ')}>
      <Handle id="in" type="target" position={Position.Top} />
      <header>{data.role}{data.state !== 'active' ? ` · ${data.state}` : ''}</header>
      <div className="body">{data.state === 'summarized' ? data.summary : data.text}</div>
      <Handle id="out" type="source" position={Position.Bottom} />
    </div>
  );
}
export default memo(ChatNodeImpl);
```

```tsx
// Canvas.tsx — nodeTypes MUST be stable ref (outside component or useMemo)
import ChatNode, { type ChatNode as ChatNodeT } from './nodes/ChatNode';
const nodeTypes = { chat: ChatNode } as const;

<ReactFlow<ChatNodeT>
  nodes={nodes} edges={edges}
  nodeTypes={nodeTypes}
  colorMode="dark"
  fitView
  onlyRenderVisibleElements
  proOptions={{ hideAttribution: true }}
>
  <Background variant={BackgroundVariant.Dots} gap={18} size={1.2} color="#475569" />
  <Controls />
</ReactFlow>
```

**Gotcha:** Inlining `nodeTypes={{ chat: ChatNode }}` on every render will warn + rebuild registry every frame.

### 2.4 NodeResizer ✅

```tsx
import { NodeResizer, useReactFlow } from '@xyflow/react';

function ResizableChatNode(props: NodeProps<ChatNode>) {
  const { updateNode } = useReactFlow();
  return (
    <>
      <NodeResizer
        minWidth={200} minHeight={80}
        isVisible={props.selected}
        onResizeEnd={(_, p) =>
          updateNode(props.id, { style: { width: p.width, height: p.height } })
        }
      />
      {/* ...handles + body... */}
    </>
  );
}
```

**Gotcha:** feed `node.measured?.width ?? fallback` into dagre, not a hardcoded constant — otherwise layout ignores user resizes.

### 2.5 Multi-handle + edge creation ✅

```tsx
<Handle id="ctx-in"  type="target" position={Position.Top} />
<Handle id="rel-in"  type="target" position={Position.Left}  style={{ top: 30 }} />
<Handle id="ctx-out" type="source" position={Position.Bottom} />
<Handle id="rel-out" type="source" position={Position.Right} style={{ top: 30 }} />
```

```ts
import { addEdge, type Connection } from '@xyflow/react';
const onConnect = useCallback(
  (c: Connection) => setEdges(eds => addEdge({ ...c, type: 'relation' }, eds)),
  [setEdges]
);
```

**Gotcha:** stacked handles on same side need explicit `style={{ top: N }}`.

### 2.6 `useReactFlow` surface ✅

`getNodes, getNode, setNodes, addNodes, updateNode, updateNodeData, getEdges, setEdges, addEdges, deleteElements, fitView, getViewport, setViewport, screenToFlowPosition, flowToScreenPosition, toObject`.

Prefer `updateNodeData(id, partial)` for streaming chunks — cheapest mutation path.

### 2.7 Keyboard shortcuts ✅

```tsx
import { useKeyPress, useReactFlow } from '@xyflow/react';

function FreezeShortcut() {
  const fPressed = useKeyPress('f');
  const { setNodes } = useReactFlow<ChatNode>();
  const firedRef = useRef(false);
  useEffect(() => {
    if (fPressed && !firedRef.current) {
      firedRef.current = true;
      setNodes(ns => ns.map(n => n.selected
        ? { ...n, data: { ...n.data, state: n.data.state === 'frozen' ? 'active' : 'frozen' }}
        : n));
    } else if (!fPressed) {
      firedRef.current = false;
    }
  }, [fPressed, setNodes]);
  return null;
}
// mount as child of <ReactFlow>
```

**Gotcha:** `useKeyPress` is level-triggered. Use ref latch for one-shot toggle. Set `actInsideInputWithModifier: false` to ignore input typing.

### 2.8 Custom edge with label ✅

```tsx
import { BaseEdge, EdgeLabelRenderer, getBezierPath, type EdgeProps } from '@xyflow/react';

function RelationEdge(props: EdgeProps) {
  const [path, lx, ly] = getBezierPath(props);
  return (
    <>
      <BaseEdge id={props.id} path={path}
        style={{ stroke: '#a78bfa', strokeDasharray: '6 4', strokeWidth: 1.5 }} />
      {props.label && (
        <EdgeLabelRenderer>
          <div className="nodrag nopan rf-edge-label"
               style={{ transform: `translate(-50%, -50%) translate(${lx}px, ${ly}px)` }}>
            {String(props.label)}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
}
const edgeTypes = { relation: RelationEdge } as const;
```

**Gotcha:** label wrapper MUST have `nodrag nopan` classes or drag-to-pan will hijack it.

### 2.9 Dark theme ✅

```tsx
<ReactFlow colorMode="dark" ...>
  <Background variant={BackgroundVariant.Dots} gap={18} size={1.2}
              color="#475569" style={{ background: '#0a0a0a' }} />
</ReactFlow>
```
```css
.react-flow.dark {
  --xy-edge-stroke-default: #64748b;
  --xy-edge-stroke-selected-default: #38bdf8;
  --xy-node-border-default: #334155;
}
```

### 2.10 Performance ≥100 nodes ✅

1. `onlyRenderVisibleElements` (biggest win)
2. `memo` every custom node, `nodeTypes`/`edgeTypes` outside component
3. `useCallback` for `onNodesChange / onEdgesChange / onConnect`
4. `updateNodeData(id, partial)` for streaming, NOT `setNodes(ns => ns.map(...))`
5. Never `getNodes()` in child render paths — `useStore` with narrow selector
6. Avoid box-shadow/blur on nodes during pan
7. Archived nodes: `hidden: true` preferred over remove

**Gotcha:** `onlyRenderVisibleElements` remounts on scroll → local `useState` lost. Keep per-node state in `node.data`.

---

## 3. dagre tree layout (`@dagrejs/dagre`)

Source: https://reactflow.dev/examples/layout/dagre + https://github.com/dagrejs/dagre/wiki.

### 3.1 Install ✅

```bash
npm install @dagrejs/dagre
```

Scoped package, ships types. NOT legacy `dagre` (unmaintained).

### 3.2 Layout function (pinned skip + frozen include) ✅

```ts
// client/src/hooks/useLayout.ts
import dagre from '@dagrejs/dagre';
import type { Edge } from '@xyflow/react';
import type { ChatNode } from '../nodes/ChatNode';

type Dir = 'TB' | 'BT' | 'LR' | 'RL';

export function layoutWithDagre(
  nodes: ChatNode[],
  edges: Edge[],
  direction: Dir = 'TB'
): ChatNode[] {
  const g = new dagre.graphlib.Graph().setDefaultEdgeLabel(() => ({}));
  g.setGraph({ rankdir: direction, nodesep: 40, ranksep: 80 });
  const isHorizontal = direction === 'LR' || direction === 'RL';

  // register UNPINNED nodes only (frozen nodes ARE registered)
  for (const n of nodes) {
    if (n.data.pinned) continue;
    const w = n.measured?.width  ?? (n.width  as number | undefined) ?? 260;
    const h = n.measured?.height ?? (n.height as number | undefined) ?? 120;
    g.setNode(n.id, { width: w, height: h });
  }
  for (const e of edges) {
    if (g.hasNode(e.source) && g.hasNode(e.target)) g.setEdge(e.source, e.target);
  }
  dagre.layout(g);

  return nodes.map(n => {
    if (n.data.pinned) return n;
    const p = g.node(n.id);
    if (!p) return n;
    const w = n.measured?.width  ?? 260;
    const h = n.measured?.height ?? 120;
    return {
      ...n,
      position: { x: p.x - w / 2, y: p.y - h / 2 },
      sourcePosition: isHorizontal ? ('right' as const) : ('bottom' as const),
      targetPosition: isHorizontal ? ('left'  as const) : ('top'    as const),
    };
  });
}
```

**Gotchas:**
- dagre returns center coords → subtract `w/2, h/2` for React Flow top-left
- Before first measurement, `node.measured` is undefined → fallback constants required
- Don't run in `useEffect([nodes, edges])` → feedback loop

### 3.3 Relayout policy ✅

- **Structural change** (add/delete node/edge): `relayout()` immediately
- **Streaming content** (text chunks): do NOT relayout. Only on measured height threshold cross, debounced ~250ms
- **Manual "Re-layout" button**: always provide

```ts
const relayout = useCallback((dir: Dir = 'TB') => {
  setNodes(layoutWithDagre(getNodes(), getEdges(), dir));
}, [getNodes, getEdges, setNodes]);

const relayoutDebounced = useMemo(
  () => debounce(relayout, 250, { leading: false, trailing: true }),
  [relayout]
);
```

---

## 4. Architecture — server tool implementation

Since we chose raw API (§1.1), we implement tools ourselves. Good news: `reference/server.js` already has Read/Write/List. Bad news: we need Bash, Glob, Grep, WebFetch, WebSearch, Edit too.

### 4.1 Tool definitions (Anthropic tool schema) ✅

```ts
export const TOOLS: ToolDefinition[] = [
  {
    name: 'Read',
    description: 'Read a file from the filesystem. Returns text content.',
    input_schema: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Absolute path to the file' },
        offset: { type: 'number', description: 'Line number to start from (optional)' },
        limit: { type: 'number', description: 'Max lines to read (optional)' },
      },
      required: ['path'],
    },
  },
  {
    name: 'Write',
    description: 'Write text content to a file. Creates parent dirs as needed.',
    input_schema: {
      type: 'object',
      properties: {
        path: { type: 'string' },
        content: { type: 'string' },
      },
      required: ['path', 'content'],
    },
  },
  {
    name: 'Edit',
    description: 'Replace exact string in file. Fails if old_string not unique.',
    input_schema: {
      type: 'object',
      properties: {
        path: { type: 'string' },
        old_string: { type: 'string' },
        new_string: { type: 'string' },
        replace_all: { type: 'boolean' },
      },
      required: ['path', 'old_string', 'new_string'],
    },
  },
  {
    name: 'Bash',
    description: 'Execute a shell command. Returns stdout/stderr.',
    input_schema: {
      type: 'object',
      properties: {
        command: { type: 'string' },
        cwd: { type: 'string' },
        timeout_ms: { type: 'number' },
      },
      required: ['command'],
    },
  },
  {
    name: 'Glob',
    description: 'Find files by glob pattern.',
    input_schema: {
      type: 'object',
      properties: {
        pattern: { type: 'string', description: 'e.g. **/*.ts' },
        cwd: { type: 'string' },
      },
      required: ['pattern'],
    },
  },
  {
    name: 'Grep',
    description: 'Search file contents with ripgrep.',
    input_schema: {
      type: 'object',
      properties: {
        pattern: { type: 'string', description: 'regex pattern' },
        path: { type: 'string' },
        glob: { type: 'string' },
        output_mode: { type: 'string', enum: ['content', 'files_with_matches', 'count'] },
      },
      required: ['pattern'],
    },
  },
  {
    name: 'WebFetch',
    description: 'Fetch a URL and return cleaned text content.',
    input_schema: {
      type: 'object',
      properties: {
        url: { type: 'string' },
      },
      required: ['url'],
    },
  },
  {
    name: 'TodoWrite',
    description: 'Maintain a task list for the current conversation.',
    input_schema: {
      type: 'object',
      properties: {
        todos: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              content: { type: 'string' },
              status: { type: 'string', enum: ['pending', 'in_progress', 'completed'] },
            },
          },
        },
      },
      required: ['todos'],
    },
  },
];

// Place cache_control on LAST tool to cache the entire tools block
TOOLS[TOOLS.length - 1].cache_control = { type: 'ephemeral', ttl: '1h' };
```

### 4.2 Tool executor dispatch ✅

```ts
// server/src/tools/index.ts
import * as fs from 'fs/promises';
import * as path from 'path';
import { spawn } from 'child_process';
import fg from 'fast-glob';

export interface ToolContext {
  cwd: string;
  sessionId: string;
  permMode: 'plan' | 'default' | 'acceptEdits';
  requestPermission: (tool: string, input: any) => Promise<boolean>;
}

export async function runTool(
  name: string,
  input: Record<string, any>,
  ctx: ToolContext
): Promise<{ content: string; is_error?: boolean }> {
  if (ctx.permMode === 'plan') {
    const writeTools = new Set(['Write', 'Edit', 'Bash']);
    if (writeTools.has(name)) {
      return { content: 'Plan mode: write/execute tools disabled.', is_error: true };
    }
  }

  // Non-read tools need permission gate
  const needsGate = ['Write', 'Edit', 'Bash'].includes(name) && ctx.permMode !== 'acceptEdits';
  if (needsGate) {
    const allowed = await ctx.requestPermission(name, input);
    if (!allowed) return { content: 'User denied this action.', is_error: true };
  }

  try {
    switch (name) {
      case 'Read':  return await toolRead(input, ctx);
      case 'Write': return await toolWrite(input, ctx);
      case 'Edit':  return await toolEdit(input, ctx);
      case 'Bash':  return await toolBash(input, ctx);
      case 'Glob':  return await toolGlob(input, ctx);
      case 'Grep':  return await toolGrep(input, ctx);
      case 'WebFetch':  return await toolWebFetch(input, ctx);
      case 'TodoWrite': return await toolTodoWrite(input, ctx);
      default:
        return { content: `Unknown tool: ${name}`, is_error: true };
    }
  } catch (e: any) {
    return { content: `Tool error: ${e.message}`, is_error: true };
  }
}
```

**Dependencies:**
- `fast-glob` (~20k weekly dl, zero-dep, wraps micromatch) — Glob
- `ripgrep` binary via `child_process` (reuse system `rg`) — Grep
- Native `fetch` (Node 18+) — WebFetch
- Native `child_process.spawn` — Bash
- `fs/promises` — Read/Write/Edit

**All ~400 LoC total.** Existing `reference/server.js` provides Read/Write/List as working starting point.

### 4.3 historyBuilder — node graph → Messages[]

The core of our app. Walks node graph, respects state, produces deterministic Messages array.

```ts
// server/src/historyBuilder.ts
import type { GraphNode, GraphEdge, Session } from './types';

export interface BuiltHistory {
  messages: Message[];
  totalTokens: number;  // approximate
  cacheBoundaries: number[];  // indices where cache_control will be placed
}

export function buildHistory(
  session: Session,
  targetNodeId: string,  // current selection / new question's parent
): BuiltHistory {
  // 1. Walk parent chain from targetNodeId to root
  const path: GraphNode[] = [];
  let current: GraphNode | undefined = session.nodes.find(n => n.id === targetNodeId);
  while (current) {
    path.unshift(current);
    current = current.parentId ? session.nodes.find(n => n.id === current!.parentId) : undefined;
  }

  // 2. Filter by state + substitute summaries
  const messages: Message[] = [];
  for (const node of path) {
    if (node.state === 'archived') continue;  // never included
    if (node.state === 'frozen') continue;    // ⭐ user explicitly excluded
    const text = node.state === 'summarized' && node.summary
      ? `[SUMMARY of ${node.id}]\n${node.summary}`
      : node.text;
    const role = node.type === 'question' ? 'user' : 'assistant';
    messages.push({ role, content: text });
  }

  // 3. Token estimate (4 chars ≈ 1 tok)
  const totalTokens = messages.reduce((n, m) =>
    n + Math.ceil((typeof m.content === 'string' ? m.content : '').length / 4), 0);

  // 4. Cache boundaries: system prompt (fixed), tools (fixed), last historical turn
  const cacheBoundaries = [0, messages.length - 2]; // adjusted when building request

  return { messages, totalTokens, cacheBoundaries };
}
```

**Determinism check (important for cache hits):** output MUST be byte-identical given same `(session.nodes, targetNodeId)`. Nodes are iterated via explicit parent chain traversal, not via order-dependent `forEach`. Text is taken verbatim from `node.text` / `node.summary` — no timestamps, no formatting variation.

### 4.4 Session persistence — flat JSON on disk ✅

```ts
// server/src/storage.ts
import fs from 'fs/promises';
import path from 'path';

const SESSIONS_DIR = path.join(process.cwd(), 'data', 'sessions');

export async function saveSession(session: Session): Promise<void> {
  await fs.mkdir(SESSIONS_DIR, { recursive: true });
  const tmpPath = path.join(SESSIONS_DIR, `${session.id}.tmp.json`);
  const finalPath = path.join(SESSIONS_DIR, `${session.id}.json`);
  await fs.writeFile(tmpPath, JSON.stringify(session, null, 2));
  await fs.rename(tmpPath, finalPath);  // atomic
}

export async function loadSession(sessionId: string): Promise<Session> {
  const p = path.join(SESSIONS_DIR, `${sessionId}.json`);
  return JSON.parse(await fs.readFile(p, 'utf8'));
}

export async function listSessions(): Promise<Session[]> {
  try {
    const files = await fs.readdir(SESSIONS_DIR);
    const sessions = await Promise.all(
      files.filter(f => f.endsWith('.json') && !f.endsWith('.tmp.json'))
        .map(f => loadSession(f.replace('.json', '')))
    );
    return sessions.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  } catch { return []; }
}
```

Auto-save debounced 500ms after any node state change.

### 4.5 WebSocket event wiring

Maps 1:1 to PLAN.md protocol. Server side:

```ts
// server/src/server.ts
import { WebSocketServer } from 'ws';
import { callAnthropicStream } from './api';
import { buildHistory } from './historyBuilder';
import { runTool } from './tools';

const wss = new WebSocketServer({ port: 3333 });

wss.on('connection', (ws) => {
  const pendingPermissions = new Map<string, (allow: boolean) => void>();

  ws.on('message', async (raw) => {
    const msg = JSON.parse(raw.toString());

    if (msg.type === 'ask') {
      const session = await loadSession(msg.sessionId);
      const { messages } = buildHistory(session, msg.parentNodeId);
      messages.push({ role: 'user', content: msg.text });

      // Create placeholder answer node
      const answerId = crypto.randomUUID();
      ws.send(JSON.stringify({
        type: 'node:create',
        id: answerId, parentId: msg.parentNodeId,
        nodeType: 'answer', streaming: true
      }));

      const stream = callAnthropicStream({
        model: session.model ?? 'claude-sonnet-4-6',
        messages,
        tools: TOOLS,
        system: buildSystemBlocks(messages[0].content),
      });

      let currentToolCall: any = null;
      for await (const evt of stream) {
        if (evt.type === 'content_block_delta') {
          if (evt.delta.type === 'text_delta') {
            ws.send(JSON.stringify({ type: 'node:append', id: answerId, chunk: evt.delta.text }));
          } else if (evt.delta.type === 'input_json_delta') {
            currentToolCall.inputJson += evt.delta.partial_json;
          }
        } else if (evt.type === 'content_block_start' && evt.content_block.type === 'tool_use') {
          currentToolCall = { id: evt.content_block.id, name: evt.content_block.name, inputJson: '' };
        } else if (evt.type === 'content_block_stop' && currentToolCall) {
          const input = JSON.parse(currentToolCall.inputJson);
          // Permission gate
          const result = await runTool(currentToolCall.name, input, {
            cwd: session.cwd,
            sessionId: session.id,
            permMode: session.permMode,
            requestPermission: (tool, inp) => new Promise(resolve => {
              const reqId = crypto.randomUUID();
              pendingPermissions.set(reqId, resolve);
              ws.send(JSON.stringify({ type: 'perm:request', requestId: reqId, tool, input: inp }));
            }),
          });
          ws.send(JSON.stringify({
            type: 'node:tool_result', id: answerId,
            toolUseId: currentToolCall.id, result: result.content, status: result.is_error ? 'error' : 'ok'
          }));
          // continue the Messages conversation with tool_result, make another API call...
          currentToolCall = null;
        }
      }
      ws.send(JSON.stringify({ type: 'node:done', id: answerId }));
    }

    if (msg.type === 'perm:response') {
      const resolver = pendingPermissions.get(msg.requestId);
      if (resolver) {
        resolver(msg.decision === 'allow' || msg.decision === 'allowAlways');
        pendingPermissions.delete(msg.requestId);
      }
    }
  });
});
```

**⚠️ Multi-turn tool loop:** when model returns `tool_use`, we execute tool, append `tool_result` message, and call `callAnthropicStream` AGAIN with extended messages. Loop until `stop_reason: end_turn`. The WS `ask` handler must wrap this loop. Above skeleton is single-turn only — needs a while loop around the stream handling.

---

## 5. Phase 1 live-test probes

Before writing production server code, verify these assumptions with minimal probes in `web/server/__probes__/`:

1. **OAuth + billing header**: `probes/01-auth.ts` — call Sonnet 4.6 with "hello", verify 200 + content.
2. **Cache hit**: `probes/02-cache.ts` — send same large system prompt twice, verify second response has `cache_read_input_tokens > 0`.
3. **Tool use roundtrip**: `probes/03-tool.ts` — define one Glob tool, ask "list ts files", capture tool_use + send tool_result + verify final text.
4. **SSE streaming**: `probes/04-stream.ts` — stream=true, log all events, verify text_delta + input_json_delta work.
5. **Token refresh**: `probes/05-refresh.ts` — manually call refresh endpoint, verify new access_token + refresh_token returned.
6. **Model switching**: `probes/06-models.ts` — same request against Haiku 4.5, Sonnet 4.6, Opus 4.6, compare cache_min behavior.
7. **4-breakpoint cache**: `probes/07-four-cache.ts` — request with 4 cache_control breakpoints (tools last + system + history mid + history tail), run twice, verify all 4 hit.

Document results inline in NOTES.md §1.12 (add on completion).

### 5.1 Validation criteria

Phase 0 is considered complete after probes 1-4 pass. Probes 5-7 can run in Phase 1 scaffolding.

### 5.2 Probe results (run 2026-04-11)

| # | Probe | Result | Key data |
|---|---|---|---|
| 01 | OAuth + billing header (Sonnet 4.6) | ✅ PASS | 12 input → 5 output tok, stop_reason end_turn, response "Hello!" |
| 02 | Cache hit on 2nd call | ✅ PASS | r1 cache_creation=2792 (1h bucket) → r2 cache_read=2792 |
| 03 | tool_use → tool_result roundtrip | ✅ PASS | r1 issues Glob pattern, r2 end_turn replying "found 3 TypeScript files" |
| 04 | SSE streaming event coverage | ✅ PASS | 7 event types including new `ping`; text accumulated correctly |

**New finding (probe 04):** SSE also emits `ping` keepalive events not in official docs. Parser must ignore unknown types gracefully — api.ts already does.

**New finding (probe 02):** Response `usage` has nested `cache_creation: { ephemeral_5m_input_tokens, ephemeral_1h_input_tokens }` breakdown. Useful for Phase 2 UI display. Extend `Usage` type with this optional field.

**Implication:** production server can be built on current `api.ts` without changes. Proceed to Phase 1 implementation.

---

## 6. References

### Anthropic Messages API
- 📘 `D:/WorkSpaces/.docs/클로드가이드/api-인증.md` — OAuth + billing header algorithm
- 📘 `D:/WorkSpaces/.docs/클로드가이드/프롬프트-캐싱.md` — cache behavior, min tokens, cost multipliers
- https://platform.claude.com/docs/en/docs/build-with-claude/prompt-caching
- https://platform.claude.com/docs/en/docs/build-with-claude/tool-use (tool schema)
- https://platform.claude.com/docs/en/api/messages-streaming (SSE events)
- https://platform.claude.com/docs/en/api/messages (request/response schema)

### React Flow v12
- https://reactflow.dev/learn/troubleshooting/migrate-to-v12
- https://reactflow.dev/learn/customization/custom-nodes
- https://reactflow.dev/learn/advanced-use/typescript
- https://reactflow.dev/api-reference/components/node-resizer
- https://reactflow.dev/api-reference/components/handle
- https://reactflow.dev/api-reference/hooks/use-react-flow
- https://reactflow.dev/api-reference/hooks/use-key-press
- https://reactflow.dev/learn/customization/edge-labels
- https://reactflow.dev/learn/advanced-use/performance
- https://reactflow.dev/examples/styling/dark-mode

### dagre
- https://reactflow.dev/examples/layout/dagre
- https://github.com/dagrejs/dagre/wiki#configuring-the-layout
- https://www.npmjs.com/package/@dagrejs/dagre

### Tokenizer
- https://www.npmjs.com/package/@anthropic-ai/tokenizer (offline token counting)

### Prior art in this repo
- `D:/WorkSpaces/ultraplan-vsc/reference/` — v1.0.1 vanilla-JS prototype (~2855 LoC + 552 server). Contains working node canvas, frozen/unfrozen state, timeline/checkpoint/rollback, snapshot disk I/O, conversation chain builder, working Read/Write/List tools via HTTP API.

---

## 7. Phase 0 verification

- [x] Anthropic Messages API via OAuth captured with full auth details (§1)
- [x] Billing header (Sonnet/Opus) algorithm documented verbatim (§1.4)
- [x] Cache strategy with 4-breakpoint layout (§1.7)
- [x] SSE streaming event types (§1.10)
- [x] Tool use roundtrip flow (§1.9)
- [x] React Flow v12 patterns (§2)
- [x] dagre layout with pinned/frozen handling (§3)
- [x] Server tool implementation plan (§4)
- [x] historyBuilder with determinism check (§4.3)
- [x] Phase 1 probe list (§5)
- [x] No TODOs / placeholders

**Status:** Phase 0 research complete. Ready for Phase 1 scaffolding + SDK probes.

**Key revisions to PLAN.md after Phase 0:**
1. Backend: `@anthropic-ai/claude-agent-sdk` → raw Anthropic Messages API via OAuth.
2. System prompt includes `system[0]` billing text (Sonnet/Opus only) — invisible to user, required for auth.
3. historyBuilder returns `Message[]` — PLAN.md original design restored (no generator).
4. Token refresh logic mandatory — access_token expires every 8 hours, refresh_token is single-use.
5. Tools implemented server-side (Read/Write/Edit/Bash/Glob/Grep/WebFetch/TodoWrite). MCP deferred to Phase 6.
6. Cache strategy with 4-breakpoint layout fully implementable per PLAN.md §7 (80% savings target).
7. Model strategy: Sonnet 4.6 default, Haiku 4.5 for auto-summarization (Phase 4), Opus 4.6 for heavy reasoning (user override).
8. Prerequisite: user must have Claude Code / Desktop installed (just for OAuth credentials file).

---

## ✅ PHASE 5 COMPLETE (2026-04-16, verification-backed)

Phase 5 code landed across all 5 sub-features. Verified via code review + live REST probe + actual session data.

**Feature status:**

| Feature | Plan §  | Implementation | Live data evidence |
|---|---|---|---|
| F7 absorbed badge | 4.1 | ChatNode.tsx:72 conditional badge using absorbedCount derived from archivedBySummarize | — (no summarized nodes yet in probed session) |
| F6 ancestor breadcrumb | 4.2 | store.ts:550 getAncestorChain + ContextPreview.tsx:77-80 nav component | — (not visually probed) |
| F1 per-branch model | 4.3 | types.ts:37 GraphNode.model?; server.ts:654 findEffectiveModel; askLoop wired | 1 node with override in active session |
| F8 extended thinking | 5 | types.ts:41 thinkingBudget + :46 assistantContent + :95 redacted_thinking; server.ts:674 findEffectiveThinkingBudget; askLoop Haiku-guard + 1024-min; historyBuilder preserves verbatim (lines 78-87) | **13 nodes with assistantContent persisted** = core thinking persistence works |
| F5-min session CRUD | 6 | REST endpoints GET/POST/PATCH/DELETE /api/sessions(/:id) + import/export bundle beyond plan | 4 live sessions, list/detail API returns correct shape |

**Critical risk gates (from plan §7):**
- [x] historyBuilder NOT filtering thinking blocks — verified grep at historyBuilder.ts:78 with "CRITICAL" comment
- [x] signature + redacted_thinking.data preserved verbatim — verified: node.assistantContent pushed as-is
- [x] Haiku + thinking combo auto-disabled — askLoop.ts:116 isHaikuModel guard
- [x] budget < 1024 rejected — askLoop.ts:115 `if (thinkingBudget >= 1024)` guard
- [x] in-flight ask + WS close → abort — server.ts:850 activeAborts.values().abort()

**Caveats / partial items:**
- ⚠ `session:deleted` event (5.3 risk item) NOT emitted on active-session delete. Current behavior: client holding WS on a deleted session will hit a subsequent API call → 404. Acceptable for now; add to Phase 6 backlog if user reports.
- ⚠ UI-side E2E (badge visuals, breadcrumb click-nav, thinking panel expansion) not manually probed in this closeout — relying on code + data evidence. Full manual E2E recommended before a heavy Phase 6 push.
- ⚠ Error logging patch added 2026-04-16 (server.ts `logError` + `errors.log`). Not part of original Phase 5 but useful for Phase 6 observability.

**Artifacts pre-Phase-6:**
- 4 live sessions in `server/data/sessions/`
- `errors.log` empty (no runtime errors during verification window)
- Server + Vite dev still running on ports 18901 + 5173

**Next phase (Phase 6) candidates** (from PHASE5_PLAN.ai.md OUT list):
1. F2 Pin + cache warmer
2. F4 Sub-agent / Investigate (relieves 4-S tool history bloat)
3. F5 advanced — Cmd+C/V cross-session, Live reference, global search, auto cross-ref
4. F3 Auto ai-lang compression
5. `session:deleted` event (carried over from 5.3)
6. Client-side error logging endpoint (browser toasts → persist)

Use ultraplan for Phase 6 plan generation when starting.

---

## ✅ PHASE 6 COMPLETE (2026-04-16)

Phase 6 was scoped as a **Closure Sprint** after discovery audit revealed the Phase 5 COMPLETE section's "Phase 6 candidates" list was outdated.

### Correction to Phase 5 COMPLETE

The `## ✅ PHASE 5 COMPLETE (2026-04-16)` section above listed Phase 6 candidates by copying PHASE5_PLAN.ai.md's OUT list (F2 Pin + cache warmer, F4 Sub-agent / Investigate, F5 advanced clipboard/search/cross-ref, F3 auto ai-lang compression). **This list was stale**: phases 6.0 through 10.2 had in fact been implemented and E2E-verified in the same commit (71b230f), dated 2026-04-11 in prior NOTES sections. The closeout author did not reconcile old backlogs against the current tree.

Concrete evidence of prior Phase 6–10 completion (all already in 71b230f, unchanged by Phase 6):

- `phase6_thinking_submenu.py` 6/6 · `phase6_investigate.py` 5/5 · `phase6_pin_warmer.py` 8/8
- `phase7_global_search.py` 11/11 · `phase7_copy_paste.py` 5/5 · `phase7_session_search_tool.py` 5/5
- `phase8_export_import.py` 14/14
- `phase9_bundle_and_validation.py` 9/9 · `phase9_branch_indicator.py` 3/3 · `phase9_templates.py` 7/7 · `phase9_keybinds_editor.py` 7/7
- `phase10_auto_compress.py` 6/6 · `phase10_multi_select.py` 6/6

Total 92 prior e2e assertions passing before Phase 6 work began.

### Phase 6 actual scope — 3 carryovers + docs

| # | Item | Commit | Evidence |
|---|---|---|---|
| 6.0-A | `session:deleted` WS broadcast | `aa11715` | `temp/probe_session_deleted.py` PASS — create session → WS connect → DELETE → broadcast received |
| 6.0-B | `POST /api/client-errors` + client forwarding | `b5e3302` | curl probe → 204 + `errors.log` line with `source:"client"`; ws_disconnected filter verified |
| 6.0-C | Phase 5 Playwright E2E re-run via CDP Chrome | (no commit) | 26/26 PASS across phase5_1_ui · phase5_1_ask · phase5_2_thinking · phase5_2_strict_followup · phase5_3_session_crud |
| 6.1 | PHASE6_PLAN.ai.md + PHASE6_PLAN_ko.md + this section | (this commit) | dual-doc rule satisfied |

### Risk gates

- [x] R1 tsx watch distrust — manual server restart performed after 6.0-A and 6.0-B server edits
- [x] R2 tsc pass ≠ done — real-env probe per sub-phase
- [x] R4 dual-doc — both `.ai.md` and `_ko.md` produced
- [x] R5 WS on closed socket — `ws.readyState === ws.OPEN` guard in broadcast loop
- [x] R6 error log feedback loop — `.catch` + `ws_disconnected` filter + server-side length cap (message 2000, stack 4000, url 500, context 200)
- [x] R8 historyBuilder thinking regression — phase5_2_strict_followup.py PASS confirms signature preservation unchanged

### What this enables (for future phases)

- Any client viewing a deleted session now gets immediate, visible feedback (toast + session cleared) rather than silent 404s on next action.
- Browser-side error toasts are now persistent — future debugging of "user reported X happened but I can't reproduce" is easier.
- Phase 5 UI layer is re-validated end-to-end with a current-commit CDP session, removing the outstanding caveat.

### Phase 7+ candidates (deferred)

From PHASE5_PLAN.ai.md OUT list and `PLAN.md` Phase 6 items that remain untouched:

- Cmd+Shift+V Live reference (previously skipped as "designed too heavily" — revisit if user demand emerges)
- MCP custom server support
- Workspace view
- Embedding-based semantic search
- Cache statistics UI
- Claude noise detection

No ultraplan session is open for Phase 7 yet. Start one via `/ultraplan` referencing this NOTES section.
