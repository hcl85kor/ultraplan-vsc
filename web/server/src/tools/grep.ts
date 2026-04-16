import { spawn } from 'child_process';
import type { ToolContext, ToolResult } from './index.js';
import { resolveToolPath } from './path-util.js';

type OutputMode = 'content' | 'files_with_matches' | 'count';

const MAX_BYTES = 128 * 1024;

export async function toolGrep(
  input: Record<string, unknown>,
  ctx: ToolContext,
): Promise<ToolResult> {
  const pattern = input.pattern as string;
  const searchPath = input.path
    ? resolveToolPath(input.path as string, ctx.cwd)
    : ctx.cwd;
  const glob = input.glob as string | undefined;
  const outputMode: OutputMode = (input.output_mode as OutputMode) || 'files_with_matches';
  const caseInsensitive = Boolean(input.case_insensitive);

  if (!pattern || typeof pattern !== 'string') {
    return { content: 'Grep: pattern is required.', is_error: true };
  }

  const args: string[] = ['--no-messages', '--color', 'never'];
  if (caseInsensitive) args.push('-i');
  if (glob) args.push('--glob', glob);

  switch (outputMode) {
    case 'content':
      args.push('-n'); // line numbers
      break;
    case 'files_with_matches':
      args.push('-l');
      break;
    case 'count':
      args.push('-c');
      break;
  }
  args.push(pattern, searchPath);

  return new Promise<ToolResult>(resolve => {
    const proc = spawn('rg', args);
    let stdout = '';
    let stderr = '';

    proc.stdout.on('data', (d: Buffer) => {
      if (stdout.length < MAX_BYTES) stdout += d.toString('utf8');
    });
    proc.stderr.on('data', (d: Buffer) => {
      if (stderr.length < MAX_BYTES) stderr += d.toString('utf8');
    });

    proc.on('close', code => {
      if (code === 0) {
        resolve({ content: stdout.trim() || '(no matches)' });
      } else if (code === 1) {
        // rg exit 1 = no matches, not an error
        resolve({ content: '(no matches)' });
      } else {
        resolve({
          content: `Grep: rg exit ${code}\n${stderr}`,
          is_error: true,
        });
      }
    });

    proc.on('error', err => {
      resolve({
        content: `Grep: rg spawn failed — ${err.message}. Install ripgrep.`,
        is_error: true,
      });
    });
  });
}
