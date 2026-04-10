import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { OAuthCredentials, OAuthProfile } from './types';
import { log } from './logger';

const CREDS_PATH = path.join(os.homedir(), '.claude', '.credentials.json');
const PROFILE_URL = 'https://api.anthropic.com/api/oauth/profile';

let cachedToken: string | undefined;
let cachedOrgUuid: string | undefined;

export function readCredentials(): OAuthCredentials {
  if (!fs.existsSync(CREDS_PATH)) {
    throw new Error(
      `No credentials at ${CREDS_PATH}. Run 'claude /login' in a terminal first.`
    );
  }
  const raw = fs.readFileSync(CREDS_PATH, 'utf8');
  const parsed = JSON.parse(raw) as OAuthCredentials;
  if (!parsed.claudeAiOauth?.accessToken) {
    throw new Error('Credentials file exists but has no accessToken. Re-login with claude /login.');
  }
  return parsed;
}

export function getAccessToken(forceReload = false): string {
  if (forceReload || !cachedToken) {
    cachedToken = readCredentials().claudeAiOauth.accessToken;
  }
  return cachedToken;
}

export async function fetchProfile(token: string): Promise<OAuthProfile> {
  const res = await fetch(PROFILE_URL, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    throw new Error(`Profile fetch failed: HTTP ${res.status} ${res.statusText}`);
  }
  return (await res.json()) as OAuthProfile;
}

export async function getOrgUuid(forceReload = false): Promise<string> {
  if (forceReload || !cachedOrgUuid) {
    const token = getAccessToken(forceReload);
    const profile = await fetchProfile(token);
    cachedOrgUuid = profile.organization.uuid;
    log(`Fetched org UUID: ${cachedOrgUuid.slice(0, 8)}...`);
  }
  return cachedOrgUuid;
}

export function invalidateCache(): void {
  cachedToken = undefined;
  cachedOrgUuid = undefined;
}
