import fs from 'fs/promises';
import path from 'path';
import type { ToolContext, ToolResult } from './index.js';
import { resolveToolPath } from './path-util.js';

export async function toolWrite(
  input: Record<string, unknown>,
  ctx: ToolContext,
): Promise<ToolResult> {
  const filePath = input.path as string;
  const content = input.content as string;
  if (!filePath || typeof filePath !== 'string') {
    return { content: 'Write: path is required.', is_error: true };
  }
  if (typeof content !== 'string') {
    return { content: 'Write: content is required.', is_error: true };
  }
  const absPath = resolveToolPath(filePath, ctx.cwd);
  await fs.mkdir(path.dirname(absPath), { recursive: true });
  await fs.writeFile(absPath, content, 'utf8');
  return { content: `Wrote ${content.length} chars to ${absPath}` };
}
