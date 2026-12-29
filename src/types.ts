import * as vscode from 'vscode';

/** Symbol kind expressed as the short ctags kind letter. */
export type SymbolKindCode = string;

export interface TagSymbol {
  /** Symbol name, e.g. `ComputeHash` or `MyClass::run` */
  name: string;
  /** Project-root relative path with forward slashes */
  file: string;
  /** 1-based line number */
  line: number;
  /** Short ctags kind letter: f, c, s, m, v, d, t, e, p, ... */
  kind: SymbolKindCode;
  /** Human readable kind name (from `kind:` long field or mapping) */
  kindName: string;
  /** Scope / parent symbol, e.g. `MyClass` */
  scope?: string;
  /** Scope kind letter */
  scopeKind?: string;
  /** Signature if emitted by ctags */
  signature?: string;
  /** True if this entry is an implementation/definition rather than a prototype */
  isDefinition: boolean;
}

export interface ProjectConfig {
  /** Directories relative to workspace root (or absolute). */
  directories: string[];
  /** Extra glob patterns to exclude, merged with settings. */
  excludePatterns: string[];
  /** Optional per-project ctags executable override. */
  ctagsPath?: string;
  /** Optional extra ctags args for this project. */
  extraCtagsArgs?: string[];
  /** Last successful sync timestamp (ISO). */
  lastSync?: string;
}

export interface IndexStats {
  symbolCount: number;
  fileCount: number;
  directoryCount: number;
  lastSync?: string;
  engine: 'ctags' | 'fallback' | 'none';
  ctagsPath?: string;
  ctagsVersion?: string;
  syncedDirectories: string[];
  error?: string;
}

export interface SearchOptions {
  query: string;
  limit?: number;
  caseSensitive?: boolean;
  kindFilter?: string;
}

/** Progress reported while scanning / rebuilding the project index. */
export interface SyncProgress {
  phase: 'scanning' | 'indexing' | 'finalizing';
  message: string;
  /** Relative path of the file currently being processed */
  currentFile?: string;
  processedFiles: number;
  totalFiles: number;
  symbols: number;
  /** 0 - 100 */
  percentage: number;
}

export type SyncProgressListener = (progress: SyncProgress) => void;

export interface SidebarState extends IndexStats {
  directories: string[];
  excludePatterns: string[];
  ctagsPathSetting: string;
  autoSync: boolean;
  workspaceName: string;
  syncing: boolean;
}

export type WebviewInboundMessage =
  | { type: 'ready' }
  | { type: 'getState' }
  | { type: 'getOutline' }
  | { type: 'switchTab'; tab: string }
  | { type: 'searchSymbols'; query: string; limit: number; kindFilter: string; caseSensitive: boolean }
  | { type: 'searchFiles'; query: string; limit: number; caseSensitive: boolean }
  | { type: 'gotoSymbol'; file: string; line: number; name?: string }
  | { type: 'openFile'; file: string }
  | { type: 'addDirectory' }
  | { type: 'removeDirectory'; directory: string }
  | { type: 'sync' }
  | { type: 'rebuild' }
  | { type: 'openSettings' }
  | { type: 'browseDirectories'; selected?: string[] }
  | { type: 'confirmAddDirectories'; directories: string[] }
  | { type: 'requestNodes'; path: string }
  | { type: 'closeAddDirectory' };

export type WebviewOutboundMessage =
  | { type: 'state'; state: SidebarState }
  | { type: 'symbolResults'; results: TagSymbol[]; query: string; truncated: boolean }
  | { type: 'fileResults'; results: string[]; query: string; truncated: boolean }
  | { type: 'switchTab'; tab: string }
  | { type: 'outlineResults'; file: string; symbols: TagSymbol[]; source: 'index' | 'ondemand'; total: number }
  | { type: 'status'; text: string; busy?: boolean }
  | { type: 'error'; message: string }
  | { type: 'directoryNodes'; nodes: DirectoryNode[]; path: string }
  | { type: 'addRoots'; nodes: DirectoryNode[]; selected: string[] }
  | { type: 'addDirectoryResult'; added: string[]; removed: string[] };

export interface DirectoryNode {
  /** Absolute path */
  path: string;
  /** Display name */
  name: string;
  /** Relative path from primary workspace root (or absolute if outside) */
  relative: string;
  isDirectory: boolean;
  /** True for workspace root / externally browsed top-level nodes */
  isRoot?: boolean;
  /** Whether this directory is currently in the project */
  inProject: boolean;
  /** Whether a descendant directory is in the project */
  hasProjectDescendant: boolean;
}

export interface LocationHit {
  uri: vscode.Uri;
  range: vscode.Range;
  symbol: TagSymbol;
}
