import { getAccessToken, getOrgUuid } from './auth';
import { listEnvironments } from './api';
import { getGitInfo } from './git';
import { log } from './logger';

export interface PrecheckResult {
  ok: boolean;
  errors: string[];
  gitInfo?: ReturnType<typeof getGitInfo>;
  environmentId?: string;
}

export async function runPrechecks(): Promise<PrecheckResult> {
  const errors: string[] = [];
  let gitInfo: ReturnType<typeof getGitInfo> | undefined;
  let environmentId: string | undefined;

  // 1. Credentials
  try {
    getAccessToken(true);
  } catch (e) {
    errors.push((e as Error).message);
    return { ok: false, errors };
  }

  // 2. Org UUID
  try {
    await getOrgUuid(true);
  } catch (e) {
    errors.push(`OAuth profile fetch failed: ${(e as Error).message}`);
    return { ok: false, errors };
  }

  // 3. Environments
  try {
    const envs = await listEnvironments();
    if (envs.length === 0) {
      errors.push(
        'No cloud environment. Visit https://claude.ai/code/onboarding?magic=env-setup'
      );
    } else {
      environmentId = (envs.find((e) => e.name === 'Default') ?? envs[0]).id;
    }
  } catch (e) {
    errors.push(`Environments list failed: ${(e as Error).message}`);
  }

  // 4. Git repo + GitHub remote
  try {
    gitInfo = getGitInfo();
  } catch (e) {
    errors.push((e as Error).message);
  }

  const ok = errors.length === 0;
  log(`Prechecks ${ok ? 'passed' : 'failed'}: ${errors.length} errors`);
  return { ok, errors, gitInfo, environmentId };
}
