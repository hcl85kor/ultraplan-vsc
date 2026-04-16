import { useEffect, useCallback } from 'react';
import {
  ReactFlow,
  Background,
  BackgroundVariant,
  Controls,
  MiniMap,
  useNodesState,
  useEdgesState,
  useReactFlow,
  type Edge,
  type Node as RfNode,
  type OnSelectionChangeParams,
} from '@xyflow/react';
import { useStore } from './store';
import ChatNode, { nodeToRf, type ChatNode as ChatNodeT } from './nodes/ChatNode';
import { layoutWithDagre } from './useLayout';

const nodeTypes = { chat: ChatNode } as const;

export default function Canvas() {
  const session = useStore((s) => s.currentSession);
  const setSelected = useStore((s) => s.setSelected);
  const toggleSelected = useStore((s) => s.toggleSelected);
  const selectRange = useStore((s) => s.selectRange);
  const selectedNodeId = useStore((s) => s.selectedNodeId);
  const selectedNodeIds = useStore((s) => s.selectedNodeIds);
  const { fitView } = useReactFlow<ChatNodeT>();

  const [nodes, setNodes, onNodesChange] = useNodesState<ChatNodeT>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);

  // Sync session → RF state whenever session changes (new node, text append, state toggle).
  useEffect(() => {
    if (!session) {
      setNodes([]);
      setEdges([]);
      return;
    }

    // Visible nodes = not archived. Edges must point to visible nodes only,
    // so for any visible node whose direct parent is archived (e.g., absorbed
    // by a downstream summary), walk up the chain until we find a visible
    // ancestor and draw the edge to that instead. This prevents orphan edges
    // (missing source) which crash React Flow / dagre.
    // Absorbed-count map: how many linear ancestors got auto-archived when this
    // node was summarized (F7 badge). Derived from archivedBySummarize pointer.
    const absorbedCountById = new Map<string, number>();
    for (const n of session.nodes) {
      if (n.archivedBySummarize) {
        const tgt = n.archivedBySummarize;
        absorbedCountById.set(tgt, (absorbedCountById.get(tgt) ?? 0) + 1);
      }
    }

    const derivedNodes: ChatNodeT[] = session.nodes
      .filter((n) => n.state !== 'archived')
      .map((n) => nodeToRf(n, absorbedCountById.get(n.id) ?? 0));
    const visibleIds = new Set(derivedNodes.map((n) => n.id));
    const byId = new Map(session.nodes.map((n) => [n.id, n] as const));

    function nearestVisibleAncestor(startParentId: string | null): string | null {
      let pid: string | null = startParentId;
      const seen = new Set<string>();
      while (pid) {
        if (seen.has(pid)) return null; // cycle guard
        seen.add(pid);
        if (visibleIds.has(pid)) return pid;
        const parent = byId.get(pid);
        pid = parent ? parent.parentId : null;
      }
      return null;
    }

    const derivedEdges: Edge[] = [];
    for (const n of session.nodes) {
      if (n.state === 'archived') continue;
      if (!n.parentId) continue;
      const effectiveParentId = nearestVisibleAncestor(n.parentId);
      if (!effectiveParentId) continue;
      derivedEdges.push({
        id: `e_${effectiveParentId}_${n.id}`,
        source: effectiveParentId,
        target: n.id,
        type: 'default',
      });
    }

    // Merge previously-measured sizes so dagre uses real dimensions
    setNodes((prev) => {
      const prevById = new Map(prev.map((p) => [p.id, p] as const));
      const merged = derivedNodes.map((n) => {
        const old = prevById.get(n.id);
        return old
          ? { ...n, measured: old.measured, position: old.position }
          : n;
      });
      return layoutWithDagre(merged, derivedEdges, 'TB');
    });
    setEdges(derivedEdges);
  }, [session, setNodes, setEdges]);

  // fitView after new nodes appear
  useEffect(() => {
    if (nodes.length > 0) {
      const t = setTimeout(() => fitView({ padding: 0.2, duration: 300 }), 50);
      return () => clearTimeout(t);
    }
  }, [nodes.length, fitView]);

  // Sync store.selectedNodeId → React Flow's per-node selected flag.
  // Also sync selectedNodeIds → data.multiSelected for visual highlight on
  // non-primary multi-selected nodes (Phase 10.2).
  useEffect(() => {
    setNodes((curr) => {
      let changed = false;
      const next = curr.map((n) => {
        const shouldBeSelected = n.id === selectedNodeId;
        const shouldBeMulti =
          selectedNodeIds.has(n.id) && n.id !== selectedNodeId;
        const selChanged = Boolean(n.selected) !== shouldBeSelected;
        const multiChanged = Boolean(n.data.multiSelected) !== shouldBeMulti;
        if (!selChanged && !multiChanged) return n;
        changed = true;
        return {
          ...n,
          selected: shouldBeSelected,
          data: { ...n.data, multiSelected: shouldBeMulti },
        };
      });
      return changed ? next : curr;
    });
  }, [selectedNodeId, selectedNodeIds, setNodes]);

  const onSelectionChange = useCallback(
    (p: OnSelectionChangeParams) => {
      // Single-select fallback for keyboard nav / drag-select.
      // BUT: do NOT touch the store if we're already in a multi-select state
      // (Phase 10.2). Otherwise our effect that syncs store→RF re-fires this
      // callback and resets multi-select to single-select.
      const st = useStore.getState();
      if (st.selectedNodeIds.size > 1) return;
      const first = p.nodes[0];
      if (p.nodes.length <= 1) {
        setSelected(first ? first.id : null);
      }
    },
    [setSelected],
  );

  const onNodeClick = useCallback(
    (e: React.MouseEvent, node: RfNode) => {
      if (e.shiftKey) {
        e.stopPropagation();
        selectRange(node.id);
      } else if (e.ctrlKey || e.metaKey) {
        e.stopPropagation();
        toggleSelected(node.id);
      } else {
        // Plain click → handled by onSelectionChange (single select)
      }
    },
    [selectRange, toggleSelected],
  );

  const setContextMenu = useStore((s) => s.setContextMenu);
  const onNodeContextMenu = useCallback(
    (e: React.MouseEvent, node: RfNode) => {
      e.preventDefault();
      // Don't reset multi-selection if the right-clicked node is part of it
      if (!selectedNodeIds.has(node.id)) {
        setSelected(node.id);
      }
      setContextMenu({ nodeId: node.id, x: e.clientX, y: e.clientY });
    },
    [setContextMenu, setSelected, selectedNodeIds],
  );
  const onPaneClick = useCallback(() => setContextMenu(null), [setContextMenu]);

  return (
    <div className="canvas-wrapper">
      <ReactFlow<ChatNodeT>
        nodes={nodes}
        edges={edges}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onSelectionChange={onSelectionChange}
        onNodeClick={onNodeClick}
        onNodeContextMenu={onNodeContextMenu}
        onPaneClick={onPaneClick}
        nodeTypes={nodeTypes}
        colorMode="dark"
        fitView
        proOptions={{ hideAttribution: true }}
        minZoom={0.2}
        maxZoom={2}
        deleteKeyCode={null}
      >
        <Background
          variant={BackgroundVariant.Dots}
          gap={18}
          size={1.2}
          color="#475569"
          style={{ background: '#0a0a0a' }}
        />
        <Controls showInteractive={false} />
        <MiniMap pannable zoomable style={{ background: '#0f172a' }} />
      </ReactFlow>
      {(!session || session.nodes.length === 0) && (
        <div className="empty-state">
          {session ? '아래 입력창에 질문을 입력하세요' : '세션을 생성하거나 선택하세요'}
        </div>
      )}
    </div>
  );
}
