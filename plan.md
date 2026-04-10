# Phase 2 Plan — ultraplan-vsc architecture

Status: draft, awaiting user approval before Phase 3.

## Component tree

```
ultraplan-vsc/
├── src/
│   ├── extension.ts          # activate(), command registration, lifecycle
│   ├── auth.ts               # read ~/.claude/.credentials.json, fetch org UUID, refresh
│   ├── api.ts                # CCR session client (typed wrappers for /v1/sessions)
│   ├── git.ts                # detect cwd git repo, extract GitHub origin url + branch
│   ├── precheck.ts           # replicate GC6: login/env/git/github-app checks
│   ├── session.ts            # orchestrate: precheck → create → poll → detect markers
│   ├── webview.ts            # VS Code webview panel showing session URL
│   ├── planInsert.ts         # extract plan text, insert into active editor
│   ├── logger.ts             # output channel logging
│   └── types.ts              # TypeScript types for API shapes
├── package.json              # extension manifest (commands, activation, deps)
├── tsconfig.json
├── .vscodeignore
├── README.md
└── design.md / design_ko.md / plan.md / research/
```

## Data flow (single ultraplan invocation)

```
User: Ctrl+Shift+P → "Ultraplan: Start"
  │
  ▼
[extension.ts] command handler
  │  prompt user for plan description (vscode.window.showInputBox)
  ▼
[auth.ts] getCredentials()
  │  read .credentials.json → accessToken
  │  GET /api/oauth/profile → organization.uuid
  ▼
[precheck.ts] runPrechecks()
  │  ├─ git repo in cwd?
  │  ├─ origin is github.com?
  │  ├─ GET /v1/environments → default env exists?
  │  └─ (skip github app check — report error if POST fails later)
  ▼
[git.ts] getGitSource()
  │  → {url: "https://github.com/owner/repo", revision: "refs/heads/<branch>"}
  ▼
[api.ts] createSession()
  │  POST /v1/sessions with body:
  │    {title, events:[], session_context:{sources:[gitSource], environment_variables:{CLAUDE_CODE_OAUTH_TOKEN}}, environment_id}
  │  → {id: "session_...", title}
  ▼
[webview.ts] openPanel(sessionId)
  │  create vscode.WebviewPanel
  │  iframe → https://claude.ai/code/session/{id}   (or SESSION_INGRESS_URL)
  │  (user reviews/approves plan in webview)
  ▼
[session.ts] pollEvents(sessionId)  [parallel with webview]
  │  GET /v1/sessions/{id}/events every 3s
  │  scan tool_result blocks for markers:
  │    "## Approved Plan:" OR "__ULTRAPLAN_TELEPORT_LOCAL__"
  │  timeout after 90min (tengu_ultraplan_timeout_seconds default)
  ▼
[planInsert.ts] extractAndInsert(planText)
  │  insert into active editor OR create new untitled doc
  │  close webview panel
  └─ done
```

## Key design decisions

### D1. Auth: reuse CLI credentials, don't implement own OAuth
**Decision:** Read `~/.claude/.credentials.json` directly. No OAuth flow implementation.
**Why:** User is already logged in via CLI. Reimplementing OAuth adds weeks of work and duplicates state.
**Risk:** If CLI refreshes token mid-session, we may hold stale one. Mitigation: re-read file on 401 response, retry once.

### D2. API schema: CCR-BYOC, not Managed Agents
**Decision:** Use `anthropic-beta: ccr-byoc-2025-07-29` + `x-organization-uuid` headers. Match CLI exactly.
**Why:** `managed-agents-2026-04-01` has different body shape and may not wire into ultraplan-specific backend routing (prompt templates, teleport markers).
**Risk:** CCR beta header may change. Mitigation: centralize in `api.ts` constants, document the header date.

### D3. Git source: github_repository resource, NOT bundle upload
**Decision:** Use `session_context.sources[{type:"git_repository", url, revision}]`. No bundle fallback in MVP.
**Why:** Ultraplan-sandbox is already a GitHub repo with Claude GitHub App prerequisite. Bundle upload path adds `/v1/files` complexity.
**Risk:** Fails on non-GitHub repos. Mitigation: precheck detects this and shows clear error. Bundle fallback = Phase 5 enhancement.

### D4. UI: VS Code webview with iframe to claude.ai
**Decision:** Single webview panel, iframe srcing the session URL.
**Why:** Reusing official claude.ai/code UI gives full planning experience (inline comments, emoji reactions, edit) for free. No UI work.
**Risk:** claude.ai CSP may block iframe. Mitigation: fallback = `vscode.env.openExternal(url)` opens system browser.

### D5. Event poll, not SSE stream
**Decision:** `GET /v1/sessions/{id}/events` polling every 3s. No SSE in MVP.
**Why:** SSE needs `EventSource` polyfill in Node, plus reconnection logic. Polling is 10 lines of code.
**Risk:** Slower completion detection (up to 3s lag). Acceptable for human-in-loop flow.

### D6. No custom agent, no environment creation
**Decision:** Use existing Default environment. No `POST /v1/agents`, no `POST /v1/environments`.
**Why:** `POST /v1/agents` returns 403 for OAuth tokens. Default env always exists.
**Risk:** User could delete Default env (unlikely). Mitigation: if `/v1/environments` returns empty, show error linking to onboarding URL.

### D7. Plan insertion: new untitled doc, not active editor
**Decision:** Always create new `Untitled-*.md` document with returned plan.
**Why:** Inserting into active editor risks overwriting user code. Untitled doc = explicit, safe, user decides where to save.
**Risk:** Extra step for user (save file). Acceptable.

## Error handling matrix

| Error | Response |
|-------|----------|
| No credentials file | Show "Run `claude /login` first" |
| 401 on any call | Re-read credentials; if still 401, show "Token expired, run `claude /login`" |
| 403 on POST /v1/sessions | Show "Check OAuth scope includes user:sessions:claude_code" |
| No git repo | Show "Open a git repo with GitHub remote" |
| Non-github origin | Show "Only GitHub repos supported in MVP" |
| Empty /v1/environments | Show onboarding URL |
| POST fails with github_app error | Show Claude GitHub App install URL |
| Poll timeout (90min) | Close panel, show "Session timed out" |
| User closes webview early | Keep polling in background; cancel button in status bar |

## Ports / processes

None. Pure extension code, no local server. No port-manager registration needed.

## Dependencies (npm)

Minimal:
- `axios` or native `fetch` (Node 18+) for HTTP
- `@types/vscode`, `@types/node` (dev)
- `typescript`, `@vscode/vsce` (dev)

Avoid: any OAuth lib, any React/UI framework, any state management lib.

## MVP scope boundary (what's IN)

- Single command: `ultraplan-vsc.start`
- Input prompt dialog
- Session creation with git_repository source
- Webview with iframe to session URL
- Event polling + marker detection
- Plan insertion into new untitled doc

## MVP scope boundary (what's OUT)

- Bundle upload fallback (non-GitHub repos)
- Planning mode variants (`visual_plan`, `three_subagents_with_critique`) — use only `simple_plan` default
- Session history / resume
- Multi-session management
- Token refresh automation
- Settings UI (use hardcoded defaults)
- Custom prompt templates
- CI publishing to VS Code Marketplace

## Open questions for user

1. **Test repo:** Use `D:\WorkSpaces\ultraplan-sandbox` as dev target? Or different repo?
2. **Extension install target:** Side-load `.vsix` locally only, or publish to marketplace?
3. **Claude GitHub App:** Is it already installed on `hcl85kor/ultraplan-sandbox`? (Required or POST will fail)
4. **Webview CSP fallback:** If iframe blocked, open in external browser acceptable?
5. **Planning mode:** Start with `simple_plan` only, or all 3 variants?

## Verify criteria (before Phase 3 starts)

- [ ] User reviewed this plan.md
- [ ] User answered 5 open questions above
- [ ] User explicitly approves Phase 3 Execute
