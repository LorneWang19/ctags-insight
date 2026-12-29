import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { CtagsIndexer } from '../indexer';
import { isExcluded } from '../fallback';
import {
  DirectoryNode,
  SidebarState,
  WebviewInboundMessage,
  WebviewOutboundMessage
} from '../types';
import { addDirectoryHtml, noWorkspaceHtml, sidebarHtml } from './html';
import { log } from '../logger';

function nonce(): string {
  return Math.random().toString(36).slice(2) + Date.now().toString(36);
}

export class InsightWebviewController implements vscode.Disposable {
  private sidebar?: vscode.WebviewView;
  private addDirPanel?: vscode.WebviewPanel;
  private disposables: vscode.Disposable[] = [];

  private indexer!: CtagsIndexer;
  private syncing = false;
  private extraRoots: string[] = [];

  constructor(private readonly context: vscode.ExtensionContext) {
    this.disposables.push(
      vscode.window.registerWebviewViewProvider('ctagsInsight.sidebar', {
        resolveWebviewView: view => this.resolveSidebar(view)
      }),
      vscode.window.onDidChangeActiveTextEditor(() => {
        if (this.sidebar && this.indexer) {
          void this.sendOutline(this.sidebar.webview);
        }
      })
    );
    log('INFO', 'panel: registerWebviewViewProvider(ctagsInsight.sidebar) done');
  }

  isSidebarResolved(): boolean {
    return !!this.sidebar;
  }

  /** Bind the indexer once a workspace folder is available. */
  attachIndexer(indexer: CtagsIndexer): void {
    this.indexer = indexer;
    this.disposables.push(indexer.onDidUpdate(() => this.broadcastState()));
    if (this.sidebar) {
      log('INFO', 'panel: attachIndexer refreshing already-resolved sidebar');
      this.sidebar.webview.html = sidebarHtml(this.sidebar.webview, nonce());
      this.post(this.sidebar.webview, { type: 'state', state: this.getState() });
      void this.sendOutline(this.sidebar.webview);
    } else {
      log('INFO', 'panel: attachIndexer, sidebar not resolved yet');
    }
  }

  dispose(): void {
    this.disposables.forEach(d => d.dispose());
    this.disposables = [];
    this.addDirPanel?.dispose();
  }

  getState(syncing = this.syncing): SidebarState {
    const config = vscode.workspace.getConfiguration('ctagsInsight');
    const folders = vscode.workspace.workspaceFolders || [];
    const workspaceFile = vscode.workspace.workspaceFile;
    const workspaceName = workspaceFile
      ? path.basename(workspaceFile.fsPath, path.extname(workspaceFile.fsPath))
      : folders.length > 1
        ? `${folders[0].name} (+${folders.length - 1})`
        : (folders[0]?.name || 'Workspace');
    if (!this.indexer) {
      return {
        symbolCount: 0, fileCount: 0, directoryCount: 0, engine: 'none',
        syncedDirectories: [], directories: [], excludePatterns: [],
        ctagsPathSetting: '', autoSync: config.get<boolean>('autoSync', true),
        workspaceName, syncing
      };
    }
    const stats = this.indexer.getStats();
    const cfg = this.indexer.settings.load();
    return {
      ...stats,
      directories: cfg.directories,
      excludePatterns: Array.from(new Set([...this.indexer.settings.excludePatterns, ...(cfg.excludePatterns || [])])),
      ctagsPathSetting: this.indexer.settings.ctagsPathSetting,
      autoSync: config.get<boolean>('autoSync', true),
      workspaceName,
      syncing
    };
  }

  private resolveSidebar(view: vscode.WebviewView): void {
    this.sidebar = view;
    log('INFO', `panel: resolveWebviewView called, indexer=${!!this.indexer}, visible=${view.visible}`);
    view.webview.options = { enableScripts: true };
    const html = this.indexer
      ? sidebarHtml(view.webview, nonce())
      : noWorkspaceHtml(view.webview, nonce());
    view.webview.html = html;
    log('INFO', `panel: sidebar html set, length=${html.length}`);
    view.onDidDispose(() => {
      log('INFO', 'panel: sidebar disposed');
      this.sidebar = undefined;
    }, undefined, this.disposables);
    view.webview.onDidReceiveMessage(
      msg => {
        log('DEBUG', `webview -> host: ${(msg as WebviewInboundMessage).type}`);
        void this.handleMessage(msg as WebviewInboundMessage, view.webview);
      },
      undefined,
      this.disposables
    );
    if (this.indexer) {
      this.post(view.webview, { type: 'state', state: this.getState() });
      void this.sendOutline(view.webview);
    }
  }

  /** Refresh root nodes when workspace folders change. */
  refreshWorkspaceRoots(): void {
    if (!this.indexer) {
      return;
    }
    if (this.addDirPanel) {
      this.post(this.addDirPanel.webview, {
        type: 'directoryNodes',
        path: '__root__',
        nodes: this.getRootNodes()
      });
    }
    this.broadcastState();
  }

  private isUnderWorkspaceRoot(abs: string): boolean {
    const normalized = abs.replace(/\\/g, '/').toLowerCase().replace(/\/$/, '');
    return (vscode.workspace.workspaceFolders || []).some(f => {
      const root = f.uri.fsPath.replace(/\\/g, '/').toLowerCase().replace(/\/$/, '');
      return normalized === root || normalized.startsWith(root + '/');
    });
  }

  /** All workspace roots plus external directories in the project. */
  getRootNodes(): DirectoryNode[] {
    const cfg = this.indexer.settings.load();
    const projectDirs = cfg.directories.map(d => this.indexer.settings.normalizeDirectory(d).toLowerCase());
    const folders = vscode.workspace.workspaceFolders || [];
    const primary = path.resolve(this.indexer.settings.workspaceRoot).toLowerCase();
    const seen = new Set<string>();
    const nodes: DirectoryNode[] = [];
    const pushNode = (abs: string, name: string, rel: string): void => {
      const key = abs.replace(/\\/g, '/').toLowerCase().replace(/\/$/, '');
      if (seen.has(key)) {
        return;
      }
      seen.add(key);
      const lower = rel.toLowerCase();
      nodes.push({
        path: abs.replace(/\\/g, '/'),
        name,
        relative: rel,
        isDirectory: true,
        isRoot: true,
        inProject: projectDirs.includes(lower),
        hasProjectDescendant: projectDirs.some(d =>
          d !== lower && (lower === '.' || d.startsWith(lower + '/')))
      });
    };

    for (let i = 0; i < folders.length; i++) {
      const abs = folders[i].uri.fsPath;
      const rel = i === 0 || path.resolve(abs).toLowerCase() === primary
        ? '.'
        : this.indexer.settings.normalizeDirectory(abs);
      pushNode(abs, folders[i].name, rel);
    }
    for (const d of cfg.directories) {
      const abs = this.indexer.settings.resolve(d);
      if (!this.isUnderWorkspaceRoot(abs)) {
        pushNode(abs, path.basename(abs), this.indexer.settings.normalizeDirectory(abs));
      }
    }
    for (const abs of this.extraRoots) {
      if (!this.isUnderWorkspaceRoot(abs)) {
        pushNode(abs, path.basename(abs), this.indexer.settings.normalizeDirectory(abs));
      }
    }
    return nodes;
  }

  openAddDirectory(): void {
    if (!this.indexer) {
      void vscode.window.showInformationMessage('Ctags Insight: 请先打开一个项目文件夹。');
      return;
    }
    if (this.addDirPanel) {
      this.addDirPanel.reveal(vscode.ViewColumn.One);
      this.post(this.addDirPanel.webview, { type: 'state', state: this.getState() });
      this.post(this.addDirPanel.webview, {
        type: 'directoryNodes',
        path: '__root__',
        nodes: this.getRootNodes()
      });
      return;
    }
    const panel = vscode.window.createWebviewPanel(
      'ctagsInsight.addDirectory',
      'Ctags Insight - Add Directory',
      vscode.ViewColumn.One,
      {
        enableScripts: true,
        retainContextWhenHidden: true,
        localResourceRoots: (vscode.workspace.workspaceFolders || []).map(f => f.uri)
      }
    );
    this.addDirPanel = panel;
    panel.webview.html = addDirectoryHtml(panel.webview, nonce());
    panel.onDidDispose(() => { this.addDirPanel = undefined; }, undefined, this.disposables);
    panel.webview.onDidReceiveMessage(
      msg => void this.handleMessage(msg as WebviewInboundMessage, panel.webview),
      undefined,
      this.disposables
    );
    this.post(panel.webview, { type: 'state', state: this.getState() });
    this.post(panel.webview, {
      type: 'directoryNodes',
      path: '__root__',
      nodes: this.getRootNodes()
    });
  }

  broadcastState(): void {
    if (!this.indexer) {
      return;
    }
    const state = this.getState();
    if (this.sidebar) {
      this.post(this.sidebar.webview, { type: 'state', state });
      void this.sendOutline(this.sidebar.webview);
    }
    if (this.addDirPanel) {
      this.post(this.addDirPanel.webview, { type: 'state', state });
    }
  }

  /** Switch the sidebar to the Outline tab and refresh it. */
  showOutlineTab(): void {
    if (!this.sidebar) {
      return;
    }
    this.post(this.sidebar.webview, { type: 'switchTab', tab: 'outline' });
    void this.sendOutline(this.sidebar.webview);
  }

  private async sendOutline(webview: vscode.Webview): Promise<void> {
    if (!this.indexer) {
      return;
    }
    const editor = vscode.window.activeTextEditor;
    if (!editor || editor.document.uri.scheme !== 'file') {
      this.post(webview, { type: 'outlineResults', file: '', symbols: [], source: 'index', total: 0 });
      return;
    }
    const result = await this.indexer.getOutlineForDocument(editor.document);
    this.post(webview, {
      type: 'outlineResults',
      file: result.file,
      symbols: result.symbols,
      source: result.source,
      total: result.symbols.length
    });
  }

  private post(webview: vscode.Webview, message: WebviewOutboundMessage): void {
    void webview.postMessage(message);
  }

  private getDirectoryNodes(absDir: string, _requestPath: string): DirectoryNode[] {
    const cfg = this.indexer.settings.load();
    const projectDirs = cfg.directories.map(d => this.indexer.settings.normalizeDirectory(d).toLowerCase());
    const excludes = Array.from(new Set([...this.indexer.settings.excludePatterns, ...(cfg.excludePatterns || [])]));
    const root = this.indexer.settings.workspaceRoot;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(absDir, { withFileTypes: true });
    } catch {
      return [];
    }
    return entries
      .filter(e => e.isDirectory() && !e.name.startsWith('.'))
      .filter(e => {
        const rel = path.relative(root, path.join(absDir, e.name)).replace(/\\/g, '/');
        return !isExcluded(rel, excludes);
      })
      .sort((a, b) => a.name.localeCompare(b.name))
      .map(e => {
        const abs = path.join(absDir, e.name);
        const relative = this.indexer.settings.normalizeDirectory(abs);
        const lower = relative.toLowerCase();
        return {
          path: abs.replace(/\\/g, '/'),
          name: e.name,
          relative,
          isDirectory: true,
          inProject: projectDirs.includes(lower),
          hasProjectDescendant: projectDirs.some(d =>
            d !== lower && d.startsWith(lower + '/'))
        };
      });
  }

  private async handleMessage(msg: WebviewInboundMessage, webview: vscode.Webview): Promise<void> {
    if (!this.indexer) {
      if (msg.type === 'openSettings') {
        await vscode.commands.executeCommand('workbench.action.openSettings', 'ctagsInsight');
      }
      return;
    }
    try {
      switch (msg.type) {
        case 'ready':
        case 'getState':
          this.post(webview, { type: 'state', state: this.getState() });
          void this.sendOutline(webview);
          break;
        case 'getOutline':
          await this.sendOutline(webview);
          break;
        case 'switchTab':
          if (this.sidebar) {
            this.post(this.sidebar.webview, { type: 'switchTab', tab: msg.tab });
          }
          break;
        case 'searchSymbols': {
          const { results, truncated } = this.indexer.searchSymbols({
            query: msg.query,
            limit: msg.limit,
            kindFilter: msg.kindFilter,
            caseSensitive: msg.caseSensitive
          });
          this.post(webview, { type: 'symbolResults', results, query: msg.query, truncated });
          break;
        }
        case 'searchFiles': {
          const { results, truncated } = this.indexer.searchFiles(msg.query, msg.limit, msg.caseSensitive);
          this.post(webview, { type: 'fileResults', results, query: msg.query, truncated });
          break;
        }
        case 'gotoSymbol':
          await this.jumpToFile(msg.file, msg.line, msg.name);
          break;
        case 'openFile':
          await this.jumpToFile(msg.file, 1);
          break;
        case 'addDirectory':
          this.openAddDirectory();
          break;
        case 'removeDirectory':
          await this.updateDirectories(
            this.indexer.settings.load().directories.filter(d =>
              this.indexer.settings.normalizeDirectory(d) !== msg.directory),
            'Removed ' + msg.directory
          );
          break;
        case 'confirmAddDirectories':
          await this.updateDirectories(msg.directories, 'Project directories updated');
          this.addDirPanel?.dispose();
          this.addDirPanel = undefined;
          break;
        case 'sync':
          await this.runSync('manual');
          break;
        case 'rebuild':
          await this.runSync('rebuild');
          break;
        case 'openSettings':
          await vscode.commands.executeCommand('workbench.action.openSettings', 'ctagsInsight');
          break;
        case 'browseDirectories': {
          const picked = await vscode.window.showOpenDialog({
            canSelectFiles: false,
            canSelectFolders: true,
            canSelectMany: true,
            openLabel: 'Add Directory',
            defaultUri: vscode.Uri.file(this.indexer.settings.workspaceRoot)
          });
          if (picked && picked.length > 0) {
            const paths = picked.map(u => u.fsPath.replace(/\\/g, '/'));
            for (const p of paths) {
              if (!this.extraRoots.some(r => r.toLowerCase() === p.toLowerCase())) {
                this.extraRoots.push(p);
              }
            }
            this.post(webview, {
              type: 'addRoots',
              nodes: this.getRootNodes(),
              selected: paths.map(p => this.indexer.settings.normalizeDirectory(p))
            });
          }
          break;
        }
        case 'requestNodes': {
          const reqPath = msg.path || '__root__';
          if (reqPath === '__root__') {
            this.post(webview, {
              type: 'directoryNodes',
              path: '__root__',
              nodes: this.getRootNodes()
            });
            break;
          }
          const abs = this.indexer.settings.resolve(reqPath);
          this.post(webview, {
            type: 'directoryNodes',
            path: reqPath,
            nodes: fs.existsSync(abs) && fs.statSync(abs).isDirectory()
              ? this.getDirectoryNodes(abs, reqPath)
              : []
          });
          break;
        }
        case 'closeAddDirectory':
          this.addDirPanel?.dispose();
          this.addDirPanel = undefined;
          break;
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      log('ERROR', `handleMessage(${msg.type}) failed: ${err instanceof Error ? err.stack || message : message}`);
      this.post(webview, { type: 'error', message });
      void vscode.window.showErrorMessage('Ctags Insight: ' + message);
    }
  }

  async runSync(reason = 'manual'): Promise<void> {
    if (!this.indexer) {
      void vscode.window.showInformationMessage('Ctags Insight: 请先打开一个项目文件夹。');
      return;
    }
    log('INFO', `runSync start (${reason})`);
    this.syncing = true;
    this.broadcastState();
    this.postToSidebar({ type: 'status', text: '正在同步项目...', busy: true });
    let lastPercent = -1;
    try {
      await vscode.window.withProgress(
        {
          location: vscode.ProgressLocation.Notification,
          title: reason === 'rebuild' ? 'Ctags Insight: 正在重建索引' : 'Ctags Insight: 正在同步项目',
          cancellable: false
        },
        async progress => {
          progress.report({ increment: 0, message: '准备中...' });
          const stats = await this.indexer!.sync(reason, p => {
            const pct = Math.max(0, Math.min(100, p.percentage));
            const delta = lastPercent < 0 ? pct : Math.max(0, pct - lastPercent);
            lastPercent = pct;
            const fileText = p.currentFile ? ' · ' + p.currentFile : '';
            const count = p.totalFiles > 0 ? ` (${p.processedFiles}/${p.totalFiles})` : '';
            progress.report({
              increment: delta,
              message: `${p.message}${count}${fileText}`
            });
            this.postToSidebar({
              type: 'status',
              text: `${p.message}${pct}%${fileText}`,
              busy: true
            });
          });
          if (lastPercent < 100) {
            progress.report({ increment: 100 - lastPercent, message: '同步完成' });
          }
          log('INFO', `runSync done (${reason}): symbols=${stats.symbolCount}, files=${stats.fileCount}, dirs=${stats.syncedDirectories.length}, engine=${stats.engine}, error=${stats.error || '-'}`);
          this.postToSidebar({
            type: 'status',
            text: stats.syncedDirectories.length
              ? `${stats.symbolCount} symbols · ${stats.fileCount} files`
              : 'Add a directory to begin',
            busy: false
          });
          if (stats.error) {
            void vscode.window.showWarningMessage('Ctags Insight: ' + stats.error);
          }
        }
      );
    } finally {
      this.syncing = false;
      this.broadcastState();
    }
  }

  private postToSidebar(message: WebviewOutboundMessage): void {
    if (this.sidebar) {
      this.post(this.sidebar.webview, message);
    }
  }

  private async updateDirectories(directories: string[], label: string): Promise<void> {
    const cfg = this.indexer.settings.load();
    const normalized = Array.from(new Set(directories.map(d => this.indexer.settings.normalizeDirectory(d))))
      .sort((a, b) => a.localeCompare(b));
    cfg.directories = normalized;
    await this.indexer.settings.save(cfg);
    this.broadcastState();
    await this.runSync(label);
  }

  private async jumpToFile(relativeFile: string, line: number, name?: string): Promise<void> {
    const uri = this.indexer.fileUri(relativeFile);
    if (!uri) {
      void vscode.window.showWarningMessage('Ctags Insight: File not found: ' + relativeFile);
      return;
    }
    const doc = await vscode.workspace.openTextDocument(uri);
    const editor = await vscode.window.showTextDocument(doc, { preserveFocus: false });
    const lineIndex = Math.max(0, Math.min(doc.lineCount - 1, line - 1));
    let character = 0;
    let length = 0;
    if (name) {
      const text = doc.lineAt(lineIndex).text;
      const idx = text.indexOf(name);
      if (idx >= 0) {
        character = idx;
        length = name.length;
      }
    }
    const start = new vscode.Position(lineIndex, character);
    const end = new vscode.Position(lineIndex, character + length);
    editor.selection = new vscode.Selection(start, end);
    editor.revealRange(new vscode.Range(start, end), vscode.TextEditorRevealType.InCenter);
  }
}
