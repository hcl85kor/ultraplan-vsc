# Phase 5 — 모델 분기 · Extended Thinking · 세션 관리

> Cognitive Node Map (web/) Phase 5 실행 플랜 (한국어 전체판)
> 작성일: 2026-04-11
> 선행: Phase 4-S 하드닝 완료 (단일 캐시 + write queue + 포크 인지 요약 + 8 도구 + 한국어 토크나이저)
> 대응 영문 압축판: [PHASE5_PLAN.ai.md](PHASE5_PLAN.ai.md)

---

## 1. 이 플랜의 맥락

Phase 4-S에서 기반(서버 동시성, 캐싱, 도구, 요약, UI 핵심)이 안정화되었다.
Phase 5는 그 위에서 **사용자 능력과 비용 효율을 확장**하는 단계다. 원래 PLAN.md의 Phase 5(세션 관리·크로스 세션)는 그대로 가져가지 않고, 다음 우선순위로 재정렬한다:

1. **Polish + Per-Branch Model (F1)** — 비용 최적화 기반
2. **Extended Thinking (F8)** — 복잡 질문 품질의 큰 도약
3. **Session CRUD minimal (F5 부분)** — 다중 프로젝트 운용 기본기

Phase 4-S에서 얻은 교훈을 본 플랜의 게이트와 체크리스트에 명시 편입했다:
- **#1 tsx watch 무신뢰**: 서버 변경 후 수동 재시작 + WS 프로브 필수
- **#13 단계별 → 즉시 E2E**: tsc 통과 ≠ 완료, 실환경 E2E 1회 성공만이 유일한 완료 기준
- **#14 리스크의 체크리스트 편입**: 모든 리스크를 체크박스로 편입하여 skip 불가
- **#15 dual-doc 필수**: `.ai.md` + `_ko.md` 항상 함께 생성

---

## 2. Scope

### In Scope (Phase 5 = 5.1 + 5.2 + 5.3)

| # | 기능 | 서브페이즈 | 가치 | 복잡도 | 리스크 |
|---|------|:---:|:---:|:---:|:---:|
| F7 | 요약 노드 "(N개 흡수됨)" 배지 | 5.1 | 낮음 | 극소 | 없음 |
| F6 | ContextPreview 부모 체인 | 5.1 | 중간 | 소 | 낮음 |
| F1 | 브랜치별 모델 override | 5.1 | 높음 | 소 | 낮음 |
| F8 | Extended Thinking (ultrathink) | 5.2 | 매우 높음 | 중간 | 중간 |
| F5-min | 세션 CRUD (목록/생성/이름 변경/삭제/전환) | 5.3 | 높음 | 중간 | 중간 |

### Out of Scope (Phase 6+)

| 기능 | 사유 | 목표 |
|------|------|------|
| F2: Pin + 캐시 워머 | 낮은 긴급도, 브라우저 상시 가동 가정 | Phase 6 |
| F4: Sub-agent / Investigate | 4-S에서 도구 히스토리 문제 부분 해결, 중간 리스크 | Phase 6 |
| F5: Cmd+C/V 크로스 세션 복사 | 클립보드 직렬화 + 다중 세션 상태 복잡 | Phase 6 |
| F5: Cmd+Shift+V Live 참조 | 원본 세션 real-time sync 복잡도 | Phase 6 |
| F5: Cmd+Shift+F 전역 검색 | JSON 순회 + 인덱스 설계 필요 | Phase 6 |
| F5: Claude 자동 크로스 참조 | F4 선행 필요 | Phase 6 |
| F3: 자동 ai-lang 압축 | 스타일 오염·시맨틱 드리프트 리스크, A/B 인프라 필요 | Phase 7 |

---

## 3. Open Questions 결정 (2026-04-11 사용자 정렬 완료)

| # | 질문 | 결정 | 이유 |
|---|------|------|------|
| Q1 | `node.model` 저장 형식 | **풀 식별자** (`claude-sonnet-4-5-20250929`) | `session.model`이 이미 풀 식별자, 일관성 + billing.ts 분기(Sonnet/Opus Bearer, Haiku x-api-key) 안정성 |
| Q2 | `thinkingBudget` 기본값 | **4096** (UI: 1024 / 4096 / 16384 3단) | 공식 min 1024 대비 충분, 8192는 비용 체감 큼 |
| Q3 | thinking 시각 표현 | **🧠 배지만** | 테두리 색상은 상태색(active/frozen/archived)과 충돌 우려. 5.2 완료 후 사용감 보고 재검토 |
| Q4 | 세션 정렬 | **`updatedAt` 내림차순** | 최근 작업 우선이 실사용 패턴. `SessionSummary.updatedAt` 이미 types.ts에 존재 |
| Q5 | 새 세션 기본 이름 | **`Untitled YYYY-MM-DD`** (inline rename 가능) | 빈 문자열 강제는 생성-작업 지연 유발. 기본값 + 언제든 rename |

---

## 4. 데이터 모델 주의사항 (플랜 수정 반영)

구현 전에 반드시 숙지할 코드 현실:

1. **`Session.nodes`는 배열 (`GraphNode[]`), 딕셔너리 아님.**
   플랜 초안의 `session.nodes[cur]` 의사코드는 모두 `.find(n => n.id === cur)`로 작성해야 함.

2. **`summarizedNodeIds`는 `ContextPreviewData` 전용 필드**, `GraphNode`에는 없음.
   F7 배지 카운트는 다음처럼 파생:
   ```ts
   const absorbedCount = nodes.filter(n => n.archivedBySummarize === node.id).length
   ```
   `node.summary && absorbedCount > 0`일 때만 배지 표시.

3. **`ContentBlock.thinking`은 이미 `{ type, thinking, signature }`로 정의됨.**
   F8에서 `signature` 필드를 verbatim 보존해야 함 (API 서명 검증 통과 조건).
   `redacted_thinking`은 아직 ContentBlock 타입에 없음 → 5.2에서 추가.

---

## 5. Phase 5.1 — Polish + Per-Branch Model

### 5.1.1 F7: 요약 배지

- **스키마 변경**: 없음
- **클라이언트**: `ChatNode.tsx`에 조건부 배지 렌더
  ```tsx
  const absorbedCount = useStore(s =>
    s.currentSession?.nodes.filter(n => n.archivedBySummarize === node.id).length ?? 0
  )
  {node.summary && absorbedCount > 0 && (
    <span className="badge badge-absorbed">{absorbedCount}개 흡수됨</span>
  )}
  ```
- **스타일**: 기존 배지 클래스 재사용, 필요 시 `badge-absorbed` 추가

**체크리스트:**
- [ ] ChatNode 조건부 배지 렌더
- [ ] 기존 badge 클래스/스타일 재사용
- [ ] tsc 통과
- [ ] **E2E**: 요약 실행 → 요약 노드에 "X개 흡수됨" 배지 확인

---

### 5.1.2 F6: ContextPreview 부모 체인

- **스키마 변경**: 없음
- **클라이언트**:
  - `store.ts`에 `getAncestorChain(nodeId): GraphNode[]` 셀렉터 추가 (root → ... → target)
  - `ContextPreview.tsx` 상단에 breadcrumb 추가
  - 아카이브 노드: 회색 처리
  - 포크 지점 노드: 분기 아이콘 표시
  - 각 항목 클릭 → `setSelectedNodeId(id)` + 캔버스 포커스

**체크리스트:**
- [ ] `getAncestorChain` 셀렉터 (parentId 기반 walk → reverse)
- [ ] ContextPreview breadcrumb 통합
- [ ] 아카이브 노드 시각 구분
- [ ] 클릭 → 포커스 동작
- [ ] tsc 통과
- [ ] **E2E**: 깊이 3 이상 노드 선택 → 부모 체인 표시 + 클릭 이동

---

### 5.1.3 F1: 브랜치별 모델 override

#### 타입 변경 (server/src/types.ts + client/src/types.ts)

```typescript
// GraphNode 확장
interface GraphNode {
  // 기존 필드 ...
  model?: string | null  // undefined/null = 부모 체인/세션 상속
}

// 새 WS 메시지
type ClientMsg =
  | { type: 'set:node:model'; nodeId: string; model: string | null }
  // 기존 타입들 ...
```

#### 서버 변경

```typescript
function findEffectiveModel(session: Session, nodeId: string): string {
  let cur: string | null = nodeId
  while (cur) {
    const node = session.nodes.find(n => n.id === cur)
    if (!node) break
    if (node.model != null) return node.model
    cur = node.parentId
  }
  return session.model  // 세션 기본값 폴백
}
```

- `server.ts`에 `set:node:model` WS 핸들러 추가 → `mutateSession` 경유 (디바운스 금지)
- `askLoop.ts`: `session.model` 사용처를 `findEffectiveModel(session, parentId)`로 교체

#### 클라이언트 변경

- `InputBar`: effective model 표시 + 드롭다운
  - x-api-key 인증 → Haiku만 활성, Sonnet/Opus 비활성 (툴팁 안내)
  - Bearer 인증 → Sonnet/Opus/Haiku 전체 활성
- `NodeContextMenu`: "모델 변경" 서브메뉴 → `set:node:model` 전송
- `store.ts`: `setNodeModel(nodeId, model)` 액션 추가

#### 체크리스트 (리스크 흡수)

- [ ] `GraphNode.model?: string | null` 타입 정의 (server + client 양쪽)
- [ ] `findEffectiveModel` 헬퍼 구현
- [ ] **리스크**: 고아 노드(parentId=null 도달) → `session.model` 폴백 검증
- [ ] **리스크**: 기존 세션 마이그레이션 — `node.model === undefined` = inherit (코드 불필요)
- [ ] **리스크**: x-api-key 인증 시 드롭다운에서 Opus/Sonnet 비활성
- [ ] `set:node:model` WS 핸들러 + `mutateSession` 경유
- [ ] askLoop effective model 사용으로 교체
- [ ] InputBar 드롭다운 (effective model 표시)
- [ ] NodeContextMenu "모델 변경" 항목
- [ ] store.setNodeModel 액션
- [ ] tsc 통과 (server + client)
- [ ] **tsx watch 무신뢰**: 서버 수동 재시작 + WS 프로브 검증
- [ ] **E2E 시나리오 완료**

---

### 5.1 통합 E2E 시나리오 (완료의 정의)

1. 요약 실행 → 요약 노드에 "X개 흡수됨" 배지 표시 확인
2. 깊이 3 이상 노드 클릭 → ContextPreview 부모 체인 표시 + 클릭 이동
3. 노드 우클릭 → 모델 Haiku 변경 → 자식 노드에서 질문 → 서버 로그에 `claude-haiku-*` 호출 확인
4. Haiku 설정 브랜치의 상위(Sonnet) 노드에서 질문 → `claude-sonnet-*` 호출 확인 (격리 검증)

---

## 6. Phase 5.2 — Extended Thinking (F8)

### 6.1 데이터 모델 변경

```typescript
// GraphNode 확장
interface GraphNode {
  thinkingBudget?: number         // 양수 = thinking 활성 (min 1024). undefined/0 = 비활성
  assistantContent?: ContentBlock[]  // thinking 블록 존재 시 전체 블록 배열 보존
}

// ContentBlock에 redacted_thinking 추가
type ContentBlock =
  | ...existing types
  | { type: 'thinking'; thinking: string; signature: string }      // 이미 존재
  | { type: 'redacted_thinking'; data: string }                    // 신규

// MessagesRequest 확장
interface MessagesRequest {
  // 기존 필드 ...
  thinking?: { type: 'enabled'; budget_tokens: number }
}
```

**참고**: 현재 `node.text`는 평문 assistant 텍스트만 저장. F8에서 thinking 블록이 있을 때만 `assistantContent`로 전체 블록 배열 저장, 없으면 기존 text 경로 유지.

### 6.2 서버 변경

```typescript
function findEffectiveThinkingBudget(session: Session, nodeId: string): number | undefined {
  // F1의 findEffectiveModel과 동일 패턴 (부모 체인 walk)
}
```

`askLoop` 수정:

```typescript
const model  = findEffectiveModel(session, parentId)
const budget = findEffectiveThinkingBudget(session, parentId)

if (budget && budget >= 1024 && !isHaikuModel(model)) {
  request.thinking = { type: 'enabled', budget_tokens: budget }
  // Bearer 인증 분기에만: betas += 'interleaved-thinking-2025-05-14'
} else if (budget && isHaikuModel(model)) {
  // 클라이언트에 warning 이벤트 'thinking:disabled:haiku' 전송
}
```

**SSE 핸들러:**
- `content_block_start type='thinking'` → thinkingBuffer + signatureBuffer 초기화
- `content_block_delta thinking_delta` → `thinkingBuffer += delta.thinking`
- `content_block_delta signature_delta` → `signatureBuffer += delta.signature`
- `content_block_stop` (thinking) → `contentBlocks.push({ type:'thinking', thinking, signature })`
- `content_block_start type='redacted_thinking'` → `data` 필드 verbatim으로 `contentBlocks`에 추가

**노드 저장:**
- thinking 블록 포함 시 → `node.assistantContent = contentBlocks`
- `node.text`는 text 블록 concat (패널 접힘 시 표시용)

**historyBuilder (CRITICAL):**
- `node.assistantContent` 있으면 → `message.content = node.assistantContent` verbatim
- 없으면 → 기존 `message.content = node.text` 동작
- **thinking / redacted_thinking 블록 필터링 코드 절대 금지**
- **`signature` / `data` 필드 verbatim 전달**

### 6.3 클라이언트 UI 변경

- `InputBar`: 🧠 토글 + budget 선택 (1024 / 4096 / 16384)
  - 전송 시 ask payload에 `thinkingBudget` 포함
- `ChatNode`: `assistantContent`에 thinking 블록 있으면 🧠 배지 렌더
- **`ThinkingPanel` 컴포넌트**:
  - 기본 접힘
  - 클릭 시 펼침 (thinking 텍스트 표시)
  - 500줄 초과 시 truncate + "더 보기" 버튼
- **토큰 카운터**: thinking 토큰 수 별도 표시 (비용 가시성)

### 6.4 체크리스트 (리스크 흡수)

- [ ] 스키마 추가 (server + client types 동기화)
- [ ] `findEffectiveThinkingBudget` 헬퍼
- [ ] SSE 핸들러: thinking + redacted_thinking accumulate
- [ ] 노드 저장 시 `assistantContent` 포함
- [ ] **리스크 (CRITICAL)**: `grep -n "thinking" server/src/historyBuilder.ts` → 필터링 코드 없음 확인
- [ ] **리스크 (CRITICAL)**: `signature` + `redacted_thinking.data` verbatim 전달
- [ ] **리스크**: Haiku 모델 브랜치에서 thinking 활성 시도 → 자동 비활성 + 경고 토스트
- [ ] **리스크**: `budget_tokens < 1024` → 클라이언트 사전 거부 (서버 400 방지)
- [ ] **리스크**: thinking 토큰 비용 → 토큰 카운터 별도 표시
- [ ] **리스크**: `betas` 헤더는 Bearer 인증 분기만 (x-api-key 분기는 건드리지 않음)
- [ ] **리스크**: 부분 thinking 히스토리 (일부 턴만 thinking) 검증
- [ ] InputBar 🧠 토글 + budget UI
- [ ] ChatNode 🧠 배지
- [ ] ThinkingPanel 접기/펼치기 + truncate
- [ ] thinking 토큰 카운터
- [ ] tsc 통과
- [ ] **tsx watch 무신뢰**: 수동 재시작 + WS 프로브
- [ ] **E2E 시나리오 완료**

### 5.2 E2E 시나리오 (완료의 정의)

1. InputBar에서 🧠 활성 (budget=4096) → 복잡한 아키텍처 질문 전송
2. 응답 노드에 🧠 배지 확인
3. 배지 클릭 → ThinkingPanel 펼침 → 내부 추론 텍스트 표시
4. **핵심 테스트**: 동일 브랜치에서 follow-up 질문 → API 에러 없음 (thinking 블록 히스토리 전달 검증)
5. Haiku 모델 브랜치에서 🧠 활성 시도 → 경고 토스트 + 비활성 확인
6. budget=512 입력 → 클라이언트 측 거부 확인

### 5.2 폴백

- thinking 블록 히스토리 에러 반복 → 해당 세션 thinking-disable 플래그
- ThinkingPanel 성능 이슈 → 200줄 truncate + "더 보기"
- API가 thinking 블록 미지원 응답 → feature flag로 전체 비활성

---

## 7. Phase 5.3 — Session CRUD (F5 minimal)

### 7.1 스코프 명시

**In:**
- 세션 목록 드롭다운 (최근 수정순)
- 새 세션 생성
- 세션 이름 inline 변경
- 세션 삭제 (기존 `DeleteConfirm` 재사용)
- 빠른 전환 (URL 변경 + WS 재연결)

**Out (Phase 6):**
- Cmd+C/V 크로스 세션 복사
- Cmd+Shift+V Live 참조
- Cmd+Shift+F 전역 검색
- Claude 자동 크로스 참조

### 7.2 서버 API

```typescript
// 신규 HTTP REST 엔드포인트 (WS 외 추가)
GET    /api/sessions          → SessionSummary[]  // updatedAt desc, limit=20
POST   /api/sessions          body: { name? } → { id, name }
PATCH  /api/sessions/:id      body: { name } → {}
DELETE /api/sessions/:id      → {}
```

`SessionSummary`는 `client/src/types.ts`에 이미 정의되어 있음 → 기존 shape 재사용.

**sessionManager 신규 메서드:**
- `listSessions(limit=20): SessionSummary[]` — `sessions/` 디렉토리 readdir + 메타 파싱
- `createSession(name?): Session` — 빈 세션 + 기본 model, createdAt/updatedAt = now
- `renameSession(id, name): void` — `mutateSession` 경유
- `deleteSession(id): Promise<void>` — write queue flush 대기 → fs unlink → 캐시 제거

### 7.3 클라이언트 UI

```
Header
  └── SessionDropdown
        ├── 현재 세션명 + 화살표
        ├── 세션 목록 (updatedAt desc, 최대 20)
        │     ├── 세션명 클릭 → 전환
        │     ├── ✏️ → inline rename → PATCH
        │     └── 🗑️ → DeleteConfirm → DELETE
        └── "+ 새 세션 만들기" → POST → 자동 전환
```

**참고**: `SessionBar.tsx`가 이미 존재함. 확장 가능한지 먼저 검토, 아니면 `SessionDropdown` 신규 생성.

### 7.4 체크리스트 (리스크 흡수)

**서버:**
- [ ] `GET /api/sessions` (디렉토리 스캔 + 메타 반환)
- [ ] `POST /api/sessions` (빈 세션, 이름 없으면 `Untitled YYYY-MM-DD`)
- [ ] `PATCH /api/sessions/:id` (`mutateSession` 경유 이름 변경)
- [ ] `DELETE /api/sessions/:id`
- [ ] **리스크**: `deleteSession` 시 write queue flush 완료 후 파일 삭제 (ENOENT 방지)
- [ ] **리스크**: 활성 WS 세션 삭제 시 → `session:deleted` 이벤트 푸시 → 클라이언트 리다이렉트
- [ ] **리스크**: 세션 100개+ 성능 → `limit=20` 기본값
- [ ] **리스크**: 세션 ID 충돌 방지 (UUID v4 또는 timestamp + nanoid)

**클라이언트:**
- [ ] `SessionDropdown` 컴포넌트 (SessionBar 확장 검토 후 결정)
- [ ] GET 목록 렌더 (updatedAt desc)
- [ ] 세션 전환 로직 (URL 업데이트 → WS 재연결 → 새 그래프 로드)
- [ ] inline rename + PATCH + 즉시 반영
- [ ] 기존 DeleteConfirm 재사용 + DELETE
- [ ] "+ 새 세션 만들기" → POST → 자동 전환
- [ ] **리스크**: 세션 전환 중 진행 중인 ask 요청 → 완료 대기 또는 사용자 확인 후 중단
- [ ] tsc 통과
- [ ] **tsx watch 무신뢰**: 수동 재시작 + WS 프로브
- [ ] **E2E 시나리오 완료**

### 5.3 E2E 시나리오 (완료의 정의)

1. 세션 드롭다운 열기 → 현재 세션 + 다른 세션들 목록 표시
2. "+ 새 세션 만들기" → 빈 그래프 + URL 변경
3. 세션 이름 inline 수정 → 드롭다운 즉시 반영
4. 세션 삭제 → 확인 다이얼로그 → 목록에서 제거
5. 삭제된 세션 URL 직접 접근 → 404 또는 기본 세션 리다이렉트
6. 진행 중인 ask 도중 세션 전환 시도 → 적절한 처리 확인

---

## 8. 글로벌 리스크 + 폴백 요약

| 리스크 | 영향 | 폴백 |
|--------|------|------|
| tsx watch silent reload (교훈 #1) | 서버 변경 미반영 → 디버그 시간 폭증 | 모든 서브페이즈 "수동 재시작 + WS 프로브" 필수 |
| historyBuilder thinking 필터링 (5.2) | API 400 (signature 검증 실패) | grep 검증 + follow-up 질문 E2E 필수 |
| Haiku + thinking 조합 (5.2) | API 거부 | findEffectiveModel Haiku 감지 → 자동 비활성 + 토스트 |
| 활성 세션 삭제 (5.3) | WS 끊김 + 클라이언트 크래시 | `session:deleted` 이벤트 + 기본 세션 리다이렉트 |
| 세션 마이그레이션 (5.1) | 기존 세션 `node.model === undefined` | undefined = inherit 명시 (마이그레이션 코드 불필요) |
| thinking 토큰 비용 폭증 | 사용자 인지 실패 | 토큰 카운터 별도 표시 |

---

## 9. 글로벌 완료 게이트 (교훈 #13 + #14)

- `tsc` 통과 ≠ done
- 각 서브페이즈: **실환경 E2E 1회 성공**만이 유일한 완료 기준
- 서버 수정 후: tsx watch 신뢰 금지 → 수동 재시작 + WS 프로브 필수
- 파일 3개 이상 신규 생성 시: 중간 verify 강제
- 각 체크리스트의 **리스크 항목은 체크박스로 편입**되어 skip 불가
- 한 서브페이즈 E2E 실패 시: 다음으로 진행 금지, 근본 원인 진단 후 재시도

---

## 10. 진행 순서 (체크포인트)

```
[x] 5.1.0  PHASE5_PLAN.ai.md + PHASE5_PLAN_ko.md 작성
[ ] 5.1.1  F7 (ChatNode 배지) + tsc + E2E
[ ] 5.1.2  F6 (부모 체인 breadcrumb) + tsc + E2E
[ ] 5.1.3  F1 (스키마 + 서버 + 클라이언트) + 수동 재시작 + WS 프로브 + E2E
[ ] 5.1.4  5.1 통합 E2E 4단계 통과 → 커밋
─────────────────────────────────────────
[ ] 5.2.1  F8 스키마 + findEffectiveThinkingBudget
[ ] 5.2.2  서버 SSE 핸들러 + askLoop thinking 분기
[ ] 5.2.3  historyBuilder grep 검증 + thinking 블록 보존
[ ] 5.2.4  클라이언트 InputBar 🧠 토글 + ThinkingPanel
[ ] 5.2.5  수동 재시작 + WS 프로브 + 6단계 E2E
[ ] 5.2.6  follow-up 질문 무에러 검증 → 커밋
─────────────────────────────────────────
[ ] 5.3.1  서버 REST 엔드포인트 4개 + sessionManager 메서드
[ ] 5.3.2  SessionDropdown + 전환 로직
[ ] 5.3.3  inline rename + DeleteConfirm 재사용
[ ] 5.3.4  활성 세션 삭제 보호 + session:deleted 이벤트
[ ] 5.3.5  수동 재시작 + WS 프로브 + 6단계 E2E → 커밋
─────────────────────────────────────────
[ ] 5.X    NOTES.md "✅ PHASE 5 COMPLETE" 섹션 작성
```
