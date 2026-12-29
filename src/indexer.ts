import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { ProjectSettings } from './config';
import { detectCtags, parseTagsContent, runCtags, tagLineFile, toRelativePath, CtagsInfo } from './ctags';
import { fallbackScan, isExcluded, globToRegExp, scanFileContent } from './fallback';
import { IndexStats, SearchOptions, SyncProgress, SyncProgressListener, TagSymbol } from './types';
import { log } from './logger';

const TEXT_EXTENSIONS = new Set([
  '.c', '.cc', '.cpp', '.cxx', '.h', '.hh', '.hpp', '.hxx', '.inl', '.ipp',
  '.java', '.cs', '.js', '.jsx', '.mjs', '.cjs', '.ts', '.tsx', '.m', '.mm',
  '.swift', '.go', '.rs', '.py', '.rb', '.php', '.kt', '.kts', '.scala',
  '.sql', '.lua', '.sh', '.bat', '.ps1', '.pl', '.r', '.dart', '.vue',
  '.svelte', '.html', '.htm', '.css', '.scss', '.less', '.json', '.xml',
  '.yaml', '.yml', '.toml', '.ini', '.cfg', '.conf', '.md', '.txt', '.cmake',
  '.makefile', '.gradle', '.proto', '.idl', '.asm', '.s', '.v', '.sv', '.vhd'
]);

const KIND_PRIORITY: Record<string, number> = {
  f: 0, m: 1, c: 2, s: 3, i: 4, g: 5, e: 6, t: 7, d: 8, v: 9, n: 10, p: 20
};

export class CtagsIndexer implements vscode.Disposable {
  private readonly _onDidUpdate = new vscode.EventEmitter<IndexStats>();
  public readonly onDidUpdate = this._onDidUpdate.event;

  private symbolsByName = new Map<string, TagSymbol[]>();
  private symbolsByLower = new Map<string, TagSymbol[]>();
  private symbolsByFile = new Map<string, TagSymbol[]>();
  private files: string[] = [];
  private stats: IndexStats = {
    symbolCount: 0,
    fileCount: 0,
    directoryCount: 0,
    engine: 'none',
    syncedDirectories: []
  };
  private ctagsInfo?: CtagsInfo;
  private syncPromise?: Promise<IndexStats>;
  private syncTimer?: NodeJS.Timeout;
  private disposed = false;

  constructor(
    private readonly context: vscode.ExtensionContext,
    public readonly settings: ProjectSettings
  ) {}

  dispose(): void {
    this.disposed = true;
    if (this.syncTimer) {
      clearTimeout(this.syncTimer);
    }
    this._onDidUpdate.dispose();
  }

  getStats(): IndexStats {
    return { ...this.stats, syncedDirectories: [...this.stats.syncedDirectories] };
  }

  getFiles(): string[] {
    return this.files;
  }

  getSymbolsForFile(relativeFile: string): TagSymbol[] {
    return this.symbolsByFile.get(relativeFile.replace(/\\/g, '/')) || [];
  }

  /** Symbols for the current editor's file outline, from the index or on-demand scan. */
  async getOutlineForDocument(
    document: vscode.TextDocument
  ): Promise<{ file: string; symbols: TagSymbol[]; source: 'index' | 'ondemand' }> {
    const abs = document.uri.fsPath;
    const rel = this.settings.normalizeDirectory(abs);
    const indexed = this.getSymbolsForFile(rel);
    if (indexed.length > 0) {
      return { file: rel, symbols: dedupeOutline(indexed), source: 'index' };
    }

    let symbols: TagSymbol[] = [];
    const config = vscode.workspace.getConfiguration('ctagsInsight');
    const ctags = await detectCtags(this.settings.ctagsPathSetting);
    if (ctags && fs.existsSync(abs)) {
      try {
        const storageDir = path.join(this.context.globalStorageUri.fsPath, 'tags');
        await fs.promises.mkdir(storageDir, { recursive: true });
        const tagsFile = path.join(storageDir, `outline-${this.hashDirs([abs])}.tags`);
        await runCtags(ctags.path, [abs], tagsFile, [], this.settings.workspaceRoot);
        const content = await fs.promises.readFile(tagsFile, 'utf8');
        symbols = parseTagsContent(content, this.settings.workspaceRoot).filter(s => s.kind !== 'F');
      } catch (err) {
        console.error('[Ctags Insight] on-demand outline scan failed:', err);
      }
    }
    if (symbols.length === 0 && config.get<boolean>('fallbackScanner', true) && fs.existsSync(abs)) {
      try {
        const content = await fs.promises.readFile(abs, 'utf8');
        symbols = scanFileContent(content, rel);
      } catch {
        // unreadable file
      }
    }
    return { file: rel, symbols: dedupeOutline(symbols), source: 'ondemand' };
  }

  getCtagsInfo(): CtagsInfo | undefined {
    return this.ctagsInfo;
  }

  /** Schedule a debounced sync (used by auto-sync file watchers). */
  scheduleAutoSync(): void {
    const config = vscode.workspace.getConfiguration('ctagsInsight');
    if (!config.get<boolean>('autoSync', true)) {
      return;
    }
    if (this.syncTimer) {
      clearTimeout(this.syncTimer);
    }
    const delay = Math.max(200, config.get<number>('autoSyncDelay', 1200));
    this.syncTimer = setTimeout(() => {
      this.syncTimer = undefined;
      void this.sync();
    }, delay);
  }

  /** Rebuild the symbol index from the configured directories. */
  sync(reason?: string, onProgress?: SyncProgressListener): Promise<IndexStats> {
    if (this.syncPromise) {
      return this.syncPromise;
    }
    this.syncPromise = this.doSync(reason, onProgress).finally(() => {
      this.syncPromise = undefined;
    });
    return this.syncPromise;
  }

  private async doSync(reason?: string, onProgress?: SyncProgressListener): Promise<IndexStats> {
    log('INFO', `sync start (${reason || 'auto'})`);
    let totalFiles = 0;
    let seenFiles = 0;
    let symbolsSeen = 0;
    let lastReport = 0;
    let lastFile = '';
    const report = (
      phase: SyncProgress['phase'],
      currentFile?: string,
      force = false
    ): void => {
      if (!onProgress) {
        return;
      }
      const now = Date.now();
      if (!force && currentFile === lastFile && now - lastReport < 100) {
        return;
      }
      lastReport = now;
      lastFile = currentFile || '';
      const ratio = totalFiles > 0 ? Math.min(1, seenFiles / totalFiles) : 0;
      const percentage = phase === 'scanning'
        ? Math.min(10, Math.round(ratio * 10))
        : phase === 'indexing'
          ? Math.round(10 + ratio * 85)
          : 100;
      onProgress({
        phase,
        message: phase === 'scanning'
          ? '正在扫描项目文件'
          : phase === 'indexing'
            ? '正在建立符号索引'
            : '正在完成同步',
        currentFile,
        processedFiles: seenFiles,
        totalFiles,
        symbols: symbolsSeen,
        percentage
      });
    };

    const cfg = this.settings.load();
    const directories = cfg.directories.map(d => this.settings.normalizeDirectory(d));
    const excludes = Array.from(new Set([...this.settings.excludePatterns, ...(cfg.excludePatterns || [])]));
    const absDirectories = Array.from(new Set(directories.map(d => this.settings.resolve(d))))
      .filter(d => fs.existsSync(d));

    const nextStats: IndexStats = {
      symbolCount: 0,
      fileCount: 0,
      directoryCount: directories.length,
      engine: 'none',
      syncedDirectories: directories,
      lastSync: new Date().toISOString()
    };

    if (absDirectories.length === 0) {
      this.replaceSymbols([]);
      this.files = [];
      this.stats = nextStats;
      report('finalizing', undefined, true);
      this._onDidUpdate.fire(this.stats);
      return this.stats;
    }

    // Collect file list first (Source Insight-like project files)
    this.files = this.scanFiles(absDirectories, excludes, file => {
      seenFiles++;
      report('scanning', file);
    });
    totalFiles = this.files.length;
    seenFiles = 0;
    lastFile = '';
    nextStats.fileCount = totalFiles;
    report('indexing', undefined, true);

    let symbols: TagSymbol[] = [];
    const config = vscode.workspace.getConfiguration('ctagsInsight');
    const preferred = cfg.ctagsPath || config.get<string>('ctagsPath', '');
    const ctags = await detectCtags(preferred);

    if (ctags) {
      this.ctagsInfo = ctags;
      nextStats.engine = 'ctags';
      nextStats.ctagsPath = ctags.path;
      nextStats.ctagsVersion = ctags.version;
      try {
        const storageDir = path.join(this.context.globalStorageUri.fsPath, 'tags');
        await fs.promises.mkdir(storageDir, { recursive: true });
        const tagsFile = path.join(storageDir, `project-${this.hashDirs(absDirectories)}.tags`);
        const ctagsArgs = [
          ...this.settings.extraCtagsArgs,
          ...excludes.map(p => `--exclude=${ctagsExcludePattern(p)}`)
        ];
        const relDirectories = Array.from(new Set(directories.map(d => d.replace(/\\/g, '/'))));
        const trackedFiles = new Set<string>();
        const streamed = await runCtags(
          ctags.path, relDirectories, tagsFile, ctagsArgs,
          this.settings.workspaceRoot,
          line => {
            symbolsSeen++;
            const rawFile = tagLineFile(line);
            if (!rawFile) {
              return;
            }
            const file = toRelativePath(rawFile, this.settings.workspaceRoot);
            if (!trackedFiles.has(file)) {
              trackedFiles.add(file);
              seenFiles++;
            }
            report('indexing', file);
          }
        );
        symbols = parseTagsContent(streamed.stdout, this.settings.workspaceRoot);
        // Drop file-name pseudo tags and files that are excluded (ctags -R may still traverse them)
        symbols = symbols.filter(s => s.kind !== 'F' && !isExcluded(s.file, excludes));
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        nextStats.error = `ctags 执行失败: ${msg}`;
        console.error('[Ctags Insight]', nextStats.error);
        if (config.get<boolean>('fallbackScanner', true)) {
          seenFiles = 0;
          symbols = fallbackScan(absDirectories, excludes, this.settings.workspaceRoot, file => {
            seenFiles++;
            report('indexing', file);
          });
          nextStats.engine = 'fallback';
          nextStats.error = `ctags 执行失败，已切换内置扫描器: ${msg}`;
        }
      }
    } else if (config.get<boolean>('fallbackScanner', true)) {
      nextStats.engine = 'fallback';
      nextStats.error = '未检测到 ctags，已使用内置轻量扫描器（安装 Universal Ctags 可获得完整符号索引）';
      symbols = fallbackScan(absDirectories, excludes, this.settings.workspaceRoot, file => {
        seenFiles++;
        report('indexing', file);
      });
    } else {
      nextStats.error = '未检测到 ctags，请安装 Universal Ctags 或配置 ctagsInsight.ctagsPath';
    }

    report('finalizing', undefined, true);
    this.replaceSymbols(symbols);
    nextStats.symbolCount = symbols.length;
    nextStats.fileCount = this.files.length;
    this.stats = nextStats;
    cfg.lastSync = nextStats.lastSync;
    if (!this.disposed) {
      await this.settings.save(cfg);
      this._onDidUpdate.fire(this.stats);
    }
    if (reason) {
      console.log(`[Ctags Insight] sync (${reason}): ${symbols.length} symbols, ${this.files.length} files`);
    }
    log('INFO', `sync done (${reason || 'auto'}): symbols=${symbols.length}, files=${this.files.length}, engine=${nextStats.engine}, dirs=${directories.join(',') || '(none)'}${nextStats.error ? ', error=' + nextStats.error : ''}`);
    return this.stats;
  }

  private replaceSymbols(symbols: TagSymbol[]): void {
    this.symbolsByName.clear();
    this.symbolsByLower.clear();
    this.symbolsByFile.clear();
    for (const sym of symbols) {
      if (!sym.file) {
        continue;
      }
      addToMap(this.symbolsByName, sym.name, sym);
      addToMap(this.symbolsByLower, sym.name.toLowerCase(), sym);
      addToMap(this.symbolsByFile, sym.file, sym);
    }
  }

  private scanFiles(
    absDirectories: string[],
    excludes: string[],
    onFile?: (file: string) => void
  ): string[] {
    const result = new Set<string>();
    const visited = new Set<string>();
    const queue = [...absDirectories];
    const root = this.settings.workspaceRoot;

    while (queue.length > 0) {
      const dir = queue.shift()!;
      const key = dir.toLowerCase();
      if (visited.has(key)) {
        continue;
      }
      visited.add(key);
      let entries: fs.Dirent[];
      try {
        entries = fs.readdirSync(dir, { withFileTypes: true });
      } catch {
        continue;
      }
      for (const entry of entries) {
        if (entry.name.startsWith('.')) {
          continue;
        }
        const abs = path.join(dir, entry.name);
        const rel = path.relative(root, abs).replace(/\\/g, '/');
        if (isExcluded(rel, excludes)) {
          continue;
        }
        if (entry.isDirectory()) {
          queue.push(abs);
        } else if (entry.isFile()) {
          result.add(rel);
          if (onFile) { onFile(rel); }
        }
      }
    }
    return Array.from(result).sort((a, b) => a.localeCompare(b));
  }

  private hashDirs(dirs: string[]): string {
    let hash = 2166136261;
    const text = dirs.join('|').toLowerCase();
    for (let i = 0; i < text.length; i++) {
      hash ^= text.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    return (hash >>> 0).toString(36);
  }

  /** Exact-name lookup used by Go To Definition. */
  findDefinitions(word: string, currentFile?: string): TagSymbol[] {
    if (!word) {
      return [];
    }
    const candidates = [
      ...(this.symbolsByName.get(word) || []),
      ...(this.symbolsByLower.get(word.toLowerCase()) || [])
    ];
    return this.rankCandidates(dedupeSymbols(candidates), currentFile);
  }

  private rankCandidates(symbols: TagSymbol[], currentFile?: string): TagSymbol[] {
    const cur = currentFile?.replace(/\\/g, '/');
    return symbols.sort((a, b) => {
      const aExact = a.name === b.name ? 0 : 1;
      if (aExact !== 0) {
        return aExact;
      }
      const aCur = cur && a.file === cur ? 0 : 1;
      const bCur = cur && b.file === cur ? 0 : 1;
      if (aCur !== bCur) {
        return aCur - bCur;
      }
      const aDef = a.isDefinition ? 0 : 1;
      const bDef = b.isDefinition ? 0 : 1;
      if (aDef !== bDef) {
        return aDef - bDef;
      }
      const aPri = KIND_PRIORITY[a.kind] ?? 15;
      const bPri = KIND_PRIORITY[b.kind] ?? 15;
      if (aPri !== bPri) {
        return aPri - bPri;
      }
      return a.file.localeCompare(b.file) || a.line - b.line;
    });
  }

  /** Search symbols with substring / wildcard matching (Source Insight style). */
  searchSymbols(options: SearchOptions): { results: TagSymbol[]; truncated: boolean } {
    const limit = options.limit || 300;
    const query = options.query.trim();
    const caseSensitive = options.caseSensitive ?? false;
    const kindFilter = options.kindFilter || '';
    const all = Array.from(this.symbolsByName.values()).flat();

    if (!query && !kindFilter) {
      const sorted = all.sort((a, b) => a.name.localeCompare(b.name) || a.file.localeCompare(b.file));
      return { results: sorted.slice(0, limit), truncated: sorted.length > limit };
    }

    const hasWildcard = /[*?]/.test(query);
    const rx = hasWildcard
      ? new RegExp('^' + wildcardToRegex(query) + '$', caseSensitive ? '' : 'i')
      : undefined;
    const needle = caseSensitive ? query : query.toLowerCase();
    const scored: Array<{ score: number; sym: TagSymbol }> = [];

    for (const sym of all) {
      if (kindFilter && sym.kindName !== kindFilter && sym.kind !== kindFilter) {
        continue;
      }
      const name = sym.name;
      const cmpName = caseSensitive ? name : name.toLowerCase();
      let score = -1;
      if (rx) {
        score = rx.test(name) ? 20 : -1;
      } else if (!needle) {
        score = 10;
      } else if (cmpName === needle) {
        score = 100;
      } else if (cmpName.startsWith(needle)) {
        score = 60 - Math.min(cmpName.length - needle.length, 30);
      } else if (cmpName.includes(needle)) {
        score = 30 - Math.min(cmpName.indexOf(needle), 20);
      } else if (sym.scope && (caseSensitive ? sym.scope : sym.scope.toLowerCase()).includes(needle)) {
        score = 10;
      }
      if (score >= 0) {
        if (sym.isDefinition) { score += 3; }
        scored.push({ score, sym });
      }
    }

    scored.sort((a, b) => b.score - a.score || a.sym.name.localeCompare(b.sym.name)
      || a.sym.file.localeCompare(b.sym.file) || a.sym.line - b.sym.line);
    return {
      results: scored.slice(0, limit).map(s => s.sym),
      truncated: scored.length > limit
    };
  }

  /** Search project files by name or path. */
  searchFiles(query: string, limit = 300, caseSensitive = false): { results: string[]; truncated: boolean } {
    const q = query.trim();
    const hasWildcard = /[*?]/.test(q);
    const rx = hasWildcard
      ? new RegExp(wildcardToRegex(q), caseSensitive ? '' : 'i')
      : undefined;
    const needle = caseSensitive ? q : q.toLowerCase();
    const scored: Array<{ score: number; file: string }> = [];

    for (const file of this.files) {
      const base = path.basename(file);
      const cmpBase = caseSensitive ? base : base.toLowerCase();
      const cmpFull = caseSensitive ? file : file.toLowerCase();
      let score = -1;
      if (rx) {
        score = rx.test(base) || rx.test(file) ? 20 : -1;
      } else if (!needle) {
        score = 1;
      } else if (cmpBase === needle) {
        score = 100;
      } else if (cmpBase.startsWith(needle)) {
        score = 60;
      } else if (cmpBase.includes(needle)) {
        score = 40;
      } else if (cmpFull.includes(needle)) {
        score = 20;
      }
      if (score >= 0) {
        scored.push({ score, file });
      }
    }
    scored.sort((a, b) => b.score - a.score || a.file.localeCompare(b.file));
    return {
      results: scored.slice(0, limit).map(s => s.file),
      truncated: scored.length > limit
    };
  }

  /** Convert a relative file path to a VS Code Location for a symbol. */
  toLocation(sym: TagSymbol): vscode.Location | undefined {
    const uri = this.fileUri(sym.file);
    if (!uri) {
      return undefined;
    }
    const line = Math.max(0, sym.line - 1);
    return new vscode.Location(uri, new vscode.Position(line, 0));
  }

  fileUri(relativeFile: string): vscode.Uri | undefined {
    const cleaned = relativeFile.replace(/\\/g, '/');
    const abs = path.isAbsolute(cleaned)
      ? cleaned
      : path.resolve(this.settings.workspaceRoot, cleaned);
    if (!fs.existsSync(abs)) {
      return undefined;
    }
    return vscode.Uri.file(abs);
  }

  /** Full-text reference lookup inside indexed project files. */
  findTextReferences(word: string, maxFiles = 800, maxHits = 300): vscode.Location[] {
    if (!word) {
      return [];
    }
    const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const rx = new RegExp(`(?<![\\w$])${escaped}(?![\\w$])`, 'g');
    const out: vscode.Location[] = [];
    let scanned = 0;

    for (const file of this.files) {
      if (scanned >= maxFiles || out.length >= maxHits) {
        break;
      }
      if (!TEXT_EXTENSIONS.has(path.extname(file).toLowerCase())) {
        continue;
      }
      scanned++;
      const uri = this.fileUri(file);
      if (!uri) {
        continue;
      }
      let content: string;
      try {
        content = fs.readFileSync(uri.fsPath, 'utf8');
      } catch {
        continue;
      }
      const lines = content.split(/\r?\n/);
      for (let i = 0; i < lines.length; i++) {
        rx.lastIndex = 0;
        let match: RegExpExecArray | null;
        while ((match = rx.exec(lines[i])) !== null) {
          out.push(new vscode.Location(uri, new vscode.Position(i, match.index)));
          if (out.length >= maxHits) {
            return out;
          }
          if (match[0].length === 0) {
            rx.lastIndex++;
          }
        }
      }
    }
    return out;
  }
}

function addToMap<K>(map: Map<K, TagSymbol[]>, key: K, value: TagSymbol): void {
  let list = map.get(key);
  if (!list) {
    list = [];
    map.set(key, list);
  }
  list.push(value);
}

function dedupeOutline(symbols: TagSymbol[]): TagSymbol[] {
  const groups = new Map<string, TagSymbol[]>();
  for (const sym of symbols) {
    const bare = sym.name.split('::').pop() || sym.name;
    const key = `${sym.file}\u0000${sym.line}\u0000${sym.kind}\u0000${bare}`;
    const list = groups.get(key) || [];
    list.push(sym);
    groups.set(key, list);
  }
  const out: TagSymbol[] = [];
  for (const list of groups.values()) {
    // Prefer the scope-qualified entry over the bare duplicate emitted by --extras=+q
    out.push(list.find(s => s.scope) || list[0]);
  }
  return out.sort((a, b) => a.line - b.line || a.name.localeCompare(b.name));
}

function dedupeSymbols(symbols: TagSymbol[]): TagSymbol[] {
  const seen = new Set<string>();
  return symbols.filter(s => {
    const key = `${s.name}\u0000${s.file}\u0000${s.line}\u0000${s.kind}`;
    if (seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
}

function wildcardToRegex(query: string): string {
  return query
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*/g, '.*')
    .replace(/\?/g, '.');
}

function ctagsExcludePattern(pattern: string): string {
  // Translate common VS Code globs into simple patterns accepted by ctags --exclude
  let p = pattern.replace(/\\/g, '/').replace(/^\*\*\//, '').replace(/\/\*\*$/, '');
  if (p.startsWith('*.')) {
    return p;
  }
  if (p.includes('/')) {
    p = p.split('/').filter(s => s && s !== '**').pop() || p;
  }
  return p;
}
