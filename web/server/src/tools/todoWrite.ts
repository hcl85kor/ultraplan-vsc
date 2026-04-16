import type { ToolContext, ToolResult } from './index.js';

interface TodoItem {
  content: string;
  status: 'pending' | 'in_progress' | 'completed';
}

// In-memory todo lists keyed by sessionId. Cleared on server restart.
const todos = new Map<string, TodoItem[]>();

export async function toolTodoWrite(
  input: Record<string, unknown>,
  ctx: ToolContext,
): Promise<ToolResult> {
  const items = input.todos;
  if (!Array.isArray(items)) {
    return { content: 'TodoWrite: todos array is required.', is_error: true };
  }
  const valid: TodoItem[] = items
    .filter(
      (it): it is TodoItem =>
        typeof it === 'object' &&
        it !== null &&
        typeof (it as TodoItem).content === 'string' &&
        ['pending', 'in_progress', 'completed'].includes((it as TodoItem).status),
    )
    .map(it => ({ content: it.content, status: it.status }));

  todos.set(ctx.sessionId, valid);

  const lines = valid.map(t => {
    const box =
      t.status === 'completed' ? '[x]' : t.status === 'in_progress' ? '[~]' : '[ ]';
    return `${box} ${t.content}`;
  });
  return { content: lines.join('\n') || '(empty list)' };
}

export function getTodos(sessionId: string): TodoItem[] {
  return todos.get(sessionId) ?? [];
}
