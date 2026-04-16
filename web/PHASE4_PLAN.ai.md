# Phase 4 Re-plan — Stabilize-first strategy (ai-lang)

Human summary in [PHASE4_PLAN_ko.md](PHASE4_PLAN_ko.md). This file = compressed grep-friendly ai-lang.

## Why this plan exists

Phase 4 was batched-implemented then declared done on `tsc` alone → cascade bugs on real use. Core issue is NOT missing features — it's **unstable foundation**: state races, env mismatch, silent errors, framework default collisions. Adding features on this base multiplies bugs → **hardening must precede features**.

## Bug categories (4)

1. **State race** — `debouncedSaver` captures stale session closure, overwrites prior immediate save. 4-way state (disk/server-memory/zustand/ReactFlow) hand-synced.
2. **Windows env failure** — Claude emits MSYS paths (`/d/...`) + Unix commands (`cat/head`) → Node fs + cmd.exe can't parse.
3. **Silent errors** — WS error events → `console.error` only. Zero UI feedback.
4. **React Flow default collision** — built-in Del key handler consumes event before `useKeybinds`.

## Methodology failure

Phase 4 batched 7+ components + 3 WS handlers → `tsc --noEmit` → declared done. Never opened browser. User hit all 4 bug categories on first real use. **Rule violated:** `tsc ≠ done, real env E2E = only valid gate`.

---

## Scope

**IN:**
- Phase 4-S: stabilize 4 bug categories
- Phase 4-F: finish partial Phase 4 components (ContextPreview, NodeContextMenu, ArchiveTab, DeleteConfirm, useKeybinds)
- Explicit Windows E2E scenario per phase (done = scenario pass)
- Existing PLAN.md risk section → absorb into per-phase checklist
- Reuse vs rewrite decision table

**OUT:**
- Phase 5+ features (multi-node links, search/filter, export, realtime collab)
- UI design polish
- Phase 0-3 refactor (don't touch what works)
- Full `reference/` vanilla-JS migration (reference only)
- Non-Windows support

---

## Phase 4-S — Stabilize (mandatory, strict order)

**Order:** 4-S.1 → 4-S.2 → 4-S.3 → 4-S.4 → E2E gate. No reordering.

### 4-S.1 State management rewrite

**Anti-pattern:**
```ts
const debouncedSaver = debounce((session: Session) => {
  saveSession(session) // 500ms later: session is stale
}, 500)
```
Delete/summarize intermittently "undo" because debounce timer overwrites subsequent immediate save.

**Fix — single in-memory cache + write-through:**
```ts
// sessionManager.ts (rewrite target)
const cache = new Map<string, Session>()

async function updateSession(id: string, patch: Partial<Session>): Promise<void> {
  const current = cache.get(id) ?? await loadFromDisk(id)
  const next = { ...current, ...patch, updatedAt: Date.now() }
  cache.set(id, next)           // 1) cache
  await writeToDisk(id, next)   // 2) immediate write-through (no debounce)
}
```

**Handler rule:**
- ❌ `const session = currentSession` (outer scope closure capture)
- ✓  `const session = cache.get(sessionId)` (always latest ref)

**4-way state simplified:**
- disk = source of truth (unchanged)
- server in-memory cache = single Map (new, unified)
- Zustand = UI state, synced via server WS push
- React Flow = controlled from Zustand

**Checklist (grep-enforced before phase done):**
- [ ] `debounce(` literal → 0 matches (complete removal)
- [ ] `setTimeout.*save` pattern → 0 matches
- [ ] Closure capture of session in outer scope → 0 matches
- [ ] All write paths go through `updateSession(id, patch)`
- [ ] Rapid-edit test: 10 mutations at 100ms interval → last value persisted to disk

### 4-S.2 Windows env assertion layer

**Root causes:**
1. Claude emits MSYS paths `/d/WorkSpaces/...` → Node `fs.readFileSync` fails parse
2. Claude emits Unix commands `cat file`, `head -n 20` → cmd.exe/Node can't execute

**Fix — `pathUtils.ts` (new single file):**
```ts
export function toWindowsPath(p: string): string {
  if (process.platform !== 'win32') return p
  return p.replace(/^\/([a-zA-Z])\//, '$1:\\').replace(/\//g, '\\')
}

export function assertWindowsEnv(): void {
  console.log('[ENV] platform:', process.platform)
  console.log('[ENV] shell:', process.env.SHELL ?? process.env.ComSpec ?? 'unknown')
  if (process.platform === 'win32' && process.env.SHELL?.includes('bash')) {
    console.warn('[ENV] Git Bash detected — MSYS path auto-normalize active')
  }
}
```

**Tool execution layer rules:**
- No `exec`/`spawn` shell commands → use Node `fs` directly
- `cat file` → `fs.readFileSync(toWindowsPath(path), 'utf8')`
- `head -n N file` → `.split('\n').slice(0, N).join('\n')`
- Every file path input → must pass through `toWindowsPath()`

**System prompt addition (Claude side):**
```
Environment: Windows 11, Git Bash shell.
Path format: always D:\WorkSpaces\... (backslash, drive letter).
NEVER use /d/... MSYS format.
NEVER use shell commands (cat, head, tail, ls).
Use only provided file-reading tools.
```

**Checklist:**
- [ ] Server startup logs `[ENV]` info
- [ ] `exec(` / `spawn(` in tool execution layer → 0 matches
- [ ] `cat ` / `head -` literal strings in tool code → 0 matches
- [ ] `toWindowsPath` applied at every file-path entry point
- [ ] Claude system prompt contains Windows instructions
- [ ] **1x successful file read in Windows real env** (WSL/Mac forbidden)

### 4-S.3 Error feedback loop

**Root cause:** WS error events → `console.error` only. UI silently fails.

**Fix:**
```ts
// Server: wrap every async handler
async function handleWsMessage(ws: WebSocket, raw: string) {
  try {
    const msg = JSON.parse(raw)
    await dispatch(ws, msg)
  } catch (err) {
    ws.send(JSON.stringify({
      type: 'system_error',
      message: err instanceof Error ? err.message : String(err),
      code: (err as any).code ?? 'UNKNOWN',
      timestamp: Date.now()
    }))
  }
}

// Client Zustand
interface ErrorEntry { id: string; message: string; code: string; ts: number }
errors: ErrorEntry[]   // add → auto-dismiss 5s

// Client <ErrorToast /> — subscribes to errors, bottom-right display
// + React Error Boundary (catches render errors)
```

**Checklist:**
- [ ] WS server force-kill (Ctrl+C) → UI error toast within 5s
- [ ] `context:delete` forced error → toast shown
- [ ] `context:summarize` with removed Anthropic API key → toast shown
- [ ] Anthropic API 429/500 → toast shown
- [ ] Error then server restart → reconnect + normal operation restored

### 4-S.4 React Flow default collision

**Root cause:** RF built-in Del key handler consumes event before `useKeybinds` → custom DeleteConfirm bypassed.

**Fix:**
```tsx
<ReactFlow
  deleteKeyCode={null}          // disable built-in delete completely
  selectionKeyCode={null}       // control from useKeybinds if needed
  multiSelectionKeyCode="Meta"
  /* all keyboard events → useKeybinds single handler */
/>
```

**Checklist:**
- [ ] `deleteKeyCode={null}` grep confirmed
- [ ] Node selected → Del → DeleteConfirm dialog (not instant delete)
- [ ] Focus in text input + Del → char delete only (no dialog)
- [ ] Escape → deselect (no delete)

---

## Phase 4-S E2E gate (completion criteria)

> **`tsc` success ≠ done. 5 scenarios below, Windows 11 + Git Bash, 1 consecutive pass = ONLY valid completion criterion.**

```
[S1] Persistence
  1. Create node → enter text
  2. Close browser → reconnect
  ✓ Expect: node + text intact

[S2] Delete persistence
  1. Delete node (DeleteConfirm → confirm)
  2. Close browser → reconnect
  ✓ Expect: node gone

[S3] Summary persistence
  1. Run context summarize
  2. Close browser → reconnect
  ✓ Expect: summary intact

[S4] Error visibility
  1. Force-kill WS server (Ctrl+C)
  ✓ Expect: UI shows error within 5s (toast or banner)

[S5] Windows real env
  - All of S1-S4 on Windows 11 + Git Bash ONLY
  - WSL / Mac / Linux verification = invalid
```

---

## Phase 4-F — Finish (after 4-S gate)

**Goal:** Complete 5 partial components.
**Principle:** 1 feature done → standalone E2E → next feature. **Batching forbidden.**
**Method:** Read code first → list bugs → minimal-change fix. Rewrite = last resort.

### 4-F.1 ContextPreview
- Read full implementation → bug list → minimal fix
- **Standalone E2E:** open preview → content correct → close → reconnect → same

### 4-F.2 NodeContextMenu
- **Standalone E2E:** right-click → menu shown → each item works → ESC closes

### 4-F.3 ArchiveTab
- **Standalone E2E:** archive → card added → restore → canvas return (position preserved)

### 4-F.4 DeleteConfirm
- **Standalone E2E:** Del → dialog → "confirm" (delete) / "cancel" (keep) each works

### 4-F.5 useKeybinds finalize
- **Standalone E2E:** Del, Ctrl+Z (if implemented), Escape, Ctrl+S (manual save) each works

## Phase 4-F E2E gate

**Full happy path — Windows 11 + Git Bash, 1 consecutive pass:**

```
1. Create node
2. Right-click → NodeContextMenu appears
3. "Preview" → ContextPreview panel opens + content correct
4. "Archive" → card added to ArchiveTab
5. ArchiveTab "Restore" → back on canvas + position preserved
6. Select node → Del → DeleteConfirm → "confirm" → deleted
7. Browser refresh → state matches (deleted node gone)
8. Ctrl+Z → last delete undone (if undo implemented)
```

---

## Phase 5+

**Precondition:** Phase 4-F fully passed.
**Method:** Re-plan at 4-F completion (out of scope for this doc).

Examples: multi-node links, search/filter, JSON/MD export, offline, realtime collab.

---

## Reuse vs rewrite decision table

| Module | Decision | Rationale |
|--------|----------|-----------|
| React Flow canvas base config | **reuse** | Phase 0-3 validated, core UX unchanged |
| Zustand store schema | **reuse** | Data shape itself is fine |
| WS message protocol | **reuse** | Works. Only add error channel |
| Anthropic API client | **reuse** | Phase 0-3 validated |
| 8 tool logic | **reuse** + path fix | Logic fine, only path args through `toWindowsPath` |
| Streaming handler | **reuse** | Works |
| `debouncedSaver` | **REWRITE** | Race condition root cause, pattern itself is wrong |
| Windows path handling | **REWRITE** | Partial fix failed precedent, full replacement needed |
| WS error handler | **REWRITE (expand)** | console.error → UI feedback loop |
| ContextPreview | **fix** (read code first) | Implementation exists, bug fix priority |
| NodeContextMenu | **fix** (read code first) | Implementation exists, bug fix priority |
| ArchiveTab | **fix** (read code first) | Implementation exists, bug fix priority |
| DeleteConfirm | **fix** (read code first) | Implementation exists, bug fix priority |
| useKeybinds | **fix** + RF collision fix | Handler logic kept, only collision removed |

---

## State flow diagram

```
[user action]
     │
     ▼
[Client: Zustand action]
     │ WS message
     ▼
[Server: handleWsMessage]
     │ try/catch
     ▼
[Server: updateSession(id, patch)]
     │
     ├─ 1) cache.set(id, next)    ← in-memory cache (single)
     ├─ 2) writeToDisk(id, next)  ← write-through (no debounce)
     └─ 3) broadcast to clients   ← other tab sync
     │
     ▼
[Client: Zustand store update]
     │
     ▼
[React Flow render]

Error path:
[Server catch] → ws.send({type:'system_error',...}) → [Client Zustand.errors] → [<ErrorToast/>]
```

---

## Risks → checklist absorption

| Risk | Absorbed into |
|------|---------------|
| debounce timer re-appears | 4-S.1 checklist grep item |
| MSYS path omission | 4-S.2 checklist grep item |
| Shell command re-use | 4-S.2 checklist grep item |
| Closure session capture recurs | 4-S.1 checklist grep item |
| React Flow upgrade changes `deleteKeyCode` prop | 4-S.4 + changelog check |
| Anthropic API response format change | 4-F start: pin current API version |
| Batching temptation recurs | Batch rules (below) enforced |
| Korean-only doc creation temptation | Doc rules (below) enforced |

---

## Fallback strategy

| Scenario | Fallback |
|----------|----------|
| Claude ignores Windows path instructions | `toWindowsPath()` auto-detects MSYS pattern + warn log |
| Disk write fails (permission/space) | Cache rollback + system_error broadcast + UI display |
| WS reconnect fails (5+ attempts) | Manual reconnect UI button |
| React Flow state sync broken | Ensure refresh fully re-drives RF from Zustand |
| Phase 4-S E2E gate fails | Forbid Phase 4-F entry. Log failure cause → re-enter 4-S |

---

## Batch rules (methodology failure prevention)

```
1. 3+ new files created → mandatory mid-phase verify (tsc + standalone test of that feature)
2. Phase done = Windows real env E2E 1x pass (tsc is necessary but not sufficient)
3. 1 feature done → E2E → next feature (batching forbidden)
4. "implementation complete" declaration requires ALL phase checklist items ✓
5. Gate failure → log cause → re-enter same phase (next phase entry forbidden)
```

## Doc rules (dual-doc principle)

```
*.ai.md   — English, compressed, grep-friendly, risk section mandatory
*_ko.md   — Korean, detailed, human-facing
Korean-only single doc forbidden — grep-only reading has precedent of missing risk sections
```

---

## Open items (verify at Phase 4-F start)

1. **ContextPreview / NodeContextMenu / ArchiveTab actual bug details:**
   Plan written without local code access. **Read actual code first and rewrite bug list** at 4-F start.

2. **`reference/` vanilla-JS prototype scope:**
   Unclear what features work. Consult when component fix fails.

3. **`context:summarize` implementation completeness:**
   Server handler exists but Anthropic API call-site completeness unknown. Verify before 4-F start.

4. **Undo stack implementation:**
   Check if `useKeybinds` has Ctrl+Z. If not, remove from 4-F.5 checklist.

5. **Specific patterns to salvage from `reference/`:**
   How did vanilla-JS version avoid these bugs (esp. state persistence pattern).
