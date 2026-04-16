## PHASE 5 PLAN (ai-lang, grep-safe)

> Cognitive Node Map — web/ Phase 5. Compressed English. See PHASE5_PLAN_ko.md for human doc.
> Written 2026-04-11. Predecessor: Phase 4-S (single cache + write queue + fork-aware summarize + 8 tools + KR tokenizer).

---

### 0. Context

Phase 4-S stabilized base (server concurrency, caching, tools, summary, UI core).
Phase 5 = extend user capability + cost efficiency. Reordered from original PLAN.md:

  5.1 Polish + Per-Branch Model  (F7 + F6 + F1)  ~2h
  5.2 Extended Thinking          (F8)             ~2h  [needs F1]
  5.3 Session CRUD minimal       (F5 partial)     ~2-3h [independent]

4-S lessons embedded in gates:
  #1  tsx watch silent reload → manual restart + WS probe REQUIRED
  #13 tsc pass ≠ done, real-env E2E = only done criterion
  #14 risks → checkbox items, not "will handle later"
  #15 dual-doc (.ai.md + _ko.md) mandatory

---

### 1. Scope

IN  (Phase 5 = 5.1 + 5.2 + 5.3):
  F7     summarized-node "(N absorbed)" badge             5.1  val:low   cplx:trivial  risk:none
  F6     ContextPreview ancestor-chain breadcrumb         5.1  val:mid   cplx:small    risk:low
  F1     per-branch model override                        5.1  val:high  cplx:small    risk:low
  F8     Extended Thinking (ultrathink)                   5.2  val:xhi   cplx:mid      risk:mid
  F5-min session CRUD (list/create/rename/delete/switch)  5.3  val:high  cplx:mid      risk:mid

OUT (Phase 6+):
  F2 Pin + cache warmer           (low urgency, always-on browser assumed)
  F4 Sub-agent / Investigate      (partial relief from 4-S tool history, mid risk)
  F5 Cmd+C/V cross-session copy   (clipboard serialization + multi-session state)
  F5 Cmd+Shift+V Live reference   (real-time source-session sync complexity)
  F5 Cmd+Shift+F global search    (JSON walk + index design needed)
  F5 Claude auto cross-ref        (needs F4 first)
  F3 Auto ai-lang compression     (style pollution + semantic drift, Phase 7)

---

### 2. Open-question decisions (user-aligned 2026-04-11)

  Q1 node.model format           → full identifier ("claude-sonnet-4-5-20250929")
                                    consistency with session.model, safe for billing.ts fork
  Q2 thinkingBudget default      → 4096 (UI steps: 1024 / 4096 / 16384)
  Q3 thinking visual marker      → 🧠 badge only (no border color; defer after 5.2 usage)
  Q4 session sort                → updatedAt desc
  Q5 new session default name    → "Untitled YYYY-MM-DD" (inline rename)

---

### 3. Data-model notes (IMPORTANT — plan corrections)

Server `Session.nodes` is `GraphNode[]` (array), not dict.
  → all lookups must use `.find(n => n.id === X)`, not `nodes[X]`.

`summarizedNodeIds` exists on `ContextPreviewData`, NOT on `GraphNode`.
  F7 badge count derives from:
    const absorbedCount = nodes.filter(n => n.archivedBySummarize === node.id).length
  Show badge when summary set AND absorbedCount > 0.

`ContentBlock.thinking` already defined:
  { type: 'thinking'; thinking: string; signature: string }
  F8 must preserve `signature` verbatim through history builder.
  `redacted_thinking` NOT in ContentBlock yet — add in 5.2.

---

### 4. Phase 5.1 — Polish + Per-Branch Model

#### 4.1 F7: Absorbed badge

schema: no change.
client: ChatNode.tsx renders conditional badge.
  count = nodes.filter(n => n.archivedBySummarize === node.id).length
  if (node.summary && count > 0) → render `<span class="badge badge-absorbed">{count}개 흡수됨</span>`
  reuse existing badge class.

check:
  [ ] ChatNode conditional badge
  [ ] style reuse (no new class needed unless absent)
  [ ] tsc pass
  [ ] E2E: summarize → badge shows absorbed count

#### 4.2 F6: ContextPreview ancestor chain

schema: no change.
client:
  store.ts add selector `getAncestorChain(nodeId): GraphNode[]` (root → target).
  ContextPreview.tsx top-bar breadcrumb.
    archived nodes → muted color.
    fork-point nodes → branch icon.
    click item → setSelectedNodeId + scroll canvas to node.

check:
  [ ] getAncestorChain selector (walk parentId to root, reverse)
  [ ] breadcrumb component in ContextPreview
  [ ] archived visual distinction
  [ ] click focus
  [ ] tsc pass
  [ ] E2E: depth ≥ 3 node → chain shows + click navigates

#### 4.3 F1: Per-branch model override

schema changes (server/src/types.ts + client/src/types.ts):
  GraphNode { ... + model?: string | null }     // null/undefined = inherit
  client WS msg: { type: 'set:node:model'; nodeId; model: string | null }

server:
  helper findEffectiveModel(session, nodeId):
    let cur = nodeId
    while (cur) {
      const node = session.nodes.find(n => n.id === cur)
      if (!node) break
      if (node.model != null) return node.model
      cur = node.parentId ?? null
    }
    return session.model
  server.ts WS handler `set:node:model` → mutateSession path, no debounce.
  askLoop: replace `session.model` with `findEffectiveModel(session, parentId)`.

client:
  InputBar: shows effective model label, dropdown.
    x-api-key auth → only Haiku enabled; Sonnet/Opus disabled with tooltip.
    Bearer auth → all three enabled.
  NodeContextMenu: "모델 변경" submenu → send set:node:model.
  store.ts action setNodeModel(nodeId, model).

check (risks embedded):
  [ ] GraphNode.model?: string | null (server + client types)
  [ ] findEffectiveModel helper + unit-level trace (orphan parentId → session.model fallback)
  [ ] risk: migration — existing nodes (node.model === undefined) = inherit (no code needed)
  [ ] risk: x-api-key auth → Sonnet/Opus disabled in dropdown
  [ ] set:node:model WS handler via mutateSession (no debounce)
  [ ] askLoop uses findEffectiveModel(session, parentId)
  [ ] InputBar effective-model label + dropdown
  [ ] NodeContextMenu "모델 변경" item
  [ ] store.setNodeModel action
  [ ] tsc pass (server + client)
  [ ] tsx watch distrust: manual restart both + WS probe
  [ ] E2E scenario complete (see below)

**5.1 integration E2E (DoD):**
  1. summarize action → parent node shows "X개 흡수됨" badge
  2. select depth-3+ node → ContextPreview shows ancestor chain, click navigates
  3. right-click node → set Haiku → ask child question → server log shows `claude-haiku-*`
  4. from Sonnet ancestor of Haiku-override node → ask → server log shows `claude-sonnet-*` (isolation)

---

### 5. Phase 5.2 — Extended Thinking (F8)

#### 5.1 schema

server/src/types.ts:
  GraphNode { ... + thinkingBudget?: number }     // undefined / 0 = off, min 1024
  GraphNode { ... + assistantContent?: ContentBlock[] }   // for thinking block persistence
  ContentBlock += { type: 'redacted_thinking'; data: string }
  MessagesRequest += thinking?: { type: 'enabled'; budget_tokens: number }

Note: node.text holds plain assistant text today. For F8, persist full content block array on assistant nodes when any thinking block present — otherwise keep text-only path.

#### 5.2 server

findEffectiveThinkingBudget(session, nodeId) — same walk pattern as findEffectiveModel.

askLoop changes:
  const model  = findEffectiveModel(session, parentId)
  const budget = findEffectiveThinkingBudget(session, parentId)
  if (budget && budget >= 1024 && !isHaikuModel(model)) {
    request.thinking = { type: 'enabled', budget_tokens: budget }
    // Bearer branch only: betas += 'interleaved-thinking-2025-05-14'
  } else if (budget && isHaikuModel(model)) {
    // emit client warning event 'thinking:disabled:haiku'
  }

SSE handler:
  content_block_start type='thinking'          → init thinkingBuffer + signatureBuffer
  content_block_delta thinking_delta           → buffer += delta.thinking
  content_block_delta signature_delta          → signatureBuffer += delta.signature
  content_block_stop (type='thinking')         → push { type:'thinking', thinking, signature } to contentBlocks
  content_block_start type='redacted_thinking' → push { type:'redacted_thinking', data } verbatim

persist: node.assistantContent = contentBlocks when contains thinking blocks;
  node.text = concatenated text blocks (for display when panel closed).

historyBuilder (CRITICAL):
  if node.assistantContent present → message.content = node.assistantContent (verbatim)
  else → message.content = node.text (current behavior)
  MUST NOT filter thinking / redacted_thinking blocks.
  MUST NOT mutate signature / data fields.

#### 5.3 client

InputBar: 🧠 toggle + budget stepper (1024 / 4096 / 16384).
  on send → include thinkingBudget in ask payload.
ChatNode: if node.assistantContent has thinking blocks → show 🧠 badge.
ThinkingPanel component:
  default collapsed
  click → expand, show concatenated thinking text
  if > 500 lines → truncate + "더 보기" button
token counter: breakdown thinking tokens separately (cost visibility).

#### 5.4 check (risks embedded)

  [ ] schema additions (server + client types sync)
  [ ] findEffectiveThinkingBudget helper
  [ ] SSE accumulator for thinking + redacted_thinking
  [ ] node.assistantContent persistence when thinking present
  [ ] CRITICAL risk: grep -n "thinking" server/src/historyBuilder.ts → no filter code
  [ ] CRITICAL risk: signature + redacted_thinking.data verbatim (signature check)
  [ ] risk: Haiku branch thinking toggle → auto-disable + warning toast
  [ ] risk: budget_tokens < 1024 → client-side reject (pre-flight, avoid 400)
  [ ] risk: thinking tokens → separate counter in ContextPreview / InputBar
  [ ] risk: betas header only on Bearer branch (not x-api-key)
  [ ] risk: partial thinking history — mixed turns validated in historyBuilder
  [ ] InputBar 🧠 toggle + budget UI
  [ ] ChatNode 🧠 badge
  [ ] ThinkingPanel collapse/expand + truncate
  [ ] thinking-token counter
  [ ] tsc pass
  [ ] tsx watch distrust: manual restart + WS probe
  [ ] E2E scenario complete

**5.2 E2E (DoD):**
  1. InputBar toggle 🧠 budget=4096 → send complex arch question
  2. response node shows 🧠 badge
  3. click badge → ThinkingPanel expands, shows reasoning
  4. **CORE TEST**: follow-up question in same branch → no API 400 (thinking history preservation)
  5. Haiku branch → enable thinking → warning toast + auto-off
  6. budget=512 input → client rejects pre-flight

**5.2 fallback:**
  - repeated thinking history 400 → per-session thinking-disable flag
  - ThinkingPanel perf issue → 200-line truncate + "더 보기"
  - API rejects thinking feature entirely → feature flag kill-switch

---

### 6. Phase 5.3 — Session CRUD (F5 minimal)

#### 6.1 scope

IN:  session dropdown (recent), create, rename inline, delete (DeleteConfirm reuse), switch (URL + WS reconnect)
OUT: Cmd+C/V cross-session, Live ref, global search, auto cross-ref (all Phase 6)

#### 6.2 server

new REST endpoints (alongside WS):
  GET    /api/sessions       → SessionSummary[] (sorted updatedAt desc, limit=20)
  POST   /api/sessions       body: { name? } → { id, name }
  PATCH  /api/sessions/:id   body: { name }  → {}
  DELETE /api/sessions/:id                  → {}

SessionSummary (client/src/types.ts already has it). Use existing shape.

sessionManager new methods:
  listSessions(limit=20): SessionSummary[]      readdir sessions/ + parse meta
  createSession(name?): Session                 empty session, default model, createdAt/updatedAt = now
  renameSession(id, name): void                 mutateSession path
  deleteSession(id): Promise<void>              await write queue flush → fs unlink → cache remove

#### 6.3 client

Header area → SessionDropdown component.
  current session name + arrow
  dropdown list (updatedAt desc, max 20)
    click name → switch (URL update + WS reconnect + load new graph)
    ✏️ icon → inline rename → PATCH
    🗑️ icon → DeleteConfirm reuse → DELETE
  "+ 새 세션 만들기" → POST → auto-switch to new session

Note: SessionBar.tsx already exists — check if it can be extended vs new SessionDropdown component.

#### 6.4 check (risks embedded)

server:
  [ ] GET /api/sessions (dir scan + meta parse, limit default 20)
  [ ] POST /api/sessions (empty, default model, name = "Untitled YYYY-MM-DD" if none)
  [ ] PATCH /api/sessions/:id (mutateSession)
  [ ] DELETE /api/sessions/:id
  [ ] risk: deleteSession awaits write queue flush before unlink (ENOENT prevention)
  [ ] risk: active WS on deleted session → emit `session:deleted` → client redirect
  [ ] risk: session count growth → limit=20 default, pagination interface scoped
  [ ] risk: session ID collision → UUID v4 or timestamp + nanoid

client:
  [ ] SessionDropdown component (extend SessionBar if appropriate)
  [ ] GET render list updatedAt desc
  [ ] switch flow (URL → WS reconnect → fresh graph load)
  [ ] inline rename + PATCH + immediate reflect
  [ ] DeleteConfirm reuse + DELETE
  [ ] "+ 새 세션 만들기" POST + switch
  [ ] risk: switch during in-flight ask → wait for complete OR user-confirm cancel
  [ ] tsc pass
  [ ] tsx watch distrust: manual restart + WS probe
  [ ] E2E scenario complete

**5.3 E2E (DoD):**
  1. open dropdown → current + other sessions listed
  2. "+ 새 세션 만들기" → empty graph + URL updated
  3. inline rename → list reflects instantly
  4. delete → DeleteConfirm → removed from list
  5. direct URL access to deleted session → 404 or default redirect
  6. in-flight ask + switch attempt → proper handling (wait or cancel prompt)

---

### 7. Global risk + fallback

  tsx watch silent reload (#1)           → mandatory manual restart + WS probe per sub-phase
  historyBuilder filtering thinking (5.2) → grep verify + follow-up E2E required
  Haiku + thinking combo (5.2)           → findEffectiveModel Haiku detect → auto-off + toast
  active session delete (5.3)            → `session:deleted` event + default redirect
  session migration (5.1)                → node.model undefined = inherit (no migration code)
  thinking token cost surprise           → separate counter in UI

---

### 8. Gates (lesson #13 + #14)

  tsc pass ≠ done
  each sub-phase: 1 successful real-env E2E = only done criterion
  server edit → never trust tsx watch → manual restart + WS probe
  3+ new files in batch → mid-verify required
  risk items = checkbox items (skip forbidden)
  sub-phase E2E fail → no advance, root-cause analysis first

---

### 9. Execution checkpoints

  [ ] 5.1.0  PHASE5_PLAN.ai.md + _ko.md written
  [ ] 5.1.1  F7 (ChatNode badge) + tsc + E2E
  [ ] 5.1.2  F6 (ancestor chain) + tsc + E2E
  [ ] 5.1.3  F1 (schema + server + client) + manual restart + WS probe + E2E
  [ ] 5.1.4  5.1 integration E2E 4-step pass → commit
  ─────────────────────────────────────
  [ ] 5.2.1  F8 schema + findEffectiveThinkingBudget
  [ ] 5.2.2  server SSE handler + askLoop thinking branch
  [ ] 5.2.3  historyBuilder grep verify + thinking persist check
  [ ] 5.2.4  client InputBar toggle + ThinkingPanel
  [ ] 5.2.5  manual restart + WS probe + 6-step E2E
  [ ] 5.2.6  follow-up no-error verification → commit
  ─────────────────────────────────────
  [ ] 5.3.1  server REST endpoints x4 + sessionManager methods
  [ ] 5.3.2  SessionDropdown + switch flow
  [ ] 5.3.3  inline rename + DeleteConfirm reuse
  [ ] 5.3.4  active session delete protection + session:deleted event
  [ ] 5.3.5  manual restart + WS probe + 6-step E2E → commit
  ─────────────────────────────────────
  [ ] 5.X    NOTES.md "✅ PHASE 5 COMPLETE" section
