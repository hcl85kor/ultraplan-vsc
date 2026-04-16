import { useEffect } from 'react';
import { useStore } from './store';
import { resolveAllChords, chordMatches, KEYBIND_ACTIONS } from './keybinds';

type SendFn = (msg: Record<string, unknown>) => void;

function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  const tag = el.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (el.isContentEditable) return true;
  return false;
}

export function useKeybinds(send: SendFn): void {
  useEffect(() => {
    function handleKey(e: KeyboardEvent) {
      const st = useStore.getState();
      // Resolve chords on every keystroke so live updates from KeybindsModal apply
      const chords = resolveAllChords();

      // Escape always closes transient UI even when focused in input
      if (e.key === 'Escape') {
        if (st.searchOpen) { st.setSearchOpen(false); e.preventDefault(); return; }
        if (st.contextMenu) { st.setContextMenu(null); e.preventDefault(); return; }
        if (st.deleteConfirm) { st.setDeleteConfirm(null); e.preventDefault(); return; }
        if (st.contextPreviewOpen) { st.toggleContextPreview(); e.preventDefault(); return; }
        if (st.archiveOpen) { st.toggleArchive(); e.preventDefault(); return; }
      }

      // Build a list of actions whose chord matches and whose typing-mode allows firing
      const isInTyping = isTyping(e.target);
      function actionAllowed(actionId: string): boolean {
        if (!chordMatches(e, chords[actionId])) return false;
        if (isInTyping) {
          const def = KEYBIND_ACTIONS.find((a) => a.id === actionId);
          if (!def?.allowInTyping) return false;
        }
        return true;
      }

      const session = st.currentSession;
      const sel = st.selectedNodeId;

      // Global toggles (allowInTyping=true is set on toggle.search only)
      if (actionAllowed('toggle.search')) {
        e.preventDefault();
        st.toggleSearch();
        return;
      }

      if (isInTyping) return;

      if (actionAllowed('toggle.contextPreview')) {
        e.preventDefault();
        st.toggleContextPreview();
        if (session && !st.contextPreviewOpen) {
          send({ type: 'context:preview', sessionId: session.id, targetNodeId: sel });
        }
        return;
      }

      if (actionAllowed('toggle.archive')) {
        e.preventDefault();
        st.toggleArchive();
        return;
      }

      if (actionAllowed('node.copy')) {
        if (!st.currentSession) return;
        // Phase 10.2: prefer multi-select if user has more than one node selected
        const ids =
          st.selectedNodeIds.size > 1
            ? Array.from(st.selectedNodeIds)
            : sel
            ? [sel]
            : [];
        if (ids.length === 0) return;
        const count = st.copyNodesToClipboard(ids, true);
        if (count > 0) {
          e.preventDefault();
          const rootCount = ids.length;
          const msg =
            rootCount > 1
              ? `${rootCount}개 root · 총 ${count}개 노드 복사됨`
              : `노드 ${count}개 복사됨`;
          st.pushError({ code: 'copy_ok', message: msg });
          setTimeout(() => {
            const stNow = useStore.getState();
            const copyErr = stNow.errors.find((err) => err.code === 'copy_ok');
            if (copyErr) stNow.dismissError(copyErr.id);
          }, 2000);
        }
        return;
      }

      if (actionAllowed('node.paste')) {
        if (!st.currentSession || !st.clipboard) return;
        e.preventDefault();
        send({
          type: 'nodes:paste',
          sessionId: st.currentSession.id,
          parentId: st.selectedNodeId,
          nodes: st.clipboard.nodes,
        });
        return;
      }

      if (!session) return;

      if (actionAllowed('node.freeze')) {
        if (!sel) return;
        const node = session.nodes.find((n) => n.id === sel);
        if (!node) return;
        const newState = node.state === 'frozen' ? 'active' : 'frozen';
        send({
          type: 'node:update',
          sessionId: session.id,
          nodeId: node.id,
          patch: {
            state: newState,
            frozenAt: newState === 'frozen' ? new Date().toISOString() : undefined,
          },
        });
        return;
      }

      if (actionAllowed('node.summarize')) {
        if (!sel) return;
        send({ type: 'node:summarize', sessionId: session.id, nodeId: sel });
        return;
      }

      if (actionAllowed('node.archive')) {
        if (!sel) return;
        const node = session.nodes.find((n) => n.id === sel);
        if (!node) return;
        const newState = node.state === 'archived' ? 'active' : 'archived';
        send({
          type: 'node:update',
          sessionId: session.id,
          nodeId: sel,
          patch: { state: newState },
        });
        return;
      }

      if (actionAllowed('node.delete')) {
        if (!sel) return;
        e.preventDefault();
        st.setDeleteConfirm({ nodeId: sel });
        return;
      }
    }
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [send]);
}
