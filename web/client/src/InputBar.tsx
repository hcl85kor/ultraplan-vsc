import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useStore, findEffectiveModel, modelShortLabel } from './store';

interface Props {
  onSend: (text: string, thinkingBudget?: number) => void;
}

const THINKING_BUDGETS = [
  { value: 1024, label: '1k' },
  { value: 4096, label: '4k' },
  { value: 16384, label: '16k' },
];
const DEFAULT_BUDGET = 4096;

export default function InputBar({ onSend }: Props) {
  const [text, setText] = useState('');
  const [thinkingOn, setThinkingOn] = useState(false);
  const [budget, setBudget] = useState(DEFAULT_BUDGET);
  const [tplOpen, setTplOpen] = useState(false);
  const session = useStore((s) => s.currentSession);
  const connected = useStore((s) => s.wsConnected);
  const selectedId = useStore((s) => s.selectedNodeId);
  const templates = useStore((s) => s.templates);
  const addTemplate = useStore((s) => s.addTemplate);
  const removeTemplate = useStore((s) => s.removeTemplate);
  const tplWrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!tplOpen) return;
    function onDown(e: MouseEvent) {
      if (tplWrapRef.current && !tplWrapRef.current.contains(e.target as Node)) {
        setTplOpen(false);
      }
    }
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [tplOpen]);

  function applyTemplate(t: { text: string }) {
    setText(t.text);
    setTplOpen(false);
  }

  function saveCurrentAsTemplate() {
    const t = text.trim();
    if (!t) return;
    const name = window.prompt('템플릿 이름:', t.slice(0, 30));
    if (!name) return;
    addTemplate(name, t);
    setTplOpen(false);
  }

  const effective = findEffectiveModel(session, selectedId);
  const isHaiku = effective.includes('haiku');
  // Disable thinking on Haiku (API rejects it).
  const thinkingEnabled = thinkingOn && !isHaiku;

  function handleSend() {
    const t = text.trim();
    if (!t || !session) return;
    onSend(t, thinkingEnabled ? budget : undefined);
    setText('');
  }

  function handleKey(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  }

  return (
    <div className="inputbar">
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={handleKey}
        placeholder={
          !session
            ? '세션을 먼저 생성/선택하세요'
            : selectedId
            ? `${selectedId.slice(0, 10)}…에서 이어서 질문 (Enter=전송, Shift+Enter=줄바꿈)`
            : '새 루트 질문 입력 (Enter=전송)'
        }
        disabled={!session || !connected}
      />
      <div className="inputbar__right">
        {session && (
          <div className="inputbar__templates" ref={tplWrapRef}>
            <button
              type="button"
              className="inputbar__templates-toggle"
              onClick={() => setTplOpen((v) => !v)}
              title="템플릿"
            >
              ⭐
            </button>
            {tplOpen && (
              <div className="inputbar__templates-panel">
                <div className="inputbar__templates-header">템플릿</div>
                {templates.length === 0 && (
                  <div className="inputbar__templates-empty">저장된 템플릿 없음</div>
                )}
                {templates.map((t) => (
                  <div key={t.id} className="inputbar__templates-item">
                    <button
                      type="button"
                      className="inputbar__templates-apply"
                      onClick={() => applyTemplate(t)}
                      title={t.text}
                    >
                      <strong>{t.name}</strong>
                      <span className="inputbar__templates-preview">
                        {t.text.slice(0, 50)}{t.text.length > 50 ? '…' : ''}
                      </span>
                    </button>
                    <button
                      type="button"
                      className="inputbar__templates-delete"
                      onClick={() => removeTemplate(t.id)}
                      title="삭제"
                    >
                      ✕
                    </button>
                  </div>
                ))}
                <button
                  type="button"
                  className="inputbar__templates-save"
                  onClick={saveCurrentAsTemplate}
                  disabled={!text.trim()}
                >
                  + 현재 입력을 템플릿으로 저장
                </button>
              </div>
            )}
          </div>
        )}
        {session && (
          <div className="inputbar__model" title={`effective model: ${effective}`}>
            🤖 {modelShortLabel(effective)}
          </div>
        )}
        {session && (
          <div
            className={`inputbar__thinking${thinkingEnabled ? ' on' : ''}${
              isHaiku ? ' disabled' : ''
            }`}
            title={
              isHaiku
                ? 'Extended thinking not supported on Haiku'
                : thinkingEnabled
                ? `Extended thinking ON (budget ${budget})`
                : 'Extended thinking OFF — click to enable'
            }
          >
            <button
              type="button"
              className="inputbar__thinking-toggle"
              disabled={isHaiku}
              onClick={() => setThinkingOn((v) => !v)}
            >
              🧠 {thinkingEnabled ? 'on' : 'off'}
            </button>
            {thinkingEnabled && (
              <select
                className="inputbar__thinking-budget"
                value={budget}
                onChange={(e) => setBudget(Number(e.target.value))}
              >
                {THINKING_BUDGETS.map((b) => (
                  <option key={b.value} value={b.value}>
                    {b.label}
                  </option>
                ))}
              </select>
            )}
          </div>
        )}
        <button onClick={handleSend} disabled={!session || !connected || !text.trim()}>
          전송
        </button>
      </div>
    </div>
  );
}
