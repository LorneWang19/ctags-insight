import * as vscode from 'vscode';
import { ProjectSettings } from './config';
import { CtagsIndexer } from './indexer';
import {
  CtagsDefinitionProvider,
  CtagsDocumentSymbolProvider,
  CtagsReferenceProvider,
  CtagsWorkspaceSymbolProvider
} from './navigation';
import { InsightWebviewController } from './webview/panel';
import { getLogFile, initLogger, log } from './logger';

let controller: InsightWebviewController | undefined;
let indexer: CtagsIndexer | undefined;
let workspaceReady = false;

function requireWorkspace(): boolean {
  if (workspaceReady && indexer) {
    return true;
  }
  void vscode.window.showInformationMessage('Ctags Insight: 请先打开一个项目文件夹。');
  return false;
}

function setupWorkspace(context: vscode.ExtensionContext): void {
  const folder = vscode.workspace.workspaceFolders?.[0];
  if (!folder || workspaceReady) {
    return;
  }
  workspaceReady = true;
  log('INFO', `setupWorkspace: root=${folder.uri.fsPath}`);
  const settings = new ProjectSettings(folder.uri.fsPath);
  indexer = new CtagsIndexer(context, settings);
  controller?.attachIndexer(indexer);
  context.subscriptions.push(indexer);
  log('INFO', `setupWorkspace: attached indexer, directories=${settings.load().directories.join(', ') || '(none)'}`);

  const selector: vscode.DocumentSelector = { scheme: 'file' };
  context.subscriptions.push(
    vscode.languages.registerDefinitionProvider(selector, new CtagsDefinitionProvider(indexer)),
    vscode.languages.registerReferenceProvider(selector, new CtagsReferenceProvider(indexer)),
    vscode.languages.registerWorkspaceSymbolProvider(new CtagsWorkspaceSymbolProvider(indexer)),
    vscode.languages.registerDocumentSymbolProvider(selector, new CtagsDocumentSymbolProvider(indexer))
  );

  const isInProject = (uri: vscode.Uri): boolean => {
    const dirs = settings.load().directories.map(d => settings.resolve(d).toLowerCase());
    if (dirs.length === 0) {
      return false;
    }
    const filePath = uri.fsPath.toLowerCase();
    return dirs.some(dir => filePath.startsWith(dir.endsWith('\\') || dir.endsWith('/') ? dir : dir + '\\')
      || filePath.startsWith(dir + '/'));
  };

  context.subscriptions.push(
    vscode.workspace.onDidSaveTextDocument(doc => {
      if (isInProject(doc.uri)) {
        indexer?.scheduleAutoSync();
      }
    }),
    vscode.workspace.onDidCreateFiles(e => {
      if (e.files.some(isInProject)) {
        indexer?.scheduleAutoSync();
      }
    }),
    vscode.workspace.onDidDeleteFiles(e => {
      if (e.files.some(isInProject)) {
        indexer?.scheduleAutoSync();
      }
    }),
    vscode.workspace.onDidRenameFiles(e => {
      if (e.files.some(f => isInProject(f.oldUri) || isInProject(f.newUri))) {
        indexer?.scheduleAutoSync();
      }
    }),
    vscode.workspace.onDidChangeConfiguration(e => {
      if (e.affectsConfiguration('ctagsInsight')) {
        indexer?.scheduleAutoSync();
      }
    })
  );

  if (settings.load().directories.length > 0) {
    void indexer.sync('startup');
  }
}

export function activate(context: vscode.ExtensionContext): void {
  try {
    initLogger(context);
    // Always register the view provider so VS Code never shows "no data provider" for the view.
    controller = new InsightWebviewController(context);
    context.subscriptions.push(controller);
    log('INFO', 'activate: webview view provider registered for ctagsInsight.sidebar');

    context.subscriptions.push(
      vscode.commands.registerCommand('ctagsInsight.diagnostics', () => {
        const state = controller?.getState();
        log('INFO', 'diagnostics: ' + JSON.stringify({
          workspaceFolders: (vscode.workspace.workspaceFolders || []).map(f => f.uri.fsPath),
          workspaceReady,
          state,
          sidebarResolved: controller?.isSidebarResolved(),
          logFile: getLogFile()
        }));
        vscode.window.showInformationMessage(
          `Ctags Insight: symbols=${state?.symbolCount ?? 0}, files=${state?.fileCount ?? 0}, viewResolved=${controller?.isSidebarResolved()}. 详见「输出 → Ctags Insight」`
        );
      }),
    vscode.commands.registerCommand('ctagsInsight.sync', () => {
      if (requireWorkspace()) { void controller?.runSync('command'); }
    }),
    vscode.commands.registerCommand('ctagsInsight.rebuild', () => {
      if (requireWorkspace()) { void controller?.runSync('rebuild'); }
    }),
    vscode.commands.registerCommand('ctagsInsight.addDirectory', () => {
      if (requireWorkspace()) { controller?.openAddDirectory(); }
    }),
    vscode.commands.registerCommand('ctagsInsight.openExplorer', async () => {
      await vscode.commands.executeCommand('workbench.view.extension.ctags-insight');
      await vscode.commands.executeCommand('ctagsInsight.sidebar.focus');
    }),
    vscode.commands.registerCommand('ctagsInsight.showOutline', async () => {
      if (!requireWorkspace()) { return; }
      await vscode.commands.executeCommand('workbench.view.extension.ctags-insight');
      controller?.showOutlineTab();
    }),
    vscode.commands.registerCommand('ctagsInsight.quickOpenFile', () => {
      if (indexer) { quickOpenFile(indexer); } else { requireWorkspace(); }
    }),
    vscode.commands.registerCommand('ctagsInsight.quickOpenSymbol', () => {
      if (indexer) { quickOpenSymbol(indexer); } else { requireWorkspace(); }
    }),
    vscode.commands.registerCommand('ctagsInsight.gotoSymbol', (arg: { file: string; line: number; name?: string }) => {
      if (!arg || !arg.file || !indexer) {
        return;
      }
      void vscode.workspace.openTextDocument(indexer.settings.resolve(arg.file)).then(async doc => {
        const editor = await vscode.window.showTextDocument(doc, { preserveFocus: false });
        const line = Math.max(0, Math.min(doc.lineCount - 1, (arg.line || 1) - 1));
        let col = 0;
        let len = 0;
        if (arg.name) {
          const idx = doc.lineAt(line).text.indexOf(arg.name);
          if (idx >= 0) {
            col = idx;
            len = arg.name.length;
          }
        }
        const start = new vscode.Position(line, col);
        const end = new vscode.Position(line, col + len);
        editor.selection = new vscode.Selection(start, end);
        editor.revealRange(new vscode.Range(start, end), vscode.TextEditorRevealType.InCenter);
      });
    }),
      vscode.workspace.onDidChangeWorkspaceFolders(() => {
        setupWorkspace(context);
        controller?.refreshWorkspaceRoots();
      })
    );

    setupWorkspace(context);

    // Some VS Code versions render the view pane before onView activation finishes.
    // Nudging the view once helps VS Code call resolveWebviewView on the registered provider.
    setTimeout(() => {
      if (controller && !controller.isSidebarResolved()) {
        log('WARN', 'sidebar not resolved shortly after activation; requesting view focus');
        void vscode.commands.executeCommand('ctagsInsight.openExplorer').then(
          () => log('INFO', 'focus command finished, resolved=' + controller?.isSidebarResolved()),
          err => log('WARN', 'focus command failed: ' + String(err))
        );
      }
    }, 1500);
  } catch (err) {
    log('ERROR', 'activate failed: ' + (err instanceof Error ? err.stack || err.message : String(err)));
    throw err;
  }
}

/** Ctrl+P-like file picker backed by the in-memory indexed directory list. */
function quickOpenFile(indexer: CtagsIndexer): void {
  const picker = vscode.window.createQuickPick<vscode.QuickPickItem>();
  picker.placeholder = 'Ctags Insight: Go to file in project directories';
  picker.matchOnDescription = false;
  picker.matchOnDetail = false;
  let timer: NodeJS.Timeout | undefined;

  const refresh = (query: string) => {
    const { results } = indexer.searchFiles(query, 200, false);
    picker.items = results.map(file => {
      const slash = file.lastIndexOf('/');
      return {
        label: slash >= 0 ? file.slice(slash + 1) : file,
        description: slash >= 0 ? file.slice(0, slash + 1) : '',
        detail: file
      };
    });
  };

  picker.onDidChangeValue(value => {
    if (timer) { clearTimeout(timer); }
    timer = setTimeout(() => refresh(value), 40);
  });
  picker.onDidAccept(() => {
    const picked = picker.selectedItems[0];
    if (picked?.detail) {
      picker.hide();
      void vscode.commands.executeCommand('ctagsInsight.gotoSymbol', { file: picked.detail, line: 1 });
    }
  });
  picker.onDidHide(() => {
    if (timer) { clearTimeout(timer); }
    picker.dispose();
  });
  refresh('');
  picker.show();
}

/** Ctrl+T-like symbol picker backed by the in-memory ctags index. */
function quickOpenSymbol(indexer: CtagsIndexer): void {
  interface SymbolPickItem extends vscode.QuickPickItem {
    targetFile: string;
    targetLine: number;
    targetName: string;
  }
  const picker = vscode.window.createQuickPick<SymbolPickItem>();
  picker.placeholder = 'Ctags Insight: Go to symbol in project';
  picker.matchOnDescription = false;
  picker.matchOnDetail = false;
  let timer: NodeJS.Timeout | undefined;

  const refresh = (query: string) => {
    const { results } = indexer.searchSymbols({ query, limit: 200 });
    picker.items = results.map(sym => ({
      label: sym.scope ? `${sym.scope}::${sym.name}` : sym.name,
      description: sym.kindName,
      detail: `${sym.file}:${sym.line}`,
      targetFile: sym.file,
      targetLine: sym.line,
      targetName: sym.name
    }));
  };

  picker.onDidChangeValue(value => {
    if (timer) { clearTimeout(timer); }
    timer = setTimeout(() => refresh(value), 40);
  });
  picker.onDidAccept(() => {
    const picked = picker.selectedItems[0];
    if (picked?.targetFile) {
      picker.hide();
      void vscode.commands.executeCommand('ctagsInsight.gotoSymbol', {
        file: picked.targetFile,
        line: picked.targetLine,
        name: picked.targetName
      });
    }
  });
  picker.onDidHide(() => {
    if (timer) { clearTimeout(timer); }
    picker.dispose();
  });
  refresh('');
  picker.show();
}

export function deactivate(): void {
  controller = undefined;
  indexer = undefined;
  workspaceReady = false;
}
