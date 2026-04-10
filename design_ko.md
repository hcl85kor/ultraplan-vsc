# ultraplan-vsc

Claude Code CLI의 `/ultraplan` 기능을 VS Code 확장으로 이식. Anthropic Managed Agents API(공개 베타)를 통해 클라우드 기반 플래닝을 수행하고, 결과를 VS Code 웹뷰에 렌더링.

## WHY (왜 만드는가)

- CLI `/ultraplan`은 원격 플래닝 세션을 claude.ai/code에서 돌리고, 로컬 CLI 세션은 자유롭게 유지
- Anthropic 공식 Claude Code VS Code 확장에는 이 기능이 없음
- 공개 베타 API (Managed Agents)를 활용해 VS Code 안에서 동일한 경험 제공하는 독립 확장을 제작

## Research URL (Plan 단계 진입 전 반드시 읽을 것)

### 공식 문서
- https://code.claude.com/docs/en/ultraplan — 기능 개요, 사용법, 요구사항
- https://code.claude.com/docs/en/claude-code-on-the-web — 웹 세션 모델, 인증, GitHub 통합
- https://code.claude.com/docs/en/ide-integrations — VS Code 확장 기능 매트릭스
- https://code.claude.com/docs/en/authentication — OAuth 스코프, 토큰 라이프사이클
- https://docs.anthropic.com/en/api/overview — Anthropic API 일반 레퍼런스
- https://docs.anthropic.com/en/api/beta-headers — 베타 헤더 의미론

### Managed Agents API (베타: `managed-agents-2026-04-01`)
- 문서가 `cli.js` 10420~10760 라인에 통째로 번들링되어 있음 → `research/managed-agents-api.md`로 추출
- 핵심 엔드포인트: `POST /v1/agents`, `POST /v1/environments`, `POST /v1/sessions`, `GET /v1/sessions/{id}/events`, `GET /v1/sessions/{id}/events/stream` (SSE)

### VS Code 확장 개발
- https://code.visualstudio.com/api/extension-guides/webview — 웹뷰 패널 가이드
- https://code.visualstudio.com/api/extension-guides/command — 커맨드 등록
- https://code.visualstudio.com/api/references/vscode-api — 전체 API 레퍼런스
- https://code.visualstudio.com/api/extension-guides/language-model — LM API (필요시)

### 참조용 구현 (읽기 전용, 복사 금지)
- cli.js `VmY()` — ultraplan 세션 생성 함수 (이미 추출 확인)
- cli.js `kt()` — 세션 POST 래퍼 (추출 필요)
- cli.js 번들된 Managed Agents 문서 — 권위 있는 소스

## 이미 확인된 사실 (선행 조사에서)

- 인증: `Authorization: Bearer <oauth_access_token>` — `user:sessions:claude_code` 스코프가 있으면 작동 확인됨
- `x-api-key` 방식은 OAuth 토큰을 거부함 → 반드시 Bearer 사용
- 기본 환경(Default environment)은 계정별 자동 생성 (확인됨: `env_018dDreDr...`)
- 세션 페이로드 (cli.js `VmY` 함수에서): `{source:"ultraplan", ultraplan:true, permissionMode:"plan", useDefaultEnvironment:true, initialMessage, description}`
- 플래닝 프롬프트 3종: `simple_plan`(기본), `visual_plan`, `three_subagents_with_critique`
- 이벤트 스트림에서 완료 마커: `__ULTRAPLAN_TELEPORT_LOCAL__`, `## Approved Plan:`
- GitHub 저장소 연결이 하드 요구사항 (git bundle 또는 `resources[].type=github_repository`)
- `POST /v1/agents`는 Workspace API key를 요구함 — OAuth 토큰으론 403. 함의: 빌트인 agent 참조만 사용, 커스텀 agent 생성 불가

## Phase 트리

### Phase 1 — 리서치 [진행 중]
목표: 코딩 시작 전 정보 덤프 완료
- [ ] 1.1 공식 문서 fetch + 압축 → `research/*.md`
- [ ] 1.2 cli.js 번들된 Managed Agents 문서 추출 → `research/managed-agents-api.md`
- [ ] 1.3 cli.js의 `VmY`, `kt`, 전제조건 검사 `GC6` 함수 추출 → `research/cli-ultraplan-internals.md`
- [ ] 1.4 라이브 캡처: ultraplan-sandbox에서 `claude --debug api` 실행 후 `/ultraplan` 호출, 실제 POST body + 이벤트 스트림 기록 → `research/live-capture.md`
- [ ] 1.5 VS Code 확장 API surface 정리 → `research/vscode-ext-api.md`

검증: 모든 파일 존재, 각 ≤1k 토큰, placeholder TODO 없음

### Phase 2 — 플랜
목표: 사용자와 정렬된 완전한 아키텍처 트리
- [ ] 2.1 컴포넌트 트리 (인증 / API 클라이언트 / 웹뷰 / 이벤트 폴러 / 플랜 텔레포트)
- [ ] 2.2 데이터 흐름 다이어그램 (사용자 프롬프트 → 세션 생성 → 웹뷰 → 이벤트 → 에디터)
- [ ] 2.3 에러 핸들링 + 폴백 전략
- [ ] 2.4 포트 등록 (로컬 서버 필요한 경우 — 아마 불필요)
- [ ] 2.5 사용자와 리뷰, Plan 확정

검증: 실행 단계 진입 전 사용자 승인 필수

### Phase 3 — 실행 (MVP)
목표: 최소 출시 가능 확장. 폴리싱 없음.
- [ ] 3.1 TS 프로젝트 스캐폴드 (`npm init`, `tsc`, `vsce`, `package.json` + activation events)
- [ ] 3.2 커맨드 `ultraplan-vsc.start` — 사용자 프롬프트, API 호출, 웹뷰 표시
- [ ] 3.3 인증 모듈 — `~/.claude/.credentials.json` 읽어서 Bearer 토큰 추출
- [ ] 3.4 API 클라이언트 — ultraplan 페이로드로 `POST /v1/sessions`
- [ ] 3.5 웹뷰 — 세션 URL을 iframe으로 임베드 (claude.ai/code)
- [ ] 3.6 이벤트 폴러 — `GET /v1/sessions/{id}/events` 3초마다, 완료 마커 감지
- [ ] 3.7 플랜 삽입 — `__ULTRAPLAN_TELEPORT_LOCAL__` 감지시 활성 에디터에 플랜 삽입

검증: `vsce package`로 .vsix 생성, `code --install-extension` 성공, activation 정상 작동

### Phase 4 — 검증
목표: end-to-end 실환경 테스트
- [ ] 4.1 클린 VS Code 프로파일에 .vsix 설치
- [ ] 4.2 ultraplan-sandbox 레포 오픈
- [ ] 4.3 실제 프롬프트로 `ultraplan-vsc.start` 호출
- [ ] 4.4 claude.ai/code에 세션 나타나는지 확인
- [ ] 4.5 승인 후 플랜이 에디터로 돌아오는지 확인
- [ ] 4.6 CLI `/ultraplan`과 side-by-side 비교

검증: 6개 세부 태스크 통과, 알려진 실패 모드에 대한 폴백 문서화

## 폴백 전략

- `POST /v1/sessions`에 `ultraplan:true`가 OAuth 스코프에서 거부되면 → 일반 세션 + "ultrathink" 수동 주입으로 폴백
- GitHub 저장소 리소스 업로드 실패시 → `/v1/files`로 git bundle 업로드 + `resources[].type=file`로 폴백
- 웹뷰 iframe이 claude.ai의 CSP로 차단되면 → 외부 브라우저로 열고 확장에서 이벤트만 폴링

## 비목표 (out of scope)

- claude.ai/code 인라인 코멘트/이모지 반응 UI 재현 — 공식 웹뷰 그대로 사용
- Non-GitHub 저장소 (GitLab/Bitbucket) 지원 — API 제약
- 커스텀 agent 생성 — Workspace API key 필요
- 오프라인 모드 — 클라우드 플래닝은 네트워크 필수

## 상태 (2026-04-10 업데이트)

- Phase 1 리서치 ✅ 완료 — `research/api-verified.md`, `research/cli-ultraplan-internals.md`
- Phase 2 플랜 ✅ 완료 — `plan.md`
- Phase 3 실행 ✅ 완료 — TS 소스 9개 작성, `npm run compile` 통과, `ultraplan-vsc-0.1.0.vsix` (13.22 KB) 패키징 완료
- Phase 4 검증 🔄 진행 중 — 설치 + 실환경 테스트 대기

**설치 명령:**
```bash
code --install-extension D:/WorkSpaces/ultraplan-vsc/ultraplan-vsc-0.1.0.vsix
```

**첫 실행:**
1. VS Code 새 창 → `D:\WorkSpaces\ultraplan-sandbox` 열기
2. `Ctrl+Shift+P` → "Ultraplan: Start planning session"
3. 프롬프트 입력 → 프리체크 → 세션 생성 → 웹뷰 → 플랜 삽입

**확인된 제약:**
- Claude GitHub App이 `hcl85kor/ultraplan-sandbox`에 설치돼 있어야 함
- GitHub 리포만 지원 (번들 업로드 폴백은 MVP 범위 밖)
- iframe CSP 차단시 "Open in browser" 버튼 사용
