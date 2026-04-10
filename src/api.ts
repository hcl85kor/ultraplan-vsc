import {
  CreateSessionRequest,
  Session,
  Environment,
  EventsResponse,
} from './types';
import { getAccessToken, getOrgUuid, invalidateCache } from './auth';
import { log } from './logger';

const BASE_URL = 'https://api.anthropic.com';
const BETA_HEADER = 'ccr-byoc-2025-07-29';

async function buildHeaders(): Promise<Record<string, string>> {
  const token = getAccessToken();
  const orgUuid = await getOrgUuid();
  return {
    'Authorization': `Bearer ${token}`,
    'anthropic-version': '2023-06-01',
    'anthropic-beta': BETA_HEADER,
    'x-organization-uuid': orgUuid,
    'Content-Type': 'application/json',
  };
}

async function request<T>(
  method: 'GET' | 'POST' | 'DELETE',
  path: string,
  body?: unknown,
  retryOn401 = true
): Promise<T> {
  const url = `${BASE_URL}${path}`;
  const init: RequestInit = {
    method,
    headers: await buildHeaders(),
  };
  if (body !== undefined) {
    init.body = JSON.stringify(body);
  }
  log(`${method} ${url}`);
  const res = await fetch(url, init);
  if (res.status === 401 && retryOn401) {
    log('401 received, invalidating cache and retrying once');
    invalidateCache();
    return request<T>(method, path, body, false);
  }
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`${method} ${path} failed: HTTP ${res.status} ${text.slice(0, 500)}`);
  }
  return (await res.json()) as T;
}

export async function listEnvironments(): Promise<Environment[]> {
  const res = await request<{ data: Environment[] }>('GET', '/v1/environments');
  return res.data;
}

export async function getDefaultEnvironmentId(): Promise<string> {
  const envs = await listEnvironments();
  if (envs.length === 0) {
    throw new Error(
      'No cloud environment available. Visit https://claude.ai/code/onboarding?magic=env-setup'
    );
  }
  const def = envs.find((e) => e.name === 'Default') ?? envs[0];
  log(`Using environment ${def.id} (${def.name})`);
  return def.id;
}

export async function createSession(req: CreateSessionRequest): Promise<Session> {
  return request<Session>('POST', '/v1/sessions', req);
}

export async function getSession(id: string): Promise<Session> {
  return request<Session>('GET', `/v1/sessions/${id}`);
}

export async function listEvents(sessionId: string): Promise<EventsResponse> {
  return request<EventsResponse>('GET', `/v1/sessions/${sessionId}/events`);
}

export function getSessionWebUrl(sessionId: string): string {
  return `https://claude.ai/code/session/${sessionId}`;
}
