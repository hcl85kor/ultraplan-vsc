import { useStore } from './store';

interface Props {
  onDecide: (requestId: string, decision: 'allow' | 'allowAlways' | 'deny') => void;
}

export default function PermModal({ onDecide }: Props) {
  const req = useStore((s) => s.pendingPermission);
  const setReq = useStore((s) => s.setPermRequest);
  if (!req) return null;

  function decide(d: 'allow' | 'allowAlways' | 'deny') {
    if (!req) return;
    onDecide(req.requestId, d);
    setReq(null);
  }

  return (
    <div className="perm-modal-backdrop">
      <div className="perm-modal">
        <h2>🔐 권한 요청: {req.tool}</h2>
        <p style={{ fontSize: 12, color: '#94a3b8', margin: '0 0 8px' }}>
          Claude가 다음 도구를 실행하려 합니다:
        </p>
        <pre>{JSON.stringify(req.input, null, 2)}</pre>
        <div className="perm-modal-actions">
          <button className="deny" onClick={() => decide('deny')}>거부</button>
          <button onClick={() => decide('allowAlways')}>항상 허용</button>
          <button className="allow" onClick={() => decide('allow')}>1회 허용</button>
        </div>
      </div>
    </div>
  );
}
