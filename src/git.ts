import { execSync } from 'child_process';
import * as vscode from 'vscode';
import { GitInfo } from './types';

function runGit(cwd: string, args: string[]): string {
  return execSync(`git ${args.join(' ')}`, { cwd, encoding: 'utf8' }).trim();
}

function parseGithubUrl(raw: string): { owner: string; name: string; url: string } | null {
  // Accept https://github.com/owner/repo(.git) or git@github.com:owner/repo(.git)
  let m = raw.match(/^https:\/\/github\.com\/([^/]+)\/([^/.]+)(?:\.git)?$/i);
  if (!m) {
    m = raw.match(/^git@github\.com:([^/]+)\/([^/.]+)(?:\.git)?$/i);
  }
  if (!m) return null;
  const [, owner, name] = m;
  return { owner, name, url: `https://github.com/${owner}/${name}` };
}

export function getWorkspaceRoot(): string {
  const folders = vscode.workspace.workspaceFolders;
  if (!folders || folders.length === 0) {
    throw new Error('No workspace folder open.');
  }
  return folders[0].uri.fsPath;
}

export function getGitInfo(cwd?: string): GitInfo {
  const root = cwd ?? getWorkspaceRoot();
  let originRaw: string;
  try {
    originRaw = runGit(root, ['config', '--get', 'remote.origin.url']);
  } catch {
    throw new Error(`No git remote 'origin' found at ${root}. Add one with: git remote add origin <github url>`);
  }
  const parsed = parseGithubUrl(originRaw);
  if (!parsed) {
    throw new Error(`Origin '${originRaw}' is not a GitHub URL. MVP supports GitHub only.`);
  }
  let branch = 'main';
  try {
    branch = runGit(root, ['rev-parse', '--abbrev-ref', 'HEAD']) || 'main';
  } catch {
    /* default to main */
  }
  return {
    url: parsed.url,
    owner: parsed.owner,
    name: parsed.name,
    branch,
    revision: `refs/heads/${branch}`,
  };
}
