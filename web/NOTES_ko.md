# web/NOTES_ko.md — Phase 0 리서치 요약 (한국어)

> 사람이 읽는 요약. AI는 NOTES.md를 읽음.

리서치 일자: 2026-04-11
**백엔드 결정: Anthropic Messages API 직접 호출 (OAuth)** — Agent SDK 대신.

---

## TL;DR

Phase 0 완료. `.docs/클로드가이드/api-인증.md` 덕분에 **OAuth로 Anthropic API 직접 호출** 방식 확정. PLAN.md 원안이 거의 그대로 구현 가능하고, 캐시 비용 80% 절감 전략도 살아있음. 도구(Read/Write/Edit/Bash/Glob/Grep/WebFetch/TodoWrite)는 우리가 직접 구현 (~400줄).

---

## 1. 확정된 기술 스택

### 백엔드
- **Node.js + TypeScript**, `ws` 웹소켓, Express HTTP
- **Anthropic Messages API (raw)** — `api.anthropic.com/v1/messages` 직접 호출
- **인증**: `~/.claude/.credentials.json`의 OAuth access_token 재사용
  - Haiku: `x-api-key` 헤더
  - Sonnet/Opus: `Authorization: Bearer` + `system[0]`에 billing text (CCH 해시 포함)
- **토큰 만료 8시간** → refresh_token으로 갱신 (1회용, 새 refresh 저장 필수)
- **도구 직접 구현**: Read/Write/Edit/Bash/Glob/Grep/WebFetch/TodoWrite. `fast-glob`, `ripgrep` 바이너리 재사용.

### 프론트
- **Vite + React + TypeScript**
- **`@xyflow/react` v12.10** (예전 `reactflow` 패키지는 deprecated)
- **`@dagrejs/dagre`** (scoped 패키지, 타입 내장 — `@types/dagre` 쓰면 안 됨)
- **Zustand** (상태), **`@anthropic-ai/tokenizer`** (로컬 토큰 카운트)

### 모델 전략
| 용도 | 모델 | 이유 |
|------|------|------|
| 기본 대화 | Sonnet 4.6 | 품질/비용 균형, 캐시 최소 2,048tok |
| 자동 요약 (Phase 4) | Haiku 4.5 | 저렴, 요약 품질 충분 |
| 중대한 추론 | Opus 4.6 | 사용자가 노드 단위로 지정 |
| 토큰 카운트 | 로컬 (API 호출 안 함) | `@anthropic-ai/tokenizer` |

---

## 2. 캐싱 전략 (핵심 차별화)

PLAN.md §7이 약속했던 80% 토큰 절감, **완전 구현 가능**:

### 4-breakpoint 배치
```
[0] billing text (Sonnet/Opus 인증용)
[1] 시스템 프롬프트     ← 캐시 #1 (1h TTL) — 절대 안 바뀜
[2] tools 정의          ← 캐시 #2 (1h TTL) — 절대 안 바뀜
[3] 크로스 세션 참조    ← 캐시 #3 (5m TTL) — 세션 간만 바뀜
[4] 대화 히스토리 꼬리  ← 캐시 #4 (5m TTL) — 새 메시지 직전까지
[새 유저 메시지]        ← 캐시 X, 풀 요금
```

### 캐시 배율 (전 모델 공통)
| 연산 | 배율 | 의미 |
|------|------|------|
| 캐시 쓰기 5분 | 1.25x | +25% (첫 생성 시) |
| 캐시 쓰기 1시간 | 2.0x | +100% |
| **캐시 읽기** | **0.1x** | **90% 절감** (2회차부터) |

### 제약
- breakpoint 최대 **4개**
- lookback window **20 블록** (초과 시 추가 breakpoint 필요)
- `tools` 변경 → **전체 캐시 무효화**
- **determinism**: historyBuilder 출력이 byte-identical 해야 함 (타임스탬프/UUID/부동소수점 금지)

---

## 3. PLAN.md 대비 변경점

| PLAN.md 원안 | 최종 확정 |
|---|---|
| `@anthropic-ai/claude-agent-sdk` | Anthropic raw API (OAuth) |
| historyBuilder → `Messages[]` | **원안 그대로** (SDK 전환 안 함) |
| 도구 SDK 제공 | **서버 직접 구현** (~400줄) |
| plan/default/acceptEdits 권한 모드 | 원안 그대로 |
| 4-breakpoint 캐시 관리 | **완전 구현** (Phase 2에서) |
| WebSocket 양방향 | 원안 그대로 |
| 세션 JSON 자동 저장 | 원안 그대로 |
| Claude Code CLI 의존 | **제거** — credentials 파일만 읽음 |

Phase 6에서 포기했던 "명시적 캐시 관리"는 부활. 오히려 **Phase 2부터 캐싱 적용**해야 함 (시스템 프롬프트가 ≥2,048 tok이면 자동으로 이득).

---

## 4. 서버 구조

```
web/server/
├── src/
│   ├── server.ts          # WS + HTTP 엔트리
│   ├── api.ts             # Anthropic Messages API 클라이언트 (Haiku/Sonnet 모드 분기)
│   ├── auth.ts            # credentials.json 로드, refresh 토큰 관리
│   ├── billing.ts         # CCH 해시 + billing text 생성
│   ├── historyBuilder.ts  # 노드 트리 → Messages[] (determinism)
│   ├── cache.ts           # 4-breakpoint 자동 배치
│   ├── tools/
│   │   ├── index.ts       # 디스패처 + 권한 게이트
│   │   ├── read.ts        # fs.readFile
│   │   ├── write.ts       # fs.writeFile
│   │   ├── edit.ts        # exact string replace
│   │   ├── bash.ts        # spawn
│   │   ├── glob.ts        # fast-glob
│   │   ├── grep.ts        # ripgrep binary
│   │   ├── webfetch.ts    # fetch + HTML → text
│   │   └── todoWrite.ts   # in-memory task list
│   ├── storage.ts         # data/sessions/*.json (atomic write)
│   ├── permissions.ts     # perm:request/response 대기 큐
│   └── types.ts
├── data/sessions/         # 런타임 생성
└── __probes__/            # Phase 1 SDK 검증 스크립트
```

---

## 5. Phase 1 들어가기 전 검증 프로브 (web/server/__probes__/)

실제 동작 확인 전에는 아무것도 구현하지 말 것. 7개 프로브:

1. **01-auth.ts** — Sonnet 4.6에 "hello" → 200 응답
2. **02-cache.ts** — 같은 대형 시스템 프롬프트 2번 → 2번째에 `cache_read_input_tokens > 0`
3. **03-tool.ts** — Glob 도구 정의, "ts 파일 리스트" 질문 → tool_use 파싱 → tool_result 전송 → 최종 텍스트
4. **04-stream.ts** — stream=true → SSE 이벤트 모두 로깅, text_delta + input_json_delta 확인
5. **05-refresh.ts** — refresh_token으로 갱신 API 호출 → 새 access_token 받음
6. **06-models.ts** — Haiku 4.5 / Sonnet 4.6 / Opus 4.6 동일 요청 → 캐시 최소 비교
7. **07-four-cache.ts** — 4개 breakpoint 배치 → 2번째 호출에서 4개 모두 hit 확인

1~4만 통과해도 Phase 1 시작 가능. 5~7은 Phase 1 초반 병행.

---

## 6. 사용자 확인 필요 (Phase 1 착수 전)

1. **`~/.claude/.credentials.json` 존재 확인 부탁** — Claude Code나 Desktop 한 번이라도 로그인돼 있는지?
2. **`D:/WorkSpaces/.docs/클로드가이드/scripts/`에 테스트 스크립트 있는지 확인** (token-validator.js, cache-min-finder.js 등 — 있으면 재사용)
3. **포트 3333 사용 OK?** (WS 서버용) — port-manager에 등록 필요
4. **Phase 1 시작해도 될까요?** (`web/server/` + `web/client/` 스캐폴드 → probe 1~4 실행 → 결과 NOTES.md 업데이트 → 나머지 Phase 1 구현)

---

## 7. 한 줄 요약

> "OAuth로 Anthropic API 직접 찌르면 **PLAN.md 원안 거의 그대로 구현됨**. 도구만 우리가 짜면 됨. 캐시로 80% 절감 확정."
