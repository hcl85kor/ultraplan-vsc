// OAuth credential loader + refresh.
// Reads ~/.claude/.credentials.json written by Claude Code/Desktop login.

import fs from 'fs';
import path from 'path';
import os from 'os';

export interface ClaudeCredentials {
  claudeAiOauth: {
    accessToken: string;
    refreshToken: string;
    expiresAt: number;
    scopes: string[];
    subscriptionType: string;
  };
  organizationUuid?: string;
}

const OAUTH_CLIENT_ID = '9d1c250a-e61b-44d9-88ed-5944d1962f5e';
const CREDS_PATH = path.join(os.homedir(), '.claude', '.credentials.json');

export function loadCredentials(): ClaudeCredentials {
  const raw = fs.readFileSync(CREDS_PATH, 'utf8');
  return JSON.parse(raw);
}

export function saveCredentials(creds: ClaudeCredentials): void {
  const tmpPath = CREDS_PATH + '.tmp';
  fs.writeFileSync(tmpPath, JSON.stringify(creds, null, 2));
  fs.renameSync(tmpPath, CREDS_PATH);
}

export function isExpired(creds: ClaudeCredentials, graceMs = 5 * 60 * 1000): boolean {
  return Date.now() + graceMs > creds.claudeAiOauth.expiresAt;
}

export async function refreshAccessToken(refreshToken: string): Promise<{
  access_token: string;
  refresh_token: string;
  expires_in: number;
}> {
  const res = await fetch('https://api.anthropic.com/v1/oauth/token', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      grant_type: 'refresh_token',
      client_id: OAUTH_CLIENT_ID,
      refresh_token: refreshToken,
      expires_in: 365,
    }),
  });
  if (!res.ok) {
    throw new Error(`Refresh failed: ${res.status} ${await res.text()}`);
  }
  return res.json() as Promise<{ access_token: string; refresh_token: string; expires_in: number }>;
}

export async function getAccessToken(): Promise<string> {
  let creds = loadCredentials();
  if (isExpired(creds)) {
    const refreshed = await refreshAccessToken(creds.claudeAiOauth.refreshToken);
    creds.claudeAiOauth.accessToken = refreshed.access_token;
    creds.claudeAiOauth.refreshToken = refreshed.refresh_token;
    creds.claudeAiOauth.expiresAt = Date.now() + refreshed.expires_in * 1000;
    saveCredentials(creds);
  }
  return creds.claudeAiOauth.accessToken;
}
