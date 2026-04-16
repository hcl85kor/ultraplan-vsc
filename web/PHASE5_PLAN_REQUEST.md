# Phase 5 ultraplan 재요청 템플릿

> 이 파일을 복사해서 `/ultraplan <내용>`으로 실행하세요.  
> 브라우저에서 클라우드 에이전트가 계획을 작성하고 사용자가 승인 → `/ultraplan-resume <session_id>`로 받아와서 실행.

## 🔴 현재 진행 중인 세션 (2026-04-11 생성)

- **Session ID**: `session_01MS4NJfoSwCMc8EDNEu43Hf`
- **URL**: https://claude.ai/code/session/session_01MS4NJfoSwCMc8EDNEu43Hf
- **모드**: Plan mode + ultrathink 키워드 활성화
- **Git source**: `github.com/hcl85kor/ultraplan-vsc@main`
- **다음 액션**:
  1. 위 URL을 브라우저에서 열어서 클라우드 에이전트와 대화
  2. 계획 검토 → 수정 요구 → 최종 승인
  3. 승인 완료 후 Claude Code 새 세션에서: `/ultraplan-resume session_01MS4NJfoSwCMc8EDNEu43Hf`
  4. 또는 직접: `D:/WorkSpaces/tools/py64 D:/WorkSpaces/tools/ultraplan/ultraplan.py --resume session_01MS4NJfoSwCMc8EDNEu43Hf`

---

## 복사 시작 ↓

```
Cognitive Node Map 프로젝트의 Phase 5를 계획해줘.
위치: D:/WorkSpaces/ultraplan-vsc/web

## 현재 상태 (Phase 4-S 완료)

Phase 4-S 하드닝이 끝나서 기반이 안정화된 상태. 자세한 구현 현황은
web/NOTES.md의 "✅ PHASE 4-S COMPLETE" 섹션에 전부 기록돼 있어. 먼저 그거 읽어.

핵심 요약:
- 서버: sessionManager 단일 in-memory 캐시 + per-session write queue + write-through,
  디바운스 제거됨. 모든 WS 핸들러 mutateSession 경유. ask는 2-commit 패턴.
- Raw Anthropic API + OAuth (Sonnet/Opus bearer, Haiku x-api-key), cache_control 수동:
  system 1h, tools 1h, history-last 5m (메시지 캐싱 실측 검증됨).
- 도구 8개 (Read/Write/Edit/Bash/Glob/Grep/WebFetch/TodoWrite) 전부 Windows 경로 정규화 +
  Git Bash 셸. 권한 브릿지 작동.
- 요약 시스템: 포크 인지. 부모 체인 위로 walk하다 포크 만나면 멈춤. 자동 아카이브 +
  원본 복원 캐스케이드. historyBuilder는 root까지 walk (summarized 만나도 안 멈춤).
- 클라이언트: Zustand + React Flow v12 + dagre auto-layout. ErrorToast, DeleteConfirm,
  NodeContextMenu, ArchiveTab, ContextPreview 전부 작동. 실제 토크나이저 기반 토큰 표시.
- 한국어 UI, 한국어 사용자.

## 오늘의 교훈 (Phase 4-S를 통해 배운 것 — Phase 5 설계에 반영되어야 함)

### 기술적 교훈
1. tsx watch는 대형 구조 변경 시 silent reload 실패함. 서버 수정 후 수동 재시작 + 실제
   WS 프로브로 검증 필수. tsc 통과는 running process에 대해 아무것도 증명 안 함.
2. Windows + Git Bash 환경에서 Claude는 MSYS 경로(/d/foo), posix-root(/foo), Windows(D:/foo)
   세 가지 방언을 혼재 생성함. path normalizer가 모든 입력 지점에서 처리 필수.
3. cmd.exe는 Unix 명령(cat/head/grep) 실행 불가. Bash 툴은 bash.exe(Git Bash)로 스폰해야 함.
4. Raw Anthropic API는 cache_control 수동. system/tools/history-last 3슬롯 기본이 최적.
   max 4 슬롯 제한. 메시지 캐싱만 추가해도 10배 절감 실측.
5. React Flow v12 기본값(deleteKeyCode=['Backspace','Delete'])이 커스텀 키 핸들러와 충돌.
   deleteKeyCode={null}로 비활성 후 useKeybinds에서 통합 처리.
6. 부모 노드를 archive 처리할 때 child의 edge가 고아(source=missing)가 되면 React Flow
   크래시 → 앱 언마운트 → WS close. Canvas 측에서 "가장 가까운 visible 조상"으로 edge를
   재라우팅하는 로직 필수.
7. 한국어 텍스트는 char/4 휴리스틱 대비 실제 토큰이 3배. `@anthropic-ai/tokenizer` 사용 필수.
8. debouncedSaver 안티패턴: 클로저가 stale session을 캡처해서 immediate save를 덮어쓰는
   레이스. 원자 저장의 tmp-file+rename도 동시 호출 시 ENOENT. 해결: 단일 캐시 + per-session
   write queue + write-through.

### UX/아키텍처 교훈
9. 요약은 "자손"이 아니라 "조상" 방향으로 가는 게 사용자 직관에 맞음. 그리고 **포크 지점에서
   멈춰야** 다른 브랜치를 보호함. 선형 구간만 요약 대상.
10. 요약 후 시각 consolidation 필요: 자동 아카이브 + `archivedBySummarize` 태그 + 원본 복원
    캐스케이드로 구현됨. ArchiveTab은 수동 아카이브만 표시.
11. 토큰 캐싱 + 노드 그래프 구조가 자연스럽게 맞물림: 각 턴의 savepoint가 content-addressable
    캐시에 자동 저장되어, 사용자가 과거 노드에서 분기해도 5분 이내엔 자동 히트.
12. 에러 피드백 루프 필수: 조용한 실패가 가장 큰 디버그 난이도의 원인. 토스트 + sticky
    (ws_disconnected) + 자동 소멸 조합이 효과적.

### 방법론 교훈
13. Phase를 한 번에 몰아서 구현 후 tsc만 보고 done 선언하면 필연적으로 연쇄 버그 노출됨.
    단계별로 → 즉시 E2E → 다음. 이 원칙을 지켜서 Phase 4-S를 성공적으로 마쳤음.
14. 플랜의 리스크 섹션을 체크리스트로 편입해야 skip 안 됨. Phase 4 때 "Windows 경로 정규화"
    리스크가 기록은 됐는데 체크리스트에 없어서 구현이 빠졌던 전례.
15. 단일 한국어 문서는 grep-only 읽기로 리스크 섹션을 놓치게 만듦. dual-doc (plan.ai.md +
    plan_ko.md) 필수.

## 원래 PLAN.md의 Phase 5 스펙 (원래 계획)

원래 PLAN.md Phase 5는 이렇게 정의돼 있었어:
- SessionDropdown, 세션 CRUD API: list/create/rename/delete
- 복사/붙여넣기 (Cmd+C/V)
- Live 참조 (Cmd+Shift+V) — 원본 세션에서 실시간 조회, 원본 변경시 미러링
- 전역 검색 (Cmd+Shift+F) — 모든 세션 JSON 순회
- Claude 자동 크로스 참조 — 사용자 질문 들어오면 다른 세션에서 관련 키워드 검색해서 주입
- 세션 자동 저장 (디바운스 500ms — 이미 4-S에서 write-through로 변경됨)

이걸 전부 다 해야 하는 건 아님. 오늘의 교훈과 사용자 요청 기반으로 재우선순위화가 필요해.

## Phase 5 후보 기능들 (사용자분이 오늘 대화에서 제기한 아이디어)

아래 목록은 사용자가 Phase 4-S 진행 중 제안한 아이디어들이야. 각각의 가치, 복잡도,
의존성, 리스크를 평가해서 Phase 5 플랜에 포함할지 여부와 순서를 결정해줘.

### F1: Per-branch model override (브랜치별 Sonnet/Haiku 선택)
- 현재 session.model 단일 → 브랜치마다 다른 모델 사용하고 싶음
- 사용 시나리오: 메인 작업은 Sonnet, 참고용 긴 브랜치는 Haiku로 비용 절감
- 구현: AskMsg.model 필드, GraphNode.model? 필드, findEffectiveModel 헬퍼
  (부모 체인 따라가며 가장 가까운 question의 model 상속), InputBar에 모델 드롭다운
- 예상 규모: ~90줄, 45~60분
- 의존성: 없음
- 리스크: 낮음

### F2: 핀(pin) + 캐시 워머 (cache warmer)
- 원리: 브랜치에 📌 핀 걸면 백그라운드에서 4분 30초마다 cache:warm WS 요청
- 서버: 최소 Haiku 호출로 해당 브랜치 접두사를 cache에 touch (노드 저장 안 함)
- 결과: 핀 된 브랜치의 캐시 TTL이 무기한 유지
- 비용: 핀당 시간당 ~$0.006 (Haiku 브랜치 기준)
- 구현: GraphNode.pinned(이미 스키마에 있음), cache:warm WS 핸들러, 클라이언트
  setInterval, NodeContextMenu에 📌 핀 옵션
- 예상 규모: ~60줄, 30~40분
- 의존성: 없음 (F1 있으면 더 유리하지만 독립 가능)
- 리스크: 낮음
- 주의: 브라우저 열려있어야 작동 (setInterval 클라이언트 주도). 서버 주도 버전은 복잡도 ↑

### F3: 매 턴 자동 ai-lang 압축 (가장 큰 아이디어)
- 원리: 매 답변 완료 후 Haiku가 백그라운드로 원문을 ai-lang(압축 영어)로 변환,
  `node.aiText` 필드에 저장. historyBuilder는 aiText를 우선 사용.
- 효과: 한국어 누적 히스토리 토큰 ~25배 절감 (캐싱과 결합 시 ~50배)
- 사용자는 원문(한국어) 보고, Claude는 압축 영어 봄 — dual view
- 구현: GraphNode.aiText? 필드, 백그라운드 압축 파이프라인, historyBuilder 로직 변경,
  시스템 프롬프트 "과거 답변은 압축 형태, 현재 답변은 자연어로" 명시
- 예상 규모: ~150줄, 2~3시간
- 의존성: F1 유용 (Haiku를 압축용으로 사용 — 모델 분리)
- 리스크: 높음
  - Claude가 과거 압축 스타일을 모방해서 현재 답변도 압축 형태로 쓸 위험
  - 시맨틱 드리프트 (뉘앙스/문맥 손실)
  - Mixed-language history에 대한 Claude의 반응 불확실
- 필수: feature flag + 롤백 안전망 + A/B 품질 테스트

### F4: 서브에이전트 / Investigate 툴 (도구 출력 격리)
- 원리: 복잡한 파일 읽기/탐색 작업을 서브 Haiku 세션에 위임. 서브는 자기 컨텍스트에서
  여러 도구 호출 후 요약만 반환. 메인 AI의 컨텍스트에 원본 tool 출력이 안 들어감.
- 효과: tool_use/tool_result 블록이 메인 히스토리를 오염시키지 않음. 노드 그래프 깔끔.
- Claude Code CLI의 Agent 툴과 동일한 패턴 (context firewalling).
- 현재 문제: tool_use/tool_result는 턴 내부에만 살아있고 히스토리 재구성 시 버려져서
  이미 부분적으로 해결된 상태지만, 완전한 격리는 안 됨.
- 구현: Investigate 툴 정의, 서브 runAskLoop 재귀 호출, 결과 텍스트 리턴
- 예상 규모: ~80줄, 60~90분
- 의존성: F1 유용 (Haiku 사용)
- 리스크: 중간 (레이턴시 증가, 서브 에이전트가 잘못된 요약을 낼 위험)

### F5: 세션 관리 UI + 크로스 세션 (원래 플랜 Phase 5)
- 세션 드롭다운, rename/delete, 빠른 전환
- Cmd+C/V로 노드 복사/붙여넣기 (다른 세션으로)
- Cmd+Shift+V로 Live 참조 (원본 세션에서 실시간 조회)
- Cmd+Shift+F로 전역 검색
- 구현: 여러 컴포넌트 + 검색 인덱스 + 클립보드 state
- 예상 규모: ~300줄, 3~4시간
- 의존성: 없음
- 리스크: 중간 (검색 성능, 클립보드 직렬화)

### F6: ContextPreview 분기 표시
- 현재 ContextPreview는 "이 노드에서 Claude가 보는 것"만 표시. 사용자가 "지금 어느
  브랜치에 있는지" 시각적 맥락이 부족.
- 개선: 현재 타겟 노드의 parent chain을 미니 트리로 표시, 브랜치 전환 시 시각 피드백
- 예상 규모: ~40줄, 20~30분
- 의존성: 없음
- 리스크: 낮음

### F7: Canvas polish — 요약 노드에 "(N absorbed)" 배지
- 요약된 노드 옆에 "14 nodes absorbed" 같은 배지 표시 → 사용자가 얼마나 압축됐는지
  한눈에 파악
- 예상 규모: ~20줄, 15분
- 의존성: 없음
- 리스크: 없음

### F8: Extended thinking (ultrathink) 지원
- 원리: Anthropic Messages API의 thinking 블록 활성화. 모델이 최종 응답 전에
  내부 추론을 먼저 생성 → 복잡한 질문 품질 향상.
- 현재 상태: ContentBlock 타입에 'thinking' 정의됨, Bearer betas에
  'interleaved-thinking-2025-05-14' 포함됨. 그러나 askLoop SSE 핸들러가
  thinking 블록을 무시하고, 요청에 `thinking: { type: 'enabled', budget_tokens }`
  파라미터 미전달. 히스토리 재구성 시 thinking 블록 전달도 없음 (Anthropic이 require함).
- 구현:
  1. MessagesRequest에 `thinking?: { type: 'enabled', budget_tokens: number }` 추가
  2. askLoop SSE에서 `content_block_start/delta/stop` 중 thinking 타입 accumulate
  3. 히스토리 재구성 시 assistant 메시지의 thinking 블록 포함 (필수)
  4. 클라이언트 UI: 노드에 🧠 배지 + 접기/펼치기 (기본 접힘)
  5. 사용자 토글: InputBar에 "think hard" 체크박스 또는 질문 prefix 트리거
  6. historyBuilder: thinking 블록도 토큰 카운트에 포함 (가시성)
- 예상 규모: ~130줄, 1.5~2시간
- 의존성: F1(per-branch model) 권장 — Opus/Sonnet만 지원, Haiku는 thinking 미지원
- 리스크: 중간
  - 히스토리에 thinking 블록 안 전달하면 API가 에러 반환 (signature 검증)
  - 토큰 비용 증가 (thinking 토큰도 과금됨)
  - UI 복잡도 증가 (접기/펼치기, 긴 thinking 텍스트 렌더링 성능)
- 시너지:
  - F3 (auto ai-lang 압축)에서 압축 품질 향상 (시맨틱 보존 판단)
  - 복잡한 설계/디버그 질문에 품질 향상
  - 요약 결정(뭘 보존/버릴지) 품질 향상

## 제약 조건 (엄수할 것)

- 환경: Windows 11, Git Bash, 한국어 사용자
- 문서 규칙: 새 문서는 반드시 dual (*.ai.md 영어 압축 + *_ko.md 한국어). 단일 한국어 금지.
- Phase 완료 게이트: tsc ≠ done. 실환경 E2E 1회 성공만이 유일한 완료 기준.
- 배치 크기: 파일 3개 이상 신규 생성 시 중간 verify 강제. 한 번에 몰아서 구현 금지.
- 최소 변경 원칙: 요청 범위 밖 기능 금지. Phase 5 범위를 미리 정의하고 엄수.
- 리스크 → 체크리스트 편입: 플랜의 리스크 섹션을 각 Phase 체크리스트 항목으로 자동 편입.
- tsx watch 신뢰 금지: 서버 수정 후 수동 재시작 + WS 프로브 검증.

## 원하는 산출물

1. **Phase 5 범위 결정** — F1~F7 중 어떤 것을 Phase 5에 포함할지. 각 기능의 가치 vs
   복잡도 vs 리스크 평가. 일부는 Phase 6+로 미룰 수도 있음.

2. **Phase 5 서브페이즈 분할** — 5.1, 5.2, 5.3 등으로 나누고 각 서브페이즈별로:
   - 구체 체크리스트 (grep 기반 검증 포함)
   - 실환경 E2E 시나리오 (완료의 정의)
   - 리스크 + 폴백
   - 의존성

3. **순서 결정** — 어떤 서브페이즈가 먼저인지, 왜 그 순서인지. 의존성 기반으로.

4. **우선순위 1번 기능 상세 설계** — Phase 5의 첫 서브페이즈는 설계를 자세히:
   - 데이터 모델 변경 (스키마)
   - 서버 API 변경
   - 클라이언트 UI 변경
   - 테스트 전략
   - 롤백 전략

5. **Out of scope 명시** — Phase 5에 포함 안 할 것들 명시 (Phase 6+ 대상). 스코프 드리프트 방지.

6. **리스크 → 체크리스트 흡수** — 각 서브페이즈의 체크리스트에 관련 리스크를 grep-가능한
   항목으로 편입.

## 참고 자료

- web/NOTES.md의 "✅ PHASE 4-S COMPLETE" 섹션 (최신 구현 상태)
- web/PHASE4_PLAN_ko.md (Phase 4 재계획의 한국어 버전)
- web/PHASE4_PLAN.ai.md (Phase 4 재계획의 영어 압축 버전)
- web/PLAN.md (원래 플랜, Phase 5 스펙 포함. 27KB 한국어 — 필요 부분만 grep 대신 targeted read)
- memory/feedback_phase_verify_gate.md, feedback_korean_doc_grep_trap.md,
  feedback_tsx_watch_silent_reload.md, feedback_windows_git_bash_paths.md,
  feedback_raw_api_cache_manual.md, feedback_ai_lang_usage.md, feedback_project_design_process.md
```

## 복사 끝 ↑

---

## 사용법 요약

1. 위 ``` 안의 내용을 **전부 복사**
2. 새 Claude Code 세션에서 `/ultraplan ` 타이핑 후 붙여넣기
3. Enter → 클라우드 세션 생성됨, 브라우저 URL 출력됨
4. 브라우저에서 에이전트와 대화하며 계획 검토/수정/승인
5. 이 대화로 돌아와 `/ultraplan-resume <session_id>` 실행
6. 승인된 플랜 받아오면 실행 개시

## 주의사항

- 이 템플릿은 **Phase 4-S 완료 시점** 기준. 만약 며칠 지나서 사용하면 현재 상태가 달라졌을 수 있으니 NOTES.md 먼저 확인 필요.
- Phase 5 범위를 잘 자르는 게 핵심. 너무 많이 집어넣으면 또 같은 실수. 클라우드 에이전트가 범위를 확장하려 하면 거부하고 일부만 선택할 것.
- F3 (자동 ai-lang 압축)은 가장 크고 위험한 기능. 별도 Phase로 분리되거나 설계 세션만 먼저 하는 것도 고려할 것.
