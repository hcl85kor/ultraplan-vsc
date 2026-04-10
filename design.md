# ultraplan-vsc

VS Code extension replicating Claude Code CLI `/ultraplan` — cloud-based planning via Anthropic Managed Agents API, rendered in VS Code webview.

## WHY

- CLI `/ultraplan` launches remote planning session on claude.ai/code → keeps local session free
- Feature unsupported in Anthropic's official Claude Code VS Code extension
- Build standalone extension leveraging public Managed Agents beta API to close the gap

## Research URLs (MUST read before Plan phase)

### Official docs
- https://code.claude.com/docs/en/ultraplan — feature overview, usage, requirements
- https://code.claude.com/docs/en/claude-code-on-the-web — web session model, auth, GitHub integration
- https://code.claude.com/docs/en/ide-integrations — VS Code extension capability matrix
- https://code.claude.com/docs/en/authentication — OAuth scopes, token lifecycle
- https://docs.anthropic.com/en/api/overview — Anthropic API general reference
- https://docs.anthropic.com/en/api/beta-headers — beta header semantics

### Managed Agents API (beta: `managed-agents-2026-04-01`)
- Docs embedded in `cli.js` @ lines 10420-10760 → extract to `research/managed-agents-api.md`
- Key endpoints: `POST /v1/agents`, `POST /v1/environments`, `POST /v1/sessions`, `GET /v1/sessions/{id}/events`, `GET /v1/sessions/{id}/events/stream` (SSE)

### VS Code extension dev
- https://code.visualstudio.com/api/extension-guides/webview — webview panel guide
- https://code.visualstudio.com/api/extension-guides/command — command registration
- https://code.visualstudio.com/api/references/vscode-api — full API ref
- https://code.visualstudio.com/api/extension-guides/language-model — LM API (if useful)

### Reference implementations (read-only, DO NOT copy)
- cli.js `VmY()` function — ultraplan session creator (confirmed extracted)
- cli.js `kt()` function — session POST wrapper (to extract)
- cli.js embedded Managed Agents docs — authoritative

## Known facts (from prior investigation)

- Auth: `Authorization: Bearer <oauth_access_token>` — verified working with `user:sessions:claude_code` scope
- `x-api-key` format rejects OAuth tokens → must use Bearer
- Default environment auto-provisioned per account (confirmed: `env_018dDreDr...`)
- Session payload (from cli.js `VmY`): `{source:"ultraplan", ultraplan:true, permissionMode:"plan", useDefaultEnvironment:true, initialMessage, description}`
- 3 planning prompt variants: `simple_plan` (default), `visual_plan`, `three_subagents_with_critique`
- Completion markers in event stream: `__ULTRAPLAN_TELEPORT_LOCAL__`, `## Approved Plan:`
- GitHub repo link is hard requirement (git bundle or `resources[].type=github_repository`)
- `POST /v1/agents` requires workspace API key — OAuth tokens get 403. Implication: use built-in agent reference, not custom

## Phase tree

### Phase 1 — Research [in progress]
Goal: complete info dump before any coding
- [ ] 1.1 Fetch + compress official docs → `research/*.md`
- [ ] 1.2 Extract cli.js embedded Managed Agents docs → `research/managed-agents-api.md`
- [ ] 1.3 Extract `VmY`, `kt`, precondition `GC6` functions from cli.js → `research/cli-ultraplan-internals.md`
- [ ] 1.4 Live capture: run `claude --debug api` in ultraplan-sandbox with `/ultraplan`, record actual POST body + event stream → `research/live-capture.md`
- [ ] 1.5 VS Code extension API surface notes → `research/vscode-ext-api.md`

Verify: all files exist, each ≤1k tokens, no placeholder TODOs

### Phase 2 — Plan
Goal: full architecture tree, aligned with user
- [ ] 2.1 Component tree (auth / api client / webview / event poller / plan teleport)
- [ ] 2.2 Data flow diagram (user prompt → session create → webview → events → editor)
- [ ] 2.3 Error handling + fallback strategy
- [ ] 2.4 Port registration (if any local server needed — likely not)
- [ ] 2.5 Review with user, lock Plan

Verify: user approval before Execute

### Phase 3 — Execute (MVP)
Goal: minimum shippable extension. No polish.
- [ ] 3.1 TS project scaffold (`npm init`, `tsc`, `vsce`, `package.json` with activation events)
- [ ] 3.2 Command `ultraplan-vsc.start` — prompt user, call API, show webview
- [ ] 3.3 Auth module — read `~/.claude/.credentials.json`, extract Bearer token
- [ ] 3.4 API client — `POST /v1/sessions` with ultraplan payload
- [ ] 3.5 Webview — iframe to session URL (claude.ai/code)
- [ ] 3.6 Event poller — `GET /v1/sessions/{id}/events` every 3s, detect completion markers
- [ ] 3.7 Plan insertion — on `__ULTRAPLAN_TELEPORT_LOCAL__`, insert plan into active editor

Verify: `vsce package` produces .vsix, `code --install-extension` succeeds, activation fires

### Phase 4 — Verify
Goal: end-to-end real environment test
- [ ] 4.1 Install .vsix in clean VS Code profile
- [ ] 4.2 Open ultraplan-sandbox repo
- [ ] 4.3 Invoke `ultraplan-vsc.start` with real prompt
- [ ] 4.4 Verify session appears on claude.ai/code
- [ ] 4.5 Verify plan returns to editor after approval
- [ ] 4.6 Compare behavior side-by-side with CLI `/ultraplan`

Verify: all 6 subtasks pass, fallback strategy documented for known failure modes

## Fallback strategy

- If `POST /v1/sessions` with `ultraplan:true` rejected under OAuth scope → fall back to standard session + manual "ultrathink" prompt injection
- If GitHub repo resource upload fails → fall back to git bundle upload via `/v1/files` + `resources[].type=file`
- If webview iframe blocked by CSP on claude.ai → open external browser instead, poll events from extension

## Non-goals (out of scope)

- Replicating claude.ai/code inline comments / emoji reactions UI — use official webview
- Supporting non-GitHub repos (GitLab/Bitbucket) — API constraint
- Custom agent creation — requires workspace API key
- Offline mode — cloud planning requires network

## Status

Phase 1 in progress. Research scaffolding created 2026-04-10.
