// Server-side tool implementations.
// Permission gate applied here; actual I/O lives in individual modules.

import { toolRead } from './read.js';
import { toolWrite } from './write.js';
import { toolEdit } from './edit.js';
import { toolBash } from './bash.js';
import { toolGlob } from './glob.js';
import { toolGrep } from './grep.js';
import { toolWebFetch } from './webfetch.js';
import { toolTodoWrite } from './todoWrite.js';
import { toolSessionSearch } from './sessionSearch.js';
import type { ToolDefinition, PermMode } from '../types.js';
import type { PermissionBridge, PermDecision } from '../permissions.js';

// Lazy import to avoid circular dep (investigate.ts imports TOOLS from here).
async function getInvestigateRunner() {
  const mod = await import('./investigate.js');
  return mod.toolInvestigate;
}

export interface ToolContext {
  cwd: string;
  sessionId: string;
  permMode: PermMode;
  perms: PermissionBridge;
  /** Emit a perm:request WS event. The resolver is registered in PermissionBridge. */
  requestPermission: (
    requestId: string,
    tool: string,
    input: Record<string, unknown>,
  ) => void;
}

export interface ToolResult {
  content: string;
  is_error?: boolean;
}

const READ_ONLY_TOOLS = new Set([
  'Read',
  'Glob',
  'Grep',
  'WebFetch',
  'TodoWrite',
  'Investigate',
  'SessionSearch',
]);
const WRITE_TOOLS = new Set(['Write', 'Edit', 'Bash']);

/**
 * Run a single tool call. Handles plan-mode blocking and the perm:request
 * roundtrip for write/execute tools.
 */
export async function runTool(
  name: string,
  input: Record<string, unknown>,
  ctx: ToolContext,
): Promise<ToolResult> {
  // Plan mode: block all writes/execs entirely
  if (ctx.permMode === 'plan' && WRITE_TOOLS.has(name)) {
    return { content: `Plan mode: ${name} is disabled.`, is_error: true };
  }

  // Permission gate: skip for read-only or if acceptEdits mode or if cached
  const needsGate =
    WRITE_TOOLS.has(name) &&
    ctx.permMode !== 'acceptEdits' &&
    !ctx.perms.isAlwaysAllowed(name, input);

  if (needsGate) {
    const requestId = `perm_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    const decisionPromise = ctx.perms.request(requestId);
    ctx.requestPermission(requestId, name, input);
    let decision: PermDecision;
    try {
      decision = await decisionPromise;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      return { content: `Permission request cancelled: ${msg}`, is_error: true };
    }
    if (decision === 'deny') {
      return { content: 'User denied this action.', is_error: true };
    }
    if (decision === 'allowAlways') {
      ctx.perms.markAlwaysAllowed(name, input);
    }
  }

  try {
    switch (name) {
      case 'Read':      return await toolRead(input, ctx);
      case 'Write':     return await toolWrite(input, ctx);
      case 'Edit':      return await toolEdit(input, ctx);
      case 'Bash':      return await toolBash(input, ctx);
      case 'Glob':      return await toolGlob(input, ctx);
      case 'Grep':      return await toolGrep(input, ctx);
      case 'WebFetch':  return await toolWebFetch(input, ctx);
      case 'TodoWrite': return await toolTodoWrite(input, ctx);
      case 'Investigate': {
        const runner = await getInvestigateRunner();
        return await runner(input, ctx);
      }
      case 'SessionSearch': return await toolSessionSearch(input, ctx);
      default:
        return { content: `Unknown tool: ${name}`, is_error: true };
    }
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return { content: `Tool error: ${msg}`, is_error: true };
  }
}

/**
 * Canonical tool definitions served to Claude.
 * cache_control is placed on the LAST tool so the entire tools block
 * becomes a cache breakpoint.
 */
export const TOOLS: ToolDefinition[] = [
  {
    name: 'Read',
    description:
      'Read a file from the filesystem. Returns text content. Supports partial reads via offset/limit for large files.',
    input_schema: {
      type: 'object',
      properties: {
        path:   { type: 'string',  description: 'Absolute path to the file.' },
        offset: { type: 'integer', description: '1-based line number to start from.' },
        limit:  { type: 'integer', description: 'Maximum number of lines to read.' },
      },
      required: ['path'],
    },
  },
  {
    name: 'Write',
    description: 'Write text content to a file. Creates parent directories as needed. Overwrites existing files.',
    input_schema: {
      type: 'object',
      properties: {
        path:    { type: 'string', description: 'Absolute path to the file.' },
        content: { type: 'string', description: 'Full file content.' },
      },
      required: ['path', 'content'],
    },
  },
  {
    name: 'Edit',
    description: 'Replace an exact substring in a file. Errors if old_string is not unique (unless replace_all is true).',
    input_schema: {
      type: 'object',
      properties: {
        path:        { type: 'string',  description: 'Absolute path to the file.' },
        old_string:  { type: 'string',  description: 'Exact substring to replace.' },
        new_string:  { type: 'string',  description: 'Replacement substring.' },
        replace_all: { type: 'boolean', description: 'Replace all occurrences instead of requiring uniqueness.' },
      },
      required: ['path', 'old_string', 'new_string'],
    },
  },
  {
    name: 'Bash',
    description: 'Execute a shell command. Returns stdout + stderr. Use for builds, tests, or system queries.',
    input_schema: {
      type: 'object',
      properties: {
        command:    { type: 'string',  description: 'Shell command to execute.' },
        cwd:        { type: 'string',  description: 'Working directory (absolute path). Defaults to session cwd.' },
        timeout_ms: { type: 'integer', description: 'Kill process after this many milliseconds. Default 60000.' },
      },
      required: ['command'],
    },
  },
  {
    name: 'Glob',
    description: 'Find files matching a glob pattern.',
    input_schema: {
      type: 'object',
      properties: {
        pattern: { type: 'string', description: 'Glob pattern, e.g. "src/**/*.ts".' },
        cwd:     { type: 'string', description: 'Base directory (absolute). Defaults to session cwd.' },
      },
      required: ['pattern'],
    },
  },
  {
    name: 'Grep',
    description: 'Search file contents with ripgrep. Returns matches.',
    input_schema: {
      type: 'object',
      properties: {
        pattern:     { type: 'string', description: 'Regex pattern.' },
        path:        { type: 'string', description: 'File or directory to search.' },
        glob:        { type: 'string', description: 'Include glob filter, e.g. "*.ts".' },
        output_mode: {
          type: 'string',
          enum: ['content', 'files_with_matches', 'count'],
          description: 'content=matching lines, files_with_matches=paths, count=counts per file.',
        },
        case_insensitive: { type: 'boolean', description: 'Case-insensitive match.' },
      },
      required: ['pattern'],
    },
  },
  {
    name: 'WebFetch',
    description: 'Fetch a URL and return cleaned text content. Strips HTML, scripts, styles.',
    input_schema: {
      type: 'object',
      properties: {
        url: { type: 'string', description: 'Full URL to fetch.' },
      },
      required: ['url'],
    },
  },
  {
    name: 'TodoWrite',
    description: 'Maintain the session task list. Replaces the full list each call.',
    input_schema: {
      type: 'object',
      properties: {
        todos: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              content: { type: 'string' },
              status:  { type: 'string', enum: ['pending', 'in_progress', 'completed'] },
            },
            required: ['content', 'status'],
          },
        },
      },
      required: ['todos'],
    },
  },
  {
    name: 'Investigate',
    description:
      'Delegate a read-only investigation to a Haiku sub-agent with its own isolated context. Returns a compressed ai-lang summary of findings; the sub-agent\'s raw tool outputs are NOT added to the main conversation, so use this for questions that would otherwise require reading large files, grepping wide paths, or fetching bulky web content. The sub-agent has Read / Glob / Grep / WebFetch only — no Write/Edit/Bash. Ideal tasks: "find all callers of X", "summarize config at path Y", "check whether package Z is installed", "what does this 3000-line file do", "grep for error code ABC across src/". Avoid for: trivial reads you could do inline, or tasks requiring writes.',
    input_schema: {
      type: 'object',
      properties: {
        task: {
          type: 'string',
          description:
            'Self-contained task description for the sub-agent. Include concrete targets (file paths, function names, patterns) — the sub-agent has no access to the main conversation history.',
        },
      },
      required: ['task'],
    },
  },
  {
    name: 'SessionSearch',
    description:
      'Full-text search across all cognitive-nodemap sessions (not the filesystem — the conversation graph). Returns compact ai-lang formatted hits grouped by session, with node ids, states, and snippets. Use this to check whether the user has asked a similar question before, to find prior decisions on a topic, or to pull in context from other sessions before answering. Case-insensitive substring search on node text + summary fields. By default excludes the current session (excludeCurrent=true) since the current session is already in your conversation history. Example queries: "cache warmer", "auth flow", "PostgreSQL migration", a specific function name, an error code.',
    input_schema: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'Search term (case-insensitive substring). Required.',
        },
        excludeCurrent: {
          type: 'boolean',
          description: 'Whether to skip the current session. Default true (most useful for cross-session discovery).',
        },
        limit: {
          type: 'integer',
          description: 'Maximum number of hits to return. Default 15, max 50.',
        },
      },
      required: ['query'],
    },
    // Last tool — cache_control here caches the entire tools block
    cache_control: { type: 'ephemeral', ttl: '1h' },
  },
];

export { READ_ONLY_TOOLS, WRITE_TOOLS };
