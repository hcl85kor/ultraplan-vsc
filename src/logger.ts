import * as vscode from 'vscode';

let channel: vscode.OutputChannel | undefined;

export function getLogger(): vscode.OutputChannel {
  if (!channel) {
    channel = vscode.window.createOutputChannel('Ultraplan');
  }
  return channel;
}

export function log(msg: string, ...rest: unknown[]): void {
  const line = rest.length
    ? `${msg} ${rest.map((r) => (typeof r === 'string' ? r : JSON.stringify(r))).join(' ')}`
    : msg;
  getLogger().appendLine(`[${new Date().toISOString()}] ${line}`);
}

export function logError(msg: string, err: unknown): void {
  const detail = err instanceof Error ? `${err.name}: ${err.message}\n${err.stack ?? ''}` : String(err);
  log(`ERROR ${msg}: ${detail}`);
}
