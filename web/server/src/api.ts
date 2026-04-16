// Anthropic Messages API client.
// Handles both auth modes (x-api-key for Haiku, Bearer+billing for Sonnet/Opus).
// Supports one-shot and streaming (SSE).

import { getAccessToken } from './auth.js';
import {
  authModeFor,
  buildBillingText,
  BEARER_BETAS,
  BEARER_USER_AGENT,
} from './billing.js';
import type {
  MessagesRequest,
  MessagesResponse,
  SystemBlock,
  AnthropicMessage,
} from './types.js';

const API_URL = 'https://api.anthropic.com/v1/messages';

/** Extract the first user-message text (for CCH hashing). */
function firstUserText(messages: AnthropicMessage[]): string {
  const m = messages.find(x => x.role === 'user');
  if (!m) return '';
  if (typeof m.content === 'string') return m.content;
  const first = m.content.find(b => b.type === 'text');
  return first && first.type === 'text' ? first.text : '';
}

/** Build the final system array, injecting billing text for Bearer mode. */
function buildSystem(
  model: string,
  messages: AnthropicMessage[],
  userSystem: SystemBlock[] = [],
): SystemBlock[] {
  if (authModeFor(model) === 'apiKey') return userSystem;
  const billing: SystemBlock = {
    type: 'text',
    text: buildBillingText(firstUserText(messages)),
  };
  return [billing, ...userSystem];
}

/** Build request headers based on auth mode. */
async function buildHeaders(model: string): Promise<Record<string, string>> {
  const token = await getAccessToken();
  const common = {
    'anthropic-version': '2023-06-01',
    'content-type': 'application/json',
  };
  if (authModeFor(model) === 'apiKey') {
    return {
      ...common,
      'x-api-key': token,
      'anthropic-beta': 'prompt-caching-2024-07-31',
    };
  }
  return {
    ...common,
    'authorization': 'Bearer ' + token,
    'anthropic-beta': BEARER_BETAS,
    'anthropic-dangerous-direct-browser-access': 'true',
    'x-app': 'cli',
    'user-agent': BEARER_USER_AGENT,
  };
}

/** Non-streaming call. */
export async function callMessages(req: MessagesRequest): Promise<MessagesResponse> {
  const system = buildSystem(req.model, req.messages, req.system);
  const body = { ...req, system, stream: false };
  const headers = await buildHeaders(req.model);

  const res = await fetch(API_URL, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`Anthropic API ${res.status}: ${text}`);
  }
  return JSON.parse(text) as MessagesResponse;
}

/** Streaming SSE event from Anthropic. */
export interface SseEvent {
  type: string;
  [key: string]: unknown;
}

/** Streaming call. Yields parsed SSE events until the stream ends. */
export async function* callMessagesStream(req: MessagesRequest): AsyncIterable<SseEvent> {
  const system = buildSystem(req.model, req.messages, req.system);
  const body = { ...req, system, stream: true };
  const headers = await buildHeaders(req.model);

  const res = await fetch(API_URL, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Anthropic API ${res.status}: ${errText}`);
  }
  if (!res.body) throw new Error('No response body');

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';
    for (const line of lines) {
      if (line.startsWith('data: ')) {
        const payload = line.slice(6).trim();
        if (!payload) continue;
        try {
          yield JSON.parse(payload) as SseEvent;
        } catch {
          // ignore malformed
        }
      }
    }
  }
}
