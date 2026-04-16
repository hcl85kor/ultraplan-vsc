import { useStore } from './store';

interface Props {
  send: (msg: Record<string, unknown>) => void;
}

export default function DeleteConfirm({ send }: Props) {
  const confirm = useStore((s) => s.deleteConfirm);
  const setConfirm = useStore((s) => s.setDeleteConfirm);
  const session = useStore((s) => s.currentSession);

  if (!confirm || !session) return null;

  const node = session.nodes.find((n) => n.id === confirm.nodeId);
  if (!node) {
    setConfirm(null);
    return null;
  }

  // Count descendants for "with children" copy
  function countDescendants(rootId: string): number {
    const byParent = new Map<string, string[]>();
    for (const n of session!.nodes) {
      if (n.parentId) {
        const arr = byParent.get(n.parentId) ?? [];
        arr.push(n.id);
        byParent.set(n.parentId, arr);
      }
    }
    let total = 0;
    const stack = [rootId];
    const seen = new Set<string>();
    while (stack.length) {
      const cur = stack.pop()!;
      for (const child of byParent.get(cur) ?? []) {
        if (!seen.has(child)) {
          seen.add(child);
          total += 1;
          stack.push(child);
        }
      }
    }
    return total;
  }
  const descCount = countDescendants(confirm.nodeId);

  function doDelete(withChildren: boolean) {
    send({
      type: 'node:delete',
      sessionId: session!.id,
      nodeId: confirm!.nodeId,
      withChildren,
    });
    setConfirm(null);
  }

  return (
    <div className="perm-modal-backdrop" onClick={() => setConfirm(null)}>
      <div className="perm-modal" onClick={(e) => e.stopPropagation()}>
        <h2>노드 삭제</h2>
        <div style={{ color: '#94a3b8', fontSize: 12, marginBottom: 8 }}>
          {node.type === 'question' ? '🧑 질문' : '🤖 답변'}
        </div>
        <pre>{node.text.length > 400 ? node.text.slice(0, 400) + '…' : node.text}</pre>
        {descCount > 0 && (
          <div style={{ fontSize: 12, color: '#fbbf24', marginTop: 8 }}>
            이 노드에는 하위 노드 {descCount}개가 연결돼 있습니다.
          </div>
        )}
        <div className="perm-modal-actions">
          <button onClick={() => setConfirm(null)}>취소</button>
          <button className="deny" onClick={() => doDelete(false)}>
            이 노드만 삭제
          </button>
          {descCount > 0 && (
            <button className="deny" onClick={() => doDelete(true)}>
              하위 {descCount}개까지 삭제
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
