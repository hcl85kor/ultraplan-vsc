import { useEffect, useRef, useState } from 'react';
import {
  useStore,
  AVAILABLE_MODELS,
  modelShortLabel,
  findEffectiveModel,
  findEffectiveThinkingBudget,
  THINKING_BUDGETS,
} from './store';

interface Props {
  send: (msg: Record<string, unknown>) => void;
}

export default function NodeContextMenu({ send }: Props) {
  const menu = useStore((s) => s.contextMenu);
  const setMenu = useStore((s) => s.setContextMenu);
  const setDeleteConfirm = useStore((s) => s.setDeleteConfirm);
  const session = useStore((s) => s.currentSession);
  const clipboard = useStore((s) => s.clipboard);
  const copyNodeToClipboard = useStore((s) => s.copyNodeToClipboard);
  const copyNodesToClipboard = useStore((s) => s.copyNodesToClipboard);
  const selectedNodeIds = useStore((s) => s.selectedNodeIds);
  const pushError = useStore((s) => s.pushError);
  const dismissError = useStore((s) => s.dismissError);
  const ref = useRef<HTMLDivElement | null>(null);
  const [modelSubmenuOpen, setModelSubmenuOpen] = useState(false);
  const [thinkingSubmenuOpen, setThinkingSubmenuOpen] = useState(false);

  useEffect(() => {
    if (!menu) return;
    function onDown(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setMenu(null);
      }
    }
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [menu, setMenu]);

  if (!menu || !session) return null;
  const node = session.nodes.find((n) => n.id === menu.nodeId);
  if (!node) return null;

  function patch(p: Record<string, unknown>) {
    send({
      type: 'node:update',
      sessionId: session!.id,
      nodeId: menu!.nodeId,
      patch: p,
    });
    setMenu(null);
  }

  function summarize() {
    send({
      type: 'node:summarize',
      sessionId: session!.id,
      nodeId: menu!.nodeId,
    });
    setMenu(null);
  }

  function summarizeManual() {
    const text = window.prompt('요약 내용을 입력하세요:');
    if (!text) return;
    send({
      type: 'node:summarize',
      sessionId: session!.id,
      nodeId: menu!.nodeId,
      manual: text,
    });
    setMenu(null);
  }

  function openDelete() {
    setDeleteConfirm({ nodeId: menu!.nodeId });
    setMenu(null);
  }

  function doCopy(withDescendants: boolean) {
    // Phase 10.2: if multi-select is active and the right-clicked node is part
    // of the selection, copy the whole forest. Otherwise just the single node.
    const useMulti =
      selectedNodeIds.size > 1 && selectedNodeIds.has(menu!.nodeId);
    const count = useMulti
      ? copyNodesToClipboard(Array.from(selectedNodeIds), withDescendants)
      : copyNodeToClipboard(menu!.nodeId, withDescendants);
    if (count > 0) {
      const code = 'copy_ok';
      const rootCount = useMulti ? selectedNodeIds.size : 1;
      const msgText =
        rootCount > 1
          ? `${rootCount}개 root · 총 ${count}개 노드 복사됨`
          : `노드 ${count}개 복사됨`;
      pushError({ code, message: msgText });
      setTimeout(() => {
        const stNow = useStore.getState();
        const copyErr = stNow.errors.find((e) => e.code === code);
        if (copyErr) dismissError(copyErr.id);
      }, 2000);
    }
    setMenu(null);
  }

  function doPaste() {
    if (!clipboard) return;
    send({
      type: 'nodes:paste',
      sessionId: session!.id,
      parentId: menu!.nodeId, // paste under the right-clicked node
      nodes: clipboard.nodes,
    });
    setMenu(null);
  }

  function setModel(modelId: string | null) {
    send({
      type: 'set:node:model',
      sessionId: session!.id,
      nodeId: menu!.nodeId,
      model: modelId,
    });
    setMenu(null);
  }

  function setThinkingBudget(budget: number | null) {
    send({
      type: 'set:node:thinkingBudget',
      sessionId: session!.id,
      nodeId: menu!.nodeId,
      thinkingBudget: budget,
    });
    setMenu(null);
  }

  const effective = findEffectiveModel(session, node.id);
  const override = node.model ?? null;
  const effectiveBudget = findEffectiveThinkingBudget(session, node.id);
  const budgetOverride = node.thinkingBudget ?? null;
  const isHaikuEffective = effective.includes('haiku');

  return (
    <div
      ref={ref}
      className="ctx-menu"
      style={{ left: menu.x, top: menu.y }}
      onClick={(e) => e.stopPropagation()}
    >
      {node.state !== 'frozen' ? (
        <button onClick={() => patch({ state: 'frozen', frozenAt: new Date().toISOString() })}>
          ❄️ 프리즈 <span className="kbd">F</span>
        </button>
      ) : (
        <button onClick={() => patch({ state: 'active' })}>
          ☀️ 프리즈 해제 <span className="kbd">F</span>
        </button>
      )}

      {node.state !== 'summarized' ? (
        <>
          <button onClick={summarize}>
            📝 요약 (Claude 자동) <span className="kbd">S</span>
          </button>
          <button onClick={summarizeManual}>✍️ 요약 (직접 입력)</button>
        </>
      ) : (
        <button onClick={() => patch({ state: 'active', summary: '' })}>
          ↩︎ 원본 복원
        </button>
      )}

      {node.state !== 'archived' ? (
        <button onClick={() => patch({ state: 'archived' })}>
          🗄️ 아카이브 <span className="kbd">A</span>
        </button>
      ) : (
        <button onClick={() => patch({ state: 'active' })}>↩︎ 아카이브 해제</button>
      )}

      {node.pinned ? (
        <button onClick={() => patch({ pinned: false })}>
          📌 핀 해제
        </button>
      ) : (
        <button onClick={() => patch({ pinned: true })}>
          📌 핀 고정 (캐시 유지)
        </button>
      )}

      <div className="ctx-menu__sep" />
      <div
        className="ctx-menu__submenu"
        onMouseEnter={() => setModelSubmenuOpen(true)}
        onMouseLeave={() => setModelSubmenuOpen(false)}
      >
        <button className="ctx-menu__submenu-btn">
          🤖 모델: {modelShortLabel(effective)}
          {override == null ? ' (상속)' : ' (고정)'}
          <span className="ctx-menu__chev">›</span>
        </button>
        {modelSubmenuOpen && (
          <div className="ctx-menu__submenu-panel">
            <button
              className={override == null ? 'active' : ''}
              onClick={() => setModel(null)}
            >
              ↺ 상속 (부모 체인)
            </button>
            {AVAILABLE_MODELS.map((m) => (
              <button
                key={m.id}
                className={override === m.id ? 'active' : ''}
                onClick={() => setModel(m.id)}
              >
                {m.label}
              </button>
            ))}
          </div>
        )}
      </div>

      <div
        className="ctx-menu__submenu"
        onMouseEnter={() => setThinkingSubmenuOpen(true)}
        onMouseLeave={() => setThinkingSubmenuOpen(false)}
      >
        <button
          className="ctx-menu__submenu-btn"
          disabled={isHaikuEffective}
          title={
            isHaikuEffective
              ? 'Extended thinking not supported on Haiku'
              : undefined
          }
        >
          🧠 thinking:{' '}
          {effectiveBudget > 0 ? `${effectiveBudget / 1024}k` : 'off'}
          {budgetOverride == null ? ' (상속)' : ' (고정)'}
          <span className="ctx-menu__chev">›</span>
        </button>
        {thinkingSubmenuOpen && !isHaikuEffective && (
          <div className="ctx-menu__submenu-panel">
            <button
              className={budgetOverride == null ? 'active' : ''}
              onClick={() => setThinkingBudget(null)}
            >
              ↺ 상속 (부모 체인)
            </button>
            {THINKING_BUDGETS.map((b) => (
              <button
                key={b.value}
                className={budgetOverride === b.value ? 'active' : ''}
                onClick={() => setThinkingBudget(b.value)}
              >
                {b.label}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="ctx-menu__sep" />
      <button onClick={() => doCopy(true)}>
        📋 복사 (하위 포함) <span className="kbd">Ctrl+C</span>
      </button>
      <button onClick={() => doCopy(false)}>📋 이 노드만 복사</button>
      {clipboard && (
        <button onClick={doPaste}>
          📥 붙여넣기 ({clipboard.nodes.length}개) <span className="kbd">Ctrl+V</span>
        </button>
      )}

      {node.type === 'answer' && !node.hasThinking && !node.aiText && node.text && node.text.length >= 200 && (
        <button
          onClick={() => {
            send({
              type: 'compress:node',
              sessionId: session!.id,
              nodeId: menu!.nodeId,
            });
            setMenu(null);
          }}
        >
          🗜️ ai-lang 압축
        </button>
      )}
      {node.aiText && (
        <button
          onClick={() => {
            send({
              type: 'node:update',
              sessionId: session!.id,
              nodeId: menu!.nodeId,
              patch: { aiText: null },
            });
            setMenu(null);
          }}
        >
          ↺ 압축 해제 (원본으로 복원)
        </button>
      )}

      <div className="ctx-menu__sep" />
      <button className="danger" onClick={openDelete}>
        🗑️ 삭제… <span className="kbd">Del</span>
      </button>
    </div>
  );
}
