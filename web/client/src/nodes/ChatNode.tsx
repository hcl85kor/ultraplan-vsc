import { memo, useState } from 'react';
import { Handle, Position, type Node, type NodeProps } from '@xyflow/react';
import type { GraphNode, ToolUseRecord, NodeState } from '../types';

export type ChatNodeData = {
  kind: 'question' | 'answer';
  text: string;
  state: NodeState;
  summary?: string;
  toolUses?: ToolUseRecord[];
  pinned?: boolean;
  absorbedCount?: number;
  hasThinking?: boolean;
  thinkingText?: string;
  aiText?: string;
  multiSelected?: boolean;
};
export type ChatNode = Node<ChatNodeData, 'chat'>;

export function nodeToRf(n: GraphNode, absorbedCount = 0): ChatNode {
  return {
    id: n.id,
    type: 'chat',
    position: n.pos,
    data: {
      kind: n.type === 'question' ? 'question' : 'answer',
      text: n.text,
      state: n.state,
      summary: n.summary,
      toolUses: n.toolUses,
      pinned: n.pinned,
      absorbedCount,
      hasThinking: n.hasThinking,
      thinkingText: n.thinkingText,
      aiText: n.aiText,
    },
  };
}

function ChatNodeImpl({ data, selected }: NodeProps<ChatNode>) {
  const [thinkingOpen, setThinkingOpen] = useState(false);
  const [showAiText, setShowAiText] = useState(false);

  const classes = [
    'rf-chat',
    `rf-chat--${data.kind}`,
    `rf-chat--${data.state}`,
    selected ? 'rf-chat--selected' : '',
    data.multiSelected ? 'rf-chat--multi-selected' : '',
  ].filter(Boolean).join(' ');

  const displayText =
    data.state === 'summarized' && data.summary
      ? `[SUMMARY]: ${data.summary}`
      : showAiText && data.aiText
      ? data.aiText
      : data.text;

  const thinkingBody = data.thinkingText ?? '';
  const thinkingLines = thinkingBody.split('\n');
  const truncated = thinkingLines.length > 200;
  const thinkingDisplay = truncated
    ? thinkingLines.slice(0, 200).join('\n') + '\n… (truncated)'
    : thinkingBody;

  return (
    <div className={classes}>
      <Handle id="in" type="target" position={Position.Top} />
      <header>
        <span>{data.kind === 'question' ? '🧑' : '🤖'} {data.kind}</span>
        <span className="rf-chat-header-right">
          {data.summary && (data.absorbedCount ?? 0) > 0 && (
            <span className="rf-chat-badge rf-chat-badge--absorbed">
              {data.absorbedCount}개 흡수됨
            </span>
          )}
          {data.hasThinking && (
            <button
              type="button"
              className={`rf-chat-badge rf-chat-badge--thinking${
                thinkingOpen ? ' open' : ''
              }`}
              title={
                thinkingOpen
                  ? '내부 추론 숨기기'
                  : `내부 추론 보기 (${thinkingBody.length}자)`
              }
              onClick={(e) => {
                e.stopPropagation();
                setThinkingOpen((v) => !v);
              }}
            >
              🧠 {thinkingOpen ? '▾' : '▸'}
            </button>
          )}
          {data.pinned && (
            <span
              className="rf-chat-badge rf-chat-badge--pinned"
              title="캐시 유지 중"
            >
              📌
            </span>
          )}
          {data.aiText && (
            <button
              type="button"
              className={`rf-chat-badge rf-chat-badge--compressed${
                showAiText ? ' on' : ''
              }`}
              title={
                showAiText
                  ? '원본 보기'
                  : `ai-lang 압축본 보기 (${data.aiText.length} / ${data.text.length}자)`
              }
              onClick={(e) => {
                e.stopPropagation();
                setShowAiText((v) => !v);
              }}
            >
              🗜️
            </button>
          )}
          {data.state === 'frozen' && '❄️'}
          {data.state === 'summarized' && '📝'}
        </span>
      </header>
      {data.hasThinking && thinkingOpen && (
        <div className="rf-chat-thinking">
          <div className="rf-chat-thinking__label">🧠 internal reasoning</div>
          <div className="rf-chat-thinking__body">{thinkingDisplay}</div>
        </div>
      )}
      <div className="body">{displayText || (data.kind === 'answer' ? '…' : '')}</div>
      {data.toolUses && data.toolUses.length > 0 && (
        <div className="tool-blocks">
          {data.toolUses.map((t) => (
            <div key={t.toolUseId} className="tool-block">
              <div>
                <span className="tool-name">{t.name || '…'}</span>
                {t.status && (
                  <span className={`tool-status-${t.status}`}> · {t.status}</span>
                )}
              </div>
              {Object.keys(t.input).length > 0 && (
                <div style={{ color: '#94a3b8', marginTop: 2 }}>
                  {JSON.stringify(t.input).slice(0, 120)}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
      <Handle id="out" type="source" position={Position.Bottom} />
    </div>
  );
}
export default memo(ChatNodeImpl);
