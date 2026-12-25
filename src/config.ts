import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { ProjectConfig } from './types';

export const PROJECT_FILE_REL = path.join('.vscode', 'ctags-insight.json');

const DEFAULT_EXCLUDES = [
  '**/node_modules/**',
  '**/.git/**',
  '**/dist/**',
  '**/build/**',
  '**/out/**',
  '**/__pycache__/**',
  '**/*.min.js'
];

export class ProjectSettings {
  constructor(public readonly workspaceRoot: string) {}

  get fileUri(): vscode.Uri {
    return vscode.Uri.file(path.join(this.workspaceRoot, PROJECT_FILE_REL));
  }

  private get filePath(): string {
    return path.join(this.workspaceRoot, PROJECT_FILE_REL);
  }

  load(): ProjectConfig {
    try {
      if (fs.existsSync(this.filePath)) {
        const raw = fs.readFileSync(this.filePath, 'utf8');
        const parsed = JSON.parse(raw) as Partial<ProjectConfig>;
        return {
          directories: Array.isArray(parsed.directories) ? parsed.directories.filter(s => typeof s === 'string') : [],
          excludePatterns: Array.isArray(parsed.excludePatterns)
            ? parsed.excludePatterns.filter(s => typeof s === 'string')
            : [],
          ctagsPath: typeof parsed.ctagsPath === 'string' ? parsed.ctagsPath : undefined,
          extraCtagsArgs: Array.isArray(parsed.extraCtagsArgs)
            ? parsed.extraCtagsArgs.filter(s => typeof s === 'string')
            : undefined,
          lastSync: typeof parsed.lastSync === 'string' ? parsed.lastSync : undefined
        };
      }
    } catch (err) {
      console.error('[Ctags Insight] Failed to read project config:', err);
    }
    return { directories: [], excludePatterns: [] };
  }

  async save(cfg: ProjectConfig): Promise<void> {
    const dir = path.dirname(this.filePath);
    await fs.promises.mkdir(dir, { recursive: true });
    await fs.promises.writeFile(this.filePath, JSON.stringify(cfg, null, 2) + '\n', 'utf8');
  }

  /** Normalize a user-supplied directory to a workspace-relative path with forward slashes. */
  normalizeDirectory(input: string): string {
    const abs = path.isAbsolute(input) ? path.normalize(input) : path.resolve(this.workspaceRoot, input);
    const rel = path.relative(this.workspaceRoot, abs).replace(/\\/g, '/');
    if (rel === '' || rel === '.') {
      return '.';
    }
    return rel.startsWith('..') ? abs.replace(/\\/g, '/') : rel;
  }

  resolve(input: string): string {
    return path.isAbsolute(input) ? path.normalize(input) : path.resolve(this.workspaceRoot, input);
  }

  get excludePatterns(): string[] {
    const setting = vscode.workspace.getConfiguration('ctagsInsight').get<string[]>('excludePatterns', []);
    return Array.from(new Set([...DEFAULT_EXCLUDES, ...setting]));
  }

  get ctagsPathSetting(): string {
    const cfg = this.load();
    return cfg.ctagsPath || vscode.workspace.getConfiguration('ctagsInsight').get<string>('ctagsPath', '') || '';
  }

  get extraCtagsArgs(): string[] {
    const cfg = this.load();
    if (cfg.extraCtagsArgs && cfg.extraCtagsArgs.length > 0) {
      return cfg.extraCtagsArgs;
    }
    return vscode.workspace.getConfiguration('ctagsInsight').get<string[]>('extraCtagsArgs', []);
  }
}
