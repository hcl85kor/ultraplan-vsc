# Phase 6 계획 — Cognitive Node Map (web/)

> 작성일: 2026-04-16
> 직전 상태: Phase 5 COMPLETE (commit 71b230f)
> 구분: **Closure Sprint** — Phase 5 마감 때 미뤄진 실제 항목 3개 + 문서 정리

---

## 1. 왜 Closure Sprint인가

Phase 5 마감 커밋 `71b230f`을 감사해보니, 같은 커밋 안에 **이미 Phase 6.0~10.2까지 구현이 들어가 있었다**. NOTES.md에 2026-04-11 날짜로 기록돼 있고, `scripts/e2e/phase6_*.py`~`phase10_*.py` 13개 스크립트가 전부 통과 상태.

그런데 `## ✅ PHASE 5 COMPLETE` 섹션을 쓴 사람이 이걸 모르고 "Phase 6 candidates" 리스트에 이미 완료된 항목들을 적어버렸음. 그래서 Phase 6는 신규 기능 개발이 아니라:

1. Phase 5 때 미뤄진 진짜 잔업 3개 처리
2. 문서 동기화 (PHASE5 OUT 리스트가 틀렸다는 정정 포함)

예상 공수: 0.5~1일.

---

## 2. Discovery Audit 결과 (2026-04-16 실측)

### 이미 구현됨 (전부 PASS)

| 스크립트 | 결과 | 무엇을 검증 |
|---|---|---|
| phase6_thinking_submenu | 6/6 | 노드별 thinkingBudget 서브메뉴 |
| phase6_investigate | 5/5 | Investigate 서브에이전트 (Haiku + 읽기전용 툴셋) |
| phase6_pin_warmer | 8/8 | Pin 기능 + 캐시 워머 |
| phase7_global_search | 11/11 | SearchModal + 글로벌 검색 |
| phase7_copy_paste | 5/5 | 크로스 세션 복사/붙여넣기 |
| phase7_session_search_tool | 5/5 | Claude 툴로서의 세션 검색 |
| phase8_export_import | 14/14 | 세션 export/import (JSON + MD) |
| phase9_bundle_and_validation | 9/9 | 번들 export/import + 검증 |
| phase9_branch_indicator | 3/3 | 브레드크럼에 형제 인덱스 |
| phase9_templates | 7/7 | 프롬프트 템플릿 |
| phase9_keybinds_editor | 7/7 | 키바인드 에디터 |
| phase10_auto_compress | 6/6 | 자동 ai-lang 압축 |
| phase10_multi_select | 6/6 | 멀티 셀렉트 + forest paste |

### 진짜 남은 작업 (= Phase 6 실제 스코프)

| 코드 | 항목 | 상태 |
|---|---|---|
| 6.0-A | `session:deleted` WS 브로드캐스트 | ✅ 완료 (aa11715) |
| 6.0-B | 클라이언트 에러 로그 엔드포인트 | ✅ 완료 (b5e3302) |
| 6.0-C | Phase 5 UI 매뉴얼 E2E 재확인 | ✅ 완료 (26/26 PASS) |
| 6.1 | 문서 정리 (이 파일 + NOTES 정정) | 🔄 진행 중 |

---

## 3. 실행 로그

### 6.0-A — session:deleted 브로드캐스트

**왜**: DELETE로 세션을 지웠을 때, 그 세션을 보고 있던 다른 클라이언트가 soft-broken 상태가 됐음 (이후 WS 요청이 404 나는데 UI엔 아무 표시 없음). Phase 5.3에서 감지했지만 미뤄짐.

**구현**:
- `server.ts` `app.delete('/api/sessions/:id')` 핸들러가 `wss.clients`를 순회하며 OPEN 상태인 소켓 전부에 `{type:'session:deleted', sessionId}` 전송
- `useWS.ts`에 `case 'session:deleted'` 추가 — 현재 세션이 지워진 세션이면 `setSession(null)` + 에러 토스트

**검증**: `temp/probe_session_deleted.py` — 세션 생성 → WS 연결 → DELETE → 브로드캐스트 수신 확인 PASS.

**커밋**: aa11715

### 6.0-B — 클라이언트 에러 로그

**왜**: Phase 5에서 서버 사이드 `logError` → `errors.log` 추가했지만, 클라이언트 토스트는 브라우저 콘솔에만 남음. 디버깅 시 "사용자가 실제로 뭘 봤는지" 추적하려면 영구 기록 필요.

**구현**:
- `server.ts`에 `POST /api/client-errors` 엔드포인트 추가 — body `{message, context?, stack?, url?, ts?}`, 길이 제한(message 2000, stack 4000, url 500, context 200), `logError({source:'client', ...})` 호출, 204 응답
- `store.pushError`가 에러 추가 후 `fetch('/api/client-errors', ...)`로 fire-and-forget 전송. `ws_disconnected` 코드는 필터링(서버 불가능 상태니까). `.catch` 로 실패 삼킴 (로깅이 또 로깅 트리거 방지)

**검증**:
- curl POST → 204 → `errors.log`에 `source:"client"` + 메시지 정확히 기록됨 PASS
- `ws_disconnected` 필터 grep 확인
- 서버 다운 시 루프 없음 확인

**커밋**: b5e3302

### 6.0-C — Phase 5 E2E 재확인

**왜**: Phase 5 마감 때 "manually probed in this closeout"이라고 명시적으로 caveat로 남긴 부분. CDP 크롬 띄우고 Playwright 스크립트 5개 다 돌려봄.

**실행**:
- 실제 Google Chrome 147 (포터블 Playwright 크롬 대신)로 `--remote-debugging-port=9222` 띄움
- 5개 스크립트 순차 실행:

| Script | 결과 |
|---|---|
| phase5_1_ui | F6 breadcrumb ✅, F1 menu ✅, F1 label ✅ |
| phase5_1_ask | Haiku 오버라이드 실제 ask 성공 ✅ |
| phase5_2_thinking | T1 visible/toggle/budget, T2 badge, T3 no_error, T4 panel — 6/6 ✅ |
| phase5_2_strict_followup | thinking ON followup (signature 보존) ✅ |
| phase5_3_session_crud | create/autoselect/api/ui/sort/deleted/cleared — 7/7 ✅ |

**총 26/26 PASS, 0 FAIL.**

session:deleted 브로드캐스트가 phase5_3의 T3_cleared까지 커버함 (공짜로 validation).

### 6.1 — 문서

- `PHASE6_PLAN.ai.md` — 이 계획의 ai-lang 버전
- `PHASE6_PLAN_ko.md` — 이 파일 (한국어)
- `NOTES.md`에 `## ✅ PHASE 6 COMPLETE` 섹션 추가 + Phase 5 백로그가 틀렸다는 명시적 정정 포함

---

## 4. 리스크 관리 (4-S/Phase 5 교훈 적용)

| # | 리스크 | 어떻게 대응 |
|---|---|---|
| R1 | tsx watch silent reload | 서버 편집 후 매번 수동 재시작 (6.0-A, 6.0-B 둘 다) |
| R2 | tsc 통과 = 완료 아님 | 실환경 프로브 수행 (WS 수신, HTTP 204, errors.log tail) |
| R3 | 리스크를 나중에 처리 | 각 리스크 → mitigation 매핑 |
| R4 | dual-doc 누락 | 6.1에서 .ai.md + _ko.md 둘 다 작성 |
| R5 | 닫힌 WS에 전송 | readyState === OPEN 가드 추가 |
| R6 | 에러 로그 피드백 루프 | .catch + ws_disconnected 필터 + 길이 제한 |
| R7 | 삭제와 ask 경합 | 기존 activeAborts로 이미 처리됨 |
| R8 | historyBuilder thinking 회귀 | Phase 6는 historyBuilder 안 건드림. phase5_2_strict_followup 재검증으로 확인 |
| R9 | 오래된 NOTES가 미래 판단 오도 | NOTES 추가 섹션에 Phase 5 백로그 정정 명시 |

---

## 5. Phase 7+ 후보 (이번엔 OUT)

- Cmd+Shift+V Live reference (phase7 노트 기준 "설계가 기대 효과 대비 과함"으로 스킵됨 — 재평가 필요)
- MCP 커스텀 서버 지원
- 워크스페이스 뷰
- Embedding 기반 시맨틱 검색
- 캐시 통계 UI / Claude noise 감지

---

## 6. 결론

Phase 6 스코프의 절반은 "이미 되어 있는데 몰랐다"는 걸 발견하는 감사 작업이었고, 나머지 절반은 Phase 5 때 미뤄진 실질적 항목 3개 + 문서 정리. 예상보다 빠르게 닫힘.

다음 세션에서 Phase 7 시작 시 이 파일을 기준 삼을 것.
