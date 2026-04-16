import { useEffect, useState } from 'react';
import { useStore } from './store';
import {
  KEYBIND_ACTIONS,
  loadKeybindOverrides,
  saveKeybindOverrides,
  resolveAllChords,
  chordLabel,
  chordKey,
  type Chord,
} from './keybinds';

export default function KeybindsModal() {
  const open = useStore((s) => s.keybindsOpen);
  const setOpen = useStore((s) => s.setKeybindsOpen);
  const [overrides, setOverrides] = useState<Record<string, Chord>>(() =>
    loadKeybindOverrides(),
  );
  const [recordingFor, setRecordingFor] = useState<string | null>(null);

  // Reload overrides when opening
  useEffect(() => {
    if (open) setOverrides(loadKeybindOverrides());
  }, [open]);

  // Listen for keystrokes when recording
  useEffect(() => {
    if (!recordingFor) return;
    function onKey(e: KeyboardEvent) {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape') {
        setRecordingFor(null);
        return;
      }
      // Ignore lone modifier presses
      if (['Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) return;

      const newChord: Chord = {
        key: e.key.toLowerCase(),
        ctrl: e.ctrlKey || e.metaKey,
        shift: e.shiftKey,
        alt: e.altKey,
      };

      // Conflict check: any other action already using this chord?
      const merged = { ...resolveAllChords(), ...overrides, [recordingFor!]: newChord };
      const newKey = chordKey(newChord);
      const conflict = Object.entries(merged).find(
        ([id, c]) => id !== recordingFor && chordKey(c) === newKey,
      );
      if (conflict) {
        alert(
          `충돌: 이 조합은 이미 "${KEYBIND_ACTIONS.find((a) => a.id === conflict[0])?.label}"에 사용 중입니다.`,
        );
        setRecordingFor(null);
        return;
      }

      const next = { ...overrides, [recordingFor!]: newChord };
      setOverrides(next);
      saveKeybindOverrides(next);
      setRecordingFor(null);
    }
    window.addEventListener('keydown', onKey, { capture: true });
    return () => window.removeEventListener('keydown', onKey, { capture: true } as never);
  }, [recordingFor, overrides]);

  if (!open) return null;

  function resetAll() {
    if (!confirm('모든 단축키를 기본값으로 복원하시겠습니까?')) return;
    setOverrides({});
    saveKeybindOverrides({});
  }

  function resetOne(actionId: string) {
    const next = { ...overrides };
    delete next[actionId];
    setOverrides(next);
    saveKeybindOverrides(next);
  }

  return (
    <div className="perm-modal-backdrop" onClick={() => setOpen(false)}>
      <div
        className="perm-modal keybinds-modal"
        onClick={(e) => e.stopPropagation()}
      >
        <h2>단축키 설정</h2>
        <p className="keybinds-modal__hint">
          변경하려는 단축키를 클릭한 뒤, 새 키 조합을 누르세요. Esc로 취소.
        </p>
        <div className="keybinds-modal__list">
          {KEYBIND_ACTIONS.map((action) => {
            const current = overrides[action.id] ?? action.default;
            const isOverridden = !!overrides[action.id];
            const isRecording = recordingFor === action.id;
            return (
              <div key={action.id} className="keybinds-modal__row">
                <div className="keybinds-modal__row-info">
                  <strong>{action.label}</strong>
                  <span className="keybinds-modal__row-desc">
                    {action.description}
                  </span>
                </div>
                <button
                  className={`keybinds-modal__chord${
                    isRecording ? ' recording' : ''
                  }${isOverridden ? ' overridden' : ''}`}
                  onClick={() =>
                    setRecordingFor(isRecording ? null : action.id)
                  }
                >
                  {isRecording ? '키 입력 대기…' : chordLabel(current)}
                </button>
                {isOverridden && (
                  <button
                    className="keybinds-modal__reset-one"
                    onClick={() => resetOne(action.id)}
                    title="기본값으로"
                  >
                    ↺
                  </button>
                )}
              </div>
            );
          })}
        </div>
        <div className="perm-modal-actions">
          <button onClick={resetAll}>모두 기본값으로</button>
          <button className="allow" onClick={() => setOpen(false)}>
            닫기
          </button>
        </div>
      </div>
    </div>
  );
}
