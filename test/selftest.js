/* Lightweight self-test for ctags-insight core logic (no VS Code host required). */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Module = require('module');

// --- minimal vscode stub ---
class EventEmitter {
  constructor() { this.listeners = []; }
  get event() { return fn => { this.listeners.push(fn); return { dispose() {} }; }; }
  fire(v) { this.listeners.forEach(fn => fn(v)); }
  dispose() { this.listeners = []; }
}
const vscodeStub = {
  EventEmitter,
  Uri: { file: p => ({ fsPath: p, toString: () => 'file://' + p }) },
  Position: class { constructor(line, character) { this.line = line; this.character = character; } },
  Range: class { constructor(start, end) { this.start = start; this.end = end; } },
  Location: class { constructor(uri, range) { this.uri = uri; this.range = range; } },
  workspace: {
    getConfiguration: () => ({ get: (k, d) => d })
  },
  window: {
    createOutputChannel: () => ({ appendLine() {}, show() {}, dispose() {} }),
    onDidChangeActiveTextEditor: () => ({ dispose() {} }),
    registerWebviewViewProvider: () => ({ dispose() {} })
  },
  commands: {
    registerCommand: () => ({ dispose() {} }),
    executeCommand: async () => {}
  }
};
const origLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === 'vscode') { return vscodeStub; }
  return origLoad.call(this, request, parent, isMain);
};

const { parseTagsContent, detectCtags } = require('../out/ctags');
const { fallbackScan, isExcluded, globToRegExp } = require('../out/fallback');
const { CtagsIndexer } = require('../out/indexer');
const { includeTargets } = require('../out/navigation');
const { ProjectSettings } = require('../out/config');
const { sidebarHtml, addDirectoryHtml } = require('../out/webview/html');

function extractScript(html) {
  const m = html.match(/<script[^>]*>([\s\S]*?)<\/script>/);
  assert(m, 'script tag found');
  return m[1];
}

async function main() {
  // 1. tags parsing
  const sampleTags = [
    '!_TAG_FILE_FORMAT\t2\t/extended format/',
    'ComputeHash\tsrc/core/hash.cpp\t42;"\tf\tline:42\tkind:function\tsignature:(const char*)',
    'Hasher\tsrc/core/hash.h\t12;"\tc\tline:12\tkind:class',
    'Hasher::Compute\tsrc/core/hash.h\t20;"\tm\tline:20\tkind:member\tscope:Hasher\tscopeKind:class',
    'MAX_LEN\tsrc/core/hash.h\t5;"\td\tline:5\tkind:macro',
    'parse\tsrc/core/hash.cpp\t100;"\tp\tline:100\tkind:prototype',
    'Hasher::Compute\tsrc/core/hash.cpp\t/^int Hasher::Compute() {}$/;"\tkind:function\tline:20\tlanguage:C++\tclass:Hasher\tsignature:()'
  ].join('\n');
  const parsed = parseTagsContent(sampleTags, '/project');
  assert.strictEqual(parsed.length, 6, 'parsed 6 symbols');
  assert.strictEqual(parsed[0].name, 'ComputeHash');
  assert.strictEqual(parsed[0].line, 42);
  assert.strictEqual(parsed[0].kindName, 'function');
  assert.strictEqual(parsed[2].scope, 'Hasher');
  assert.strictEqual(parsed[4].isDefinition, false, 'prototype is not definition');
  assert.strictEqual(parsed[5].kind, 'f', 'universal long kind normalized to short kind');
  assert.strictEqual(parsed[5].scope, 'Hasher', 'universal class: scope parsed');
  assert.strictEqual(parsed[5].scopeKind, 'class', 'universal scopeKind parsed');
  console.log('[OK] ctags tags parsing');

  // 2. glob excludes
  assert(isExcluded('node_modules/foo/index.js', ['**/node_modules/**']));
  assert(isExcluded('src/app.min.js', ['**/*.min.js']));
  assert(!isExcluded('src/core/hash.cpp', ['**/node_modules/**']));
  assert(globToRegExp('**/build/**').test('a/build/x.o'));
  console.log('[OK] exclude globs');

  // 3. fallback scanner on a real sample project
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ctags-insight-test-'));
  fs.mkdirSync(path.join(tmp, 'src', 'core'), { recursive: true });
  fs.mkdirSync(path.join(tmp, 'node_modules', 'pkg'), { recursive: true });
  fs.writeFileSync(path.join(tmp, 'src', 'core', 'hash.h'), [
    '#define MAX_LEN 128',
    'class Hasher {',
    'public:',
    '  int Compute(const char* data);',
    '};',
    'struct Entry { int id; };'
  ].join('\n'));
  fs.writeFileSync(path.join(tmp, 'src', 'core', 'hash.cpp'), [
    'int Hasher::Compute(const char* data) {',
    '  return 0;',
    '}',
    'void helper() {}'
  ].join('\n'));
  fs.writeFileSync(path.join(tmp, 'node_modules', 'pkg', 'index.js'), 'function ignored() {}');
  const excludes = ['**/node_modules/**'];
  const scanned = fallbackScan(['src'], excludes, tmp);
  const names = new Set(scanned.map(s => s.name));
  assert(names.has('MAX_LEN'), 'macro found');
  assert(names.has('Hasher'), 'class found');
  assert(names.has('Entry'), 'struct found');
  assert(names.has('Compute'), 'method found');
  assert(names.has('helper'), 'function found');
  assert(!names.has('ignored'), 'excluded directory skipped');
  console.log('[OK] fallback scanner (' + scanned.length + ' symbols)');

  // 4. indexer in-memory queries
  const settings = new ProjectSettings(tmp);
  await settings.save({ directories: ['src'], excludePatterns: [] });
  const ctx = { globalStorageUri: vscodeStub.Uri.file(path.join(tmp, '.storage')) };
  const indexer = new CtagsIndexer(ctx, settings);
  await indexer.sync('selftest');
  const stats = indexer.getStats();
  assert(stats.symbolCount > 0, 'symbols indexed');
  assert(stats.fileCount === 2, 'only 2 project files');
  assert(stats.syncedDirectories.includes('src'));
  assert.strictEqual(indexer.findDefinitions('Compute').length > 0, true, 'definition lookup');
  const symSearch = indexer.searchSymbols({ query: 'Comp*', limit: 50 });
  assert(symSearch.results.some(s => s.name === 'Compute'), 'wildcard symbol search');
  const fileSearch = indexer.searchFiles('hash.*', 50);
  assert.strictEqual(fileSearch.results.length, 2, 'wildcard file search');
  console.log('[OK] indexer search (' + stats.symbolCount + ' symbols, ' + stats.fileCount + ' files, engine=' + stats.engine + ')');

  // 4b. file outline (from index + on-demand)
  const indexedOutline = await indexer.getOutlineForDocument({
    uri: vscodeStub.Uri.file(path.join(tmp, 'src', 'core', 'hash.cpp'))
  });
  assert.strictEqual(indexedOutline.source, 'index', 'outline served from project index');
  assert(indexedOutline.symbols.some(s => s.name === 'Compute'), 'indexed outline has Compute');
  console.log('[OK] outline from index (' + indexedOutline.symbols.length + ' symbols)');

  const extraFile = path.join(tmp, 'extra.cpp');
  fs.writeFileSync(extraFile, 'void extraFn() {}\nclass Extra { int field; };\n');
  const onDemandOutline = await indexer.getOutlineForDocument({ uri: vscodeStub.Uri.file(extraFile) });
  assert.strictEqual(onDemandOutline.source, 'ondemand', 'outline scanned on demand');
  assert(onDemandOutline.symbols.some(s => s.name === 'extraFn'), 'on-demand outline has extraFn');
  assert(onDemandOutline.symbols.some(s => s.name === 'Extra'), 'on-demand outline has Extra');
  console.log('[OK] on-demand outline (' + onDemandOutline.symbols.length + ' symbols)');

  // 4c. header-only project: function prototypes and #include jump
  const hdrRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ctags-insight-hdr-'));
  fs.mkdirSync(path.join(hdrRoot, 'include'), { recursive: true });
  fs.writeFileSync(path.join(hdrRoot, 'include', 'api.h'), [
    '#define API_VER 1',
    'class Service {',
    'public:',
    '  void Bar();',
    '  inline void Stop() {}',
    '};',
    'int FreeFn(int p);'
  ].join('\n'));
  fs.writeFileSync(path.join(hdrRoot, 'include', 'types.h'), '#pragma once\n#include "api.h"\n');
  const hdrSettings = new ProjectSettings(hdrRoot);
  await hdrSettings.save({ directories: ['include'], excludePatterns: [] });
  const hdrIndexer = new CtagsIndexer(ctx, hdrSettings);
  await hdrIndexer.sync('selftest-header');
  assert(hdrIndexer.findDefinitions('FreeFn').some(s => s.file === 'include/api.h'), 'header-only prototype jump');
  assert(hdrIndexer.findDefinitions('Service::Bar').some(s => s.file === 'include/api.h'), 'class declaration jump');
  const incTargets = includeTargets(hdrIndexer, 'api.h');
  assert(incTargets.some(l => l.uri.fsPath.replace(/\\/g, '/').endsWith('include/api.h')), '#include resolves to header');
  hdrIndexer.dispose();
  fs.rmSync(hdrRoot, { recursive: true, force: true });
  console.log('[OK] header-only project (prototypes + #include jump)');

  // 5. webview scripts parse cleanly
  const fakeWebview = { cspSource: 'vscode-webview://test' };
  const sidebar = sidebarHtml(fakeWebview, 'nonce123');
  const adddir = addDirectoryHtml(fakeWebview, 'nonce123');
  new Function(extractScript(sidebar));
  new Function(extractScript(adddir));
  assert(sidebar.includes('searchSymbols') && sidebar.includes('gotoSymbol'));
  assert(sidebar.includes('data-tab="outline"') && sidebar.includes('outlineResults') && sidebar.includes('outline-query'));
  assert(sidebar.includes('.si-file-row .si-name') && sidebar.includes('si-file-row') && sidebar.includes('row.title = file'),
    'files tab prioritizes file name and shows full path on hover');
  assert(sidebar.includes('.si-outline-row .si-name') && sidebar.includes('si-outline-row')
    && sidebar.includes('name.textContent = sym.name') && sidebar.includes('name.title = fullName'),
    'outline tab prioritizes symbol name and shows full qualified name on hover');
  assert(adddir.includes('confirmAddDirectories') && adddir.includes('requestNodes'));
  console.log('[OK] webview HTML / inline JavaScript syntax');

  // 6. activation without a workspace folder still registers the view provider
  const registeredViews = [];
  vscodeStub.window.registerWebviewViewProvider = (id, provider) => {
    registeredViews.push({ id, provider });
    return { dispose() {} };
  };
  vscodeStub.workspace.workspaceFolders = undefined;
  vscodeStub.workspace.onDidChangeWorkspaceFolders = () => ({ dispose() {} });
  const ext = require('../out/extension');
  ext.activate({ subscriptions: [] });
  assert(registeredViews.some(v => v.id === 'ctagsInsight.sidebar'), 'view provider registered without workspace');
  const manifest = require('../package.json');
  const sidebarView = manifest.contributes.views['ctags-insight'].find(v => v.id === 'ctagsInsight.sidebar');
  assert.strictEqual(sidebarView.type, 'webview', 'sidebar view declared as webview (required by VS Code >= 1.151)');
  const noWsHtml = require('../out/webview/html').noWorkspaceHtml(fakeWebview, 'n2');
  assert(noWsHtml.includes('打开一个项目文件夹'), 'no-workspace guidance html');
  assert.strictEqual(manifest.icon, 'resources/insight-color.png', 'extension icon declared in manifest');
  assert(fs.existsSync(path.join(__dirname, '..', manifest.icon)), 'extension icon file exists');
  assert(adddir.includes('browseDirectories') && adddir.includes('addRoots'),
    'add-directory dialog supports browsing external directories');
  console.log('[OK] view provider registered even without workspace folder');

  // 7. sync progress + multi-root workspace
  const multiRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'si-multi-'));
  const rootA = path.join(multiRoot, 'rootA');
  const rootB = path.join(multiRoot, 'rootB');
  fs.mkdirSync(path.join(rootA, 'src'), { recursive: true });
  fs.mkdirSync(path.join(rootB, 'include'), { recursive: true });
  fs.writeFileSync(path.join(rootA, 'src', 'a.h'), 'void FuncA();\n');
  fs.writeFileSync(path.join(rootB, 'include', 'b.h'), 'void FuncB();\n');
  const multiSettings = new ProjectSettings(rootA);
  await multiSettings.save({ directories: ['src', path.join(rootB, 'include')], excludePatterns: [] });
  const multiIndexer = new CtagsIndexer(ctx, multiSettings);
  const progressEvents = [];
  await multiIndexer.sync('selftest-multi', p => progressEvents.push(p));
  assert(progressEvents.length > 0, 'progress events emitted during sync');
  assert(progressEvents.some(p => p.currentFile && p.currentFile.length > 0), 'progress reports current file');
  assert.strictEqual(progressEvents[progressEvents.length - 1].percentage, 100, 'progress reaches 100%');
  const symA = multiIndexer.findDefinitions('FuncA')[0];
  const symB = multiIndexer.findDefinitions('FuncB')[0];
  assert(symA && symB, 'symbols from both workspace roots indexed');
  assert(multiIndexer.fileUri(symA.file) && multiIndexer.fileUri(symB.file), 'cross-root symbol files resolve');
  assert.notStrictEqual(symA.file, symB.file, 'cross-root file paths are distinct');

  vscodeStub.workspace.workspaceFolders = [
    { name: 'rootA', uri: { fsPath: rootA } },
    { name: 'rootB', uri: { fsPath: rootB } }
  ];
  const { InsightWebviewController } = require('../out/webview/panel');
  const panel = new InsightWebviewController({ subscriptions: [] });
  panel.attachIndexer(multiIndexer);
  const roots = panel.getRootNodes();
  assert.strictEqual(roots.length, 2, 'two workspace root nodes');
  assert.strictEqual(roots[0].relative, '.', 'primary root uses relative "."');
  assert.strictEqual(roots[1].relative, rootB.replace(/\\/g, '/'), 'additional root uses absolute path');
  assert(roots.every(r => r.isRoot), 'root nodes flagged isRoot');
  panel.dispose();
  multiIndexer.dispose();
  fs.rmSync(multiRoot, { recursive: true, force: true });
  console.log('[OK] sync progress + multi-root workspace');

  const ctags = await detectCtags();
  console.log('[INFO] ctags detected: ' + (ctags ? ctags.version : 'none (fallback scanner active)'));

  indexer.dispose();
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log('\nAll self-tests passed.');
}

main().catch(err => {
  console.error('Self-test failed:', err);
  process.exit(1);
});
