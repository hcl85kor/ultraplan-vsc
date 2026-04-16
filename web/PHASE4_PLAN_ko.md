# Cognitive Node Map 재계획 — 안정화 우선 전략

## 컨텍스트 요약

**왜 이 플랜이 존재하는가:**
- Phase 4를 한 배치로 구현 후 `tsc` 기준 완료 선언 → 실사용 시 연쇄 버그 노출
- 핵심 문제는 기능 부족이 아니라 **기반 불안정** (상태 레이스 + 환경 불일치 + 사일런트 에러 + 프레임워크 기본값 충돌)
- 불안정한 기반 위에 기능을 더 쌓으면 버그가 복합됨 → **하드닝이 반드시 선행**

**현재 작동 중 (Phase 0–3):**
WS 서버 · raw Anthropic API · 8개 도구 · 권한 브릿지 · React Flow Canvas · Zustand · 스트리밍

**Phase 4 부분 완성 + 사용자 테스트에서 버그 다수:**
ContextPreview · NodeContextMenu · ArchiveTab · DeleteConfirm · useKeybinds · 서버 `context:preview/summarize/delete` 핸들러

**버그 4대 카테고리:**
1. 상태 레이스 — debouncedSaver가 stale session 캡처 → 즉시 저장을 덮어씀. 4중 상태(disk/서버메모리/zustand/React Flow) 수동 동기화
2. Windows 환경 가정 실패 — Claude가 MSYS 경로(/d/...) + Unix 명령(cat/head) 생성 → Node fs + cmd.exe 파싱 실패
3. 사일런트 에러 — WS error 이벤트가 console.error만, UI 피드백 0
4. React Flow 기본값 충돌 — Del 키 가로채기 등

**방법론 실패:** Phase 4를 한 배치로 구현 후 tsc만 보고 완료 선언 → 실사용 시점에 연쇄 버그 노출

---

## 범위

### IN
- **Phase 4-S:** 4대 버그 카테고리 안정화 (상태 레이스 / Windows 환경 / 사일런트 에러 / React Flow 충돌)
- **Phase 4-F:** Phase 4 기능 완성 (ContextPreview · NodeContextMenu · ArchiveTab · DeleteConfirm · useKeybinds)
- 각 Phase **Windows 실환경 E2E 시나리오** 명시 — 완료의 구체 정의
- 기존 PLAN.md 리스크 섹션 → Phase별 체크리스트 흡수
- 재사용 vs 재작성 결정표

### OUT
- Phase 5+ 신기능 (다중 노드 컨텍스트 링크, 검색/필터, 내보내기, 실시간 협업)
- UI 디자인 개선
- Phase 0–3 코드 리팩토링 (동작 중인 것에 손대지 않음)
- vanilla-JS `reference/` 전체 마이그레이션 (참고용으로만 사용)
- 비 Windows 환경 지원 추가

---

## Phase 계획

### Phase 4-S: Stabilize (선행 필수)

**목표:** 기능 추가 전 기반 안정화. 버그 4개 카테고리 모두 수정.
**순서 엄수:** 4-S.1 → 4-S.2 → 4-S.3 → 4-S.4 → E2E 게이트

---

#### 4-S.1 상태 관리 재설계

**근본 원인 (debouncedSaver anti-pattern):**
```ts
// BROKEN — 클로저가 call-time 스냅샷을 캡처
const debouncedSaver = debounce((session: Session) => {
  saveSession(session)   // 500ms 후 실행 시 session은 이미 stale
}, 500)
```
delete/summarize가 간헐적으로 "풀리는" 이유: debounce 타이머가 직전 즉시 저장을 덮어씀.

**수정 패턴 — 단일 인메모리 캐시 + write-through:**
```ts
// sessionManager.ts (재작성 대상)
const cache = new Map<string, Session>()

async function updateSession(id: string, patch: Partial<Session>): Promise<void> {
  const current = cache.get(id) ?? await loadFromDisk(id)
  const next = { ...current, ...patch, updatedAt: Date.now() }
  cache.set(id, next)           // 1) 캐시 업데이트
  await writeToDisk(id, next)   // 2) 즉시 디스크 write-through (no debounce)
}

// 핸들러 규칙:
// ❌ const session = currentSession       (outer scope 캡처)
// ✓  const session = cache.get(sessionId) (항상 최신 참조)
```

**4중 상태 단순화:**
- disk (source of truth, 변경 없음)
- 서버 인메모리 캐시 (cache Map — 신규 단일화)
- Zustand (UI state, 서버 WS push로 동기화)
- React Flow (controlled component로 Zustand에서 구동)

**4-S.1 체크리스트 (Phase 완료 전 grep 필수):**
- [ ] `debounce(` 문자열 → 0 결과 (완전 제거)
- [ ] `setTimeout.*save` 패턴 → 0 결과
- [ ] session 객체를 outer scope에서 클로저 캡처하는 코드 → 0 결과
- [ ] 모든 write path가 `updateSession(id, patch)` 통과하는지 확인
- [ ] 빠른 연속 편집 테스트: 100ms 간격 10회 수정 → 마지막 값이 디스크에 보존

---

#### 4-S.2 Windows 환경 어서션 레이어

**근본 원인 2가지:**
1. Claude가 MSYS 경로 (`/d/WorkSpaces/...`) 생성 → Node.js `fs.readFileSync` 파싱 실패
2. Claude가 Unix 명령 (`cat file`, `head -n 20`) 생성 → cmd.exe/Node 실행 불가

**수정 방향 — `pathUtils.ts` (신규 1개 파일):**
```ts
export function toWindowsPath(p: string): string {
  if (process.platform !== 'win32') return p
  // /d/WorkSpaces/foo.txt → D:\WorkSpaces\foo.txt
  return p.replace(/^\/([a-zA-Z])\//, '$1:\\').replace(/\//g, '\\')
}

export function assertWindowsEnv(): void {
  console.log('[ENV] platform:', process.platform)
  console.log('[ENV] shell:', process.env.SHELL ?? process.env.ComSpec ?? 'unknown')
  if (process.platform === 'win32' && process.env.SHELL?.includes('bash')) {
    console.warn('[ENV] Git Bash 감지 — MSYS 경로 자동 정규화 활성')
  }
}
```

**도구 실행 레이어 원칙:**
- 셸 명령 (`exec`, `spawn`) 사용 금지 → Node.js `fs` API 직접 사용
- `cat file` → `fs.readFileSync(toWindowsPath(path), 'utf8')`
- `head -n N file` → `.split('\n').slice(0, N).join('\n')`
- 모든 파일 경로 입력 지점에 `toWindowsPath()` 통과

**Claude 시스템 프롬프트 추가:**
```
Environment: Windows 11, Git Bash shell.
Path format: always use D:\WorkSpaces\... (backslash, drive letter).
NEVER use /d/... MSYS format.
NEVER use shell commands (cat, head, tail, ls).
Use only provided file-reading tools.
```

**4-S.2 체크리스트:**
- [ ] 서버 시작 시 `[ENV]` 로그 출력 확인
- [ ] `exec(` / `spawn(` 패턴 도구 실행 레이어 내 → 0 결과
- [ ] `cat ` / `head -` 문자열 도구 실행 코드 내 → 0 결과
- [ ] `toWindowsPath` 가 모든 파일 경로 입력 지점에 적용됐는지 확인
- [ ] Claude 시스템 프롬프트에 Windows 지시 포함 확인
- [ ] **Windows 실환경 파일 읽기 1회 성공** (WSL/Mac 금지)

---

#### 4-S.3 에러 피드백 루프

**근본 원인:** WS `error` 이벤트 → `console.error` 만. UI는 아무 표시 없이 조용히 실패.

**수정 패턴:**
```ts
// Server: 모든 async 핸들러 try/catch 래핑
async function handleWsMessage(ws: WebSocket, raw: string) {
  try {
    const msg = JSON.parse(raw)
    await dispatch(ws, msg)
  } catch (err) {
    ws.send(JSON.stringify({
      type: 'system_error',
      message: err instanceof Error ? err.message : String(err),
      code: (err as any).code ?? 'UNKNOWN',
      timestamp: Date.now()
    }))
  }
}

// Client Zustand:
interface ErrorEntry { id: string; message: string; code: string; ts: number }
errors: ErrorEntry[]    // add → auto-dismiss 5s

// Client: <ErrorToast /> — errors 구독, 화면 우하단 표시
// + React Error Boundary (렌더 에러 캐치)
```

**4-S.3 체크리스트:**
- [ ] WS 서버 강제 종료 (Ctrl+C) → UI 에러 토스트 5초 내 표시
- [ ] `context:delete` 의도적 에러 유발 → toast 표시
- [ ] `context:summarize` Anthropic API 키 제거 → toast 표시
- [ ] Anthropic API 429/500 → toast 표시
- [ ] 에러 후 서버 재시작 → 재연결 + 정상 동작 복귀

---

#### 4-S.4 React Flow 기본값 충돌

**근본 원인:** React Flow 내장 Del 키 핸들러가 `useKeybinds` 보다 먼저 이벤트 소비 → 커스텀 DeleteConfirm 우회.

**수정:**
```tsx
<ReactFlow
  deleteKeyCode={null}          // 내장 삭제 키 완전 비활성
  selectionKeyCode={null}       // 필요 시 useKeybinds에서 직접 제어
  multiSelectionKeyCode="Meta"
  /* 키보드 이벤트 전부 useKeybinds 단일 처리 */
/>
```

**4-S.4 체크리스트:**
- [ ] `deleteKeyCode={null}` 설정 grep 확인
- [ ] 노드 선택 → Del → DeleteConfirm 다이얼로그 표시 (즉시 삭제 아님)
- [ ] 텍스트 입력 포커스 중 Del → 문자 삭제만 (다이얼로그 미표시)
- [ ] Escape → 선택 해제 (노드 삭제 아님)

---

### Phase 4-S E2E 게이트 (완료 기준)

> **tsc 성공 ≠ 완료. 아래 5개 시나리오 Windows 11 + Git Bash 환경에서 연속 1회 성공 = 유일한 완료 기준.**

```
[S1] 영속성
  1. 노드 생성 → 텍스트 입력
  2. 브라우저 닫기 → 재접속
  ✓ 기대: 노드·텍스트 그대로

[S2] 삭제 영속성
  1. 노드 삭제 (DeleteConfirm → 확인)
  2. 브라우저 닫기 → 재접속
  ✓ 기대: 해당 노드 없음

[S3] 요약 영속성
  1. 컨텍스트 요약 실행
  2. 브라우저 닫기 → 재접속
  ✓ 기대: 요약 내용 그대로

[S4] 에러 가시성
  1. WS 서버 강제 종료 (Ctrl+C)
  ✓ 기대: 5초 내 UI에 에러 메시지 표시 (toast 또는 배너)

[S5] Windows 실환경
  - S1~S4 전부 Windows 11 + Git Bash 에서만 실행
  - WSL / Mac / Linux 에서 한 검증은 무효
```

---

### Phase 4-F: Finish (Phase 4-S 게이트 통과 후)

**목표:** 기존 부분 구현 5개 컴포넌트 완성.
**원칙:** 기능 1개 완성 → 단독 E2E 확인 → 다음 기능 (배치 구현 절대 금지)
**작업 방식:** 코드 먼저 읽고, 버그 목록 작성 후 최소 변경 수정. 재작성은 최후 수단.

#### 4-F.1 ContextPreview
- 기존 구현 전체 읽기 → 버그 목록 작성 → 최소 수정
- **단독 E2E:** 미리보기 열기 → 내용 정확 → 닫기 → 재접속 → 동일

#### 4-F.2 NodeContextMenu
- **단독 E2E:** 우클릭 → 메뉴 표시 → 각 항목 동작 → ESC로 닫기

#### 4-F.3 ArchiveTab
- **단독 E2E:** 아카이브 → ArchiveTab 카드 추가 → 복원 → 캔버스 복귀 (위치 유지)

#### 4-F.4 DeleteConfirm
- **단독 E2E:** Del → 다이얼로그 → "확인"(삭제) · "취소"(유지) 각각 확인

#### 4-F.5 useKeybinds 완성
- **단독 E2E:** Del, Ctrl+Z (구현된 경우), Escape, Ctrl+S (수동 저장) 각각 확인

---

### Phase 4-F E2E 게이트 (완료 기준)

**전체 Happy Path — Windows 11 + Git Bash, 연속 1회 성공:**

```
1. 노드 생성
2. 우클릭 → NodeContextMenu 표시
3. "미리보기" → ContextPreview 패널 열림 + 내용 정확
4. "아카이브" → ArchiveTab에 카드 추가
5. ArchiveTab "복원" → 캔버스 복귀 + 위치 유지
6. 노드 선택 → Del → DeleteConfirm → "확인" → 삭제
7. 브라우저 새로고침 → 상태 일치 (삭제된 노드 없음)
8. Ctrl+Z → 최근 삭제 취소 (undo 구현된 경우)
```

---

### Phase 5+: 다음 기능

**선행 조건:** Phase 4-F 완전 통과
**방식:** Phase 4-F 완료 시점에 별도 재계획 (이 문서 범위 밖)

예시 목록:
- 다중 노드 컨텍스트 링크
- 검색/필터
- 내보내기 (JSON / Markdown)
- 오프라인 지원
- 실시간 협업

---

## 재사용 vs 재작성 결정표

| 모듈 | 결정 | 근거 |
|------|------|------|
| React Flow 캔버스 기반 설정 | **재사용** | Phase 0-3 검증, 핵심 UX 변경 없음 |
| Zustand store 스키마 | **재사용** | 데이터 형태 자체는 문제 없음 |
| WS 메시지 프로토콜 | **재사용** | 동작 중. 에러 전파 채널만 추가 |
| Anthropic API 클라이언트 | **재사용** | Phase 0-3 검증 |
| 8개 도구 로직 | **재사용** + 경로 수정 | 로직 정상, 경로 인자만 `toWindowsPath` 통과 |
| 스트리밍 핸들러 | **재사용** | 동작 중 |
| `debouncedSaver` | **재작성** | 레이스 조건 근본 원인, 패턴 자체가 잘못됨 |
| Windows 경로 처리 | **재작성** | 부분 수정 실패 전례, 완전 교체 필요 |
| WS 에러 핸들러 | **재작성 (확장)** | console.error → UI 피드백 루프 |
| ContextPreview | **수정** (코드 먼저 읽기) | 구현 존재, 버그 픽스 우선 |
| NodeContextMenu | **수정** (코드 먼저 읽기) | 구현 존재, 버그 픽스 우선 |
| ArchiveTab | **수정** (코드 먼저 읽기) | 구현 존재, 버그 픽스 우선 |
| DeleteConfirm | **수정** (코드 먼저 읽기) | 구현 존재, 버그 픽스 우선 |
| useKeybinds | **수정** + React Flow 충돌 제거 | 핸들러 로직 유지, 충돌만 제거 |

---

## 상태 흐름 다이어그램

```
[사용자 조작]
     │
     ▼
[Client: Zustand action]
     │
     ▼ WS message
[Server: handleWsMessage]
     │ try/catch
     ▼
[Server: updateSession(id, patch)]
     │
     ├─ 1) cache.set(id, next)    ← 인메모리 캐시 (단일)
     ├─ 2) writeToDisk(id, next)  ← write-through (no debounce)
     └─ 3) broadcast to clients   ← 다른 탭 동기화
     │
     ▼
[Client: Zustand store 업데이트]
     │
     ▼
[React Flow 렌더링]

에러 경로:
[Server catch] → ws.send({type:'system_error', ...}) → [Client Zustand.errors] → [<ErrorToast/>]
```

---

## 리스크 → 체크리스트 흡수

| 리스크 | 편입 위치 |
|--------|----------|
| debounce 타이머 재등장 | 4-S.1 체크리스트 grep 항목 |
| MSYS 경로 누락 | 4-S.2 체크리스트 grep 항목 |
| 셸 명령 재사용 | 4-S.2 체크리스트 grep 항목 |
| 클로저 session 캡처 재발 | 4-S.1 체크리스트 grep 항목 |
| React Flow 버전 업 시 `deleteKeyCode` prop 변경 | 4-S.4 + changelog 확인 항목 |
| Anthropic API 응답 형식 변경 | 4-F 시작 시 현재 API 버전 핀 확인 |
| 배치 구현 유혹 재발 | 배치 규칙 (아래) 강제 |
| 단일 한국어 문서 작성 유혹 | 문서 규칙 (아래) 강제 |

---

## Fallback 전략

| 시나리오 | Fallback |
|---------|----------|
| Claude가 Windows 경로 지시 무시 | `toWindowsPath()` 에서 MSYS 패턴 자동 감지 + 경고 로그 |
| 디스크 write 실패 (권한/공간) | 캐시 rollback + system_error 전파 + UI 표시 |
| WS 재연결 실패 (5회 초과) | 수동 재접속 UI 버튼 표시 |
| React Flow 상태 동기 깨짐 | 새로고침으로 Zustand → React Flow 완전 재구동 가능하도록 보장 |
| Phase 4-S E2E 게이트 통과 실패 | Phase 4-F 진입 금지. 실패 원인 로그 → 4-S 재진입 |

---

## 배치 규칙 (방법론 실패 재발 방지)

```
1. 파일 3개 이상 신규 생성 → 중간 verify 강제 (tsc + 해당 기능 단독 테스트)
2. Phase 완료 기준 = Windows 실환경 E2E 1회 성공 (tsc 성공은 필요조건일 뿐)
3. 기능 1개 완성 → E2E 확인 → 다음 기능 (배치 구현 절대 금지)
4. "구현 완료 선언" 전 해당 Phase 체크리스트 전 항목 ✓ 필수
5. 완료 게이트 실패 시 원인 로그 → 같은 Phase 재진입 (다음 Phase 진입 금지)
```

---

## 문서 규칙 (dual-doc 원칙)

```
*.ai.md   — 영어, 압축, grep-friendly, 리스크 섹션 포함 (필수)
*_ko.md   — 한국어, 상세, 사람용
단일 한국어 문서 금지 — grep-only 읽기 시 리스크 섹션 누락 전례 있음
```

---

## 미해결 사항 (Phase 4-F 시작 시 확인 필요)

1. **ContextPreview / NodeContextMenu / ArchiveTab 의 실제 버그 상세:**
   플랜 작성 시점에 로컬 코드 접근 불가. Phase 4-F 시작 시 **실제 코드 먼저 읽고 버그 목록 재작성** 필요.

2. **reference/ vanilla-JS 프로토타입 참조 범위:**
   어떤 기능이 정상 작동 중인지 미확인. 특정 컴포넌트 수정으로 해결 안 될 시 참조.

3. **`context:summarize` 구현 완성도:**
   서버 핸들러 존재하나 Anthropic API 호출부 완성 여부 불명. Phase 4-F 시작 전 확인.

4. **Undo 스택 구현 여부:**
   `useKeybinds` 에 Ctrl+Z 포함 여부 — 미구현이면 4-F.5 체크리스트에서 제외.

5. **`reference/` 에서 살릴 구체 패턴:**
   vanilla-JS 버전이 이 버그들을 어떻게 회피했는지 단서 확인 (특히 상태 저장 패턴).
