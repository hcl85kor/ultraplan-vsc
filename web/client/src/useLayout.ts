import dagre from '@dagrejs/dagre';
import type { Edge, Node } from '@xyflow/react';

type Dir = 'TB' | 'BT' | 'LR' | 'RL';

/**
 * Compute dagre layout. Pinned nodes keep their existing position.
 * Frozen / summarized nodes are included in the layout as normal.
 */
export function layoutWithDagre<N extends Node>(
  nodes: N[],
  edges: Edge[],
  direction: Dir = 'TB',
): N[] {
  const g = new dagre.graphlib.Graph().setDefaultEdgeLabel(() => ({}));
  g.setGraph({ rankdir: direction, nodesep: 40, ranksep: 80 });

  const isHorizontal = direction === 'LR' || direction === 'RL';

  for (const n of nodes) {
    const pinned = Boolean((n.data as { pinned?: boolean } | undefined)?.pinned);
    if (pinned) continue;
    const w = n.measured?.width ?? 280;
    const h = n.measured?.height ?? 140;
    g.setNode(n.id, { width: w, height: h });
  }
  for (const e of edges) {
    if (g.hasNode(e.source) && g.hasNode(e.target)) g.setEdge(e.source, e.target);
  }
  dagre.layout(g);

  return nodes.map((n) => {
    const pinned = Boolean((n.data as { pinned?: boolean } | undefined)?.pinned);
    if (pinned) return n;
    const p = g.node(n.id);
    if (!p) return n;
    const w = n.measured?.width ?? 280;
    const h = n.measured?.height ?? 140;
    return {
      ...n,
      position: { x: p.x - w / 2, y: p.y - h / 2 },
      sourcePosition: isHorizontal ? ('right' as const) : ('bottom' as const),
      targetPosition: isHorizontal ? ('left' as const) : ('top' as const),
    };
  });
}
