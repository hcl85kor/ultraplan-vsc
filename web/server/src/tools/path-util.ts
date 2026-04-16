// Path normalization for LLM tool inputs.
//
// Claude sends paths in several dialects, some of which Node's path module
// can't parse on Windows. This layer converts all of them to real absolute
// paths usable with `fs.*` calls.
//
// Dialects observed:
//   - MSYS/Git Bash:        /d/WorkSpaces/foo        → D:\WorkSpaces\foo
//   - Posix-root absolute:  /package.json            → resolved vs cwd (Claude means project root)
//   - Windows absolute:     D:/foo  |  D:\foo        → pass through
//   - Relative:             src/foo.ts               → resolved vs cwd

import path from 'path';

/**
 * Normalize a file path from a tool call into a real absolute path.
 * Never throws on malformed input; returns path.resolve output.
 */
export function resolveToolPath(input: string, cwd: string): string {
  if (!input) return input;

  // MSYS/Git Bash: /<letter>/<rest> → <LETTER>:/<rest>
  const msysMatch = input.match(/^\/([a-zA-Z])\/(.*)$/);
  if (msysMatch) {
    const drive = msysMatch[1].toUpperCase();
    return path.resolve(`${drive}:/${msysMatch[2]}`);
  }

  // Posix root-absolute without drive letter: `/foo/bar` or `\foo\bar`.
  // Claude frequently uses this to mean "path from the project root",
  // so we strip the leading slash(es) and resolve against cwd.
  if (input.startsWith('/') || input.startsWith('\\')) {
    return path.resolve(cwd, input.replace(/^[/\\]+/, ''));
  }

  // Windows absolute (D:/foo, D:\foo) OR relative — path.resolve handles both:
  // if input is absolute it ignores cwd, otherwise it joins.
  return path.resolve(cwd, input);
}

/**
 * Normalize a `cwd` input (from tool arg or session config). Same rules as
 * resolveToolPath but treats the input as a directory.
 */
export function normalizeCwd(input: string | undefined, fallback: string): string {
  if (!input) return fallback;
  return resolveToolPath(input, fallback);
}
