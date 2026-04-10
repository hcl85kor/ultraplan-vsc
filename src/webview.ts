import * as vscode from 'vscode';

export interface PanelHandle {
  panel: vscode.WebviewPanel;
  dispose: () => void;
}

export function openSessionPanel(
  sessionId: string,
  webUrl: string,
  title: string
): PanelHandle {
  const panel = vscode.window.createWebviewPanel(
    'ultraplan',
    `Ultraplan: ${title}`,
    vscode.ViewColumn.Beside,
    {
      enableScripts: true,
      retainContextWhenHidden: true,
    }
  );
  panel.webview.html = buildHtml(webUrl, sessionId);
  return {
    panel,
    dispose: () => panel.dispose(),
  };
}

function buildHtml(webUrl: string, sessionId: string): string {
  // Iframe attempt — if claude.ai CSP blocks, user can click fallback link.
  const escapedUrl = webUrl.replace(/"/g, '&quot;');
  const escapedId = sessionId.replace(/"/g, '&quot;');
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'self'; frame-src https://claude.ai https://*.claude.ai; style-src 'unsafe-inline'; script-src 'unsafe-inline';">
<style>
  body { margin: 0; padding: 0; font-family: sans-serif; background: #1e1e1e; color: #ddd; height: 100vh; display: flex; flex-direction: column; }
  header { padding: 8px 12px; background: #252526; border-bottom: 1px solid #3c3c3c; font-size: 12px; display: flex; justify-content: space-between; align-items: center; }
  header a { color: #4ea1ff; text-decoration: none; margin-left: 8px; }
  iframe { flex: 1; border: 0; background: #fff; }
  .id { opacity: 0.6; font-family: monospace; }
</style>
</head>
<body>
<header>
  <span>Session <span class="id">${escapedId}</span></span>
  <span>
    <a href="${escapedUrl}" target="_blank">Open in browser</a>
  </span>
</header>
<iframe src="${escapedUrl}" sandbox="allow-same-origin allow-scripts allow-forms allow-popups"></iframe>
</body>
</html>`;
}

export async function openExternalFallback(url: string): Promise<void> {
  await vscode.env.openExternal(vscode.Uri.parse(url));
}
