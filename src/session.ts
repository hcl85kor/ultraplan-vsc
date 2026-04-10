import * as vscode from 'vscode';
import {
  createSession,
  listEvents,
  getSessionWebUrl,
} from './api';
import { CreateSessionRequest, SessionEvent } from './types';
import { PrecheckResult } from './precheck';
import { log, logError } from './logger';

const MARKER_APPROVED = '## Approved Plan:';
const MARKER_TELEPORT = '__ULTRAPLAN_TELEPORT_LOCAL__';

export interface StartResult {
  sessionId: string;
  webUrl: string;
  title: string;
}

export async function startSession(
  description: string,
  precheck: PrecheckResult
): Promise<StartResult> {
  if (!precheck.gitInfo || !precheck.environmentId) {
    throw new Error('Precheck incomplete');
  }
  const req: CreateSessionRequest = {
    title: description.slice(0, 80) || 'Ultraplan session',
    events: [],
    session_context: {
      sources: [
        {
          type: 'git_repository',
          url: precheck.gitInfo.url,
          revision: precheck.gitInfo.revision,
          allow_unrestricted_git_push: true,
          sparse_checkout_paths: [],
        },
      ],
      outcomes: [],
      environment_variables: {},
    },
    environment_id: precheck.environmentId,
  };
  log(`Creating session for ${precheck.gitInfo.url}@${precheck.gitInfo.revision}`);
  const session = await createSession(req);
  log(`Session created: ${session.id}`);
  return {
    sessionId: session.id,
    webUrl: getSessionWebUrl(session.id),
    title: session.title,
  };
}

function extractPlanFromEvent(ev: SessionEvent): string | null {
  const blocks: Array<{ type: string; text?: string }> = [];
  if (ev.content) blocks.push(...ev.content);
  if (ev.tool_result?.content) blocks.push(...ev.tool_result.content);
  for (const b of blocks) {
    if (b.type !== 'text' || !b.text) continue;
    if (b.text.includes(MARKER_TELEPORT)) {
      // teleport marker: return text without marker
      return b.text.replace(MARKER_TELEPORT, '').trim();
    }
    const idx = b.text.indexOf(MARKER_APPROVED);
    if (idx !== -1) {
      return b.text.slice(idx + MARKER_APPROVED.length).trim();
    }
  }
  return null;
}

export interface PollOptions {
  sessionId: string;
  intervalMs: number;
  timeoutMs: number;
  token: vscode.CancellationToken;
}

export async function pollUntilComplete(opts: PollOptions): Promise<string | null> {
  const start = Date.now();
  while (!opts.token.isCancellationRequested) {
    if (Date.now() - start > opts.timeoutMs) {
      throw new Error(`Session poll timed out after ${opts.timeoutMs / 60000} min`);
    }
    try {
      const res = await listEvents(opts.sessionId);
      for (const ev of res.data) {
        const plan = extractPlanFromEvent(ev);
        if (plan) {
          log(`Completion marker detected (${plan.length} chars)`);
          return plan;
        }
      }
    } catch (e) {
      logError('poll error', e);
    }
    await new Promise((r) => setTimeout(r, opts.intervalMs));
  }
  return null;
}
