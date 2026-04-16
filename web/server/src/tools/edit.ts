import fs from 'fs/promises';
import type { ToolContext, ToolResult } from './index.js';
import { resolveToolPath } from './path-util.js';

export async function toolEdit(
  input: Record<string, unknown>,
  ctx: ToolContext,
): Promise<ToolResult> {
  const filePath = input.path as string;
  const oldString = input.old_string as string;
  const newString = input.new_string as string;
  const replaceAll = Boolean(input.replace_all);

  if (!filePath || typeof filePath !== 'string') {
    return { content: 'Edit: path is required.', is_error: true };
  }
  if (typeof oldString !== 'string' || typeof newString !== 'string') {
    return { content: 'Edit: old_string and new_string are required.', is_error: true };
  }
  if (oldString === newString) {
    return { content: 'Edit: old_string and new_string must differ.', is_error: true };
  }

  const absPath = resolveToolPath(filePath, ctx.cwd);
  const text = await fs.readFile(absPath, 'utf8');

  const count = text.split(oldString).length - 1;
  if (count === 0) {
    return { content: `Edit: old_string not found in ${absPath}`, is_error: true };
  }
  if (!replaceAll && count > 1) {
    return {
      content: `Edit: old_string occurs ${count} times in ${absPath}. Provide more context or set replace_all=true.`,
      is_error: true,
    };
  }

  const updated = replaceAll
    ? text.split(oldString).join(newString)
    : text.replace(oldString, newString);
  await fs.writeFile(absPath, updated, 'utf8');
  return { content: `Edit: replaced ${replaceAll ? count : 1} occurrence(s) in ${absPath}` };
}
