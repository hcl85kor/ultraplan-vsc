import { useEffect, useRef } from 'react';
import { useStore } from './store';
import type { GraphNode, ContextPreviewData } from './types';

const WS_URL = `ws://${location.hostname}:18901`;

interface WsMessage {
  type: string;
  [key: string]: unknown;
}

/**
 * Persistent WebSocket connection with auto-reconnect.
 * Dispatches server events into the Zustand store.
 */
export function useWS(): {
  send: (msg: Record<string, unknown>) => void;
  sendPermResponse: (requestId: string, decision: 'allow' | 'allowAlways' | 'deny') => void;
} {
  const wsRef = useRef<WebSocket | null>(null);
  const store = useStore;

  useEffect(() => {
    let closed = false;
    let backoff = 500;

    function connect() {
      if (closed) return;
      const ws = new WebSocket(WS_URL);
      wsRef.current = ws;

      ws.onopen = () => {
        const st = store.getState();
        // If we were previously disconnected, notify recovery.
        if (!st.wsConnected && st.errors.some((e) => e.code === 'ws_disconnected')) {
          // Auto-clear prior disconnect errors on reconnect.
          for (const e of st.errors.filter((x) => x.code === 'ws_disconnected')) {
            st.dismissError(e.id);
          }
        }
        st.setWsConnected(true);
        backoff = 500;
      };
      ws.onclose = () => {
        const st = store.getState();
        const wasConnected = st.wsConnected;
        st.setWsConnected(false);
        if (wasConnected) {
          st.pushError({
            code: 'ws_disconnected',
            message: '서버 연결이 끊겼습니다. 재연결 시도 중…',
          });
        }
        if (!closed) setTimeout(connect, backoff);
        backoff = Math.min(backoff * 2, 8000);
      };
      ws.onerror = () => { /* let onclose handle reconnect */ };

      ws.onmessage = (ev) => {
        let msg: WsMessage;
        try { msg = JSON.parse(ev.data); } catch { return; }
        const st = store.getState();

        switch (msg.type) {
          case 'node:create': {
            const node: GraphNode = {
              id: msg.id as string,
              type: msg.nodeType as GraphNode['type'],
              text: (msg.text as string) || '',
              state: 'active',
              parentId: (msg.parentId as string) ?? null,
              pos: { x: 0, y: 0 },
              createdAt: new Date().toISOString(),
              toolUses: [],
            };
            st.upsertNode(node);
            break;
          }
          case 'node:append': {
            st.appendText(msg.id as string, msg.chunk as string);
            break;
          }
          case 'node:thinking': {
            st.appendThinking(msg.id as string, msg.chunk as string);
            break;
          }
          case 'node:update': {
            st.updateNodePatch(msg.nodeId as string, msg.patch as Partial<GraphNode>);
            break;
          }
          case 'session:update': {
            st.updateSessionPatch(msg.patch as Record<string, unknown>);
            break;
          }
          case 'session:deleted': {
            const deletedId = msg.sessionId as string;
            if (st.currentSession?.id === deletedId) {
              st.setSession(null);
              st.pushError({
                code: 'session_deleted',
                message: '현재 세션이 삭제되었습니다.',
              });
            }
            break;
          }
          case 'node:tool_use': {
            st.recordToolUse(
              msg.id as string,
              msg.toolUseId as string,
              msg.tool as string,
              {},
            );
            break;
          }
          case 'node:tool_input': {
            st.recordToolUse(
              msg.id as string,
              msg.toolUseId as string,
              '',
              msg.input as Record<string, unknown>,
            );
            break;
          }
          case 'node:tool_result': {
            st.recordToolResult(
              msg.id as string,
              msg.toolUseId as string,
              msg.result as string,
              (msg.status as 'ok' | 'error') ?? 'ok',
            );
            break;
          }
          case 'node:done':
            // Could trigger layout here
            break;
          case 'perm:request': {
            st.setPermRequest({
              requestId: msg.requestId as string,
              tool: msg.tool as string,
              input: msg.input as Record<string, unknown>,
            });
            break;
          }
          case 'context:preview:result': {
            const data: ContextPreviewData = {
              targetNodeId: (msg.targetNodeId as string | null) ?? null,
              messages: msg.messages as ContextPreviewData['messages'],
              includedNodeIds: msg.includedNodeIds as string[],
              skippedNodeIds: msg.skippedNodeIds as string[],
              summarizedNodeIds: msg.summarizedNodeIds as string[],
              approxTokens: msg.approxTokens as number,
              systemTokens: (msg.systemTokens as number) ?? 0,
              cacheHitRate: (msg.cacheHitRate as number) ?? 0,
              lastUsage: (msg.lastUsage as ContextPreviewData['lastUsage']) ?? null,
            };
            st.setContextPreviewData(data);
            break;
          }
          case 'node:delete:result': {
            const ids = msg.nodeIds as string[];
            // remove all at once via repeated local mutation without children (already flattened)
            for (const id of ids) st.removeNodeLocal(id, false);
            break;
          }
          case 'error': {
            const code = (msg.code as string) ?? 'unknown';
            const message = (msg.message as string) ?? '(no detail)';
            console.error('[ws error]', code, message);
            st.pushError({
              code,
              message: `${code}: ${message}`,
            });
            break;
          }
          case 'usage':
            break;
        }
      };
    }

    connect();
    return () => {
      closed = true;
      wsRef.current?.close();
    };
  }, [store]);

  return {
    send(msg) {
      const ws = wsRef.current;
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify(msg));
      } else {
        console.warn('[ws] not connected; dropping:', msg);
      }
    },
    sendPermResponse(requestId, decision) {
      this.send({ type: 'perm:response', requestId, decision });
    },
  };
}
