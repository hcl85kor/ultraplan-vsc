import * as vscode from 'vscode';
import { runPrechecks } from './precheck';
import { startSession, pollUntilComplete } from './session';
import { openSessionPanel, openExternalFallback } from './webview';
import { insertPlanAsNewDoc } from './planInsert';
import { log, logError, getLogger } from './logger';

export function activate(context: vscode.ExtensionContext): void {
  log('Ultraplan extension activated');
  const disposable = vscode.commands.registerCommand('ultraplan-vsc.start', runUltraplan);
  context.subscriptions.push(disposable);
}

export function deactivate(): void {
  /* noop */
}

async function runUltraplan(): Promise<void> {
  try {
    const description = await vscode.window.showInputBox({
      prompt: 'What should Ultraplan plan?',
      placeHolder: 'e.g. refactor the auth module for async support',
      ignoreFocusOut: true,
    });
    if (!description) return;

    await vscode.window.withProgress(
      {
        location: vscode.ProgressLocation.Notification,
        title: 'Ultraplan',
        cancellable: true,
      },
      async (progress, token) => {
        progress.report({ message: 'Running prechecks…' });
        const pre = await runPrechecks();
        if (!pre.ok) {
          getLogger().show();
          const msg = pre.errors.join('\n• ');
          vscode.window.showErrorMessage(`Ultraplan precheck failed:\n• ${msg}`);
          return;
        }

        progress.report({ message: 'Creating remote session…' });
        const started = await startSession(description, pre);
        log(`Session ready: ${started.webUrl}`);

        progress.report({ message: 'Opening session panel…' });
        const panelHandle = openSessionPanel(started.sessionId, started.webUrl, started.title);
        panelHandle.panel.onDidDispose(() => {
          log('Webview panel disposed by user');
        });

        // Offer external fallback
        vscode.window
          .showInformationMessage(
            `Ultraplan session open. If the panel is blank, open in browser.`,
            'Open in browser'
          )
          .then((choice) => {
            if (choice === 'Open in browser') openExternalFallback(started.webUrl);
          });

        progress.report({ message: 'Waiting for approved plan…' });
        const cfg = vscode.workspace.getConfiguration('ultraplan');
        const intervalMs = cfg.get<number>('pollIntervalMs', 3000);
        const timeoutMs = cfg.get<number>('timeoutMinutes', 90) * 60_000;

        const plan = await pollUntilComplete({
          sessionId: started.sessionId,
          intervalMs,
          timeoutMs,
          token,
        });

        if (!plan) {
          vscode.window.showWarningMessage('Ultraplan cancelled.');
          return;
        }
        await insertPlanAsNewDoc(plan, started.title);
        panelHandle.dispose();
        vscode.window.showInformationMessage('Ultraplan: plan inserted into new document.');
      }
    );
  } catch (e) {
    logError('runUltraplan failed', e);
    getLogger().show();
    vscode.window.showErrorMessage(`Ultraplan error: ${(e as Error).message}`);
  }
}
