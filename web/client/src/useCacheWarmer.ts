// useCacheWarmer — periodic cache:warm ping for pinned branches.
//
// Why: Anthropic prompt caching TTL is 5m (history) / 1h (system+tools).
// Without activity, the prefix falls out of cache → next user ask pays fresh
// processing cost (~3-10× slower + more expensive).
//
// Strategy: for each pinned node, send cache:warm every 4 minutes. Server
// issues a max_tokens=1 call with the same prefix → cache_read on everything,
// 1 token output cost. TTLs roll forward naturally.
//
// Guards:
//  - Only runs while document.visibilityState === 'visible' (no billing when
//    user alt-tabbed away)
//  - Only runs when WS is connected
//  - Stops immediately when pin is removed
//  - Stops when session is unloaded

import { useEffect, useRef } from 'react';
import { useStore } from './store';

const WARM_INTERVAL_MS = 4 * 60 * 1000; // 4 minutes — comfortable margin under 5m history TTL
const INITIAL_DELAY_MS = 30 * 1000; // wait 30s after pin before first warm (avoid stampede)

export function useCacheWarmer(send: (msg: Record<string, unknown>) => void): void {
  const session = useStore((s) => s.currentSession);
  const connected = useStore((s) => s.wsConnected);

  // Track intervals by nodeId so we can clean up individually when pins change.
  const timersRef = useRef<Map<string, number>>(new Map());

  useEffect(() => {
    const timers = timersRef.current;

    function stopAll(): void {
      for (const id of timers.values()) clearInterval(id);
      timers.clear();
    }

    if (!session || !connected) {
      stopAll();
      return;
    }

    const pinnedIds = session.nodes
      .filter((n) => n.pinned && n.state !== 'archived')
      .map((n) => n.id);
    const sessionId = session.id;

    // Remove timers for nodes that are no longer pinned
    for (const [nodeId, timerId] of timers) {
      if (!pinnedIds.includes(nodeId)) {
        clearInterval(timerId);
        timers.delete(nodeId);
      }
    }

    // Add timers for newly pinned nodes
    for (const nodeId of pinnedIds) {
      if (timers.has(nodeId)) continue;

      function warmOnce(): void {
        if (document.visibilityState !== 'visible') return;
        send({ type: 'cache:warm', sessionId, nodeId });
      }

      // Delay first warm so we don't hammer right after pinning
      const startTimeout = window.setTimeout(() => {
        warmOnce();
        const intervalId = window.setInterval(warmOnce, WARM_INTERVAL_MS);
        // Replace the timeout handle with the interval handle so cleanup works.
        // (We kept the timeout in the map temporarily.)
        timers.set(nodeId, intervalId);
      }, INITIAL_DELAY_MS);
      timers.set(nodeId, startTimeout);
    }

    return () => {
      // On session/connection change, stop everything. Re-registered on next effect run.
      stopAll();
    };
  }, [session, connected, send]);
}
