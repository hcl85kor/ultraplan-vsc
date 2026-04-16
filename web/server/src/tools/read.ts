import fs from 'fs/promises';
import type { ToolContext, ToolResult } from './index.js';
import { resolveToolPath } from './path-util.js';

export async function toolRead(
  input: Record<string, unknown>,
  ctx: ToolContext,
): Promise<ToolResult> {
  const filePath = input.path as string;
  if (!filePath || typeof filePath !== 'string') {
    return { content: 'Read: path is required.', is_error: true };
  }
  const absPath = resolveToolPath(filePath, ctx.cwd);

  const raw = await fs.readFile(absPath, 'utf8');
  const lines = raw.split('\n');

  const offset = typeof input.offset === 'number' ? Math.max(0, input.offset - 1) : 0;
  const limit = typeof input.limit === 'number' ? input.limit : lines.length;
  const slice = lines.slice(offset, offset + limit);

  const numbered = slice.map((l, i) => `${String(offset + i + 1).padStart(5)}: ${l}`).join('\n');
  return { content: numbered };
}
