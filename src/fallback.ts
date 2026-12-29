import * as fs from 'fs';
import * as path from 'path';
import { TagSymbol } from './types';
import { kindDisplayName } from './ctags';

const SOURCE_EXTENSIONS = new Set([
  '.c', '.cc', '.cpp', '.cxx', '.h', '.hh', '.hpp', '.hxx', '.inl', '.ipp',
  '.java', '.cs', '.js', '.jsx', '.ts', '.tsx', '.m', '.mm', '.swift',
  '.go', '.rs', '.py', '.rb', '.php', '.kt', '.scala', '.sql', '.lua', '.sh', '.pl'
]);

export function globToRegExp(glob: string): RegExp {
  const pattern = glob.replace(/\\/g, '/').trim();
  if (!pattern) {
    return /$^/;
  }
  let out = '^';
  for (let i = 0; i < pattern.length; i++) {
    const ch = pattern[i];
    if (ch === '*' && pattern[i + 1] === '*') {
      if (pattern[i + 2] === '/') {
        out += '(?:.*/)?';
        i += 2;
      } else {
        out += '.*';
        i += 1;
      }
    } else if (ch === '*') {
      out += '[^/]*';
    } else if (ch === '?') {
      out += '[^/]';
    } else if ('{}()+,.^$|[]\\'.includes(ch)) {
      out += '\\' + ch;
    } else {
      out += ch;
    }
  }
  out += pattern.endsWith('/**') ? '$' : '(?:/|$)';
  return new RegExp(out, 'i');
}

export function isExcluded(relativePath: string, excludes: string[]): boolean {
  const normalized = relativePath.replace(/\\/g, '/').replace(/^\/+/, '');
  return excludes.some(pattern => globToRegExp(pattern).test(normalized));
}

/** Fallback lightweight scanner used when ctags is not installed. */
export function fallbackScan(
  directories: string[],
  excludes: string[],
  workspaceRoot: string,
  onFile?: (file: string) => void
): TagSymbol[] {
  const symbols: TagSymbol[] = [];
  const visited = new Set<string>();
  const queue = directories.map(d => path.resolve(workspaceRoot, d));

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
      const rel = path.relative(workspaceRoot, abs).replace(/\\/g, '/');
      if (isExcluded(rel, excludes)) {
        continue;
      }
      if (entry.isDirectory()) {
        queue.push(abs);
      } else if (entry.isFile() && SOURCE_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) {
        try {
          const content = fs.readFileSync(abs, 'utf8');
          if (content.length > 4 * 1024 * 1024) {
            continue;
          }
          symbols.push(...scanFileContent(content, rel));
          if (onFile) { onFile(rel); }
        } catch {
          // ignore unreadable files
        }
      }
    }
  }
  return symbols;
}

function push(
  out: TagSymbol[],
  file: string,
  line: number,
  name: string,
  kind: string,
  scope?: string
): void {
  out.push({
    name,
    file,
    line,
    kind,
    kindName: kindDisplayName(kind),
    scope,
    isDefinition: kind !== 'p'
  });
}

export function scanFileContent(content: string, file: string): TagSymbol[] {
  const out: TagSymbol[] = [];
  const lines = content.split(/\r?\n/);
  const ext = path.extname(file).toLowerCase();
  const isPython = ext === '.py';
  const isGo = ext === '.go';

  for (let i = 0; i < lines.length; i++) {
    const text = lines[i];
    const lineNo = i + 1;
    const trimmed = text.trim();
    if (!trimmed || trimmed.startsWith('//') || trimmed.startsWith('/*') || trimmed.startsWith('*')) {
      continue;
    }

    if (isPython) {
      let m = trimmed.match(/^def\s+([A-Za-z_]\w*)\s*\(/);
      if (m) { push(out, file, lineNo, m[1], 'f'); continue; }
      m = trimmed.match(/^class\s+([A-Za-z_]\w*)/);
      if (m) { push(out, file, lineNo, m[1], 'c'); continue; }
      continue;
    }

    if (isGo) {
      let m = trimmed.match(/^func\s+(?:\([^)]+\)\s+)?([A-Za-z_]\w*)\s*\(/);
      if (m) { push(out, file, lineNo, m[1], 'f'); continue; }
      m = trimmed.match(/^type\s+([A-Za-z_]\w*)\s+(struct|interface)/);
      if (m) { push(out, file, lineNo, m[1], m[2] === 'interface' ? 'i' : 's'); continue; }
      continue;
    }

    // #define / macros
    let m = trimmed.match(/^#\s*define\s+([A-Za-z_]\w*)/);
    if (m) { push(out, file, lineNo, m[1], 'd'); continue; }

    // class / struct / union / enum / interface / namespace
    m = trimmed.match(/^\s*(?:export\s+|public\s+|abstract\s+|final\s+)*(class|struct|union|enum|interface|namespace)\s+(?:class\s+)?([A-Za-z_]\w*)/);
    if (m) {
      const kindMap: Record<string, string> = {
        class: 'c', struct: 's', union: 'u', enum: 'g', interface: 'i', namespace: 'n'
      };
      push(out, file, lineNo, m[2], kindMap[m[1]] || 'c');
      continue;
    }

    // typedef
    m = trimmed.match(/^\s*typedef\s+.*?\b([A-Za-z_]\w*)\s*;/);
    if (m) { push(out, file, lineNo, m[1], 't'); continue; }

    // function definition / prototype (C-like and JS/TS)
    const fnPattern = /^\s*(?:template\s*<[^>]*>\s*)?(?:(?:static|inline|virtual|explicit|constexpr|extern|public|private|protected|async|export|final|override|unsigned|signed|const|volatile)\s+)*(?:[A-Za-z_][\w:<>.,*&\s\[\]]*?\s+)?([A-Za-z_~]\w*)\s*\(([^;{}]*)\)\s*(?:const\s*)?(noexcept\s*)?(?:\{|;)/;
    m = trimmed.match(fnPattern);
    if (m && !/^(if|for|while|switch|catch|return|sizeof|decltype)$/.test(m[1])) {
      const isPrototype = trimmed.endsWith(';') && !/=\s*0\s*;/.test(trimmed) && /\b(?:extern|virtual)\b/.test(trimmed) === false && /\)\s*;/.test(trimmed);
      push(out, file, lineNo, m[1], isPrototype ? 'p' : 'f');
    }
  }
  return out;
}
