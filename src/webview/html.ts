import * as vscode from 'vscode';
import { SidebarState } from '../types';

function csp(webview: vscode.Webview, nonce: string): string {
  return `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}';">`;
}

const BASE_CSS = `
:root {
  --si-bg: var(--vscode-sideBar-background, var(--vscode-editor-background));
  --si-fg: var(--vscode-editor-foreground);
  --si-muted: var(--vscode-descriptionForeground);
  --si-border: var(--vscode-panel-border, rgba(128,128,128,0.28));
  --si-hover: var(--vscode-list-hoverBackground);
  --si-active: var(--vscode-list-activeSelectionBackground);
  --si-active-fg: var(--vscode-list-activeSelectionForeground, var(--vscode-editor-foreground));
  --si-input-bg: var(--vscode-input-background);
  --si-input-fg: var(--vscode-input-foreground);
  --si-btn-bg: var(--vscode-button-background);
  --si-btn-fg: var(--vscode-button-foreground);
  --si-btn-hover: var(--vscode-button-hoverBackground);
  --si-focus: var(--vscode-focusBorder);
  --si-font: var(--vscode-editor-font-family, Consolas, 'Courier New', monospace);
  --si-ui-font: var(--vscode-font-family, -apple-system, 'Segoe UI', sans-serif);
}
* { box-sizing: border-box; }
body {
  margin: 0; padding: 0; color: var(--si-fg); background: var(--si-bg);
  font-family: var(--si-ui-font); font-size: 12px; overflow: hidden;
}
button, input, select { font-family: inherit; font-size: inherit; color: inherit; }
button { cursor: pointer; }
::-webkit-scrollbar { width: 9px; height: 9px; }
::-webkit-scrollbar-thumb { background: rgba(128,128,128,0.35); border-radius: 5px; }
::-webkit-scrollbar-track { background: transparent; }

.si-tabs { display: flex; border-bottom: 1px solid var(--si-border); background: var(--si-bg); flex: none; }
.si-tab {
  flex: 1; padding: 8px 2px; border: none; border-bottom: 2px solid transparent;
  background: transparent; color: var(--si-muted); font-weight: 600; letter-spacing: .2px; font-size: 11px;
}
.si-tab:hover { color: var(--si-fg); background: var(--si-hover); }
.si-tab.active { color: var(--si-fg); border-bottom-color: var(--vscode-focusBorder, #007acc); }
.si-tab .badge {
  display: inline-block; margin-left: 4px; padding: 0 5px; border-radius: 9px;
  background: var(--vscode-badge-background); color: var(--vscode-badge-foreground);
  font-size: 10px; line-height: 16px;
}
.si-toolbar {
  display: flex; flex-wrap: wrap; gap: 5px; padding: 7px 8px;
  border-bottom: 1px solid var(--si-border); align-items: center; flex: none;
}
.si-input {
  flex: 1; min-width: 90px; padding: 4px 7px; border-radius: 3px;
  border: 1px solid var(--vscode-input-border, transparent);
  background: var(--si-input-bg); color: var(--si-input-fg); outline: none;
}
.si-input:focus { border-color: var(--si-focus); }
.si-select {
  padding: 3px 4px; border-radius: 3px; max-width: 96px;
  background: var(--si-input-bg); color: var(--si-input-fg);
  border: 1px solid var(--vscode-input-border, transparent);
}
.si-check { display: inline-flex; align-items: center; gap: 3px; color: var(--si-muted); cursor: pointer; white-space: nowrap; }
.si-btn {
  padding: 4px 9px; border: 1px solid var(--si-border); border-radius: 3px;
  background: var(--si-input-bg); color: var(--si-fg); white-space: nowrap;
}
.si-btn:hover { background: var(--si-hover); }
.si-btn.primary { background: var(--si-btn-bg); color: var(--si-btn-fg); border-color: transparent; font-weight: 600; }
.si-btn.primary:hover { background: var(--si-btn-hover); }
.si-btn:disabled { opacity: .5; cursor: default; }
.si-list { flex: 1; overflow: auto; padding: 2px 0; outline: none; }
.si-row {
  display: flex; align-items: center; gap: 6px; padding: 3px 9px;
  cursor: pointer; white-space: nowrap; line-height: 18px;
}
.si-row:hover { background: var(--si-hover); }
.si-row.selected, .si-row:focus { background: var(--si-active); color: var(--si-active-fg); outline: none; }
.si-name { font-family: var(--si-font); font-weight: 600; overflow: hidden; text-overflow: ellipsis; }
.si-meta { color: var(--si-muted); font-family: var(--si-font); font-size: 11px; overflow: hidden; text-overflow: ellipsis; }
.si-row.selected .si-meta { color: inherit; opacity: .8; }
.si-kind {
  flex: none; display: inline-block; min-width: 50px; text-align: center;
  padding: 0 4px; border-radius: 3px; font-size: 10px; line-height: 15px;
  font-family: var(--si-font); text-transform: uppercase; letter-spacing: .3px;
}
.k-f, .k-p { background: rgba(64,140,255,.18); color: #5aa9ff; }
.k-c, .k-i, .k-s, .k-u, .k-g, .k-t { background: rgba(255,170,64,.18); color: #ffb454; }
.k-d, .k-D { background: rgba(190,120,255,.18); color: #c792ea; }
.k-v, .k-e, .k-m, .k-M { background: rgba(80,200,140,.18); color: #66d9a0; }
.k-n, .k-P, .k-F { background: rgba(120,160,200,.18); color: #9bb8d8; }
.si-file-icon { flex: none; opacity: .75; font-size: 11px; }
/* Files tab: keep the file name fully visible first; the directory path yields space and is shown on hover. */
.si-file-row .si-name { flex: 0 1 auto; min-width: 0; }
.si-file-row .si-meta { flex: 1 1 0; min-width: 0; }
/* Outline tab: prioritize the symbol name; the scope meta yields space and full qualified name is on hover. */
.si-outline-row .si-name { flex: 0 1 auto; min-width: 0; }
.si-outline-row .si-meta { flex: 1 1 0; min-width: 0; text-align: right; }
.si-outline-row .si-kind { min-width: 44px; }
.si-outline-header {
  flex: none; padding: 5px 9px; border-bottom: 1px solid var(--si-border);
  display: flex; justify-content: space-between; gap: 8px; color: var(--si-muted);
  font-family: var(--si-font); font-size: 11px;
}
.si-outline-header .fname { font-weight: 600; color: var(--si-fg); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.si-outline-header .src { flex: none; opacity: .8; }
.si-row.indent-1 .si-name { padding-left: 14px; }
.si-row.indent-2 .si-name { padding-left: 28px; }
.si-row .si-line { flex: none; color: var(--si-muted); font-family: var(--si-font); font-size: 10px; }
.si-row.selected .si-line { color: inherit; opacity: .8; }
.si-empty { padding: 18px 12px; color: var(--si-muted); text-align: center; line-height: 1.6; }
.si-status {
  flex: none; padding: 4px 9px; border-top: 1px solid var(--si-border);
  color: var(--si-muted); font-size: 11px; display: flex; justify-content: space-between; gap: 8px;
}
.si-status .warn { color: var(--vscode-editorWarning-foreground, #cca700); }
.si-project-pane { flex: 1; overflow: auto; padding: 10px; }
.si-section-title {
  font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: .5px;
  color: var(--si-muted); margin: 0 0 7px 0;
}
.si-card {
  border: 1px solid var(--si-border); border-radius: 4px; padding: 8px 10px;
  margin-bottom: 10px; background: rgba(128,128,128,.06);
}
.si-stats { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; font-size: 11px; }
.si-stat b { font-family: var(--si-font); font-size: 13px; display: block; }
.si-stat span { color: var(--si-muted); }
.si-dir {
  display: flex; align-items: center; gap: 6px; padding: 4px 6px;
  border-bottom: 1px solid var(--si-border); font-family: var(--si-font);
}
.si-dir .path { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.si-dir .remove { border: none; background: transparent; color: var(--si-muted); padding: 0 4px; font-size: 14px; }
.si-dir .remove:hover { color: var(--vscode-errorForeground, #f14c4c); }
.si-actions { display: flex; gap: 6px; flex-wrap: wrap; margin-bottom: 12px; }
.si-actions .si-btn { flex: 1; text-align: center; }
.si-note { color: var(--si-muted); font-size: 11px; line-height: 1.6; margin: 8px 0 0; }
.si-note code { font-family: var(--si-font); color: var(--si-fg); }
.si-spinner { display: inline-block; animation: si-spin 1s linear infinite; }
@keyframes si-spin { to { transform: rotate(360deg); } }
.hidden { display: none !important; }
`;

const SIDEBAR_JS = `
(function () {
  const vscode = acquireVsCodeApi();
  let state = null;
  let currentTab = 'symbols';
  let symbols = [];
  let files = [];
  let outlineSymbols = [];
  let outlineFiltered = [];
  let outlineFile = '';
  let outlineSource = 'index';
  let selectedIndex = -1;
  let searchTimer = null;
  let symbolCountLabel = '';
  let fileCountLabel = '';

  const $ = function (id) { return document.getElementById(id); };
  const tabs = document.querySelectorAll('.si-tab');
  const resultsSymbols = $('results-symbols');
  const resultsFiles = $('results-files');
  const resultsOutline = $('results-outline');
  const paneProject = $('pane-project');
  const toolbarSymbols = $('toolbar-symbols');
  const toolbarFiles = $('toolbar-files');
  const toolbarOutline = $('toolbar-outline');
  const outlineHeader = $('outline-header');

  function post(msg) { vscode.postMessage(msg); }

  function setStatus(text, warn) {
    const el = $('status-text');
    el.textContent = text;
    el.className = warn ? 'warn' : '';
  }

  function switchTab(tab) {
    currentTab = tab;
    tabs.forEach(function (b) { b.classList.toggle('active', b.dataset.tab === tab); });
    toolbarSymbols.classList.toggle('hidden', tab !== 'symbols');
    toolbarFiles.classList.toggle('hidden', tab !== 'files');
    toolbarOutline.classList.toggle('hidden', tab !== 'outline');
    outlineHeader.classList.toggle('hidden', tab !== 'outline');
    resultsSymbols.classList.toggle('hidden', tab !== 'symbols');
    resultsFiles.classList.toggle('hidden', tab !== 'files');
    resultsOutline.classList.toggle('hidden', tab !== 'outline');
    paneProject.classList.toggle('hidden', tab !== 'project');
    if (tab === 'symbols') { updateSymbolResults(symbols); }
    if (tab === 'files') { updateFileResults(files); }
    if (tab === 'outline') { updateOutlineResults(outlineSymbols); post({ type: 'getOutline' }); }
  }

  tabs.forEach(function (b) {
    b.addEventListener('click', function () { switchTab(b.dataset.tab); });
  });

  function kindClass(kind) {
    return 'k-' + String(kind || '?').charAt(0);
  }

  function updateSymbolResults(list) {
    symbols = list || [];
    selectedIndex = -1;
    resultsSymbols.innerHTML = '';
    if (!symbols.length) {
      const empty = document.createElement('div');
      empty.className = 'si-empty';
      empty.textContent = state && state.symbolCount === 0
        ? 'No symbols indexed yet.\\nAdd a directory in the Project tab and click Sync.'
        : 'No matching symbols.';
      resultsSymbols.appendChild(empty);
      symbolCountLabel = symbols.length + ' symbols';
      $('tab-badge-symbols').textContent = state ? state.symbolCount : 0;
      return;
    }
    const frag = document.createDocumentFragment();
    symbols.forEach(function (sym, i) {
      const row = document.createElement('div');
      row.className = 'si-row';
      row.dataset.index = String(i);
      const kind = document.createElement('span');
      kind.className = 'si-kind ' + kindClass(sym.kind);
      kind.textContent = sym.kindName || sym.kind;
      const name = document.createElement('span');
      name.className = 'si-name';
      name.textContent = sym.scope ? sym.scope + '::' + sym.name : sym.name;
      const meta = document.createElement('span');
      meta.className = 'si-meta';
      meta.textContent = sym.file + ':' + sym.line;
      row.appendChild(kind);
      row.appendChild(name);
      row.appendChild(meta);
      row.title = sym.name + '  (' + sym.kindName + ')\\n' + sym.file + ':' + sym.line;
      row.addEventListener('click', function () {
        selectedIndex = i;
        markSelected();
        post({ type: 'gotoSymbol', file: sym.file, line: sym.line, name: sym.name });
      });
      frag.appendChild(row);
    });
    resultsSymbols.appendChild(frag);
    symbolCountLabel = symbols.length + ' symbols';
    $('tab-badge-symbols').textContent = state ? state.symbolCount : 0;
  }

  function updateFileResults(list) {
    files = list || [];
    selectedIndex = -1;
    resultsFiles.innerHTML = '';
    if (!files.length) {
      const empty = document.createElement('div');
      empty.className = 'si-empty';
      empty.textContent = 'No matching files.';
      resultsFiles.appendChild(empty);
      fileCountLabel = files.length + ' files';
      return;
    }
    const frag = document.createDocumentFragment();
    files.forEach(function (file, i) {
      const row = document.createElement('div');
      row.className = 'si-row si-file-row';
      row.dataset.index = String(i);
      row.title = file;
      const icon = document.createElement('span');
      icon.className = 'si-file-icon';
      icon.textContent = '▤';
      const name = document.createElement('span');
      name.className = 'si-name';
      const parts = file.split('/');
      name.textContent = parts[parts.length - 1];
      name.title = file;
      const meta = document.createElement('span');
      meta.className = 'si-meta';
      meta.textContent = parts.length > 1 ? parts.slice(0, -1).join('/') + '/' : '';
      meta.title = file;
      row.appendChild(icon);
      row.appendChild(name);
      row.appendChild(meta);
      row.addEventListener('click', function () {
        selectedIndex = i;
        markSelected();
        post({ type: 'openFile', file: file });
      });
      frag.appendChild(row);
    });
    resultsFiles.appendChild(frag);
    fileCountLabel = files.length + ' files';
    $('tab-badge-files').textContent = state ? state.fileCount : 0;
  }

  function wildcardRx(q) {
    let out = '^';
    for (let i = 0; i < q.length; i++) {
      const c = q.charAt(i);
      if (c === '*') { out += '.*'; }
      else if (c === '?') { out += '.'; }
      else if ('.+^$()|[]{}'.indexOf(c) >= 0) { out += '\\\\' + c; }
      else { out += c; }
    }
    return new RegExp(out + '$');
  }

  function outlineMatches(sym, query, kindFilter, caseSensitive) {
    if (kindFilter && sym.kindName !== kindFilter && sym.kind !== kindFilter) { return false; }
    if (!query) { return true; }
    const full = sym.scope ? sym.scope + '::' + sym.name : sym.name;
    const cmp = caseSensitive ? full : full.toLowerCase();
    const q = caseSensitive ? query : query.toLowerCase();
    if (/[*?]/.test(q)) {
      return wildcardRx(q).test(cmp);
    }
    return cmp.includes(q);
  }

  function outlineIndent(sym) {
    if (!sym.scope) { return 0; }
    const owners = ['c', 's', 'u', 'g', 'i', 'n'];
    const hasOwner = outlineSymbols.some(function (s) {
      return s !== sym && s.name === sym.scope && owners.indexOf(String(s.kind).charAt(0)) >= 0;
    });
    return hasOwner ? 1 : 0;
  }

  function updateOutlineResults(list) {
    outlineSymbols = list || [];
    selectedIndex = -1;
    resultsOutline.innerHTML = '';
    const q = $('outline-query').value.trim();
    const kindFilter = $('outline-kind').value;
    const caseSensitive = $('outline-case').checked;
    outlineFiltered = outlineSymbols.filter(function (sym) {
      return outlineMatches(sym, q, kindFilter, caseSensitive);
    });
    $('tab-badge-outline').textContent = outlineSymbols.length;
    if (!outlineFiltered.length) {
      const empty = document.createElement('div');
      empty.className = 'si-empty';
      empty.textContent = !outlineFile
        ? 'Open a file to see its outline.'
        : (outlineSymbols.length ? 'No matching symbols in this file.' : 'No symbols found for this file.');
      resultsOutline.appendChild(empty);
      return;
    }
    const frag = document.createDocumentFragment();
    outlineFiltered.forEach(function (sym, i) {
      const fullName = sym.scope ? sym.scope + '::' + sym.name : sym.name;
      const row = document.createElement('div');
      row.className = 'si-row si-outline-row indent-' + outlineIndent(sym);
      row.dataset.index = String(i);
      const kind = document.createElement('span');
      kind.className = 'si-kind ' + kindClass(sym.kind);
      kind.textContent = sym.kindName || sym.kind;
      const name = document.createElement('span');
      name.className = 'si-name';
      name.textContent = sym.name;
      name.title = fullName;
      const meta = document.createElement('span');
      meta.className = 'si-meta';
      meta.textContent = sym.scope || '';
      meta.title = fullName;
      const line = document.createElement('span');
      line.className = 'si-line';
      line.textContent = ':' + sym.line;
      row.appendChild(kind);
      row.appendChild(name);
      row.appendChild(meta);
      row.appendChild(line);
      row.title = fullName + ' (' + sym.kindName + ') - line ' + sym.line;
      row.addEventListener('click', function () {
        selectedIndex = i;
        markSelected();
        post({ type: 'gotoSymbol', file: outlineFile, line: sym.line, name: sym.name });
      });
      frag.appendChild(row);
    });
    resultsOutline.appendChild(frag);
  }

  function markSelected() {
    const container = currentTab === 'symbols' ? resultsSymbols
      : (currentTab === 'outline' ? resultsOutline : resultsFiles);
    const rows = container.querySelectorAll('.si-row');
    rows.forEach(function (r, i) { r.classList.toggle('selected', i === selectedIndex); });
    if (selectedIndex >= 0 && rows[selectedIndex]) {
      rows[selectedIndex].scrollIntoView({ block: 'nearest' });
    }
  }

  function triggerSearch() {
    if (currentTab === 'outline') {
      updateOutlineResults(outlineSymbols);
      return;
    }
    const caseSensitive = $('case-sensitive').checked;
    if (currentTab === 'symbols') {
      post({
        type: 'searchSymbols',
        query: $('symbol-query').value,
        limit: 1000,
        kindFilter: $('symbol-kind').value,
        caseSensitive: caseSensitive
      });
    } else {
      post({
        type: 'searchFiles',
        query: $('file-query').value,
        limit: 300,
        caseSensitive: caseSensitive
      });
    }
  }

  ['symbol-query', 'symbol-kind', 'file-query', 'case-sensitive', 'outline-query', 'outline-kind', 'outline-case'].forEach(function (id) {
    const el = $(id);
    const evt = el.tagName === 'SELECT' || el.type === 'checkbox' ? 'change' : 'input';
    el.addEventListener(evt, function () {
      if (searchTimer) { clearTimeout(searchTimer); }
      searchTimer = setTimeout(triggerSearch, 110);
    });
    if (el.tagName === 'INPUT' && el.type === 'text') {
      el.addEventListener('keydown', function (e) {
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          const list = currentTab === 'symbols' ? symbols
            : (currentTab === 'outline' ? outlineFiltered : files);
          if (!list.length) { return; }
          e.preventDefault();
          selectedIndex = e.key === 'ArrowDown'
            ? Math.min(list.length - 1, selectedIndex + 1)
            : Math.max(0, selectedIndex - 1);
          markSelected();
        } else if (e.key === 'Enter' && selectedIndex >= 0) {
          e.preventDefault();
          if (currentTab === 'symbols') {
            const sym = symbols[selectedIndex];
            post({ type: 'gotoSymbol', file: sym.file, line: sym.line, name: sym.name });
          } else if (currentTab === 'outline') {
            const sym = outlineFiltered[selectedIndex];
            post({ type: 'gotoSymbol', file: outlineFile, line: sym.line, name: sym.name });
          } else {
            post({ type: 'openFile', file: files[selectedIndex] });
          }
        }
      });
    }
  });

  $('btn-add-dir').addEventListener('click', function () { post({ type: 'addDirectory' }); });
  $('btn-sync').addEventListener('click', function () { post({ type: 'sync' }); });
  $('btn-rebuild').addEventListener('click', function () { post({ type: 'rebuild' }); });
  $('btn-add-dir-top').addEventListener('click', function () { post({ type: 'addDirectory' }); });
  $('btn-sync-top').addEventListener('click', function () { post({ type: 'sync' }); });
  $('btn-settings').addEventListener('click', function () { post({ type: 'openSettings' }); });
  $('btn-refresh-outline').addEventListener('click', function () { post({ type: 'getOutline' }); });

  function renderProject(s) {
    $('stat-symbols').textContent = String(s.symbolCount);
    $('stat-files').textContent = String(s.fileCount);
    $('stat-dirs').textContent = String(s.directoryCount);
    $('stat-engine').textContent = s.engine === 'ctags' ? 'Universal/Exuberant Ctags' : (s.engine === 'fallback' ? 'Built-in scanner' : 'Not synced');
    $('stat-time').textContent = s.lastSync ? new Date(s.lastSync).toLocaleTimeString() : '-';
    $('stat-ctags').textContent = s.ctagsPath || '(auto)';
    $('tab-badge-symbols').textContent = s.symbolCount;
    $('tab-badge-files').textContent = s.fileCount;
    $('btn-sync').disabled = !!s.syncing;
    $('btn-sync').textContent = s.syncing ? 'Syncing...' : 'Sync Project';
    $('btn-sync-top').disabled = !!s.syncing;
    $('btn-sync-top').textContent = s.syncing ? 'Syncing' : 'Sync';
    const warn = $('project-warning');
    if (s.error) {
      warn.textContent = s.error;
      warn.classList.remove('hidden');
    } else {
      warn.classList.add('hidden');
    }

    const dirList = $('dir-list');
    dirList.innerHTML = '';
    if (!s.directories.length) {
      const empty = document.createElement('div');
      empty.className = 'si-empty';
      empty.textContent = 'No directories in project.\\nClick "Add Directory..." to scan source folders.';
      dirList.appendChild(empty);
    } else {
      s.directories.forEach(function (dir) {
        const row = document.createElement('div');
        row.className = 'si-dir';
        const icon = document.createElement('span');
        icon.textContent = '📁';
        const path = document.createElement('span');
        path.className = 'path';
        path.textContent = dir;
        path.title = dir;
        const rm = document.createElement('button');
        rm.className = 'remove';
        rm.textContent = '×';
        rm.title = 'Remove directory';
        rm.addEventListener('click', function () { post({ type: 'removeDirectory', directory: dir }); });
        row.appendChild(icon);
        row.appendChild(path);
        row.appendChild(rm);
        dirList.appendChild(row);
      });
    }
    $('project-excludes').textContent = s.excludePatterns.length
      ? s.excludePatterns.slice(0, 8).join(', ') + (s.excludePatterns.length > 8 ? ' ...' : '')
      : '(none)';
  }

  window.addEventListener('message', function (event) {
    const msg = event.data;
    if (msg.type === 'state') {
      state = msg.state;
      renderProject(state);
      setStatus(state.syncedDirectories.length
        ? state.symbolCount + ' symbols · ' + state.fileCount + ' files'
        : 'Add a directory to begin', !!state.error);
      triggerSearch();
    } else if (msg.type === 'symbolResults') {
      updateSymbolResults(msg.results);
      setStatus((msg.truncated ? '>' : '') + symbolCountLabel
        + (state ? ' / ' + state.symbolCount + ' total' : '')
        + (msg.query ? ' · "' + msg.query + '"' : ''), false);
    } else if (msg.type === 'fileResults') {
      updateFileResults(msg.results);
      setStatus((msg.truncated ? '>' : '') + fileCountLabel + (msg.query ? ' · "' + msg.query + '"' : ''), false);
    } else if (msg.type === 'switchTab') {
      switchTab(msg.tab);
    } else if (msg.type === 'outlineResults') {
      outlineFile = msg.file;
      outlineSource = msg.source;
      $('outline-filename').textContent = msg.file || '(no active file)';
      $('outline-source').textContent = msg.file
        ? msg.total + ' symbols · ' + (msg.source === 'index' ? 'project index' : 'on-demand')
        : '';
      updateOutlineResults(msg.symbols);
      if (currentTab === 'outline') {
        setStatus(msg.file ? msg.total + ' symbols in ' + msg.file : 'Open a file to see its outline', false);
      }
    } else if (msg.type === 'status') {
      setStatus(msg.text, !!msg.busy);
    } else if (msg.type === 'error') {
      setStatus(msg.message, true);
    }
  });

  post({ type: 'ready' });
})();
`;

const SIDEBAR_BODY = `
<div class="si-app" style="display:flex;flex-direction:column;height:100vh;">
  <div class="si-tabs">
    <button class="si-tab active" data-tab="symbols" title="All symbols in project directories">All Symbols<span class="badge" id="tab-badge-symbols">0</span></button>
    <button class="si-tab" data-tab="outline" title="Symbols in the active file">Outline<span class="badge" id="tab-badge-outline">0</span></button>
    <button class="si-tab" data-tab="files">Files<span class="badge" id="tab-badge-files">0</span></button>
    <button class="si-tab" data-tab="project">Project</button>
  </div>

  <div class="si-toolbar" id="toolbar-symbols">
    <input class="si-input" id="symbol-query" type="text" placeholder="Filter all project symbols (* wildcard)" spellcheck="false">
    <select class="si-select" id="symbol-kind" title="Filter by symbol kind">
      <option value="">All</option>
      <option value="function">function</option>
      <option value="prototype">prototype</option>
      <option value="class">class</option>
      <option value="struct">struct</option>
      <option value="member">member</option>
      <option value="macro">macro</option>
      <option value="variable">variable</option>
      <option value="typedef">typedef</option>
      <option value="enum">enum</option>
      <option value="enumerator">enumerator</option>
    </select>
    <label class="si-check" title="Case sensitive"><input type="checkbox" id="case-sensitive">Aa</label>
  </div>

  <div class="si-toolbar hidden" id="toolbar-outline">
    <input class="si-input" id="outline-query" type="text" placeholder="Filter symbols in this file..." spellcheck="false">
    <select class="si-select" id="outline-kind" title="Filter by symbol kind">
      <option value="">All</option>
      <option value="function">function</option>
      <option value="prototype">prototype</option>
      <option value="class">class</option>
      <option value="struct">struct</option>
      <option value="member">member</option>
      <option value="macro">macro</option>
      <option value="variable">variable</option>
      <option value="typedef">typedef</option>
      <option value="enum">enum</option>
      <option value="enumerator">enumerator</option>
    </select>
    <label class="si-check" title="Case sensitive"><input type="checkbox" id="outline-case">Aa</label>
    <button class="si-btn" id="btn-refresh-outline" title="Refresh outline">Refresh</button>
  </div>

  <div class="si-toolbar hidden" id="toolbar-files">
    <input class="si-input" id="file-query" type="text" placeholder="Find file (* wildcard)" spellcheck="false">
  </div>

  <div class="si-outline-header hidden" id="outline-header">
    <span class="fname" id="outline-filename">(no active file)</span>
    <span class="src" id="outline-source"></span>
  </div>

  <div class="si-list" id="results-symbols" tabindex="0"></div>
  <div class="si-list hidden" id="results-outline" tabindex="0"></div>
  <div class="si-list hidden" id="results-files" tabindex="0"></div>

  <div class="si-project-pane hidden" id="pane-project">
    <div class="si-actions">
      <button class="si-btn primary" id="btn-add-dir">+ Add Directory...</button>
      <button class="si-btn" id="btn-sync">Sync Project</button>
    </div>
    <div class="si-card">
      <div class="si-section-title">Project Index</div>
      <div class="si-stats">
        <div class="si-stat"><b id="stat-symbols">0</b><span>Symbols</span></div>
        <div class="si-stat"><b id="stat-files">0</b><span>Files</span></div>
        <div class="si-stat"><b id="stat-dirs">0</b><span>Directories</span></div>
        <div class="si-stat"><b id="stat-time">-</b><span>Last Sync</span></div>
      </div>
      <div class="si-note">Engine: <code id="stat-engine">-</code><br>ctags: <code id="stat-ctags">-</code></div>
    </div>
    <div class="si-note hidden" id="project-warning" style="color:var(--vscode-editorWarning-foreground,#cca700);"></div>
    <div class="si-section-title">Project Directories</div>
    <div id="dir-list"></div>
    <div class="si-actions" style="margin-top:12px;">
      <button class="si-btn" id="btn-rebuild">Rebuild Index</button>
      <button class="si-btn" id="btn-settings">Settings</button>
    </div>
    <div class="si-note">Excluded: <code id="project-excludes"></code></div>
    <div class="si-note">Fast open: <code>Ctrl+Alt+P</code> files, <code>Ctrl+Alt+T</code> symbols (in-memory index). Editor: <code>Ctrl+Click</code> / <code>F12</code> definition, <code>Shift+F12</code> references, <code>Ctrl+Alt+Y</code> sync.</div>
  </div>

  <div class="si-status">
    <span id="status-text">Initializing...</span>
    <span style="display:flex;gap:8px;">
      <button class="si-btn" id="btn-add-dir-top" style="padding:0 5px;" title="Add Directory">+ Dir</button>
      <button class="si-btn" id="btn-sync-top" style="padding:0 5px;" title="Sync Project">Sync</button>
    </span>
  </div>
</div>
`;

export function sidebarHtml(webview: vscode.Webview, nonce: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  ${csp(webview, nonce)}
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <style>${BASE_CSS}</style>
</head>
<body>
${SIDEBAR_BODY}
<script nonce="${nonce}">${SIDEBAR_JS}</script>
</body>
</html>`;
}

const ADDDIR_JS = `
(function () {
  const vscode = acquireVsCodeApi();
  let currentDirs = [];
  let selected = new Set();
  let expanded = new Set();
  let nodeCache = new Map();

  const $ = function (id) { return document.getElementById(id); };
  function post(msg) { vscode.postMessage(msg); }

  function relOf(node) {
    return node.relative || node.name;
  }

  function descendantOf(dir, root) {
    if (root === '.') { return dir !== '.'; }
    return dir !== root && dir.toLowerCase().startsWith(root.toLowerCase() + '/');
  }

  function normalizeSelection() {
    const list = Array.from(selected);
    const filtered = list.filter(function (dir) {
      return !list.some(function (other) { return other !== dir && descendantOf(dir, other); });
    });
    selected = new Set(filtered);
  }

  function renderSelected() {
    const el = $('selected-list');
    el.innerHTML = '';
    normalizeSelection();
    const list = Array.from(selected).sort();
    $('selected-count').textContent = list.length + ' directories';
    if (!list.length) {
      const empty = document.createElement('div');
      empty.className = 'si-empty';
      empty.textContent = 'No directories selected.';
      el.appendChild(empty);
      return;
    }
    list.forEach(function (dir) {
      const row = document.createElement('div');
      row.className = 'si-dir';
      const icon = document.createElement('span');
      icon.textContent = '📁';
      const path = document.createElement('span');
      path.className = 'path';
      path.textContent = dir;
      path.title = dir;
      const rm = document.createElement('button');
      rm.className = 'remove';
      rm.textContent = '×';
      rm.addEventListener('click', function () {
        selected.delete(dir);
        renderSelected();
        renderTree();
      });
      row.appendChild(icon);
      row.appendChild(path);
      row.appendChild(rm);
      el.appendChild(row);
    });
  }

  function nodeState(node) {
    const rel = relOf(node);
    if (selected.has(rel)) { return 'checked'; }
    let hasChild = false;
    selected.forEach(function (dir) {
      if (descendantOf(dir, rel)) { hasChild = true; }
    });
    return hasChild ? 'indeterminate' : 'unchecked';
  }

  function createNodeElement(node, depth) {
    const rel = relOf(node);
    const wrap = document.createElement('div');
    wrap.className = 'tree-node';
    wrap.style.paddingLeft = (8 + depth * 15) + 'px';

    const cb = document.createElement('input');
    cb.type = 'checkbox';
    const st = nodeState(node);
    cb.checked = st === 'checked';
    cb.indeterminate = st === 'indeterminate';
    cb.title = 'Include ' + rel + ' in project';
    cb.addEventListener('change', function () {
      if (cb.checked) {
        selected.add(rel);
        Array.from(selected).forEach(function (dir) {
          if (descendantOf(dir, rel)) { selected.delete(dir); }
        });
      } else {
        selected.delete(rel);
      }
      renderSelected();
      renderTree();
    });

    const caret = document.createElement('span');
    caret.className = 'tree-caret';
    caret.textContent = expanded.has(rel) ? '▾' : '▸';
    caret.style.cursor = 'pointer';
    caret.addEventListener('click', function () {
      if (expanded.has(rel)) {
        expanded.delete(rel);
      } else {
        expanded.add(rel);
        if (!nodeCache.has(rel)) {
          post({ type: 'requestNodes', path: rel });
        }
      }
      renderTree();
    });

    const icon = document.createElement('span');
    icon.textContent = node.isRoot ? '🗂' : '📁';
    const label = document.createElement('span');
    label.className = node.isRoot ? 'tree-label tree-root' : 'tree-label';
    label.textContent = node.name;
    label.title = rel;
    label.addEventListener('click', function () { caret.click(); });

    wrap.appendChild(cb);
    wrap.appendChild(caret);
    wrap.appendChild(icon);
    wrap.appendChild(label);
    return wrap;
  }

  function renderTree() {
    const container = $('tree');
    const filter = $('dir-search').value.trim().toLowerCase();
    container.innerHTML = '';
    const rootNodes = nodeCache.get('__root__') || [];
    const frag = document.createDocumentFragment();

    function addNodes(nodes, depth) {
      for (const node of nodes) {
        const rel = relOf(node);
        const children = nodeCache.get(rel) || [];
        const matchSelf = !filter || node.name.toLowerCase().includes(filter) || rel.toLowerCase().includes(filter);
        const matchChild = children.some(function (c) { return c.name.toLowerCase().includes(filter) || relOf(c).toLowerCase().includes(filter); });
        if (matchSelf || matchChild || !filter) {
          frag.appendChild(createNodeElement(node, depth));
        }
        if ((expanded.has(rel) || filter) && children.length) {
          addNodes(children, depth + 1);
        }
      }
    }
    addNodes(rootNodes, 0);
    if (!rootNodes.length) {
      const empty = document.createElement('div');
      empty.className = 'si-empty';
      empty.textContent = 'No subdirectories found.';
      frag.appendChild(empty);
    }
    container.appendChild(frag);
  }

  function apply() {
    post({ type: 'confirmAddDirectories', directories: Array.from(selected) });
  }

  $('btn-ok').addEventListener('click', function () { apply(); });
  $('btn-cancel').addEventListener('click', function () { post({ type: 'closeAddDirectory' }); });
  $('btn-sync').addEventListener('click', function () { apply(); });
  $('btn-browse').addEventListener('click', function () { post({ type: 'browseDirectories' }); });
  $('btn-select-all').addEventListener('click', function () {
    const rootNodes = nodeCache.get('__root__') || [];
    rootNodes.forEach(function (n) { selected.add(relOf(n)); });
    renderSelected();
    renderTree();
  });
  $('btn-clear').addEventListener('click', function () {
    selected.clear();
    renderSelected();
    renderTree();
  });
  $('dir-search').addEventListener('input', renderTree);

  window.addEventListener('message', function (event) {
    const msg = event.data;
    if (msg.type === 'state') {
      currentDirs = msg.state.directories || [];
      selected = new Set(currentDirs);
      $('workspace-name').textContent = msg.state.workspaceName || 'Workspace';
      renderSelected();
      renderTree();
    } else if (msg.type === 'directoryNodes') {
      if (msg.path === '__root__') {
        nodeCache.set('__root__', msg.nodes);
      } else {
        nodeCache.set(msg.path, msg.nodes);
      }
      renderTree();
    } else if (msg.type === 'addRoots') {
      const roots = nodeCache.get('__root__') || [];
      const seen = new Set(roots.map(function (n) { return String(n.path).toLowerCase(); }));
      (msg.nodes || []).forEach(function (n) {
        const key = String(n.path).toLowerCase();
        if (!seen.has(key)) { roots.push(n); seen.add(key); }
      });
      nodeCache.set('__root__', roots);
      (msg.selected || []).forEach(function (dir) { selected.add(dir); });
      renderSelected();
      renderTree();
    } else if (msg.type === 'status') {
      $('status-text').textContent = msg.text;
    }
  });

  post({ type: 'ready' });
})();
`;

const ADDDIR_BODY = `
<div style="display:flex;flex-direction:column;height:100vh;">
  <div style="padding:10px 12px;border-bottom:1px solid var(--si-border);">
    <div style="font-size:14px;font-weight:700;margin-bottom:4px;">Add and Remove Project Files</div>
    <div class="si-note" style="margin:0;">Select directories to scan with ctags. Project: <code id="workspace-name">Workspace</code></div>
  </div>

  <div class="si-toolbar">
    <input class="si-input" id="dir-search" type="text" placeholder="Filter directories..." spellcheck="false">
    <button class="si-btn" id="btn-browse" title="Browse for a directory outside the workspace">Browse...</button>
    <button class="si-btn" id="btn-select-all">Select Roots</button>
    <button class="si-btn" id="btn-clear">Clear</button>
  </div>

  <div style="flex:1;display:flex;min-height:0;">
    <div style="flex:1.4;display:flex;flex-direction:column;border-right:1px solid var(--si-border);min-width:0;">
      <div class="si-section-title" style="padding:7px 10px 4px;margin:0;border-bottom:1px solid var(--si-border);">Workspace Directories</div>
      <div class="si-list" id="tree" style="padding:4px 0;"></div>
    </div>
    <div style="flex:1;display:flex;flex-direction:column;min-width:0;">
      <div class="si-section-title" style="padding:7px 10px 4px;margin:0;border-bottom:1px solid var(--si-border);">Included in Project <span id="selected-count" style="text-transform:none;font-weight:400;"></span></div>
      <div class="si-list" id="selected-list" style="padding:4px 0;"></div>
    </div>
  </div>

  <div style="display:flex;gap:8px;justify-content:flex-end;padding:9px 12px;border-top:1px solid var(--si-border);">
    <button class="si-btn" id="btn-sync" title="Apply and Sync">Sync Now</button>
    <button class="si-btn" id="btn-cancel">Cancel</button>
    <button class="si-btn primary" id="btn-ok">OK</button>
  </div>
  <div class="si-status"><span id="status-text">Check directories to include</span></div>
</div>
`;

export function addDirectoryHtml(webview: vscode.Webview, nonce: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  ${csp(webview, nonce)}
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <style>
    ${BASE_CSS}
    .tree-node { display:flex; align-items:center; gap:5px; padding-top:3px; padding-bottom:3px; line-height:18px; }
    .tree-node:hover { background: var(--si-hover); }
    .tree-caret { width:12px; text-align:center; color:var(--si-muted); flex:none; }
    .tree-label { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font-family:var(--si-font); cursor:pointer; }
    .tree-root { font-weight:700; }
    .tree-node input[type=checkbox] { margin:0; flex:none; }
  </style>
</head>
<body>
${ADDDIR_BODY}
<script nonce="${nonce}">${ADDDIR_JS}</script>
</body>
</html>`;
}

export function noWorkspaceHtml(webview: vscode.Webview, nonce: string): string {
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8">
  ${csp(webview, nonce)}
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <style>${BASE_CSS}</style>
</head>
<body>
  <div style="padding:16px 12px;line-height:1.7;">
    <div style="font-weight:700;font-size:13px;margin-bottom:8px;">请先打开一个项目文件夹</div>
    <div class="si-note">Ctags Insight 需要工作区才能扫描目录和建立符号索引。<br><br>
    在 VS Code 中点击 <code>文件 → 打开文件夹…</code> 打开你的源码目录，本面板会自动切换为项目视图。</div>
  </div>
</body>
</html>`;
}

export function initialStateHtml(state: SidebarState): string {
  return JSON.stringify(state);
}
