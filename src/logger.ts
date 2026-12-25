import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';

const LOG_FILE = path.join(os.tmpdir(), 'ctags-insight-debug.log');
let channel: vscode.OutputChannel | undefined;

export function initLogger(context: vscode.ExtensionContext): void {
  channel = vscode.window.createOutputChannel('Ctags Insight');
  context.subscriptions.push(channel);
  log('INFO', `activate: vscode=${vscode.version}, folders=${(vscode.workspace.workspaceFolders || []).length}, extension=${context.extension?.id || 'unknown'}`);
}

export function log(level: 'INFO' | 'WARN' | 'ERROR' | 'DEBUG', message: string): void {
  const line = `[${new Date().toISOString()}] [${level}] ${message}`;
  channel?.appendLine(line);
  try {
    fs.appendFileSync(LOG_FILE, line + '\n');
  } catch {
    // ignore file mirror errors
  }
}

export function getLogFile(): string {
  return LOG_FILE;
}
