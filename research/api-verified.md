# Verified API surface (live tested 2026-04-10)

All calls use `Authorization: Bearer <oauth_access_token>` from `~/.claude/.credentials.json` → `claudeAiOauth.accessToken`. OAuth scope `user:sessions:claude_code` required.

## Step 1: Bootstrap — fetch org UUID

```
GET https://api.anthropic.com/api/oauth/profile
Authorization: Bearer <token>
```

**Response (verified 200):**
```json
{
  "account": {"uuid","full_name","display_name","email","has_claude_max","has_claude_pro","created_at"},
  "organization": {"uuid","name","organization_type","billing_type","rate_limit_tier","has_extra_usage_enabled","subscription_status","subscription_created_at"},
  "application": {...}
}
```

Store `organization.uuid` for subsequent requests.

## Step 2: CCR session endpoints

All require **both** headers:
```
Authorization: Bearer <token>
anthropic-version: 2023-06-01
anthropic-beta: ccr-byoc-2025-07-29
x-organization-uuid: <org_uuid>
Content-Type: application/json
```

### List sessions (verified 200)
```
GET /v1/sessions
```
Returns `{data: [session, ...]}`.

### Get single session (from cli.js `b36`)
```
GET /v1/sessions/{id}
```

### Create session
```
POST /v1/sessions
```
Body shape (confirmed from `kt()` source + real session inspection):
```json
{
  "title": "<display name>",
  "events": [],
  "session_context": {
    "sources": [
      {
        "type": "git_repository",
        "url": "https://github.com/owner/repo",
        "revision": "refs/heads/main",
        "allow_unrestricted_git_push": true,
        "sparse_checkout_paths": []
      }
    ],
    "outcomes": [],
    "environment_variables": {
      "CLAUDE_CODE_OAUTH_TOKEN": "<token>"
    },
    "allowed_tools": [],
    "disallowed_tools": [],
    "append_system_prompt": "<ultraplan system prompt>",
    "cwd": "/workspace/repo",
    "mcp_config": {},
    "model": "..."
  },
  "environment_id": "env_018dDreDrDmiLQV1BtWMWP7k"
}
```

**Minimum required** (untested, inferred): `title`, `session_context.sources`, `environment_id`. Other fields may be optional.

### Send user message (from cli.js)
```
POST /v1/sessions/{id}/events
{
  "events": [
    {
      "uuid": "<client-gen uuid>",
      "session_id": "<id>",
      "type": "user",
      "parent_tool_use_id": null,
      "message": {"role":"user","content":[...]}
    }
  ]
}
```

### Get events / stream
```
GET /v1/sessions/{id}/events
GET /v1/sessions/{id}/events/stream    (SSE)
```

## Step 3: Environment discovery

```
GET /v1/environments   (verified 200)
```
Returns `{data: [{id:"env_...", name:"Default", ...}]}`. Every account has a Default env auto-provisioned.

## Step 4: Session URL for webview

From cli.js `OJ(sessionId, SESSION_INGRESS_URL)`:
- Default ingress: `https://claude.ai/code` pattern
- User opens this URL in browser (or VS Code webview iframe)

## Completion detection

Poll `GET /v1/sessions/{id}/events`. Scan tool_result blocks for either marker:
- `## Approved Plan:` — plan approved by user in web UI
- `__ULTRAPLAN_TELEPORT_LOCAL__` — user triggered teleport-back action

Extract plan text following the marker. Insert into active editor.

## Preconditions (from `GC6`/`fC6`)

Before creating ultraplan session, verify:
1. OAuth login valid (`/api/oauth/profile` returns 200)
2. Remote environment exists (`/v1/environments` non-empty)
3. CWD is git repo with origin pointing to GitHub
4. **Claude GitHub App installed** on target repo — `https://github.com/apps/claude/installations/new`
5. Org policy permits remote sessions

## NOT verified yet (need live test)

- [ ] Actual `POST /v1/sessions` with full ultraplan body → 201 response
- [ ] What exact `append_system_prompt` value the CLI sends for ultraplan (2503 chars from existing session)
- [ ] Event stream format for ultraplan-specific events
- [ ] Whether `session_context.sources[0].revision` accepts short names vs `refs/heads/...`
- [ ] Whether `outcomes[]` needs seeding or is server-populated

## OAuth token scopes observed

From `.credentials.json` (Max plan):
```
user:file_upload
user:inference
user:mcp_servers
user:profile
user:sessions:claude_code   ← key scope
```
