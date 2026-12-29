import * as cp from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { StringDecoder } from 'string_decoder';
import { TagSymbol } from './types';

const KIND_NAMES: Record<string, string> = {
  f: 'function', p: 'prototype', c: 'class', s: 'struct', u: 'union',
  e: 'enumerator', g: 'enum', t: 'typedef', v: 'variable', m: 'member',
  d: 'macro', n: 'namespace', i: 'interface', I: 'interface', a: 'alias',
  A: 'alias', P: 'package', F: 'file', x: 'extern', l: 'label',
  M: 'member', C: 'constant', V: 'variable', E: 'enumerator', T: 'typedef',
  S: 'struct', U: 'union', G: 'enum', N: 'namespace', D: 'macro',
  '?': 'unknown'
};

const NAME_TO_KIND: Record<string, string> = Object.entries(KIND_NAMES)
  .reduce((acc, [short, long]) => {
    if (!acc[long]) { acc[long] = short; }
    return acc;
  }, {} as Record<string, string>);

const KNOWN_FIELDS = new Set([
  'line', 'kind', 'language', 'signature', 'typeref', 'file',
  'scope', 'scopeKind', 'access', 'epoch', 'roles', 'inherits',
  'implementation', 'end', 'section'
]);

const SCOPE_KINDS = new Set([
  'class', 'struct', 'union', 'enum', 'namespace', 'interface',
  'member', 'function', 'file', 'c', 's', 'u', 'g', 'n', 'i', 'm', 'f'
]);

export function kindDisplayName(shortKind: string, longKind?: string): string {
  if (longKind) {
    return longKind;
  }
  return KIND_NAMES[shortKind] || shortKind || 'symbol';
}

export interface CtagsInfo {
  path: string;
  version: string;
  isUniversal: boolean;
}

/** Locate a usable ctags executable. */
export async function detectCtags(preferredPath?: string): Promise<CtagsInfo | undefined> {
  const candidates: string[] = [];
  if (preferredPath && preferredPath.trim()) {
    candidates.push(preferredPath.trim());
  }
  const envPath = process.env.CTAGS_PATH;
  if (envPath) {
    candidates.push(envPath);
  }

  // PATH lookup
  try {
    const cmd = process.platform === 'win32'
      ? cp.execFileSync('where', ['ctags'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
      : cp.execFileSync('which', ['ctags'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    for (const line of cmd.split(/\r?\n/)) {
      if (line.trim()) {
        candidates.push(line.trim());
      }
    }
  } catch {
    // ctags not on PATH
  }

  const home = os.homedir();
  if (process.platform === 'win32') {
    candidates.push(
      'C:\\Program Files\\Universal Ctags\\ctags.exe',
      'C:\\Program Files (x86)\\Universal Ctags\\ctags.exe',
      'C:\\Program Files\\Ctags\\ctags.exe',
      'C:\\ctags\\ctags.exe',
      'C:\\ProgramData\\chocolatey\\bin\\ctags.exe',
      path.join(home, 'scoop', 'shims', 'ctags.exe'),
      path.join(home, 'AppData', 'Local', 'Microsoft', 'WinGet', 'Links', 'ctags.exe')
    );
  } else {
    candidates.push(
      '/usr/local/bin/ctags',
      '/usr/bin/ctags',
      '/opt/homebrew/bin/ctags',
      '/usr/local/homebrew/bin/ctags'
    );
  }

  const seen = new Set<string>();
  for (const candidate of candidates) {
    const key = candidate.toLowerCase();
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    const info = await probeCtags(candidate);
    if (info) {
      return info;
    }
  }
  return undefined;
}

async function probeCtags(exe: string): Promise<CtagsInfo | undefined> {
  return new Promise(resolve => {
    try {
      const child = cp.spawn(exe, ['--version'], { windowsHide: true });
      let output = '';
      child.stdout.on('data', d => (output += d.toString()));
      child.stderr.on('data', d => (output += d.toString()));
      child.on('error', () => resolve(undefined));
      child.on('close', code => {
        if (code !== 0 || !/ctags/i.test(output)) {
          resolve(undefined);
          return;
        }
        const firstLine = output.split(/\r?\n/)[0] || 'ctags';
        resolve({
          path: exe,
          version: firstLine.trim(),
          isUniversal: /universal ctags/i.test(output)
        });
      });
    } catch {
      resolve(undefined);
    }
  });
}

export interface RunCtagsResult {
  tagsFile: string;
  stdout: string;
  stderr: string;
}

/** Run ctags over the given directories and write a tags file (or stream lines via onLine). */
export function runCtags(
  ctagsPath: string,
  directories: string[],
  tagsFile: string,
  extraArgs: string[],
  workspaceRoot: string,
  onLine?: (line: string) => void
): Promise<RunCtagsResult> {
  // --c++-kinds=+p enables function prototypes so header-only declarations are indexed
  // (Universal Ctags disables `p` by default; Exuberant uses the same --c++-kinds option).
  const target = onLine ? '-' : tagsFile;
  const baseArgs = [
    '--fields=+nSiKltz',
    '--extras=+qf',
    '--c++-kinds=+p',
    '--sort=yes',
    '-f', target,
    '-R'
  ];
  const argSets = [
    [...baseArgs, ...extraArgs, ...directories],
    // Safe fallback for older Exuberant Ctags builds
    ['--fields=+nS', '--c++-kinds=+p', '-f', target, '-R', ...directories]
  ];

  const tryRun = (args: string[], index: number): Promise<RunCtagsResult> => {
    return new Promise((resolve, reject) => {
      const child = cp.spawn(ctagsPath, args, { windowsHide: true, cwd: workspaceRoot });
      let stdout = '';
      let stderr = '';
      const decoder = new StringDecoder('utf8');
      let pending = '';
      const emitLine = (line: string): void => {
        if (!onLine || !line) {
          return;
        }
        try {
          onLine(line);
        } catch {
          // progress reporting must never fail the indexing run
        }
      };
      child.stdout.on('data', d => {
        const text = decoder.write(d);
        stdout += text;
        if (onLine) {
          pending += text;
          let idx: number;
          while ((idx = pending.indexOf('\n')) >= 0) {
            emitLine(pending.slice(0, idx).replace(/\r$/, ''));
            pending = pending.slice(idx + 1);
          }
        }
      });
      child.stdout.on('end', () => {
        pending += decoder.end();
        emitLine(pending.replace(/\r$/, ''));
      });
      child.stderr.on('data', d => (stderr += d.toString()));
      child.on('error', err => reject(err));
      child.on('close', code => {
        if (code === 0 && (onLine || fs.existsSync(tagsFile))) {
          resolve({ tagsFile, stdout, stderr });
        } else if (index + 1 < argSets.length) {
          tryRun(argSets[index + 1], index + 1).then(resolve, reject);
        } else {
          reject(new Error(`ctags exited with code ${code}: ${stderr.trim() || stdout.trim()}`));
        }
      });
    });
  };

  return tryRun(argSets[0], 0);
}

/** Parse a ctags file into TagSymbol entries (paths normalized to forward slashes). */
export function parseTagsFile(tagsFile: string, workspaceRoot: string): TagSymbol[] {
  let content: string;
  try {
    content = fs.readFileSync(tagsFile, 'utf8');
  } catch {
    return [];
  }
  return parseTagsContent(content, workspaceRoot);
}

export function parseTagsContent(content: string, workspaceRoot: string): TagSymbol[] {
  const symbols: TagSymbol[] = [];
  const root = workspaceRoot.replace(/\\/g, '/').replace(/\/$/, '');
  const lines = content.split(/\r?\n/);

  for (const rawLine of lines) {
    if (!rawLine || rawLine.startsWith('!')) {
      continue;
    }
    const firstTab = rawLine.indexOf('\t');
    if (firstTab < 0) {
      continue;
    }
    const secondTab = rawLine.indexOf('\t', firstTab + 1);
    if (secondTab < 0) {
      continue;
    }
    const thirdTab = rawLine.indexOf('\t', secondTab + 1);
    if (thirdTab < 0) {
      continue;
    }

    const name = unescapeTag(rawLine.slice(0, firstTab));
    const rawFile = rawLine.slice(firstTab + 1, secondTab).replace(/\\/g, '/');
    const address = rawLine.slice(secondTab + 1, thirdTab);
    const rest = rawLine.slice(thirdTab + 1);

    if (!name || !rawFile) {
      continue;
    }

    const parts = rest.split('\t').filter(p => p.length > 0);
    const firstPart = parts[0] || '?';
    const fields: Record<string, string> = {};
    let scope: string | undefined;
    let scopeKind: string | undefined;
    for (let i = 1; i < parts.length; i++) {
      const colon = parts[i].indexOf(':');
      if (colon <= 0) {
        continue;
      }
      const key = parts[i].slice(0, colon);
      const val = unescapeTag(parts[i].slice(colon + 1));
      fields[key] = val;
      // Universal Ctags writes `class:Calc`, `namespace:ns`; Exuberant writes `scope:...`
      if (key === 'scope') {
        scope = val;
      } else if (key === 'scopeKind') {
        scopeKind = val;
      } else if (SCOPE_KINDS.has(key) && !KNOWN_FIELDS.has(key)) {
        scope = val;
        scopeKind = key;
      }
    }

    const addressClean = address.replace(/;"$/, '');
    let line = parseInt(fields.line || '', 10);
    if (isNaN(line) && /^\d+$/.test(addressClean)) {
      line = parseInt(addressClean, 10);
    }
    if (isNaN(line)) {
      line = 0;
    }

    let shortKind: string;
    let kindName: string;
    if (firstPart.startsWith('kind:')) {
      kindName = firstPart.slice(5);
      shortKind = NAME_TO_KIND[kindName] || kindName.charAt(0);
    } else {
      shortKind = firstPart;
      kindName = kindDisplayName(firstPart, fields.kind);
    }
    if (scopeKind) {
      scopeKind = NAME_TO_KIND[scopeKind] ? kindDisplayName(NAME_TO_KIND[scopeKind]) : kindDisplayName(scopeKind);
    }

    const file = toRelativePath(rawFile, root);
    const isDefinition = !['p', 'P'].includes(shortKind)
      && !/prototype|declaration|forward/i.test(kindName);

    symbols.push({
      name,
      file,
      line,
      kind: shortKind,
      kindName,
      scope,
      scopeKind,
      signature: fields.signature,
      isDefinition
    });
  }
  return symbols;
}

function unescapeTag(value: string): string {
  return value.replace(/\\t/g, '\t').replace(/\\r/g, '\r').replace(/\\n/g, '\n').replace(/\\\\/g, '\\');
}

/** Extract the file field from a raw ctags line (for progress reporting). */
export function tagLineFile(line: string): string | undefined {
  const first = line.indexOf('\t');
  if (first < 0 || line.startsWith('!')) {
    return undefined;
  }
  const second = line.indexOf('\t', first + 1);
  if (second < 0) {
    return undefined;
  }
  return line.slice(first + 1, second).replace(/\\/g, '/') || undefined;
}

export function toRelativePath(rawFile: string, root: string): string {
  const normalized = rawFile.replace(/\\/g, '/');
  if (path.isAbsolute(rawFile)) {
    const rootNorm = root.replace(/\\/g, '/').replace(/\/$/, '');
    if (normalized.toLowerCase().startsWith(rootNorm.toLowerCase() + '/')) {
      return normalized.slice(rootNorm.length + 1);
    }
    // Multi-root workspaces / external directories: keep a path relative to the
    // primary root (may start with `..`) so ctags symbols match scanned file keys.
    const rel = path.relative(root, rawFile).replace(/\\/g, '/');
    return rel || normalized;
  }
  return normalized;
}

/** Use the ctags search pattern to determine the exact line when no line number was emitted. */
export function lineFromPattern(fileContent: string, pattern: string): number {
  const match = pattern.match(/^\/?\^(.*)\$\/?$/);
  if (!match) {
    return 0;
  }
  const needle = match[1].replace(/\\([\\/$^.*\[\]()?+{}|])/g, '$1');
  const lines = fileContent.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].trim() === needle.trim()) {
      return i + 1;
    }
  }
  return 0;
}
