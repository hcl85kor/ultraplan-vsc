import { spawn } from 'child_process';
import fs from 'fs';
import type { ToolContext, ToolResult } from './index.js';
import { normalizeCwd } from './path-util.js';

const DEFAULT_TIMEOUT_MS = 60_000;
const MAX_OUTPUT_BYTES = 256 * 1024;

// On Windows, Claude writes Unix-style commands (`cat`, `head`, `/d/WorkSpaces/...`).
// cmd.exe can't parse these, so we prefer Git Bash / MSYS bash if available.
// Fallback to cmd.exe only if no bash is installed.
const WINDOWS_BASH_CANDIDATES = [
  'C:\\Program Files\\Git\\bin\\bash.exe',
  'C:\\Program Files (x86)\\Git\\bin\\bash.exe',
  'C:\\msys64\\usr\\bin\\bash.exe',
  'C:\\cygwin64\\bin\\bash.exe',
];
let cachedShell: { bin: string; args: (cmd: string) => string[] } | null = null;
function pickShell(): { bin: string; args: (cmd: string) => string[] } {
  if (cachedShell) return cachedShell;
  if (process.platform === 'win32') {
    for (const p of WINDOWS_BASH_CANDIDATES) {
      try {
        if (fs.existsSync(p)) {
          cachedShell = { bin: p, args: (cmd) => ['-c', cmd] };
          console.log('[bash] using', p);
          return cachedShell;
        }
      } catch { /* skip */ }
    }
    console.warn('[bash] no bash.exe found; falling back to cmd.exe (Unix commands will fail)');
    cachedShell = { bin: 'cmd.exe', args: (cmd) => ['/c', cmd] };
    return cachedShell;
  }
  cachedShell = { bin: '/bin/sh', args: (cmd) => ['-c', cmd] };
  return cachedShell;
}

export async function toolBash(
  input: Record<string, unknown>,
  ctx: ToolContext,
): Promise<ToolResult> {
  const command = input.command as string;
  const cwd = normalizeCwd(input.cwd as string | undefined, ctx.cwd);
  const timeoutMs = typeof input.timeout_ms === 'number' ? input.timeout_ms : DEFAULT_TIMEOUT_MS;

  if (!command || typeof command !== 'string') {
    return { content: 'Bash: command is required.', is_error: true };
  }

  return new Promise<ToolResult>(resolve => {
    const sh = pickShell();
    const proc = spawn(sh.bin, sh.args(command), { cwd, env: process.env });

    let stdout = '';
    let stderr = '';
    let killed = false;

    const timer = setTimeout(() => {
      killed = true;
      proc.kill();
    }, timeoutMs);

    proc.stdout.on('data', (d: Buffer) => {
      if (stdout.length < MAX_OUTPUT_BYTES) stdout += d.toString('utf8');
    });
    proc.stderr.on('data', (d: Buffer) => {
      if (stderr.length < MAX_OUTPUT_BYTES) stderr += d.toString('utf8');
    });

    proc.on('close', (code) => {
      clearTimeout(timer);
      const truncNote =
        stdout.length >= MAX_OUTPUT_BYTES || stderr.length >= MAX_OUTPUT_BYTES
          ? '\n[output truncated]'
          : '';
      const timeoutNote = killed ? `\n[killed after ${timeoutMs}ms timeout]` : '';
      const parts = [
        stdout ? `stdout:\n${stdout}` : '',
        stderr ? `stderr:\n${stderr}` : '',
        `exit: ${code}${truncNote}${timeoutNote}`,
      ].filter(Boolean);
      resolve({ content: parts.join('\n\n'), is_error: code !== 0 || killed });
    });

    proc.on('error', err => {
      clearTimeout(timer);
      resolve({ content: `Bash: spawn failed — ${err.message}`, is_error: true });
    });
  });
}
