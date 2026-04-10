import * as vscode from 'vscode';

export async function insertPlanAsNewDoc(planText: string, title: string): Promise<void> {
  const header = `# ${title}\n\n`;
  const content = header + planText + '\n';
  const doc = await vscode.workspace.openTextDocument({
    content,
    language: 'markdown',
  });
  await vscode.window.showTextDocument(doc, { preview: false });
}
