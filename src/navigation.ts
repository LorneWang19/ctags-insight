import * as vscode from 'vscode';
import { CtagsIndexer } from './indexer';
import { TagSymbol } from './types';

import * as path from 'path';

const WORD_PATTERN = /[A-Za-z_$][\w$]*/;
const INCLUDE_PATTERN = /^\s*#\s*include\s*[<"]([^">]+)[>"]/;

function symbolToVsCodeKind(kind: string): vscode.SymbolKind {
  switch (kind) {
    case 'c': return vscode.SymbolKind.Class;
    case 's':
    case 'u': return vscode.SymbolKind.Struct;
    case 'i':
    case 'I': return vscode.SymbolKind.Interface;
    case 'g':
    case 'e': return vscode.SymbolKind.Enum;
    case 'd':
    case 'D': return vscode.SymbolKind.Constant;
    case 't':
    case 'T': return vscode.SymbolKind.TypeParameter;
    case 'n':
    case 'N': return vscode.SymbolKind.Namespace;
    case 'P': return vscode.SymbolKind.Package;
    case 'm':
    case 'M': return vscode.SymbolKind.Method;
    case 'v':
    case 'V': return vscode.SymbolKind.Variable;
    case 'f': return vscode.SymbolKind.Function;
    case 'p': return vscode.SymbolKind.Function;
    default: return vscode.SymbolKind.Variable;
  }
}

/** Build candidate symbol names for the identifier under the cursor (including qualified names). */
export function candidatesAt(document: vscode.TextDocument, position: vscode.Position): string[] {
  const range = document.getWordRangeAtPosition(position, WORD_PATTERN);
  if (!range || range.isEmpty) {
    return [];
  }
  const word = document.getText(range);
  const line = document.lineAt(position.line).text;
  const before = line.slice(0, range.start.character).slice(-200);
  const out: string[] = [];

  // C++ `A::B::word`, Java/JS `a.b.word`, C `a->word` / `a.word`
  const cppMatch = before.match(/([A-Za-z_$][\w$]*(?:::[A-Za-z_$][\w$]*)*)::$/);
  if (cppMatch) {
    out.push(`${cppMatch[1]}::${word}`);
  }
  const dotMatch = before.match(/([A-Za-z_$][\w$]*(?:[.->][A-Za-z_$][\w$]*)*)(?:\.|->)$/);
  if (dotMatch) {
    const qualifier = dotMatch[1].replace(/->/g, '.');
    out.push(`${qualifier}.${word}`);
    out.push(`${qualifier.replace(/\./g, '::')}::${word}`);
  }
  out.push(word);
  return Array.from(new Set(out));
}

/** Resolve `#include "foo.h"` / `<foo.h>` to files in the indexed project. */
export function includeTargets(indexer: CtagsIndexer, includePath: string): vscode.Location[] {
  const normalized = includePath.replace(/\\/g, '/').toLowerCase();
  const base = normalized.split('/').pop() || '';
  if (!base) {
    return [];
  }
  const { results } = indexer.searchFiles(base, 100);
  const scored: Array<{ file: string; score: number }> = [];
  for (const raw of results) {
    const file = raw.replace(/\\/g, '/');
    const lower = file.toLowerCase();
    let score = -1;
    if (lower === normalized) {
      score = 100;
    } else if (lower.endsWith('/' + normalized)) {
      score = 90;
    } else if (path.basename(lower) === base) {
      score = 50;
    }
    if (score >= 0) {
      scored.push({ file, score });
    }
  }
  scored.sort((a, b) => b.score - a.score || a.file.localeCompare(b.file));
  const out: vscode.Location[] = [];
  for (const item of scored.slice(0, 20)) {
    const uri = indexer.fileUri(item.file);
    if (uri) {
      out.push(new vscode.Location(uri, new vscode.Position(0, 0)));
    }
  }
  return out;
}

export class CtagsDefinitionProvider implements vscode.DefinitionProvider {
  constructor(private readonly indexer: CtagsIndexer) {}

  provideDefinition(
    document: vscode.TextDocument,
    position: vscode.Position
  ): vscode.ProviderResult<vscode.Definition> {
    const includeMatch = document.lineAt(position.line).text.match(INCLUDE_PATTERN);
    if (includeMatch) {
      const targets = includeTargets(this.indexer, includeMatch[1]);
      if (targets.length > 0) {
        return targets;
      }
    }
    const names = candidatesAt(document, position);
    const relativePath = this.indexer.settings.normalizeDirectory(document.uri.fsPath);
    const hits: vscode.Location[] = [];
    const seen = new Set<string>();

    for (const name of names) {
      for (const sym of this.indexer.findDefinitions(name, relativePath)) {
        const loc = this.indexer.toLocation(sym);
        if (!loc) {
          continue;
        }
        const key = `${loc.uri.fsPath}:${loc.range.start.line}:${loc.range.start.character}`;
        if (!seen.has(key)) {
          seen.add(key);
          hits.push(loc);
        }
      }
      // Full qualified match wins; do not drown it with bare-name definitions
      if (hits.length > 0 && name !== names[names.length - 1]) {
        break;
      }
    }
    return hits.length > 0 ? hits : undefined;
  }
}

export class CtagsReferenceProvider implements vscode.ReferenceProvider {
  constructor(private readonly indexer: CtagsIndexer) {}

  provideReferences(
    document: vscode.TextDocument,
    position: vscode.Position,
    context: vscode.ReferenceContext
  ): vscode.ProviderResult<vscode.Location[]> {
    const range = document.getWordRangeAtPosition(position, WORD_PATTERN);
    if (!range) {
      return [];
    }
    const word = document.getText(range);
    const mode = vscode.workspace.getConfiguration('ctagsInsight').get<string>('referencesMode', 'both');
    const out: vscode.Location[] = [];
    const seen = new Set<string>();

    const add = (loc: vscode.Location) => {
      const key = `${loc.uri.fsPath}:${loc.range.start.line}:${loc.range.start.character}`;
      if (!seen.has(key)) {
        seen.add(key);
        out.push(loc);
      }
    };

    if (mode === 'tags' || mode === 'both') {
      for (const sym of this.indexer.findDefinitions(word)) {
        const loc = this.indexer.toLocation(sym);
        if (loc) {
          add(loc);
        }
      }
    }
    if (mode === 'text' || mode === 'both') {
      for (const loc of this.indexer.findTextReferences(word)) {
        add(loc);
      }
    }
    if (context.includeDeclaration) {
      return out;
    }
    // Exclude exact definition lines when includeDeclaration is false (best-effort)
    const declLines = new Set(
      this.indexer.findDefinitions(word).map(s => `${s.file}:${s.line}`)
    );
    return out.filter(loc => {
      const rel = this.indexer.settings.normalizeDirectory(loc.uri.fsPath);
      return !declLines.has(`${rel}:${loc.range.start.line + 1}`);
    });
  }
}

export class CtagsWorkspaceSymbolProvider implements vscode.WorkspaceSymbolProvider {
  constructor(private readonly indexer: CtagsIndexer) {}

  provideWorkspaceSymbols(query: string): vscode.ProviderResult<vscode.SymbolInformation[]> {
    const { results } = this.indexer.searchSymbols({ query, limit: 200 });
    const out: vscode.SymbolInformation[] = [];
    for (const sym of results) {
      const uri = this.indexer.fileUri(sym.file);
      if (!uri) {
        continue;
      }
      out.push(new vscode.SymbolInformation(
        sym.scope ? `${sym.scope}::${sym.name}` : sym.name,
        symbolToVsCodeKind(sym.kind),
        sym.scope || '',
        new vscode.Location(uri, new vscode.Position(Math.max(0, sym.line - 1), 0))
      ));
    }
    return out;
  }
}

export class CtagsDocumentSymbolProvider implements vscode.DocumentSymbolProvider {
  constructor(private readonly indexer: CtagsIndexer) {}

  provideDocumentSymbols(document: vscode.TextDocument): vscode.ProviderResult<vscode.DocumentSymbol[]> {
    const rel = this.indexer.settings.normalizeDirectory(document.uri.fsPath);
    const symbols: TagSymbol[] = this.indexer.getSymbolsForFile(rel)
      .slice()
      .sort((a, b) => a.line - b.line);
    return symbols.map(sym => {
      const line = Math.max(0, sym.line - 1);
      const endLine = Math.min(document.lineCount - 1, line);
      const range = new vscode.Range(line, 0, endLine, document.lineAt(endLine).text.length);
      return new vscode.DocumentSymbol(
        sym.scope ? `${sym.scope}::${sym.name}` : sym.name,
        sym.kindName,
        symbolToVsCodeKind(sym.kind),
        range,
        range
      );
    });
  }
}
