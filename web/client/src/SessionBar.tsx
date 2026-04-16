import { useEffect, useState } from 'react';
import { useStore } from './store';
import {
  listSessions,
  loadSession,
  createSession,
  renameSession,
  deleteSessionById,
  downloadSessionExport,
  importSession,
} from './api';
import type { SessionSummary } from './types';

interface SessionBarProps {
  send: (msg: Record<string, unknown>) => void;
}

export default function SessionBar({ send }: SessionBarProps) {
  const session = useStore((s) => s.currentSession);
  const connected = useStore((s) => s.wsConnected);
  const setSession = useStore((s) => s.setSession);
  const archiveOpen = useStore((s) => s.archiveOpen);
  const toggleArchive = useStore((s) => s.toggleArchive);
  const contextPreviewOpen = useStore((s) => s.contextPreviewOpen);
  const toggleContextPreview = useStore((s) => s.toggleContextPreview);
  const archivedCount = session
    ? session.nodes.filter((n) => n.state === 'archived').length
    : 0;

  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [showNew, setShowNew] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<SessionSummary | null>(null);

  async function refresh() {
    try {
      setSessions(await listSessions());
    } catch (e) {
      console.error(e);
    }
  }

  useEffect(() => { refresh(); }, []);

  async function handleSelect(id: string) {
    if (!id) { setSession(null); return; }
    const s = await loadSession(id);
    setSession(s);
  }

  async function handleCreate(name: string, cwd: string, permMode: 'plan' | 'default' | 'acceptEdits') {
    const s = await createSession({ name, cwd, permMode, model: 'claude-sonnet-4-6' });
    setSession(s);
    refresh();
    setShowNew(false);
  }

  async function handleRename() {
    if (!session) return;
    const newName = window.prompt('새 세션 이름:', session.name);
    if (!newName || !newName.trim() || newName.trim() === session.name) return;
    try {
      await renameSession(session.id, newName.trim());
      const fresh = await loadSession(session.id);
      setSession(fresh);
      refresh();
    } catch (e) {
      console.error(e);
      alert('이름 변경 실패: ' + (e instanceof Error ? e.message : String(e)));
    }
  }

  async function handleDelete(target: SessionSummary) {
    try {
      await deleteSessionById(target.id);
      if (session?.id === target.id) setSession(null);
      refresh();
      setDeleteTarget(null);
    } catch (e) {
      console.error(e);
      alert('삭제 실패: ' + (e instanceof Error ? e.message : String(e)));
    }
  }

  function handleExport(format: 'json' | 'markdown') {
    if (!session) return;
    downloadSessionExport(session.id, format);
  }

  async function handleImport(file: File) {
    try {
      const text = await file.text();
      const s = await importSession(text);
      setSession(s);
      refresh();
    } catch (e) {
      console.error(e);
      alert('가져오기 실패: ' + (e instanceof Error ? e.message : String(e)));
    }
  }

  return (
    <div className="topbar">
      <h1>Cognitive Node Map</h1>
      <select
        value={session?.id ?? ''}
        onChange={(e) => handleSelect(e.target.value)}
      >
        <option value="">— 세션 선택 —</option>
        {sessions.map((s) => (
          <option key={s.id} value={s.id}>
            {s.name} · {s.nodeCount}개 · {s.updatedAt.slice(0, 16).replace('T', ' ')}
          </option>
        ))}
      </select>
      <button onClick={() => setShowNew(true)}>+ 새 세션</button>
      <button
        onClick={handleRename}
        disabled={!session}
        title="현재 세션 이름 변경"
      >
        ✏️
      </button>
      <button
        onClick={() => {
          if (!session) return;
          const sel = sessions.find((s) => s.id === session.id);
          if (sel) setDeleteTarget(sel);
        }}
        disabled={!session}
        title="현재 세션 삭제"
      >
        🗑️
      </button>
      <button
        onClick={() => handleExport('json')}
        disabled={!session}
        title="현재 세션을 JSON으로 내보내기"
      >
        ⬇️ JSON
      </button>
      <button
        onClick={() => handleExport('markdown')}
        disabled={!session}
        title="현재 세션을 Markdown으로 내보내기"
      >
        ⬇️ MD
      </button>
      <label
        className="session-import-label"
        title="JSON 파일에서 세션 가져오기"
      >
        ⬆️ Import
        <input
          type="file"
          accept="application/json,.json"
          style={{ display: 'none' }}
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) handleImport(file);
            e.target.value = ''; // allow re-selecting the same file
          }}
        />
      </label>
      <button
        className={
          session?.autoCompress ? 'toolbar-btn toolbar-btn--active' : 'toolbar-btn'
        }
        onClick={() => {
          if (!session) return;
          send({
            type: 'set:session:autoCompress',
            sessionId: session.id,
            autoCompress: !session.autoCompress,
          });
        }}
        disabled={!session}
        title={
          session?.autoCompress
            ? '자동 ai-lang 압축: ON (답변마다 자동 압축)'
            : '자동 ai-lang 압축: OFF'
        }
      >
        🗜️ {session?.autoCompress ? 'ON' : 'OFF'}
      </button>
      <div style={{ flex: 1 }} />
      <button
        className={archiveOpen ? 'toolbar-btn toolbar-btn--active' : 'toolbar-btn'}
        onClick={toggleArchive}
        title="아카이브 탭 (Ctrl+B)"
      >
        📦 아카이브{archivedCount > 0 ? ` (${archivedCount})` : ''}
      </button>
      <button
        className={contextPreviewOpen ? 'toolbar-btn toolbar-btn--active' : 'toolbar-btn'}
        onClick={toggleContextPreview}
        title="컨텍스트 미리보기 (Ctrl+I)"
      >
        🔍 컨텍스트
      </button>
      <button
        className="toolbar-btn"
        onClick={() => useStore.getState().setKeybindsOpen(true)}
        title="단축키 설정"
      >
        ⌨️
      </button>
      <button
        className="toolbar-btn"
        onClick={() => setShowHelp(true)}
        title="단축키 도움말"
      >
        ?
      </button>
      <span style={{ fontSize: 11, color: connected ? '#4ade80' : '#f87171' }}>
        {connected ? '● 연결됨' : '● 끊김'}
      </span>
      {session && (
        <span style={{ fontSize: 11, color: '#94a3b8' }}>
          {session.permMode} · {session.model}
        </span>
      )}
      {showNew && <NewSessionModal onCreate={handleCreate} onClose={() => setShowNew(false)} />}
      {showHelp && <HelpModal onClose={() => setShowHelp(false)} />}
      {deleteTarget && (
        <SessionDeleteModal
          target={deleteTarget}
          onConfirm={() => handleDelete(deleteTarget)}
          onClose={() => setDeleteTarget(null)}
        />
      )}
    </div>
  );
}

function SessionDeleteModal({
  target,
  onConfirm,
  onClose,
}: {
  target: SessionSummary;
  onConfirm: () => void;
  onClose: () => void;
}) {
  return (
    <div className="perm-modal-backdrop" onClick={onClose}>
      <div className="perm-modal" onClick={(e) => e.stopPropagation()}>
        <h2>세션 삭제</h2>
        <div style={{ color: '#e2e8f0', fontSize: 13, marginBottom: 8 }}>
          <strong>{target.name}</strong>
        </div>
        <div style={{ color: '#94a3b8', fontSize: 12, marginBottom: 8 }}>
          {target.nodeCount}개 노드 · {target.updatedAt.slice(0, 16).replace('T', ' ')}
        </div>
        <div style={{ color: '#fbbf24', fontSize: 12, marginTop: 8 }}>
          이 세션의 모든 노드/엣지가 영구 삭제됩니다. 되돌릴 수 없습니다.
        </div>
        <div className="perm-modal-actions">
          <button onClick={onClose}>취소</button>
          <button className="deny" onClick={onConfirm}>
            삭제
          </button>
        </div>
      </div>
    </div>
  );
}

function HelpModal({ onClose }: { onClose: () => void }) {
  const rows: Array<[string, string, string]> = [
    ['F', '프리즈 토글', '선택한 노드를 컨텍스트에서 빼거나 다시 포함'],
    ['S', '요약 (Claude)', '서브트리를 Haiku로 자동 요약 → 노란 테두리 노드'],
    ['A', '아카이브 토글', '캔버스에서 숨기거나 다시 보이기'],
    ['Del', '삭제 확인 모달', '이 노드만 / 자식까지 선택 후 영구 삭제'],
    ['Ctrl+I', '컨텍스트 미리보기', '실제 전송될 메시지 + 토큰 + 캐시 추정'],
    ['Ctrl+B', '아카이브 탭', '아카이브된 노드 목록/복원'],
    ['Esc', '닫기', '열린 패널 / 메뉴 / 모달 닫기'],
    ['우클릭', '컨텍스트 메뉴', '모든 액션을 메뉴에서도 실행 가능'],
  ];
  return (
    <div className="perm-modal-backdrop" onClick={onClose}>
      <div className="perm-modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 560 }}>
        <h2>단축키</h2>
        <table style={{ width: '100%', fontSize: 12, borderCollapse: 'collapse' }}>
          <tbody>
            {rows.map(([k, name, desc]) => (
              <tr key={k} style={{ borderBottom: '1px solid #1e293b' }}>
                <td style={{ padding: '6px 8px', width: 72 }}>
                  <span className="kbd">{k}</span>
                </td>
                <td style={{ padding: '6px 8px', color: '#e2e8f0', width: 140 }}>{name}</td>
                <td style={{ padding: '6px 8px', color: '#94a3b8' }}>{desc}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="perm-modal-actions">
          <button onClick={onClose}>닫기</button>
        </div>
      </div>
    </div>
  );
}

function NewSessionModal({
  onCreate, onClose,
}: {
  onCreate: (name: string, cwd: string, permMode: 'plan' | 'default' | 'acceptEdits') => void;
  onClose: () => void;
}) {
  const [name, setName] = useState('');
  const [cwd, setCwd] = useState('D:/WorkSpaces/ultraplan-vsc');
  const [permMode, setPermMode] = useState<'plan' | 'default' | 'acceptEdits'>('default');

  return (
    <div className="perm-modal-backdrop" onClick={onClose}>
      <div className="perm-modal" onClick={(e) => e.stopPropagation()}>
        <h2>새 세션</h2>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <label>
            <div style={{ fontSize: 11, color: '#94a3b8', marginBottom: 4 }}>이름</div>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="예: 리팩토링"
              style={{ width: '100%' }}
            />
          </label>
          <label>
            <div style={{ fontSize: 11, color: '#94a3b8', marginBottom: 4 }}>작업 디렉토리 (cwd)</div>
            <input
              value={cwd}
              onChange={(e) => setCwd(e.target.value)}
              style={{ width: '100%' }}
            />
          </label>
          <label>
            <div style={{ fontSize: 11, color: '#94a3b8', marginBottom: 4 }}>권한 모드</div>
            <select
              value={permMode}
              onChange={(e) => setPermMode(e.target.value as 'plan' | 'default' | 'acceptEdits')}
              style={{ width: '100%' }}
            >
              <option value="plan">plan — 쓰기/실행 차단</option>
              <option value="default">default — 쓰기 시 승인 모달</option>
              <option value="acceptEdits">acceptEdits — 쓰기 자동 승인</option>
            </select>
          </label>
        </div>
        <div className="perm-modal-actions">
          <button onClick={onClose}>취소</button>
          <button className="allow" onClick={() => onCreate(name || 'Untitled', cwd, permMode)}>
            생성
          </button>
        </div>
      </div>
    </div>
  );
}
