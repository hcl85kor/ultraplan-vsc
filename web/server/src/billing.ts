// CCH billing-header generator for Sonnet/Opus OAuth calls.
// Verified working per D:/WorkSpaces/.docs/클로드가이드/api-인증.md (2026-03-21).

import crypto from 'crypto';

export const CC_VERSION = '2.1.78';
export const CC_ENTRYPOINT = 'claude-vscode';
const CCH_SECRET = '59cf53e54c78';

/**
 * Build the billing text block that must be placed as system[0]
 * when calling Sonnet / Opus with OAuth (Bearer) auth.
 */
export function buildBillingText(firstUserMsg: string): string {
  const chars = [
    firstUserMsg[4] ?? '0',
    firstUserMsg[7] ?? '0',
    firstUserMsg[20] ?? '0',
  ].join('');
  const hash = crypto
    .createHash('sha256')
    .update(CCH_SECRET + chars + CC_VERSION)
    .digest('hex');
  const cch3 = hash.slice(0, 3);
  const cch5 = hash.slice(0, 5);
  return `x-anthropic-billing-header: cc_version=${CC_VERSION}.${cch3}; cc_entrypoint=${CC_ENTRYPOINT}; cch=${cch5};`;
}

/**
 * Which auth mode to use for a given model id.
 * Haiku → x-api-key. Sonnet/Opus → Bearer + billing text.
 */
export function authModeFor(model: string): 'apiKey' | 'bearer' {
  if (model.includes('haiku')) return 'apiKey';
  if (model.includes('sonnet') || model.includes('opus')) return 'bearer';
  // Default to bearer for unknown — will surface errors clearly.
  return 'bearer';
}

export const BEARER_BETAS = [
  'claude-code-20250219',
  'oauth-2025-04-20',
  'interleaved-thinking-2025-05-14',
  'context-management-2025-06-27',
  'prompt-caching-scope-2026-01-05',
  'effort-2025-11-24',
].join(',');

export const BEARER_USER_AGENT = `claude-cli/${CC_VERSION} (external, claude-vscode, agent-sdk/0.2.78)`;
