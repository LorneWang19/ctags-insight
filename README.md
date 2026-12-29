<p align="center">
  <img src="https://raw.githubusercontent.com/LorneWang19/ctags-insight/main/resources/insight-color.png" alt="Ctags Insight" width="96" height="96">
</p>

# Ctags Insight（Source Insight 风格导航）

基于 **ctags** 的 VS Code 插件，把 Source Insight 的「添加目录 → 同步工程 → 符号/文件搜索 → 点击跳转」工作流带进 VS Code。索引驻留在内存中，搜索不做磁盘 IO，适合大型 C/C++ 等代码工程。

## 核心特性

- **Add Directory 目录扫描**：仿 Source Insight 的「Add and Remove Project Files」对话框，左侧工作区目录树可展开、勾选（父目录半选态显示子目录已加入），右侧列出已加入目录并可移除；支持多根目录工作区（`.code-workspace`），并可通过 **Browse...** 添加工作区外的任意目录。
- **Sync / Rebuild 同步与重建**：工具栏 / 命令面板 / 状态栏 / `Ctrl+Alt+Y` 手动同步，`Rebuild Index` 重建索引；带进度条、百分比与「正在处理的文件」实时显示，已加入目录中的文件保存、新建、删除时自动防抖同步。
- **全项目符号搜索（All Symbols）**：默认列出项目全部符号，支持子串、`*`/`?` 通配符、按符号类型过滤、大小写开关，点击结果或 `↑↓` + `Enter` 直接跳转到定义行。
- **文件大纲（Outline）**：显示当前打开文件的符号，按类/结构体缩进、按行号排列；优先显示函数名，作用域在宽度不足时让位并可悬停查看；支持即时搜索过滤与点击跳转，切换编辑器自动刷新，文件不在项目索引中时按需单独调用 ctags 扫描。
- **文件搜索（Files）**：优先完整显示文件名，目录路径在宽度不足时省略，鼠标悬停查看完整路径。
- **编辑器内跳转**：`F12` / `Ctrl+Click` 跳定义（支持 `Class::method`、`obj->method` 等限定名，以及 `#include "xxx.h"` 跳转头文件）；`Shift+F12` 查找引用；`Ctrl+T` 工作区符号；纯头文件工程里只有声明的函数也能跳转到头文件。
- **快速打开**：`Ctrl+Alt+P` 快速打开文件、`Ctrl+Alt+T` 快速跳转符号，直接查询内存索引，比 `Ctrl+P` / `Ctrl+T` 的全工作区扫描更快。

## 安装

### 方式一：安装 VSIX

在 VS Code 扩展面板点 `… → Install from VSIX…`，选择 `ctags-insight-1.0.1.vsix`；或命令行：

```bash
code --install-extension "path/to/ctags-insight-1.0.1.vsix" --force
```

> 注意：`--force` 必须放在 VSIX 路径**后面**，否则 VS Code 会忽略安装。

### 方式二：ctags 环境

插件会自动探测 **Universal Ctags** / **Exuberant Ctags**，也支持在设置中手动指定 `ctagsInsight.ctagsPath`。若未安装 ctags，插件会启用内置正则扫描器作为降级方案（功能较弱）。

Windows 可用 winget 安装：

```bash
winget install --id EricFischer.CTags
```

## 快速开始

1. 用 VS Code **文件 → 打开文件夹…** 打开你的源码目录（只打开单个文件不会建立索引）。
2. 左侧活动栏点 **Ctags Insight** 图标，打开侧边栏。
3. 点 **+ Add Directory…**（或命令面板 `Ctags Insight: Add Directory...`），在目录树中勾选源码目录，点 **OK**，会自动执行 Sync。
4. 在 **All Symbols** 输入符号名（如 `Calc*`）点击跳转；在 **Files** 输入文件名打开；在 **Outline** 过滤当前文件符号。
5. 编辑器中 `F12` / `Ctrl+Click` 跳定义，`Shift+F12` 找引用。

项目配置保存在工作区 `.vscode/ctags-insight.json`：

```json
{
  "directories": ["src", "include"],
  "excludePatterns": ["**/generated/**"]
}
```

## 快捷键与命令

| 快捷键 | 命令 | 说明 |
|---|---|---|
| `Ctrl+Alt+Y` | Sync Project | 重新同步项目索引 |
| `Ctrl+Alt+P` | Quick Open File (Index) | 基于内存索引快速打开文件 |
| `Ctrl+Alt+T` | Quick Open Symbol (Index) | 基于内存索引快速跳转符号 |
| `Ctrl+Alt+O` | Show File Outline | 打开侧边栏并聚焦文件大纲 |
| `F12` / `Ctrl+Click` | Go to Definition | 跳转到定义或声明、头文件 |
| `Shift+F12` | Find All References | 查找引用（tags + 文本引用） |
| `Ctrl+T` | Go to Symbol in Workspace | 工作区符号搜索 |

侧边栏四个标签：**All Symbols**（全项目符号）｜ **Outline**（当前文件大纲）｜ **Files**（项目文件）｜ **Project**（目录与同步状态）。

## 设置项

| 设置 | 默认值 | 说明 |
|---|---|---|
| `ctagsInsight.ctagsPath` | `""` | ctags 可执行文件路径，留空自动探测 |
| `ctagsInsight.excludePatterns` | `node_modules`、`.git`、`dist`、`build`、`out`、`__pycache__` 等 | 扫描与生成 tags 时排除的 glob 规则 |
| `ctagsInsight.autoSync` | `true` | 文件保存/新建/删除后自动同步 |
| `ctagsInsight.autoSyncDelay` | `1200` | 自动同步防抖延迟（毫秒） |
| `ctagsInsight.maxResults` | `500` | 搜索面板最大展示条数 |
| `ctagsInsight.referencesMode` | `both` | 查找引用方式：`both` / `tags` / `text` |
| `ctagsInsight.caseSensitiveSearch` | `false` | 侧边栏搜索是否区分大小写 |
| `ctagsInsight.extraCtagsArgs` | `[]` | 传给 ctags 的额外参数，如 `--langmap=...` |
| `ctagsInsight.fallbackScanner` | `true` | 无 ctags 时启用内置正则扫描器 |

## 常见问题

- **搜不到符号**：先确认 **Project** 标签里符号数 > 0；检查是否已在 **Add Directory** 中添加对应目录、排除规则是否误排了源码，然后点一次 **Sync Project**。
- **显示 Built-in scanner**：说明没有探测到 ctags，请安装 ctags 或在 `ctagsInsight.ctagsPath` 中填写绝对路径。
- **只有头文件的项目能否跳转**：可以。插件调用 ctags 时启用 `--c++-kinds=+p`，类、宏、typedef、inline 函数以及仅有声明的函数原型都会进入索引；在 `#include "xxx.h"` 行按 `F12` / `Ctrl+Click` 也可直接跳转到对应头文件。
- **想让原生 `Ctrl+P` 也变快**：在 VS Code 的 `files.exclude` / `search.exclude` 中排除大目录，与插件的 `ctagsInsight.excludePatterns` 配合使用。
- **查看运行日志**：打开「输出」面板（`Ctrl+Shift+U`），下拉选择 **Ctags Insight**，可看到激活、视图注册、Sync 扫描、ctags 探测与错误信息；也可执行命令 `Ctags Insight: Diagnostics (Show Logs)` 查看当前状态。日志同时镜像到 `%TEMP%\ctags-insight-debug.log`。

## 开发

```bash
npm install
npm run compile
npm test
npx vsce package --no-dependencies
```

`npm test` 会编译 TypeScript 并运行核心逻辑自测（tags 解析、排除规则、内置扫描、索引搜索、纯头文件跳转、include 跳转、Webview 脚本语法与视图注册）。
