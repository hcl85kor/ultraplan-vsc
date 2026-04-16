// Keybind definitions + user override system.
//
// Each binding has a stable actionId (used as the key in localStorage) and
// a default chord. Users can override the chord via the KeybindsModal,
// which saves to localStorage. useKeybinds reads the resolved chord at
// effect setup time.

export interface Chord {
  /** Lowercased key name (e.g. 'i', 'f', 'delete', 'arrowup'). */
  key: string;
  ctrl?: boolean;
  shift?: boolean;
  alt?: boolean;
  meta?: boolean;
}

export interface KeybindAction {
  id: string;
  label: string;
  description: string;
  default: Chord;
  /** When true, this binding is allowed even when focus is in a text input. */
  allowInTyping?: boolean;
}

export const KEYBIND_ACTIONS: KeybindAction[] = [
  {
    id: 'toggle.contextPreview',
    label: '컨텍스트 미리보기 토글',
    description: '실제 전송될 메시지 + 토큰 + 캐시 추정',
    default: { key: 'i', ctrl: true },
  },
  {
    id: 'toggle.archive',
    label: '아카이브 탭 토글',
    description: '아카이브된 노드 목록/복원',
    default: { key: 'b', ctrl: true },
  },
  {
    id: 'toggle.search',
    label: '전역 검색',
    description: '모든 세션에서 검색 (Cmd+Shift+F)',
    default: { key: 'f', ctrl: true, shift: true },
    allowInTyping: true,
  },
  {
    id: 'node.freeze',
    label: '프리즈 토글',
    description: '선택한 노드를 컨텍스트에서 빼거나 다시 포함',
    default: { key: 'f' },
  },
  {
    id: 'node.summarize',
    label: '요약 (Claude 자동)',
    description: '서브트리를 Haiku로 자동 요약',
    default: { key: 's' },
  },
  {
    id: 'node.archive',
    label: '아카이브 토글',
    description: '캔버스에서 숨기거나 다시 보이기',
    default: { key: 'a' },
  },
  {
    id: 'node.delete',
    label: '삭제 확인 모달',
    description: '이 노드만 / 자식까지 선택 후 영구 삭제',
    default: { key: 'delete' },
  },
  {
    id: 'node.copy',
    label: '노드 복사 (하위 포함)',
    description: '선택 노드 + 하위를 클립보드에 복사',
    default: { key: 'c', ctrl: true },
  },
  {
    id: 'node.paste',
    label: '노드 붙여넣기',
    description: '클립보드 노드를 선택 위치에 붙여넣기',
    default: { key: 'v', ctrl: true },
  },
];

const LS_KEY = 'cnm_keybinds_v1';

export function loadKeybindOverrides(): Record<string, Chord> {
  if (typeof localStorage === 'undefined') return {};
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return typeof parsed === 'object' && parsed !== null ? parsed : {};
  } catch {
    return {};
  }
}

export function saveKeybindOverrides(overrides: Record<string, Chord>): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(LS_KEY, JSON.stringify(overrides));
  } catch {
    // ignore
  }
}

/** Resolve the effective chord for an action. */
export function resolveChord(actionId: string): Chord {
  const overrides = loadKeybindOverrides();
  const action = KEYBIND_ACTIONS.find((a) => a.id === actionId);
  if (!action) return { key: '' };
  return overrides[actionId] ?? action.default;
}

/** Resolve all chords as a map. Used by useKeybinds inside its effect. */
export function resolveAllChords(): Record<string, Chord> {
  const overrides = loadKeybindOverrides();
  const out: Record<string, Chord> = {};
  for (const a of KEYBIND_ACTIONS) {
    out[a.id] = overrides[a.id] ?? a.default;
  }
  return out;
}

/** True if a KeyboardEvent matches the chord. */
export function chordMatches(e: KeyboardEvent, chord: Chord): boolean {
  if (e.key.toLowerCase() !== chord.key.toLowerCase()) return false;
  if (Boolean(chord.ctrl) !== (e.ctrlKey || e.metaKey)) return false; // treat cmd = ctrl
  if (Boolean(chord.shift) !== e.shiftKey) return false;
  if (Boolean(chord.alt) !== e.altKey) return false;
  return true;
}

/** Pretty-print a chord for display. */
export function chordLabel(chord: Chord): string {
  const parts: string[] = [];
  if (chord.ctrl) parts.push('Ctrl');
  if (chord.shift) parts.push('Shift');
  if (chord.alt) parts.push('Alt');
  if (chord.meta) parts.push('Cmd');
  let key = chord.key;
  if (key === ' ') key = 'Space';
  else if (key.length === 1) key = key.toUpperCase();
  else key = key.charAt(0).toUpperCase() + key.slice(1);
  parts.push(key);
  return parts.join('+');
}

export function chordKey(chord: Chord): string {
  return [
    chord.ctrl ? '1' : '0',
    chord.shift ? '1' : '0',
    chord.alt ? '1' : '0',
    chord.key.toLowerCase(),
  ].join(':');
}
