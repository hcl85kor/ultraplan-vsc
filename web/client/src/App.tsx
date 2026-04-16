import { useWS } from './useWS';
import { useStore } from './store';
import { useKeybinds } from './useKeybinds';
import { useCacheWarmer } from './useCacheWarmer';
import Canvas from './Canvas';
import InputBar from './InputBar';
import SessionBar from './SessionBar';
import PermModal from './PermModal';
import ContextPreview from './ContextPreview';
import ArchiveTab from './ArchiveTab';
import DeleteConfirm from './DeleteConfirm';
import NodeContextMenu from './NodeContextMenu';
import ErrorToast from './ErrorToast';
import SearchModal from './SearchModal';
import KeybindsModal from './KeybindsModal';

export default function App() {
  const ws = useWS();
  const session = useStore((s) => s.currentSession);
  const selectedNodeId = useStore((s) => s.selectedNodeId);
  const setSelected = useStore((s) => s.setSelected);

  useKeybinds(ws.send);
  useCacheWarmer(ws.send);

  function handleSend(text: string, thinkingBudget?: number) {
    if (!session) return;
    ws.send({
      type: 'ask',
      sessionId: session.id,
      parentNodeId: selectedNodeId,
      text,
      ...(thinkingBudget ? { thinkingBudget } : {}),
    });
    setSelected(null);
  }

  return (
    <>
      <SessionBar send={ws.send} />
      <ArchiveTab send={ws.send} />
      <Canvas />
      <ContextPreview send={ws.send} />
      <InputBar onSend={handleSend} />
      <PermModal onDecide={(reqId, d) => ws.sendPermResponse(reqId, d)} />
      <DeleteConfirm send={ws.send} />
      <NodeContextMenu send={ws.send} />
      <SearchModal />
      <KeybindsModal />
      <ErrorToast />
    </>
  );
}
