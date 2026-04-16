import { useStore } from './store';

interface Props {
  send: (msg: Record<string, unknown>) => void;
}

export default function ArchiveTab({ send }: Props) {
  const open = useStore((s) => s.archiveOpen);
  const toggle = useStore((s) => s.toggleArchive);
  const session = useStore((s) => s.currentSession);

  if (!open) return null;

  // Only show MANUALLY archived nodes. Auto-archived nodes (absorbed by a
  // downstream summary) are hidden here — they'll auto-restore when the
  // summary is restored, so exposing them separately would let users
  // desync the state.
  const archived = session
    ? session.nodes.filter((n) => n.state === 'archived' && !n.archivedBySummarize)
    : [];

  function restore(nodeId: string) {
    if (!session) return;
    send({
      type: 'node:update',
      sessionId: session.id,
      nodeId,
      patch: { state: 'active' },
    });
  }

  return (
    <aside className="archive-tab">
      <header className="archive-tab__header">
        <span>📦 아카이브 ({archived.length})</span>
        <button className="icon-btn" onClick={toggle} title="닫기 (Esc / Cmd+B)">✕</button>
      </header>

      {archived.length === 0 && (
        <div className="archive-tab__empty">아카이브된 노드 없음</div>
      )}

      <div className="archive-tab__list">
        {archived.map((n) => (
          <div key={n.id} className="archive-item">
            <div className="archive-item__head">
              <span>{n.type === 'question' ? '🧑' : '🤖'}</span>
              <span className="archive-item__type">{n.type === 'question' ? '질문' : '답변'}</span>
              <button className="icon-btn" onClick={() => restore(n.id)} title="복원">
                ↩︎
              </button>
            </div>
            <div className="archive-item__body">
              {n.text.length > 180 ? n.text.slice(0, 180) + '…' : n.text}
            </div>
          </div>
        ))}
      </div>
    </aside>
  );
}
