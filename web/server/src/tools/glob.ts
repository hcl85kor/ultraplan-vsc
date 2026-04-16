import fg from 'fast-glob';
import type { ToolContext, ToolResult } from './index.js';
import { normalizeCwd } from './path-util.js';

export async function toolGlob(
  input: Record<string, unknown>,
  ctx: ToolContext,
): Promise<ToolResult> {
  const pattern = input.pattern as string;
  const cwd = normalizeCwd(input.cwd as string | undefined, ctx.cwd);

  if (!pattern || typeof pattern !== 'string') {
    return { content: 'Glob: pattern is required.', is_error: true };
  }

  const matches = await fg(pattern, {
    cwd,
    absolute: true,
    onlyFiles: true,
    dot: false,
    ignore: ['**/node_modules/**', '**/.git/**', '**/dist/**', '**/build/**'],
  });

  if (matches.length === 0) {
    return { content: `Glob: no files matched "${pattern}" in ${cwd}` };
  }
  return { content: matches.join('\n') };
}
