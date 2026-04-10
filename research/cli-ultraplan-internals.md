# CLI /ultraplan internals (extracted from cli.js)

## Session creator: `kt(q)`

**Endpoint:** `POST ${BASE_API_URL}/v1/sessions` (BASE_API_URL = `https://api.anthropic.com` default)

**Headers:**
```
Authorization: Bearer <oauth_access_token>   // from RA(z)
anthropic-beta: ccr-byoc-2025-07-29          // ⚠️ NOT managed-agents-2026-04-01
x-organization-uuid: <org_uuid>              // fetched via nW() before call
```

**Auth source:** `Kq()?.accessToken` → `~/.claude/.credentials.json` → `claudeAiOauth.accessToken`

**Precondition:** `await WA()` (session init) + `nW()` (org UUID fetch). Both must succeed.

## Payload shape (CCR-BYOC schema)

```json
{
  "title": "Remote task | <description>",
  "events": [],
  "session_context": {
    "sources": [
      {"type":"git_repository","url":"https://github.com/owner/repo","revision":"<branch>"}
    ],
    "seed_bundle_file_id": "<file_id>",   // only if useBundle path
    "outcomes": [],
    "environment_variables": {
      "CLAUDE_CODE_OAUTH_TOKEN": "<token>",
      ...extras
    }
  },
  "environment_id": "<env_id>"              // from useDefaultEnvironment or explicit
}
```

**Response:** `{id:"sess_...", title:"..."}` on 200/201. Else error.

## Two code paths in `kt()`

1. **Explicit `environmentId` (used by ultraplan via `useDefaultEnvironment:true`)** — simpler, direct POST
2. **Implicit (background tasks, non-ultraplan)** — auto-picks git source OR bundle upload

## Git source resolution: `$C()`

Returns `{host, owner, name}` from local git config (origin remote). GitHub preflight via `f48()`.

## Bundle upload: `g77()`

Fallback when no GitHub remote. POST to `/v1/files` (Anthropic Files API). Returns `fileId`. Used as `session_context.seed_bundle_file_id`.

Fail reasons: `empty_repo` (no commits), `too_large`, etc.

## Preconditions: `GC6()` → `dMK()` → errors

Error types (from `fC6`):
- `not_logged_in` — `/login` required
- `no_remote_environment` — visit `https://claude.ai/code/onboarding?magic=env-setup`
- `not_in_git_repo` — `git init` required
- `no_git_remote` — `git remote add origin ...` required
- `github_app_not_installed` — **install Claude GitHub app: `https://github.com/apps/claude/installations/new`**
- `policy_blocked` — org policy disables remote sessions

## Ultraplan-specific: `VmY()` calls `kt` with

```js
kt({
  initialMessage: H,           // rendered prompt (ZmY builds: seed_plan + template + arg)
  source: "ultraplan",
  description: userArg || "Refine local plan",
  permissionMode: "plan",
  ultraplan: true,
  useDefaultEnvironment: true, // auto-fills environment_id from default env
  signal, onBundleFail, onCreateFail
})
```

**Note:** `source`, `permissionMode`, `ultraplan`, `useDefaultEnvironment` are likely translated into fields on the request body by `kt()`. The raw body to `/v1/sessions` probably embeds them into `session_context` or as top-level hints. **Needs live capture to confirm exact mapping.**

## Session URL construction: `OJ(sessionId, SESSION_INGRESS_URL)`

Env var `SESSION_INGRESS_URL` (optional) otherwise default claude.ai/code URL pattern.

## Event polling (from `GmY`)

Polls via internal helper — endpoint likely `GET /v1/sessions/{id}/events` (consistent with embedded docs but with `ccr-byoc` header).

Timeout: `S8("tengu_ultraplan_timeout_seconds", 5400)` = 90 min default.

Completion detection: scan event stream for `## Approved Plan:` or `__ULTRAPLAN_TELEPORT_LOCAL__` markers in tool_result blocks.

## ⚠️ Critical discrepancy

`cli.js` contains **TWO** different API reference docs:
1. `managed-agents-2026-04-01` (lines ~10420-10760) — "Managed Agents" public beta, inline agent config, `resources[].type=github_repository`
2. `ccr-byoc-2025-07-29` (used by actual `/ultraplan` in `kt()`) — CCR "Claude Code Remote" BYOC, `session_context.sources[]`, requires `x-organization-uuid`

Both hit `/v1/sessions` but with DIFFERENT schemas. For exact `/ultraplan` replication, **MUST use `ccr-byoc-2025-07-29`**.

Public `managed-agents-2026-04-01` would work for a generic "cloud plan session" but wouldn't replicate ultraplan's exact UX (prompt templates, teleport markers, 3 planning modes).

## Decision for ultraplan-vsc

Use `ccr-byoc-2025-07-29` path to match CLI behavior 1:1. Fallback: `managed-agents-2026-04-01` if CCR beta rejected under OAuth scope.
