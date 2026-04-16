# 인지 노드맵 (Cognitive Node Map) — 최종 플랜

## 컨텍스트 요약 (왜 만드는가)

기존 Claude Code / ChatGPT 같은 선형 챗봇의 근본적 문제:
- 대화가 길어질수록 **옆길로 샜던 얘기, 실패한 시도, 옛날 버그 답변**이 계속 컨텍스트에 누적됨
- 토큰 낭비 + 모델이 과거 실수에 휘둘림
- "이 부분 잊어" 해도 실제로는 못 잊음

**해결**: 대화를 **노드 트리**로 시각화하고, 쓸모없는 분기는 **프리즈/잘라내기/요약 대체**로 Claude의 컨텍스트에서 수동 제외. Claude는 진짜 중요한 것만 봄. 노드 트리의 공통 prefix는 프롬프트 캐싱으로 토큰 비용 대폭 절감.

채팅창 없음. **노드 자체가 대화 본문**. Claude Code 전체 기능 사용. 세션 간 복사/참조. 프롬프트 캐싱 최적화.

---

## 스코프

### In (MVP = Phase 1-5)
- 노드 기반 대화 캔버스 (React Flow)
- 노드 상태 관리: `active` / `frozen` / `archived` / `summarized`
- 컨텍스트 미리보기 패널 (Claude가 볼 내용 시각화)
- 요약 대체 (수동 + 자동)
- 아카이브 탭
- Claude Code 전체 도구 (Read/Write/Edit/Bash/Glob/Grep/WebFetch/WebSearch/TodoWrite)
- 권한 모델 (`default` 모드, 쓰기시 승인 모달)
- 세션 관리: 생성/목록/전환/삭제
- **세션 간 복사·참조·전역 검색** (Cmd+C/V, Cmd+Shift+V, Cmd+Shift+F)
- JSON 파일 자동 저장 + 복원
- 다크 테마 UI (한국어)
- WebSocket 양방향 통신
- 자동 레이아웃 (dagre) + 수동 드래그 고정
- 노드 편집 (위치/크기/내용/연결)
- 대화 엣지(자동) + 관계 엣지(수동, 라벨 지원)
- Undo/Redo

### Out of MVP (Phase 6+)
- 워크스페이스 뷰 (모든 세션 한 캔버스)
- 세션 간 관계 엣지
- Task 서브에이전트 중첩 그래프
- MCP 사용자 정의 서버
- 프롬프트 캐싱 명시 관리 (cache_control 직접 주입)
- Claude의 "노이즈 감지" 자동 제안
- 임베딩 기반 의미 검색

### 비목표
- 모바일 최적화 (데스크톱 전용)
- 멀티 사용자 / 실시간 협업
- 클라우드 동기화
- 마켓플레이스 배포

---

## 핵심 기능 상세

### 1️⃣ 노드 상태 모델 (최우선 가치)

| 상태 | 아이콘 | 시각 | Claude 컨텍스트 | 화면 |
|------|--------|------|----------------|------|
| `active` | — | 정상 | ✅ 포함 | ✅ |
| `frozen` | ❄️ | 40% 투명, 점선 | ❌ 제외 | ✅ |
| `archived` | 📦 | 숨김 | ❌ 제외 | 아카이브 탭 |
| `summarized` | 📝 | 굵은 테두리, 요약 배지 | ✅ 요약만 | ✅ |

**단축키**:
- `F` — 선택 노드 프리즈 토글
- `Shift+F` — 서브트리 프리즈
- `Delete` — 아카이브 (확인 후)
- 우클릭 → "요약으로 축약" (수동/자동)

### 2️⃣ 컨텍스트 미리보기 패널

Claude에게 **실제로** 전송될 메시지를 시각화:
```
┌─ 👁 컨텍스트 미리보기 ─────────────┐
│ ✅ Q1: 리팩토링 해줘                │
│ ✅ A1: 어떤 부분... (300 tokens)    │
│ ❄️ Q1': 다른 방식으로 (프리즈됨)     │
│ 📝 A2 요약: DDD 채택 (원본 50턴)    │
│ ✅ Q5 (현재): 테스트 코드            │
│                                    │
│ 총 토큰: 2,450 / 200,000           │
│ 캐시 히트 예상: 1,800 (73%)         │
└────────────────────────────────────┘
```
단축키: `Cmd+I`

### 3️⃣ 노드 편집 & 상호작용

| 기능 | 방법 |
|------|------|
| 위치 이동 | 드래그 (이후 `pinned`) |
| 크기 조절 | 모서리 핸들 |
| 질문 편집 | 더블클릭 |
| 답변 편집 | `✏` 버튼 (편집됨 표시) |
| 삭제 (자식 포함/제외) | Delete |
| 재생성 | `🔄` (대체 or 형제 추가) |
| 부모 변경 | 드래그 앤 드롭 |
| 새 노드 수동 생성 | 빈 공간 더블클릭 |
| 관계 엣지 생성 | 노드 핸들 → 다른 노드 (라벨 입력) |
| 박스 선택 | 드래그 |
| Undo/Redo | Cmd+Z / Cmd+Shift+Z (50 깊이) |
| 검색 | Cmd+F (현재 세션) |
| 전역 검색 | Cmd+Shift+F |

### 4️⃣ 세션 구조 (하이브리드)

**MVP**: 각 세션 = 독립된 캔버스. 상단 드롭다운으로 전환.
**Phase 6**: 워크스페이스 뷰 — 모든 세션을 한 캔버스에 `GroupNode`로 배치, 세션 간 관계 엣지.

**세션 생성 모달**:
- 작업 디렉토리 (`cwd`) 지정 (📂 브라우저 또는 직접 입력, 기본값 제시)
- 세션 이름 (선택)
- 권한 모드: `plan` / `default` / `acceptEdits`

### 5️⃣ 세션 간 복사·참조

| 방식 | 단축키 | 동작 |
|------|--------|------|
| 복사 | Cmd+C → 다른 세션 → Cmd+V | 스냅샷 복제, 원본 링크 배지 |
| Live 참조 | Cmd+Shift+V | 원본과 연결된 미러 노드 (실시간 반영) |
| 전역 검색 | Cmd+Shift+F | 모든 세션에서 검색, 결과 복사/참조/이동 |
| Claude 자동 참조 | 일반 질문 | 서버가 관련 세션 검색 → 컨텍스트에 주입 |

### 6️⃣ Claude Code 도구 통합

모든 도구 활성화. 답변 노드 내부에 **인라인 툴 블록** (접힘/펼침):
```
┌─ 🤖 답변 ────────────────────┐
│ 프로젝트 구조 분석합니다.      │
│                              │
│ ╭─ 🔍 Glob("**/*.ts") ──╮   │
│ │ ✓ 9 files            │   │
│ ╰──────────────────────╯   │
│                              │
│ ╭─ ⚡ Bash ──────────────╮   │
│ │ npm test             │   │
│ │ ▶ 결과 펼치기          │   │
│ ╰──────────────────────╯   │
│                              │
│ 분석 결과...                 │
└──────────────────────────────┘
```

**권한 모델**: `default` = 쓰기/Bash 호출시 모달 팝업
- `1회 허용` / `항상 허용` (세션 범위) / `거부`
- 거부시 Claude에게 피드백

### 7️⃣ 프롬프트 캐싱 전략

노드 트리 = 공통 prefix가 많은 구조 → **캐싱에 매우 유리**

**4-breakpoint 배치**:
```
[1] System prompt (고정)        🔒 cache
[2] Tool definitions (고정)      🔒 cache
[3] 크로스 세션 참조 (턴별)       🔒 cache
[4] 대화 히스토리 (부모 경로)     🔒 cache
[새 사용자 메시지] (no cache)
```

**핵심**: 히스토리 빌더가 deterministic해야 함 (타임스탬프/ID 제외, 텍스트만).
**효과 예상**: 5턴 × 3브랜치 탐색 시 **토큰 약 80% 절감**.
**Phase 6**에서 명시적 `cache_control` 관리. Phase 1-5는 SDK 자동 캐싱에 의존.

---

## 컴포넌트 트리

```
ultraplan-vsc/
└── web/                            ← 신규 전체 디렉토리
    ├── server/
    │   ├── package.json            # express, ws, @anthropic-ai/claude-agent-sdk, chokidar
    │   ├── tsconfig.json
    │   ├── src/
    │   │   ├── server.ts           # Express + WebSocket 진입점
    │   │   ├── sessions.ts         # 세션 CRUD, JSON 저장/로드
    │   │   ├── agent.ts            # Agent SDK 래퍼, 스트리밍 중계
    │   │   ├── historyBuilder.ts   # 노드 트리 → Messages[] (state 존중)
    │   │   ├── permissions.ts      # 권한 모드, 승인 대기 큐
    │   │   ├── toolAdapters.ts     # 도구 이벤트 → 노드 이벤트 변환
    │   │   ├── fsBrowser.ts        # GET /api/fs/browse
    │   │   ├── search.ts           # 전역 검색 (Phase 5)
    │   │   ├── storage.ts          # data/sessions/*.json IO
    │   │   └── types.ts
    │   └── data/
    │       └── sessions/           # JSON 세션 파일
    └── client/
        ├── package.json            # react, reactflow, zustand, dagre, vite, marked
        ├── vite.config.ts
        ├── tsconfig.json
        ├── index.html
        └── src/
            ├── main.tsx
            ├── App.tsx             # 풀스크린 레이아웃, 세션 드롭다운
            ├── Canvas.tsx          # React Flow 래퍼 + 자동 레이아웃
            ├── InputBar.tsx        # 하단 입력 + 선택 노드 컨텍스트
            ├── ContextPreview.tsx  # 👁 미리보기 패널 (Cmd+I)
            ├── NewSessionModal.tsx # cwd, 권한 모드 선택
            ├── PermModal.tsx       # 도구 승인 모달
            ├── SessionDropdown.tsx # 세션 목록/전환
            ├── ArchiveTab.tsx      # 📦 아카이브 뷰
            ├── GlobalSearch.tsx    # Cmd+Shift+F
            ├── ImportModal.tsx     # 세션 간 가져오기
            ├── nodes/
            │   ├── QuestionNode.tsx
            │   ├── AnswerNode.tsx  # 내부 ToolUseBlock 포함
            │   ├── ConceptNode.tsx
            │   ├── NoteNode.tsx
            │   ├── ReferenceNode.tsx  # Live 참조
            │   └── ToolUseBlock.tsx
            ├── hooks/
            │   ├── useWS.ts
            │   ├── useSession.ts
            │   ├── useLayout.ts    # dagre 트리 자동 배치
            │   └── useKeybinds.ts  # F, Shift+F, Cmd+I 등
            └── store.ts            # Zustand (graph, selection, session)
```

---

## 데이터 모델

### Node
```ts
interface GraphNode {
  id: string;
  type: 'question' | 'answer' | 'concept' | 'note' | 'reference';
  text: string;
  state: 'active' | 'frozen' | 'archived' | 'summarized';
  summary?: string;        // summarized 상태일 때
  summaryGeneratedBy?: 'user' | 'claude';
  parentId: string | null;
  pos: { x: number; y: number };
  pinned?: boolean;
  editedByUser?: boolean;  // 답변 편집 시
  toolUses?: ToolUseEvent[];  // answer 노드에 도구 사용 기록
  referenceSource?: { sessionId: string; nodeId: string };  // reference 노드
  createdAt: string;
  frozenAt?: string;
}
```

### Edge
```ts
interface GraphEdge {
  id: string;
  source: string;
  target: string;
  type: 'conversation' | 'link';  // 대화 vs 관계
  label?: string;
}
```

### Session
```ts
interface Session {
  id: string;
  name: string;
  cwd: string;
  permMode: 'plan' | 'default' | 'acceptEdits';
  nodes: GraphNode[];
  edges: GraphEdge[];
  createdAt: string;
  updatedAt: string;
}
```

---

## WebSocket 이벤트 프로토콜

### Client → Server
- `session:create { cwd, permMode, name }`
- `session:open { sessionId }`
- `session:list`
- `ask { sessionId, parentNodeId, text }`
- `node:update { sessionId, nodeId, patch }` — 위치/크기/텍스트/상태
- `node:delete { sessionId, nodeId, includeChildren }`
- `edge:create { sessionId, source, target, label }`
- `edge:delete { sessionId, edgeId }`
- `perm:response { sessionId, requestId, decision }`
- `context:preview { sessionId, nodeId }` — 미리보기 요청
- `search:global { query }`
- `import:node { targetSessionId, sourceSessionId, sourceNodeId, mode }`

### Server → Client
- `session:state { session }` — 전체 상태 전송
- `node:create { id, parentId, nodeType, streaming }`
- `node:append { id, chunk }` — 텍스트 스트리밍
- `node:tool_use { id, tool, input }`
- `node:tool_result { id, toolUseId, result, status }`
- `node:done { id }`
- `node:update { nodeId, patch }`
- `perm:request { requestId, tool, input }`
- `context:preview { messages, totalTokens, cacheEstimate }`
- `search:results { results }`
- `error { code, message }`

---

## Phase 브레이크다운

### Phase 0 — 리서치 (필수 선행)
**목표**: 구현 시작 전 SDK 사양 확정

- [ ] Claude Agent SDK (`@anthropic-ai/claude-agent-sdk`) 공식 문서 fetch
- [ ] 확인 항목:
  - 스트리밍 이벤트 구조 (`message_delta`, `tool_use`, `tool_result`)
  - 권한 훅 (permission callback) 존재 여부
  - `cwd` 지정 방법
  - 도구 활성/비활성 제어
  - 캐싱 자동 적용 여부
  - 세션 이어가기 / 메시지 배열 주입 방식
  - Task 서브에이전트 이벤트 감지법
- [ ] React Flow 19.x 커스텀 노드 + 리사이즈 + 핸들 패턴
- [ ] dagre로 tree layout + 프리즈 노드 제외 후 재계산 패턴
- [ ] 산출물: `web/NOTES.md` (검증된 사용 패턴)

**검증**: NOTES.md에 모든 항목이 코드 스니펫과 함께 기록됨. TODO/placeholder 없음.

---

### Phase 1 — 서버 코어 + 노드 상태 모델
**목표**: 노드 상태 존중하는 히스토리 빌더와 기본 대화 동작

- [ ] `web/server/` 스캐폴드 (`package.json`, `tsconfig.json`)
- [ ] Express + `ws` 세팅, 포트 3333
- [ ] `types.ts`: Node/Edge/Session 타입
- [ ] `storage.ts`: JSON 파일 저장/로드
- [ ] `sessions.ts`: 세션 CRUD, in-memory Map + 디스크 동기화
- [ ] **`historyBuilder.ts`**: 노드 트리 → Messages 배열
  - `state === 'active'` 만 포함
  - `summarized` 는 요약 텍스트로 대체
  - 부모 체인 역추적 (루트까지)
  - **Deterministic** — 텍스트만, 타임스탬프/ID 제외
- [ ] `agent.ts`: Agent SDK 래퍼 (이 단계에선 텍스트만, 도구 비활성)
- [ ] `ask` 이벤트 핸들러: 히스토리 빌드 → SDK 스트리밍 → `node:create`/`append`/`done` 전송

**검증**:
- `wscat`으로 세션 생성 → `ask` 전송 → 노드 스트리밍 이벤트 수신
- 같은 세션에 3개 노드 수동 추가 후 2번째를 `frozen`으로 바꿈 → 다음 `ask` 시 히스토리에서 제외되는지 로그 확인
- 세션 저장 → 프로세스 재시작 → 로드 → 동일 상태 복원

---

### Phase 2 — 클라이언트 기본 + 상태 시각화
**목표**: 이미지 시안 톤으로 렌더링되는 노드 캔버스 + 프리즈 UX

- [ ] `web/client/` 스캐폴드 (Vite + React + TS)
- [ ] React Flow 설치, `Canvas.tsx`
- [ ] `QuestionNode`, `AnswerNode` 커스텀 컴포넌트
  - 둥근 사각형, 색상 테두리, `🧑`/`🤖` 아이콘
  - 내부 텍스트 스크롤 + 리사이즈 핸들
  - 상태별 스타일: active / frozen(40% 투명, 점선) / summarized(굵은 선 + 📝)
- [ ] Zustand store (`nodes`, `edges`, `selectedIds`, `currentSession`)
- [ ] `useWS.ts`: WebSocket 연결, 이벤트 dispatch
- [ ] `useLayout.ts`: dagre 트리 자동 배치 (TB 방향), frozen 노드 포함, pinned 제외
- [ ] `InputBar.tsx`: 하단 고정 입력, Enter 전송, 선택 노드를 부모로
- [ ] `useKeybinds.ts`:
  - `F` — 프리즈 토글
  - `Shift+F` — 서브트리 프리즈
  - `Delete` — 아카이브
  - `Cmd+Z/Shift+Z` — undo/redo
- [ ] 다크 테마 (#0a0a0a 배경, 점 그리드, 색상 팔레트 이미지 톤)
- [ ] 스트리밍 효과: `node:append` 청크를 해당 노드에 이어 붙임

**검증**:
- 브라우저에서 "hello" 입력 → 질문 노드 + 아래 스트리밍 답변 노드 생성
- 답변 노드 선택 → `F` → 시각적으로 프리즈 상태로 변함
- 분기 대화 테스트 (과거 노드 클릭 → 새 질문)
- 드래그로 노드 이동 → 고정 → 재정렬 버튼 → 고정 노드 유지되는지 확인
- 시각적 톤이 사용자 제공 이미지와 유사함 (다크 + 컬러 박스 + 점선 엣지)

---

### Phase 3 — Claude Code 도구 통합 + 권한 모델
**목표**: Read/Write/Edit/Bash 등 전체 도구 + 승인 모달

- [ ] `agent.ts`: 모든 도구 활성화, `cwd` 전달
- [ ] `toolAdapters.ts`: SDK 도구 이벤트 → `node:tool_use`/`tool_result`
- [ ] `permissions.ts`: 권한 모드별 정책, 대기 큐
  - `default`: Write/Edit/Bash 호출시 `perm:request` 전송, 사용자 응답 대기
  - `allowAlways` 패턴 캐시 (세션 메모리)
- [ ] `ToolUseBlock.tsx`: 답변 노드 내부 접힘/펼침 도구 블록
  - 🔍 읽기 (Read/Glob/Grep) — 회색
  - ✏️ 쓰기 (Write/Edit) — 주황, diff 표시
  - ⚡ 실행 (Bash) — 빨강, stdout/stderr
  - 🌐 웹 (WebFetch/WebSearch) — 파랑
- [ ] `PermModal.tsx`: 권한 요청 모달 (1회 / 항상 / 거부)
- [ ] `NewSessionModal.tsx`: cwd 입력, 권한 모드 선택
- [ ] `fsBrowser.ts` + UI: 디렉토리 브라우저

**검증**:
- "src 구조 분석해" → Glob + Read 실행 → 답변 노드 내부에 툴 블록 표시
- "README.md 만들어 'hello'" → 쓰기 권한 모달 → 허용 → 실제 파일 생성 확인
- "ls 해줘" → Bash 모달 → 허용 → 결과 표시
- `plan` 모드로 세션 생성 → 쓰기 요청시 차단되는지 확인
- 거부시 Claude가 대안을 제시하는지 확인

---

### Phase 4 — 컨텍스트 관리 UI (핵심 차별화)
**목표**: 사용자가 Claude의 "시야"를 정확히 제어

- [ ] `ContextPreview.tsx` 패널
  - 우측 사이드 고정 또는 `Cmd+I` 토글
  - 현재 선택 노드 기준 실제 전송될 메시지 리스트
  - 각 메시지 앞 상태 아이콘 (✅/❄️/📝)
  - 토큰 카운터 (근사치: 4자 = 1토큰)
  - 캐시 예상 히트율
- [ ] 서버 `context:preview` 엔드포인트
- [ ] **요약 대체 기능**:
  - 노드 우클릭 → "요약으로 축약"
  - 수동 입력 모드 / Claude 자동 생성 모드
  - 자동: 해당 서브트리 텍스트를 Claude에게 "요약해줘" 요청 → 결과로 `summarized` 상태 전환
  - `summary` 필드에 저장, 원본 텍스트 보존
  - "원본 복원" 버튼 항상 제공
- [ ] `ArchiveTab.tsx`: 좌측 사이드바 📦 → 아카이브된 노드 목록, 복원 가능
- [ ] `Delete` 키: 삭제 확인 모달 (이 노드만 / 자식까지)

**검증**:
- 20턴 대화 후 중간 브랜치 `F`로 프리즈 → 미리보기에서 실제 제외 확인
- "이전 답변 기억나?" 질문 → 프리즈된 부분은 모른다고 답하는지 확인 ⭐
- 긴 브랜치 자동 요약 → 요약 노드로 변환 → 미리보기에 요약만 표시
- 요약 노드 → 원본 복원 → 원본 텍스트 정확히 복원
- 아카이브 탭에서 노드 복원 가능

---

### Phase 5 — 세션 관리 + 크로스 세션
**목표**: 여러 세션을 오가며 작업, 내용 복사·참조

- [ ] `SessionDropdown.tsx`: 상단 드롭다운 (최근 순), `+ 새 세션`
- [ ] 세션 CRUD API: list/create/rename/delete
- [ ] **복사/붙여넣기** (Cmd+C/V)
  - 로컬스토리지 또는 서버 클립보드에 snapshot 저장
  - 다른 세션에서 Cmd+V → 노드 복제 + "원본: [세션명] > [노드]" 배지
- [ ] **Live 참조** (Cmd+Shift+V)
  - `ReferenceNode.tsx` 컴포넌트
  - `referenceSource: { sessionId, nodeId }` 필드
  - 렌더링 시 원본 세션에서 실시간 조회, 원본 변경시 미러링
  - 원본보다 투명, 🔗 아이콘
- [ ] **전역 검색** (`Cmd+Shift+F`)
  - `search.ts`: 모든 세션 JSON 순회, 키워드 매칭
  - 결과 모달: 세션명 + 노드 프리뷰 + [복사/참조/이동] 버튼
- [ ] **Claude 자동 크로스 참조**:
  - 사용자 질문 들어오면 → 다른 세션에서 관련 키워드 검색
  - 상위 결과 3개를 "관련 노드: ..." 로 시스템 메시지에 주입
  - 컨텍스트 미리보기 [3] 섹션에 표시
- [ ] 세션 자동 저장 (디바운스 500ms)

**검증**:
- 세션 A에 "고단백 식단" 대화 → 세션 B 생성 → 전역 검색 "식단" → A의 노드 발견
- A의 노드 Cmd+C → B에서 Cmd+V → 복제 확인 + 원본 링크 작동
- Cmd+Shift+V → Live 참조 → A의 원본 수정 → B의 참조도 업데이트
- B에서 "아까 식단 얘기" 질문 → Claude가 A의 내용을 참조해 답변
- 서버 재시작 → 모든 세션 복원

---

### Phase 6 — 확장 기능 (포스트 MVP)
**목표**: 야심찬 기능들, MVP 이후 점진적 추가

- [ ] **워크스페이스 뷰**: 모든 세션을 한 캔버스에 `GroupNode`로 배치
- [ ] **세션 간 관계 엣지**: 워크스페이스 뷰에서 세션 크로스 링크
- [ ] **Task 서브에이전트**: Task 도구 호출시 중첩 그래프 컨테이너
- [ ] **MCP 사용자 정의 서버** 지원
- [ ] **명시적 캐싱 관리**: `cache_control` 직접 주입, 4-breakpoint 최적화
- [ ] **캐시 통계 UI**: 히트율, 절감 토큰 표시
- [ ] **Claude 노이즈 감지**: 토큰 한도 임박시 "이 브랜치 요약할까요?" 자동 제안
- [ ] **임베딩 기반 전역 검색** (키워드 → 의미 검색 고도화)
- [ ] **내보내기**: JSON / Markdown / Mermaid 다이어그램
- [ ] **테마 토글** (필요시)

**검증**: 기능별 독립 검증

---

## 데이터 흐름 (주요 시나리오)

### 시나리오 1: 일반 대화 + 프리즈
```
1. 사용자: 질문 입력 (parentNodeId = null 또는 선택 노드)
2. Client → Server: ws.send('ask', { sessionId, parentNodeId, text })
3. Server:
   - sessions[id].nodes.push(userQuestionNode)
   - historyBuilder(parentNodeId) → messages[]
   - agent.stream(messages)
4. Server → Client (스트리밍):
   - node:create { id: answerId, parentId: qId, streaming: true }
   - node:append { id: answerId, chunk: "..." } (반복)
   - node:done { id: answerId }
5. Client: Canvas에 노드 생성 + 실시간 텍스트 append

--- 사용자가 쓸모없는 분기 발견 ---
6. 사용자: 해당 노드 선택 → F 키
7. Client → Server: ws.send('node:update', { nodeId, patch: { state: 'frozen' } })
8. Server: state 업데이트, 저장
9. 이후 ask에서 historyBuilder는 해당 노드 skip
```

### 시나리오 2: Bash 도구 + 권한 승인
```
1. 사용자: "npm test 실행해"
2. Agent SDK → Bash 도구 호출 시도
3. Server permissions.ts: default 모드 → 대기
4. Server → Client: perm:request { requestId, tool: "Bash", input: { command: "npm test" } }
5. Client: PermModal 팝업
6. 사용자: "1회 허용" 클릭
7. Client → Server: perm:response { requestId, decision: "allow" }
8. Server: Bash 실행 허용
9. Server → Client: node:tool_use { ... }, node:tool_result { ... }
10. 답변 노드 내부에 ToolUseBlock 렌더링
```

### 시나리오 3: 세션 간 참조
```
1. 사용자: 세션 B 작업 중, "아까 운동 얘기 가져올래"
2. Cmd+Shift+F → 전역 검색 "운동"
3. Server: 모든 세션 JSON 순회, 매칭 노드 반환
4. 사용자: 결과 클릭 → "Live 참조로 가져오기"
5. Client → Server: import:node { targetSession: B, sourceSession: A, sourceNodeId: n5, mode: "reference" }
6. Server: B에 reference 노드 생성, A 원본 그대로 유지
7. B의 canvas에 ReferenceNode 렌더링 (원본 A.n5 구독)
8. 이후 B에서 질문시 historyBuilder가 reference 노드를 만나면 → 원본 텍스트를 채워 넣음
```

---

## 리스크 + 폴백

| 리스크 | 폴백 |
|--------|------|
| Agent SDK가 권한 훅/캐싱 API 미지원 | Anthropic SDK 직접 호출로 전환, 도구 정의를 수동으로 구성 |
| 프리즈 상태 잦은 변경으로 캐시 miss | "프리즈 확정" 개념으로 상태 안정화, 캐시 경계 명확화 |
| 자동 요약 품질 저하 | 수동 편집 가능, "다시 요약" 버튼, 원본 항상 보존 |
| 100+ 노드 성능 저하 | React Flow 가상화, Phase 6에서 최적화 |
| 사용자 실수로 중요 노드 프리즈/삭제 | Undo 50 깊이, 삭제 확인 모달, 아카이브에서 복원 |
| JSON 저장 중 충돌 (race) | 파일별 mutex, atomic write (temp + rename) |
| 대용량 세션 JSON 로드 느림 | 도구 결과는 별도 파일로 분리, 메인 JSON 경량화 |
| Windows 경로 `\` vs Linux `/` | path 정규화 레이어 |
| WebSocket 끊김 | 자동 재연결 + 마지막 상태 동기화 |
| CWD 외부 경로 접근 | Phase 3에서 SDK 기본 동작 확인, 필요시 화이트리스트 |

---

## 검증 기준 (MVP 완료 조건)

### 기능 검증
- [ ] `cd web/server && npm install && npm run dev` 성공
- [ ] `cd web/client && npm install && npm run dev` 성공
- [ ] 브라우저 http://localhost:5173 접속
- [ ] 새 세션 생성 (cwd 지정, 권한 모드 선택)
- [ ] 질문 → 답변 노드 스트리밍 생성
- [ ] 분기 대화 (과거 노드 클릭 → 새 질문)
- [ ] **노드 프리즈** → Claude가 다음 턴에 모르는지 확인 ⭐ (핵심)
- [ ] **컨텍스트 미리보기 패널**에서 프리즈 제외 확인 ⭐ (핵심)
- [ ] **요약 대체** → Claude가 요약만 보는지 확인 ⭐ (핵심)
- [ ] 아카이브 → 복원 동작
- [ ] Claude Code 도구 (Read / Write / Edit / Bash / Glob / Grep / WebFetch / WebSearch / TodoWrite)
- [ ] 권한 모달 (1회/항상/거부) 모두 동작
- [ ] 세션 간 Cmd+C/V 복사
- [ ] Cmd+Shift+V Live 참조
- [ ] Cmd+Shift+F 전역 검색
- [ ] 세션 자동 저장 → 새로고침 → 완전 복원
- [ ] 다크 테마 + 사용자 이미지 시안 톤 재현
- [ ] 한국어 UI

### 성능 검증
- [ ] 노드 50개 시 드래그/줌 60fps
- [ ] 스트리밍 지연 < 100ms
- [ ] 세션 저장 < 500ms
- [ ] Phase 6에서 캐시 히트율 > 70% (장기 세션)

---

## 핵심 결정 요약

| # | 항목 | 값 | 이유 |
|---|------|-----|------|
| 1 | **핵심 가치** | 컨텍스트 노이즈 수동 청소 | LLM 대화의 근본 문제 해결 |
| 2 | UI 패러다임 | 노드 = 대화 본문 | 채팅창 없음 |
| 3 | 노드 상태 | active/frozen/archived/summarized | 컨텍스트 제어 |
| 4 | 엔진 | Claude Agent SDK | Claude Code 전체 도구 |
| 5 | 권한 기본 | `default` (쓰기 승인) | 안전 |
| 6 | 캐싱 | 4-breakpoint, deterministic | 비용 80% 절감 |
| 7 | 세션 | 별도 캔버스 + 워크스페이스 확장 | 유연성 |
| 8 | 크로스 세션 | 복사/Live참조/전역검색/자동참조 | 사고 연결 |
| 9 | 저장 | JSON 파일 자동 | 간단 + 복원 가능 |
| 10 | 프론트 | React + React Flow + Zustand + Vite + dagre | 표준 스택 |
| 11 | 백엔드 | Node/Express + ws + Agent SDK | 간단 실시간 |
| 12 | 언어 | 한국어 UI | 사용자 기본 언어 |
| 13 | 편집 | 위치/크기/내용/연결 모두 자유 | 진짜 "공유 공간" |
| 14 | 엣지 | 대화(자동) + 관계(수동) | 구조적 자유도 |
| 15 | 자동 정렬 | dagre + 드래그 고정 + [재정렬] | 균형 |

---

## 열린 질문 (구현 중 확정)

1. **Phase 0 SDK 리서치 결과에 따른 아키텍처 미세 조정** — 권한 훅, 캐싱 API, cwd 처리 방식
2. **요약 자동 생성용 Claude 프롬프트 템플릿** — Phase 4에서 튜닝
3. **관계 엣지 라벨의 기본 프리셋** — "관련", "참고", "반대" 등 몇 개 제공할지
4. **토큰 카운터의 정확도** — 근사치(4자/토큰) vs 서버에서 실제 카운트

---

## 다음 단계

Phase 0 — Claude Agent SDK 공식 문서 리서치부터 시작. `web/NOTES.md` 작성 후 Phase 1 진입.
