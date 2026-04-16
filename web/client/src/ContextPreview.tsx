import { useEffect, useMemo } from 'react';
import { useStore, getAncestorChain, isForkPoint, getSiblingIndex } from './store';
import type { ContextPreviewMessage, NodeState } from './types';

interface Props {
  send: (msg: Record<string, unknown>) => void;
}

const STATE_ICON: Record<NodeState, string> = {
  active: '✅',
  frozen: '❄️',
  archived: '🗄️',
  summarized: '📝',
};

function stateTitle(s: NodeState): string {
  switch (s) {
    case 'active': return '포함됨';
    case 'frozen': return '제외됨 (프리즈)';
    case 'archived': return '제외됨 (아카이브)';
    case 'summarized': return '요약으로 포함됨';
  }
}

export default function ContextPreview({ send }: Props) {
  const open = useStore((s) => s.contextPreviewOpen);
  const data = useStore((s) => s.contextPreviewData);
  const session = useStore((s) => s.currentSession);
  const selected = useStore((s) => s.selectedNodeId);
  const setSelected = useStore((s) => s.setSelected);
  const toggle = useStore((s) => s.toggleContextPreview);

  const ancestorChain = useMemo(
    () => getAncestorChain(session, selected),
    [session, selected],
  );

  // Signature of what affects the preview: node membership + state + summary presence.
  // Does NOT include text, so we don't thrash during streaming text appends.
  const stateSig = useMemo(() => {
    if (!session) return '';
    return session.nodes
      .map((n) => `${n.id}:${n.state}:${n.summary ? '1' : '0'}`)
      .join('|');
  }, [session]);

  // Auto-refresh when state signature or selection changes (only while panel is open)
  useEffect(() => {
    if (!open || !session) return;
    send({ type: 'context:preview', sessionId: session.id, targetNodeId: selected });
  }, [open, session?.id, selected, stateSig, send]);

  const breakdown = useMemo(() => {
    if (!data) return null;
    const total = data.messages.length;
    const included = data.includedNodeIds.length;
    const skipped = data.skippedNodeIds.length;
    const summarized = data.summarizedNodeIds.length;
    return { total, included, skipped, summarized };
  }, [data]);

  if (!open) return null;

  return (
    <aside className="ctx-preview">
      <header className="ctx-preview__header">
        <span>컨텍스트 미리보기</span>
        <button className="icon-btn" onClick={toggle} title="닫기 (Esc / Cmd+I)">✕</button>
      </header>

      {!data && (
        <div className="ctx-preview__empty">
          {session ? '불러오는 중…' : '세션 없음'}
        </div>
      )}

      {ancestorChain.length > 0 && (
        <nav className="ctx-preview__chain" aria-label="ancestor chain">
          {ancestorChain.map((n, i) => {
            const isTarget = i === ancestorChain.length - 1;
            const fork = !isTarget && isForkPoint(session, n.id);
            const sibling = getSiblingIndex(session, n.id);
            const label =
              n.state === 'summarized' && n.summary
                ? n.summary.slice(0, 24)
                : (n.text || '…').slice(0, 24);
            const cls = [
              'ctx-chain__item',
              `ctx-chain__item--${n.state}`,
              isTarget ? 'ctx-chain__item--target' : '',
              fork ? 'ctx-chain__item--fork' : '',
              sibling ? 'ctx-chain__item--has-siblings' : '',
            ].filter(Boolean).join(' ');
            const titleParts: string[] = [n.type, n.state];
            if (fork) titleParts.push('포크');
            if (sibling) titleParts.push(`형제 ${sibling.index}/${sibling.total}`);
            return (
              <span key={n.id} className="ctx-chain__seg">
                {i > 0 && <span className="ctx-chain__sep">{fork ? '⑃' : '›'}</span>}
                <button
                  type="button"
                  className={cls}
                  title={titleParts.join(' · ')}
                  onClick={() => setSelected(n.id)}
                  disabled={isTarget}
                >
                  {n.type === 'question' ? '🧑' : '🤖'} {label}
                  {sibling && (
                    <span className="ctx-chain__sibling">
                      {' '}
                      {sibling.index}/{sibling.total}
                    </span>
                  )}
                </button>
              </span>
            );
          })}
        </nav>
      )}

      {data && (
        <>
          <div className="ctx-preview__stats">
            <div className="ctx-preview__tokens">
              {data.approxTokens.toLocaleString()} <span className="ctx-preview__tokens-label">토큰 (전송 예정)</span>
            </div>
            <div className="ctx-preview__counts">
              포함 {breakdown?.included} · 제외 {breakdown?.skipped} · 요약 {breakdown?.summarized}
            </div>
            <div className="ctx-preview__cache">
              캐시 예상 {(data.cacheHitRate * 100).toFixed(0)}% (시스템 {data.systemTokens.toLocaleString()} tok)
            </div>
            {data.lastUsage && (
              <div className="ctx-preview__last-usage">
                <div className="ctx-preview__last-usage-header">마지막 실제 사용량</div>
                <div className="ctx-preview__last-usage-grid">
                  <span>입력 (fresh):</span><span>{data.lastUsage.input_tokens.toLocaleString()}</span>
                  <span>캐시 쓰기:</span><span>{data.lastUsage.cache_creation_input_tokens.toLocaleString()}</span>
                  <span>캐시 읽기:</span><span>{data.lastUsage.cache_read_input_tokens.toLocaleString()}</span>
                  <span>출력:</span><span>{data.lastUsage.output_tokens.toLocaleString()}</span>
                </div>
              </div>
            )}
          </div>

          <div className="ctx-preview__list">
            {data.messages.length === 0 && (
              <div className="ctx-preview__empty">비어 있음</div>
            )}
            {data.messages.map((m: ContextPreviewMessage, i) => (
              <div
                key={`${m.nodeId}_${i}`}
                className={`ctx-msg ctx-msg--${m.state} ctx-msg--${m.role}`}
                title={stateTitle(m.state)}
              >
                <div className="ctx-msg__head">
                  <span className="ctx-msg__icon">{STATE_ICON[m.state]}</span>
                  <span className="ctx-msg__role">{m.role === 'user' ? '질문' : '답변'}</span>
                  <span className="ctx-msg__len">{m.content.length}자</span>
                </div>
                <div className="ctx-msg__body">
                  {m.content.length > 300 ? m.content.slice(0, 300) + '…' : m.content}
                </div>
              </div>
            ))}
          </div>
        </>
      )}

      <footer className="ctx-preview__footer">
        <span className="hint">F 프리즈 · S 요약 · A 아카이브 · Del 삭제</span>
      </footer>
    </aside>
  );
}
