# Tailpiece（尾花）设计文档

> 一个把 Markdown 当纯文本写、却看起来像排版好的文档的开源桌面编辑器。
>
> 项目名：**Tailpiece**（尾花）｜npm 与 GitHub 均无同名软件（见附录 D）
> 文档版本：v0.2（立项稿）｜状态：待评审
> 技术栈：Tauri 2 + Vue 3 + Vite + shadcn-vue + CodeMirror 6

---

## 目录

1. [项目概述](#1-项目概述)
2. [竞品与差异化](#2-竞品与差异化)
3. [需求范围](#3-需求范围)
4. [技术选型](#4-技术选型)
5. [系统架构](#5-系统架构)
6. [编辑器内核设计](#6-编辑器内核设计)
7. [应用状态与持久化](#7-应用状态与持久化)
8. [UI / UX 设计](#8-ui--ux-设计)
9. [导出方案](#9-导出方案)
10. [工程规范](#10-工程规范)
11. [开源治理](#11-开源治理)
12. [风险登记册](#12-风险登记册)
13. [里程碑与排期](#13-里程碑与排期)
14. [待决问题](#14-待决问题)
15. [附录](#15-附录)

---

## 1. 项目概述

### 1.1 一句话定位

**Typora 的免费开源替代品**：单栏沉浸式写作，语法符号在你离开时自动隐去，文件在磁盘上永远是干净的 `.md` 纯文本。

### 1.2 目标用户

| 用户 | 场景 | 核心诉求 |
| --- | --- | --- |
| 写作者 / 博主 | 长文中英文混排写作 | 不被打扰、导出好看 |
| 程序员 | 写 README、技术方案、周报 | 代码块、表格、Mermaid |
| 学生 / 研究者 | 笔记、论文草稿 | 公式、引用、大纲跳转 |
| 前 Typora 用户 | 不想付费或想自定义 | 手感一致、零迁移成本 |

### 1.3 设计原则（优先级从高到低）

1. **源码即真相（Source of Truth）**：磁盘上是纯 Markdown，编辑器内部也只有一份纯文本，不存在"富文本模型与源码的双向同步"。这一条能砍掉 80% 的格式丢失类 bug。
2. **零迁移成本**：不引入私有语法、私有文件格式、私有目录结构。删掉本应用，文件照常可用。
3. **手感优先于功能**：宁可少做一个功能，也不让打字出现卡顿、光标跳动、候选词错位。
4. **可 hack**：主题、快捷键、CSS 都可被用户覆盖；核心逻辑与技术外壳解耦。
5. **KISS**：优先选择成熟依赖而不是自研轮子；每个自研模块必须能说清"为什么现成的不能用"。

### 1.4 明确不做（Non-goals）

- 不做**云同步 / 账号系统**（v1.0 之前）。用户用 Git、iCloud、OneDrive、Syncthing 自行解决。
- 不做**双链笔记 / 知识图谱**（那是 Obsidian、思源的地盘，进来就是红海）。
- 不做**移动端 App**（Tauri 2 技术上支持，但触屏的所见即所得是另一套交互，单独项目量级）。
- 不做**所见即所得表格的像素级复刻**（分阶段实现，见 6.5）。
- 不做**插件市场**（预留扩展点，见 6.9 与 14）。

---

## 2. 竞品与差异化

| 产品 | 授权 | 优势 | 我们不做的部分 |
| --- | --- | --- | --- |
| Typora | 商业（约 $15 买断，3 台设备） | 手感标杆，隐语法最自然 | 收费、闭源、不接受社区贡献 |
| Obsidian | 个人免费 / 商用收费，闭源 | 插件生态、双链 | 双链、图谱、插件市场 |
| MarkText | MIT 开源 | 界面几乎复刻 Typora | 已停滞在 0.17.x，我们接棒 |
| Vditor | MIT 开源 | 自带所见即所得内核 | 我们用它做备选方案，不自研 contenteditable |
| 思源 SiYuan | AGPL 开源 | 块引用、中文本地化 | 块级数据库模型（与"纯文本单一真相"冲突） |
| Zettlr | GPL 开源 | 学术引用、Pandoc 生态 | 引用管理、文献库 |

**差异化落点**（三条，缺一不可）：

1. **纯文本单一真相 + 现代前端**：不学 Muya 自研 contenteditable 内核，用 CodeMirror 6 的装饰器路线，bug 面积小一个量级。
2. **现代 UI**：shadcn-vue + Tailwind，深色模式、命令面板、细腻动效——这是 MarkText 最显老的地方。
3. **Tauri 体积优势**：安装包目标 < 15 MB，冷启动 < 500 ms（Electron 系普遍 100 MB+）。

---

## 3. 需求范围

优先级：`P0` 必须有、`P1` 应该有、`P2` 可以有、`P3` 以后再说。

### 3.1 功能清单

| 模块 | 功能 | 优先级 | 里程碑 |
| --- | --- | --- | --- |
| 文件 | 打开单文件 / 打开文件夹（工作区） | P0 | M1 |
| 文件 | 新建、保存、另存为、最近文件 | P0 | M1 |
| 文件 | 自动保存（debounce + 原子写） | P0 | M1 |
| 文件 | 外部修改检测与冲突提示 | P1 | M2 |
| 文件 | 拖拽打开、文件关联（双击 .md 打开） | P1 | M3 |
| 文件 | 单实例（二次打开复用窗口 + 新标签） | P1 | M3 |
| 编辑器 | 语法符号自动隐藏 / 光标处还原 | P0 | M1 |
| 编辑器 | 代码块高亮、行内代码 | P0 | M1 |
| 编辑器 | 数学公式（KaTeX，行内 + 块级） | P0 | M1 |
| 编辑器 | 标题 / 引用 / 列表 / 分割线 / 任务列表渲染 | P0 | M1 |
| 编辑器 | 快捷键（加粗、斜体、标题、链接…） | P0 | M1 |
| 编辑器 | 查找替换（含正则） | P1 | M2 |
| 编辑器 | 图片拖拽 / 粘贴落盘 + 相对路径 | P1 | M2 |
| 编辑器 | 大纲（TOC）侧栏与跳转 | P1 | M2 |
| 编辑器 | 表格：只读渲染 + 源码编辑 | P1 | M2 |
| 编辑器 | 表格：可视化增删行列 | P2 | M4 |
| 编辑器 | Mermaid 图表 | P1 | M2 |
| 编辑器 | 链接跳转（Ctrl+Click 打开） | P1 | M2 |
| 编辑器 | 类型辅助（列表自动续写、Tab 缩进） | P1 | M2 |
| 编辑器 | 粘贴 HTML → Markdown | P2 | M3 |
| 界面 | 多标签页 + 未保存态标记 | P0 | M1 |
| 界面 | 深色 / 浅色 / 跟随系统 | P0 | M1 |
| 界面 | 状态栏（字数、行号、编码） | P1 | M2 |
| 界面 | 命令面板（Ctrl+K） | P2 | M3 |
| 界面 | ~~专注模式 / 打字机模式~~ **已移除**（见 §8.1） | — | — |
| 界面 | 多语言（zh-CN / en） | P1 | M2 |
| 导出 | 导出 HTML（自包含样式） | P1 | M2 |
| 导出 | 导出 / 打印 PDF | P1 | M3 |
| 导出 | 导出图片（长图） | P3 | — |
| 系统 | 自动更新（GitHub Release） | P2 | M4 |
| 系统 | 会话恢复（崩溃 / 重启还原标签） | P2 | M4 |

### 3.2 MVP 判定标准（M1 的验收口径）

> 打开一个文件夹 → 双击 md 文件 → 打字有语法高亮且符号自动隐去 → 关掉应用 → 文件内容正确、格式未变。

不满足这条的，其他功能一律往后排。

---

## 4. 技术选型

### 4.1 选型总表

| 层 | 选型 | 版本基线 | 说明 |
| --- | --- | --- | --- |
| 桌面壳 | Tauri | 2.x（Rust stable ≥ 1.77） | 见 4.2 |
| 前端框架 | Vue 3（`<script setup>` + TS） | 3.5+ | |
| 构建 | Vite | 7.x | |
| 包管理 | pnpm | 11.x | |
| 样式 | Tailwind CSS 4（`@tailwindcss/vite`）+ `styles/tokens.css` | 4.3+ | Tailwind 只做 preflight、令牌映射与浮层布局；正文排版一律写 CSS 变量 |
| 组件 | shadcn-vue（reka-ui 原语，源码进仓库） | 2.x | 已落地：button / dialog / alert-dialog / command / select / slider / switch / label / separator / input |
| 编辑器内核 | CodeMirror 6 | 6.x | 见 4.3 |
| 状态 | 无全局状态库 | — | 单视图桌面应用，状态住在 `App.vue` 的 refs 里；Pinia 暂不引入 |
| Markdown AST | unified + remark-parse / remark-gfm / remark-rehype / rehype-stringify | 11.x / 4.x / 11.x / 10.x | **只在导出时动态 import**，不进主包，不参与编辑 |
| 高亮 | Shiki（异步，带缓存） | 3.x | 计划（M4 之后，按语言按需加载） |
| 公式 | KaTeX | 0.16+ | 计划 |
| 图表 | mermaid | 11.x | 计划 |
| 图标 | `@lucide/vue` | 1.6+ | `lucide-vue-next` 已废弃 |
| 路由 | 无路由 | — | 桌面应用单视图，自研面板切换 |
| 测试 | `node:test` + `cargo test` | — | 前端只测 core 纯逻辑（`node --test test/*.test.ts`），不引 Vitest |

### 4.2 为什么是 Tauri 2 而不是 Electron

| 维度 | Tauri 2 | Electron |
| --- | --- | --- |
| 安装包 | ~10 MB | ~120 MB |
| 内存占用 | 依赖系统 WebView，通常更低 | 自带 Chromium，稳定但更重 |
| 渲染一致性 | Windows: WebView2 / macOS: WKWebView / Linux: WebKitGTK（**有差异**） | 三端同一 Chromium |
| 原生能力 | Rust 侧，强、安全、权限可细粒度管控 | Node 全能力，方便但权限大 |
| 生态 / 踩坑量 | 小，遇到问题只能自己啃 | 大，随便搜都有答案 |
| 首编速度 | 慢（Rust 编译） | 快 |

**结论**：体积与安全模型是这类工具的核心卖点，选 Tauri 2。

**必须承受的代价**（写进风险登记册）：

- **Linux WebKitGTK 的 IME 与渲染差异**是 Tauri 系最大的坑，中文输入法在部分发行版上候选框位置会错。缓解：CI 覆盖 Linux 构建、文档标注已知问题、给用户 "禁用内联装饰" 降级开关。
- Chromium 与 WebKit 的 CSS 支持差异（`:has()`、`field-sizing` 等新特性）→ 只用基线特性。

**回退方案**：编辑器内核是 100% 纯 Web 代码（只通过一个 ~15 个方法的 `IFileSystem` 接口访问磁盘），全部 IPC 收敛在 `src/lib/ipc/`。若 Tauri 路线遭遇不可接受的问题，换 Electron 只需重写 `ipc` 适配层 + 打包配置，预计 3–5 人日。这是刻意的架构保险。

### 4.3 为什么是 CodeMirror 6 而不是自研 contenteditable

三条硬理由：

1. **IME（中文输入法）**：contenteditable 的 composition 事件处理是所有中文编辑器作者的血泪史。CM6 已经把"输入法组合期间不重建 DOM"处理好了，自研意味着重写这一层。
2. **视口渲染**：CM6 只渲染可视区域的 DOM，天然支持百万字文档；contenteditable 全量渲染在长文下必然卡。
3. **实现路线不同**：Typora/MarkText 走"渲染富文本 / 隐去源码"的路线；我们走"**纯文本 + 装饰器**"——文档永远是 `# 标题` 这七个字符，只是在它不处于光标所在行时，用 `Decoration.replace` 把 `# ` 藏起来。撤销、查找、复制、IME、选中全部复用原生文本能力，不需要额外维护一套富文本模型。

代价：表格可视化编辑、块级拖拽这类"富文本才能舒服做的事"要额外开发（见 6.5）。

**次要考虑**：`@codemirror/lang-markdown` 的语法树来自 `@lezer/markdown`，节点类型稳定、可精确到 `ATXHeading1` / `Emphasis` / `InlineCode` 这一级，正好够装饰器用。

### 4.4 为什么是 shadcn-vue

- 组件是**复制进仓库的源码**，不是黑盒依赖——开源项目里用户能直接改样式，也方便主题系统统一接管。
- 底座是 reka-ui（Radix 的 Vue 移植），无障碍（focus trap、aria、键盘导航）开箱可用。
- Tailwind 4 + CSS 变量 → 主题切换只换变量，不需要维护多份样式。
- 缺点：升级需要重新拉取组件，存在本地改动被覆盖的风险。缓解：定制写在外层包装组件里，`src/components/ui/*` 保持接近上游。

**落地情况（v0.1 之后补的一轮重构）**：最初四个浮层是手写的（`v-if` + 遮罩 + 自己兜的 Tab 循环），
后来按要求全部换成组件：命令面板 = `Dialog` + `Command`（reka 的 Listbox）、设置面板 = `Dialog` + `Slider` /
`Switch` / `Select` / `Label` / `Separator`、离开确认 = `AlertDialog`、标题栏与查找条 = `Button` / `Input`。

这套组件默认带**阴影、圆角、黑纱遮罩**，与「不要阴影 / 不要大圆角 / 遮罩用纸色」直接冲突，所以：

- 遮罩与去阴影去圆角统一在 `styles/app.css` 用两条 `[data-slot='dialog-overlay']` /
  `[data-slot='dialog-content']` 规则收口，不逐个组件改；
- 语义色（`--background` / `--popover` / `--border` / `--ring` / `--radius` …）全部映射到纸/墨令牌，
  `--radius` 全 0；
- `src/components/ui/*` 里只允许出现「上游源码 + 机械性别名替换」，观感差异一律在外层组件的 class 与
  scoped 样式里解决。

---

## 5. 系统架构

### 5.1 进程与分层

```mermaid
graph TB
    subgraph WebView["WebView（前端，TypeScript）"]
        UI["UI 层<br/>Vue + shadcn-vue"]
        ST["状态层<br/>Pinia stores"]
        ED["编辑器层<br/>CodeMirror 6 扩展集"]
        IPC["IPC 适配层<br/>lib/ipc/*"]
    end

    subgraph Core["Rust 侧（Tauri Core）"]
        CMD["Commands<br/>file / workspace / export / settings"]
        WATCH["Watcher<br/>notify crate"]
        FS["文件系统<br/>原子写 / 路径规范化"]
    end

    DISK[("用户磁盘<br/>*.md + 附件")]

    UI --> ST --> ED
    UI --> IPC
    ST --> IPC
    ED --> IPC
    IPC -->|invoke| CMD
    WATCH -->|event| IPC
    CMD --> FS --> DISK
    FS -.->|notify| WATCH
```

**关键约束**：前端**不直接**持有任何原生权限。Tauri 的 `fs` 插件权限全部不给 WebView（见 5.4 的安全策略），所有磁盘操作走自定义 command。这样即使依赖链被投毒，攻击面也只有我们自己的 command 签名。

### 5.2 目录结构

```
tailpiece/
├─ docs/
│  ├─ DESIGN.md              # 本文档
│  └─ adr/                   # 架构决策记录
├─ src/                      # 前端
│  ├─ main.ts
│  ├─ App.vue
│  ├─ assets/
│  ├─ components/
│  │  ├─ ui/                 # shadcn-vue 组件（尽量少改）
│  │  ├─ layout/             # 标题栏、侧栏、状态栏、标签页
│  │  ├─ editor/             # 编辑器外壳（工具栏、浮动菜单）
│  │  └─ dialogs/            # 设置、导出、确认框
│  ├─ core/                  # 与 UI 无关的纯逻辑
│  │  ├─ editor/             # CM6 扩展：decoration / keymap / commands
│  │  ├─ markdown/           # unified 管线：TOC、导出 HTML、HTML→MD
│  │  └─ fs/                 # IFileSystem 接口定义（平台无关）
│  ├─ features/              # 按业务域组织的组合式函数
│  │  ├─ workspace/
│  │  ├─ tabs/
│  │  ├─ outline/
│  │  ├─ search/
│  │  ├─ export/
│  │  └─ settings/
│  ├─ stores/                # Pinia
│  ├─ lib/
│  │  ├─ ipc/                # invoke 封装 + 类型
│  │  └─ utils/
│  ├─ locales/               # zh-CN.json / en.json
│  └─ styles/                # 设计令牌、主题变量
├─ src-tauri/
│  ├─ src/
│  │  ├─ main.rs
│  │  ├─ lib.rs
│  │  ├─ commands/           # 一文件一命令域
│  │  ├─ fs/                 # 原子写、路径校验
│  │  ├─ watcher/
│  │  └─ export/
│  ├─ capabilities/default.json
│  ├─ icons/
│  └─ tauri.conf.json
├─ public/
├─ package.json
├─ vite.config.ts
├─ tsconfig.json
└─ README.md
```

### 5.3 前端模块依赖规则

单向依赖，禁止反向 import：

```
components/  →  features/  →  stores/  →  core/  →  lib/
                                  ↘  core/  ↙
```

- `core/` 不许 import Vue、不许 import `stores/`、不许直接 `invoke`（依赖注入 `IFileSystem`）。
  → 保证 90% 的编辑器逻辑可以用纯 Vitest 测试。
- `stores/` 是唯一允许调用 `lib/ipc` 的层。
- `components/` 不许写业务状态，只读 store、发 action。

### 5.4 Rust 侧命令清单与 IPC 契约

| Command | 入参 | 出参 | 备注 |
| --- | --- | --- | --- |
| `read_text_file` | `path` | `{ content, mtime, hash }` | 拒绝 > 20 MB 文件 |
| `write_text_file` | `path, content, expectedHash?` | `{ mtime, hash }` | 原子写；hash 不符返回冲突错误 |
| `list_workspace` | `path, depth` | `FileNode[]` | 懒加载，单层返回 |
| `create_file` / `rename` / `delete` | path(s) | `()` | `delete` 进回收站优先（`trash` crate） |
| `save_asset` | `dir, bytes, ext` | `relativePath` | 图片落盘，自动去重命名 |
| `watch_workspace` | `path` | `()` | 启动 notify，事件走 `fs:changed` |
| `export_html` | `html, outPath` | `()` | 前端生成 HTML，Rust 只写文件 |
| `read_settings` / `write_settings` | — / JSON | JSON | 存 `app_config_dir/settings.json` |
| `open_in_system` | `url \| path` | `()` | 校验协议白名单 |

IPC 类型定义方式（二选一，M1 定）：

- **A. 手写 TS 类型 + Rust struct**（零依赖，需人工保持同步）。
- **B. `specta` + `tauri-specta` 自动生成 TS 绑定**（多一层构建复杂度，但类型永不错位）。

> 决策建议：M1 用 A（快），M2 若 command 超过 12 个再切 B。

错误约定：所有 command 返回 `Result<T, AppError>`，`AppError` 序列化为 `{ code, message, detail? }`，前端按 `code` 分支（`CONFLICT` / `NOT_FOUND` / `PERMISSION` / `TOO_LARGE` / `IO`）。**不要**用字符串匹配错误消息。

### 5.5 关键数据流：打开 → 编辑 → 保存

```mermaid
sequenceDiagram
    participant U as 用户
    participant V as Vue
    participant S as Pinia
    participant E as CodeMirror
    participant R as Rust

    U->>V: 双击文件树节点
    V->>R: invoke('read_text_file', { path })
    R-->>V: { content, mtime, hash }
    V->>S: openTab({ path, content, hash })
    S->>E: 创建 EditorState（content）
    E-->>U: 渲染 + 装饰器隐藏语法
    U->>E: 打字
    E->>S: onDocChanged(content)（debounce 800ms）
    S->>R: invoke('write_text_file', { path, content, expectedHash })
    R-->>S: { mtime, hash } → 更新 expectedHash
```

保存策略细节见 6.8。

---

## 6. 编辑器内核设计

> 本章是全文最核心的部分。所有编辑体验的问题都能回溯到这里的三件事：**装饰器怎么算、光标怎么处理、性能怎么保。**

### 6.1 文档模型

**只有一份文本**。编辑器状态就是一个普通字符串 + 光标位置。不存在"渲染树"。

```
磁盘 .md 文件  ──读写──  单一字符串（EditorState.doc）
                              │
                              ├─ 语法树（Lezer，按需增量解析，不落盘）
                              └─ 装饰集合（ViewPlugin 计算，不落盘）
```

好处：撤销栈、查找、复制粘贴、IME、选区全部由 CM6 原生处理；关掉应用即无任何中间态。

### 6.2 装饰器策略表

对每个语法节点类型，定义为"**标记（marker）** + **载体（content）**"两部分：marker 隐藏，content 加样式。

| 语法 | marker（隐藏） | content（样式/替换） | 光标进入时 |
| --- | --- | --- | --- |
| `# 标题` | `# ` 前缀 | 行加 `cm-h1`…`cm-h6` 字号字重 | 显示前缀 |
| `**粗体**` | `**` 两侧 | 加粗 | 显示 |
| `*斜体*` / `_斜体_` | 标记符 | 斜体 | 显示 |
| `~~删除~~` | `~~` | 删除线 | 显示 |
| `` `code` `` | 反引号 | 等宽 + 底色 | 显示 |
| `> 引用` | `> ` | 左侧竖线 + 灰字 | 显示 |
| `- 列表` | `- ` | 替换为 `•` widget + 缩进 | 显示 `-` |
| `1. 有序列表` | 保持 | 数字着色 | — |
| `- [ ]` 任务 | `[]` 部分 | 替换为可点击 checkbox widget | 保持 widget（可点） |
| `---` 分割线 | 整行 | 替换为 `<hr>` widget | 显示源码 |
| `![alt](url)` | 语法 | **整段替换为图片 widget**（加载失败降级为链接） | 显示源码 |
| `[text](url)` | `](url)` 部分 | text 加链接色；悬停显示 URL 气泡 | 显示 |
| `$$…$$` / `$…$` | `$$` 包裹符 | KaTeX 渲染 widget | 显示源码 |
| ```` ```lang…``` ```` | 三反引号 | 整块替换为高亮后的代码块（带复制按钮） | 见 6.6 |
| `<img>` HTML | — | 按图片处理 | — |

**两条设计约束**：

1. marker 隐藏的范围必须**恰好是 marker 本身**，never 吞掉换行——否则 CM6 的选区/换行行为会错乱，且 `lineWrapping` 计算会崩。
2. 所有 widget 都必须是 `Decoration.replace({ widget })` 且**不产生副作用**（不发起网络请求、不写 store）。副作用放到 `features/` 层订阅，否则大文档滚动会引发风暴。

### 6.3 可见性切换算法

核心规则：**只看光标当前所在行**（Typora 风格），而不是逐个 token 判断。

```ts
// src/core/editor/decorations.ts（示意）
import { Decoration, DecorationSet, EditorView, ViewPlugin, ViewUpdate } from '@codemirror/view'
import { syntaxTree } from '@codemirror/language'

function buildDecorations(view: EditorView): DecorationSet {
  const widgets: Range<Decoration>[] = []
  const { state } = view
  // 光标所在行的行号集合：这些行不做 marker 隐藏
  const activeLines = new Set<number>()
  for (const r of state.selection.ranges) {
    for (let l = state.doc.lineAt(r.from).number; l <= state.doc.lineAt(r.to).number; l++) activeLines.add(l)
  }

  for (const { from, to } of view.visibleRanges) {
    syntaxTree(state).iterate({
      from, to,
      enter: (node) => {
        const spec = NODE_SPECS[node.name]        // 见 6.2 的策略表
        if (!spec) return
        const contentRanges = spec.markers(node, state)
        for (const [mFrom, mTo] of contentRanges) {
          if (lineOf(state, mFrom) && activeLines.has(state.doc.lineAt(mFrom).number)) continue
          widgets.push(Decoration.replace({}).range(mFrom, mTo))   // 空 replace = 隐藏
        }
        if (spec.class) widgets.push(Decoration.mark({ class: spec.class }).range(node.from, node.to))
      },
    })
  }
  return Decoration.set(widgets, true)
}

export const livePreview = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet
    constructor(view: EditorView) { this.decorations = buildDecorations(view) }
    update(u: ViewUpdate) {
      // 文档变、视口变、光标变 → 重算；其余（如 resize）不重算
      if (u.docChanged || u.viewportChanged || u.selectionSet) this.decorations = buildDecorations(u.view)
    }
  },
  {
    decorations: (v) => v.decorations,
    // 让光标/删除键跳过隐藏区间，避免"看不见却删得掉"
    provide: (plugin) => EditorView.atomicRanges.of((view) => view.plugin(plugin)?.decorations ?? Decoration.none),
  },
)
```

**必须处理的边界**：

| 边界 | 处理 |
| --- | --- |
| 光标在 marker 中间（比如 `**` 之间） | 判定为「所在行激活」→ 整行显示源码，光标不会卡住 |
| 选中跨越激活行与普通行 | 只激活被选区触碰的行 |
| `atomicRanges` 与 IME | `atomicRanges` 在 composition 期间不参与，CM6 内部已处理，不要额外干预 |
| 折叠（fold）区域 | 折叠与隐藏互相独立，不要用隐藏实现折叠 |
| 大文档滚动 | 只遍历 `visibleRanges`；缓存 `syntaxTree` |

### 6.3.1 呈现方式：三种，一个开关

行级激活不是唯一选择，用户可能要通读成品、也可能要看原文。所以做成三态，共用同一份纯文本，**切换只重算装饰，绝不改动文件内容、不重建 EditorState、不丢撤销栈**。

| 模式 | 内部名 | 行为 | 谁需要它 |
| --- | --- | --- | --- |
| 跟随光标 | `follow` | 光标所在那一行露源码，其余渲染（默认） | 写作时的默认手感 |
| 全部渲染 | `rendered` | marker 一律藏，光标进去也不露 | 通读、演示、导出前检查 |
| 源码视图 | `source` | 一条装饰都不出（连块级样式、表格/图片部件都关掉），只留语法高亮 | 改表格管道、查空行、和别人对拍 |

**入口只有一处**：标题栏一枚 12px 汉字状态灯（跟 / 渲 / 源），点击循环；`Ctrl+/`（mac 为 `⌘/`）同一个动作；命令面板另有四条显式命令。不做下拉、不做设置面板——三态不需要一个对话框。

实现上是一个 `StateEffect` + 插件里的 `mode` 字段：`source` 在 `rebuild()` 里早退，连可见行都不必算，所以切到源码态接近零成本；`rendered` 只是让 `touchesActive` 恒 false，其余装饰照常；切换时不 dispatch 选区、不 `scrollIntoView`，不会自己滚、不会跳光标。

---

### 6.4 输入法（IME）

规则，按重要性排序：

1. **绝不在 `compositionstart` → `compositionend` 之间修改文档**。装饰器可以重算，但不能 `dispatch` 文档变更。
2. 不要在 composition 期间创建/销毁**包含光标的** widget（复选框、hr 之类替换整行的 widget 要避开当前行——6.3 的激活行规则天然满足）。
3. 输入法弹窗位置依赖 DOM 结构，因此**隐藏 marker 用 `Decoration.replace`（空）而不是 `display:none` 的 mark**。前者让 CM6 自己维护布局契约。
4. Linux（WebKitGTK）单独回归：候选框定位、组合中文字数、退格行为。见 12 风险 R2。

### 6.5 表格：分两步走

**M2（源码可编辑 + 只读渲染）**

- 光标不在表格内：整块替换为一个只读 HTML `<table>` widget（对齐、表头加粗）。
- 光标进入：还原成 pipe 源码文本，正常编辑。
- 理由：一天的工作量，覆盖 90% 场景（看表比改表频繁）。

**M4（可视化编辑）**

- 渲染态下双击单元格 → 单元格内变成 contenteditable 或内联 CM6 实例（推荐后者，复用输入法处理）。
- 提供行/列增删按钮、对齐切换、Tab 跳到下一格。
- 难点：单元格内编辑时，表格的源码需要实时重排（列宽对齐），会产生"编辑时文本跳动"。缓解：编辑期间不做列宽对齐，失焦时统一格式化。
- 若 M4 工期不够，降级为"表格编辑器弹窗"（点按钮打开一个表单弹窗改表，确认后写回），体验 80 分但成本 1/5。

### 6.6 代码块与异步高亮

- 代码块在隐藏状态下渲染为 `<pre><code>` widget，用 **Shiki** 异步高亮。
- **缓存**：以 `hash(代码内容 + 语言 + 主题)` 为 key，LRU 缓存 200 条；主题切换整体失效。
- **降级**：单个代码块 > 2000 行不同步高亮，直接纯文本渲染 + 等用户滚动到视野内再高亮（IntersectionObserver）。
- 未闭合的 ``` 围栏按普通文本处理，不要渲染成空高亮块。
- 高亮结果必须 `Decoration.replace` 到块级，**不要**逐行插入 mark（会与折叠冲突）。

### 6.7 性能策略

| 指标 | 目标 | 手段 |
| --- | --- | --- |
| 冷启动 | < 500 ms（Windows） | 路由级懒加载；mermaid / KaTeX / Shiki 按需 import |
| 输入延迟 | < 16 ms（1 万字文档） | 只算 visibleRanges；装饰计算纯函数 + 缓存 |
| 打开 1 MB 文件 | < 300 ms | Rust 侧读；前端一次性创建 state，禁用首屏装饰（首帧后再挂 ViewPlugin） |
| 滚动 | 60 fps | 视口渲染天然满足；图片 widget 用固定宽高占位防抖动 |
| 内存 | < 300 MB（10 个标签） | 标签超过 20 个时卸载非活跃标签的 EditorState（保留内容 + 光标） |

**大文件降级开关**（文档 > 2 MB）：关闭行内公式与内联图片渲染，只保留标题/代码块，状态栏提示"大文件模式"。

### 6.8 保存与撤销

- **撤销**：完全交给 CM6 `history()`。禁止自定义撤销栈——曾经有人为了"合并多次输入"自研，结果是 IME 与粘贴的撤销顺序全乱。
- **自动保存**：`docChanged` 后 debounce 800 ms；切标签、失焦、关窗前强制 flush。
- **原子写**：Rust 侧写 `.<name>.tmp` → `fsync` → `rename` 覆盖。避免断电产生半截文件。
- **去重**：内容 hash 未变则跳过写盘。
- **冲突**：写盘携带 `expectedHash`；watcher 检测到外部改动时，若本地无未保存改动 → 静默重载；否则弹「保留本地 / 加载磁盘 / 看差异」。
- **崩溃恢复**：每 10 秒把未保存内容快照到 `app_data_dir/session/*.snap`，正常退出时清理。重启时提示恢复（M4）。

### 6.9 快捷键表（默认，可在设置中改）

| 操作 | Windows / Linux | macOS |
| --- | --- | --- |
| 加粗 / 斜体 / 删除线 | `Ctrl+B` / `Ctrl+I` / `Ctrl+Shift+X` | `Cmd+*` |
| 行内代码 / 代码块 | `Ctrl+E` / `Ctrl+Shift+E` | `Cmd+*` |
| 标题 1–6 | `Ctrl+1..6` | `Cmd+1..6` |
| 链接 / 图片 | `Ctrl+K` / `Ctrl+Shift+I` | `Cmd+*` |
| 新标签 / 关标签 | `Ctrl+T` / `Ctrl+W` | `Cmd+T` / `Cmd+W` |
| 查找 / 替换 | `Ctrl+F` / `Ctrl+H` | `Cmd+F` / `Cmd+H` |
| 命令面板 | `Ctrl+Shift+P` | `Cmd+Shift+P` |

> 注意：因为不存在侧栏，`Ctrl/⌘+B` 可以干净地留给加粗。快捷键分两处定义：编辑器内键位在 `app/src/editor/keymap.ts` 与 `setup.ts`，应用级快捷键在 `app/src/App.vue` 的 `onKey`，命令与其默认键位同源于 `app/src/lib/commands.ts`。

---

## 7. 应用状态与持久化

### 7.1 Store 划分

| Store | 职责 | 持久化 |
| --- | --- | --- |
| `useWorkspaceStore` | 当前工作区路径、文件树、展开状态 | 是（路径 + 展开集合） |
| `useTabsStore` | 打开的文件列表、活跃标签、脏标记 | 是（仅路径与光标，不存内容） |
| `useDocStore` | 每个 tab 的 EditorState、hash、mtime | 否（运行时） |
| `useSettingsStore` | 主题、字号、字体、自动保存间隔、语言 | 是（`settings.json`） |
| `useUiStore` | 侧栏开合、面板尺寸、弹窗状态 | 是（仅尺寸与开合） |
| `useSearchStore` | 查找词、选项、结果高亮 | 否 |

**原则**：`EditorState` 不进 Pinia 的响应式系统（它内部结构巨大且不可序列化）。用 `shallowRef` 或普通 Map 持有，store 里只存引用。

### 7.2 设置项 schema（v1）

```ts
interface Settings {
  version: 1
  theme: 'light' | 'dark' | 'system'
  editor: {
    fontFamily: string          // 默认 "JetBrains Mono", "Noto Sans Mono CJK SC", monospace
    fontSize: number            // 默认 16
    lineHeight: number          // 默认 1.75
    lineWidth: number           // 正文最大宽度，默认 760（px）
    showLineNumbers: boolean    // 默认 false（写作工具，Typora 也没有）
    viewMode: 'follow' | 'rendered' | 'source'  // 默认 'follow'，见 6.3.1
    spellcheck: boolean         // 默认 false（中文场景意义不大）
  }
  files: {
    autoSave: boolean           // 默认 true
    autoSaveDelay: number       // 默认 800
    defaultDirForAssets: string // 默认 './assets'
    trimTrailingWhitespace: boolean // 默认 false（不要替用户改格式）
    ensureFinalNewline: boolean // 默认 false
  }
  export: { theme: 'light' | 'dark' | 'auto'; includeToc: boolean }
  i18n: { locale: 'zh-CN' | 'en' | 'system' }
  shortcuts: Record<string, string>
}
```

> **不要擅自格式化用户文件**：默认不做 trim、不补换行、不重排列表符号。这是"零迁移成本"原则的延伸——用户拿去别的编辑器，文件必须逐字节等价。

### 7.3 工作区与文件树

- 打开文件夹 = 建工作区，文件树只列 `*.md / *.markdown / *.mdx?` + 目录（可切换显示全部文件）。
- 懒加载：展开目录才请求子项，避免大仓库卡死。
- 忽略：`.git/`、`node_modules/`、`.obsidian/` 默认隐藏。
- 会话恢复：启动时若上次有工作区，恢复标签与滚动位置；文件已删除则丢弃该标签。

### 7.4 选项卡：横排文字签（2026-11-13 决策）

> 插队需求：多文档切换。三稿比选（横排文字签 / 横排书签 / 竖排书脊丝带）后定**方案一：横排文字签**，住进标题栏，不另起一条、不占纸面。

**形态**：签条由一行文件名和细竖线组成，悬停或聚焦签条时显示关闭按钮。当前签在标题栏底边显示 2px 墨线。鼠标切签时墨线滑动，键盘切签和窗口缩放时直接归位。未保存朱点紧跟文件名。

**零回归原则**：只开一个文件时签条不渲染，标题栏完全回到「一行名 + 朱点」。多签才浮现，直接套用「结构只在需要时以装饰浮现」原则。

**边界规则**：
- 文件名超宽时截断。窄窗优先给常用操作留空间，签条区可横向滚动，切换后当前签会进入可视区。也可以通过命令面板定位最近文件。
- 拖拽：签条容器不带 `data-tauri-drag-region`，标题栏剩余空白仍可拖窗。

**状态机**（纯逻辑，落 `lib/tabs.ts`，node:test 覆盖）：
- `openTab(tabs, entry)`：按 path 去重（已开即激活），新签追加，激活之。
- `closeTab(tabs, index)`：返回新签组与新的激活索引（关活跃签激活右侧，右空激活左侧）；单签可关，关到空 = 回到空态。
- 每签记录 `selection`（CM 光标偏移）与 `scrollTop`，切换时保存/恢复；换签 = `syncContent` 整份 state 重建，撤销栈按文件隔离（既有语义，白送）。

**关闭守卫**：脏签点 × 复用 `askUnsaved()` 三选一；自动保存开启时静默落盘（同 `confirmLeave()`）。

---

## 8. UI / UX 设计

2026-12-01 的[双主题整机稿](../design/mock-02.html)覆盖标题栏、文档签、正文、页边与浮层。正文沿用纸白与夜墨，标题栏和查找条使用 `--chrome` 底色，面板使用 `--paper` 与细边。实际色值以 `app/src/styles/tokens.css` 为准。

### 8.1 布局：版心与双向页边

**设计规则（一条，其余全部由它推导）**：正文永远是干净的，一切结构都住在页边。

```
┌──────────────────────────────────────────────────────────┐
│ 38px 标题栏：页边的用法 · ·                    ⌘K   ─ □ ✕ │
├──────────────────────────────────────────────────────────┤
│        │                                │                │
│   13   │      正文版心 34 汉字           │   一 · 结构    │
│        │      max-width 48em             │   二 · 标记    │
│        │                                │                │
│        │            ❦                   │                │
└──────────────────────────────────────────────────────────┘
```

- 标题栏左端是一枚 18px 的墨线花徽（`--brand`，纯装饰），右侧分组放置文件操作、视图与主题、查找和设置、原生窗口按钮。查找、设置和窗口三键用描边图标，带可读名称与快捷键提示；命令面板只留 `Ctrl/⌘+K`，不占标题栏。
- 标题栏左侧是文档签（多签时）：一排文件名 + 细竖线分隔，活跃签由底边 2px 墨线指示，见 §7.4。
- 文件入口三处：标题栏「打开」、`Ctrl/⌘+O`、把 `.md` 直接拖进窗口（拖入时压一层纸色遮罩 + 一道细虚线，中央两个词「松手打开」）。

- **没有侧栏、没有状态栏、没有标签页**。v1 不存在"侧栏"这个概念；唯一的面板是命令面板（`⌘K`）。
- **左页边**：行号（仅光标所在块浮现，其余不可见）、任务状态与警告标记。
- **右页边**：结构标记，垂直对齐各自的标题——不是浮动目录，因为浮动目录永远和正文错位。点它跳转，滚动时逐级点亮。
- **标题栏**：自绘 38px，底边 1px 细线。窗口按钮留在右端，文件名用衬线小字，未保存的文档在文件名后显示 `--mark` 朱点。
- **节末尾花**：每节（h2）结束时在版心居中落一朵极小的花饰，墨色 14%，可在设置里关闭。
- **窄窗退化**：< 1100px 时页边收窄至 3rem、结构标记隐入命令面板；< 640px 时隐藏行号。
- **不做专注模式**：曾实现过（非当前块压到 33% 墨色），2026-10-23 按用户判断整体移除——写作时真正降低干扰的是"看不见的结构"，而不是"把别的段落压暗"；压暗反而让人反复确认自己在哪。详见 §8.1 与 `docs/笔记.md`。

### 8.2 设计令牌

正文与浮层用同一纸色。标题栏与查找条用轻微区分的底色，代码块和选中状态用各自的底纹。层级主要由字重、位置、留白和 1px 细线表达。

| 语义 | 亮：纸 | 暗：夜墨 | 只用来做 |
| --- | --- | --- | --- |
| `--paper` | `#FBFBF9` | `#181A19` | 正文与浮层底色 |
| `--chrome` | `#F5F4F0` | `#1E211F` | 标题栏与查找条 |
| `--ink` | `#222523` | `#E8E5DC` | 正文 |
| `--ink-soft` | `#626762` | `#A3ABA1` | 引文、次要文字 |
| `--ink-faint` | `#646861` | `#929A90` | 元信息、行号、页边标记 |
| `--rule` | `#DDDED7` | `#343A34` | 分隔线 |
| `--wash` | `#F2F3F0` | `#202521` | 行内代码、代码块底 |
| `--brand` | `#264660` | `#DBBB80` | 链接、光标、激活态 |
| `--select` | `rgba(38,65,94,.08)` | `rgba(219,187,128,.12)` | 选区底色（编辑器失焦） |
| `--select-focus` | `rgba(38,65,94,.17)` | `rgba(219,187,128,.22)` | 选区底色（编辑器聚焦） |
| `--mark` | `#963C30` | `#EC9E8C` | 未保存、错误、代码字面量 |

**控件层令牌**（2026-10-23 补。起因：用户反馈「组件太简陋」——组件是 shadcn 的，但被我们逐个压成
`ghost` + 11px + 无 hover，控件失去了可点感。结论：**克制是给正文的，控件的克制是"少而清楚"，不是"没有"**）：

| 令牌 | 亮「纸」 | 暗「夜墨」 | 用途 |
| --- | --- | --- | --- |
| `--ctl-h` / `--ctl-h-sm` | 28px / 24px | 同 | 控件高 |
| `--radius-ctl` | 2px | 同 | 发丝圆角（从 0 放开到 2px：0 在屏幕上像没做完） |
| `--hover` | `#E9ECE8` | `#2B302C` | 控件 hover 底 |
| `--active` | `#E1E9ED` | `#372F24` | 按下 / 键盘选中行 |
| `--line-strong` | `#CECFC5` | `#464C44` | 浮层边框与分组分隔 |
| `--kbd-bg` | `var(--wash)` | `var(--wash)` | 键帽 / 数值芯片底 |
| `--focus` | `#496C86` | `#DBBB80` | 键盘聚焦环（2px） |

层级的做法（不加阴影、不加彩色、不加图标）：

1. **底纹深浅**：`--hover` 表示悬停，`--active` 表示按下或选中。
2. **一条线**：分组用 `1px --rule`，浮层边框用 `--line-strong`。
3. **字号层级**：分组标题 10–11px/字距 .1em、正文行 13px、元信息 11px。
4. **键帽**：全局 `kbd, .ui-kbd` 一枚压进纸里的键，mono 10–11px，`--kbd-bg` 底 + 1px `--rule` 边。
5. **主次**：确认框三枚按钮分别是 ghost / 危险色字 / 实底主按钮——只有主按钮有实底。

**字体**（全部随包内置，不依赖系统字体——否则同一份文档在三台机器上是三种气质）：

| 角色 | 字族 | 字号 / 行高 |
| --- | --- | --- |
| 正文 | Source Serif 4 + 思源宋体（子集，仅常用 3500 字） | 17px / 1.75 |
| 标题 | 同正文，600 字重 | h1 32 / h2 20.5 / h3 17 |
| 界面 | Inter + 思源黑体 | 12px / 1.4 |
| 代码 | JetBrains Mono | 13.5px / 1.65 |

- 行宽：中文 48 字封顶（`min(48em, 100vw - 9rem)`），英文 68 字符。行宽按语言微调，不用同一套 `max-width`。
  - 变更（2026-10-23，实测反馈）：初版 34em 在 1349px 窗口下两侧各留 330px 白，看着"版心太窄、留白太宽"。改为**留白只由窗口决定**（两侧各 4.5rem），48em 封顶；窄窗（<640px）退到 `100vw - 3rem`。旧的 `<1100px → 30em` 断点删掉——它让 1100px 以下的窗口反而更窄。
- 所有数字 `font-variant-numeric: tabular-nums`。
- 中文字体分包走非阻塞加载，**不进主 bundle**（曾把 FCP 从 0.2s 拖到 8s）。
- **刻意不用暖米色纸底**（`#F4F1EA` 那一路）。那是"有书感"最省力也最泛滥的做法；纸感交给排版（行宽、行高、衬线、细线），底色保持接近中性的纸白——长时间盯着屏幕写字，这也是更不累的选择。

### 8.2.1 动效

- 时长与曲线只有两套：`--dur`（150ms）+ `--ease`，入场用 `--ease-out`（`cubic-bezier(.23,1,.32,1)`）。所有动画都读令牌，`prefers-reduced-motion` 时随 `--dur` 归零。
- **入场的四件事**：换文档时正文淡入 170ms（`--dur-swap`，只由 `setContent` 触发）；查找条淡入 150ms 并落位 2px；浮层（命令面板、设置、确认框、选择器）淡入 150ms + `scale .995`，靠 `scale` 属性避免动摇 `translate` 居中；空态落笔 240ms。
- **微反馈**：标题栏按钮按下 `scale .97`，160ms 弹回；签条墨线只移动位置。代码块异步高亮回来时，分色从 55% 淡到实。
- **折叠**：170ms 补位过渡。先量每行真实 `getBoundingClientRect().top`，改完折叠状态再量一次，用 `translateY` 把差值归零——正文滑到新位置而不是瞬移。**必须量 DOM 而不是 CM 的 `lineBlockAt`**：占位符会改变行高，CM 的数字要下一轮测量才准，用旧值做动画会在中途被重排一次，读成"弹一下"。chevron 同步转 150ms，折叠后的省略号淡入 150ms。
- **一律不动的**：输入、光标、选区、滚动、行号与装饰器显隐——它们有任何过渡都会被读成卡顿。
- **点击开花**只响应纸面空白处的鼠标左键点击。按下与抬起位移 ≤ 6px，550ms 内淡尽，同屏最多 3 朵。花瓣错峰 16ms。
- **主题切换**由鼠标启动 View Transition，从按钮点击处向外展开。半径取到最远的角，620ms、`cubic-bezier(.16,.68,.2,1)`。键盘直接换色，连续操作可以中断水波。
- 实现要点：
  - `document.startViewTransition(apply)` 拍旧画面，`::view-transition-new(root)` 上跑 `clip-path: circle()`。
  - 必须同时关掉 `::view-transition-old/new` 的默认交叉淡入（`animation: none; mix-blend-mode: normal`），否则圆边是灰的。
  - `body` 上不要留 150ms 的背景过渡，否则快照会拍到半旧底色。
  - 快照在 top layer，任何 `z-index` 的 DOM 装饰都会被压在下面，**不要试图叠一圈涟漪边**。
  - `prefers-reduced-motion` 或不支持 View Transitions 时直接换色，不伪造动画。

### 8.3 组件使用清单

| 位置 | 做法 |
| --- | --- |
| 命令面板 | `Command`（cmdk 移植）+ 模糊搜索；唯一的"工具条" |
| 设置 | `Dialog` + `Switch` / `Select` / `Input` / `Slider` |
| 查找替换 | **悬浮**在正文右上角的一块窄卡（`position: absolute`，不占版面，开合不会把正文顶下去；不要 `Dialog`——居中弹窗会遮住匹配结果）。一行放查找框、计数、正则切换、上/下一处、替换开关和关闭；点「替换」才展开第二行（替换框与查找框同宽、左边界对齐），回车在替换框里替换一处、在查找框里跳下一处 |
| 保存反馈 | 标题栏朱点，**不用 toast** |
| 致命错误 | `AlertDialog`；非致命错误进左页边小标记，点开看详情 |
| 文件树 | v1 不做；打开文件夹时用 `Command` 里的文件切换器代替 |


### 8.4 无障碍

- 所有交互元素可 Tab 到达；焦点可见（`focus-visible` ring）。
- 编辑器外区域提供 `aria-label`；标题栏的未保存朱点纯视觉，必须另配一个 `aria-live="polite"` 的隐藏文本节点播报保存状态（否则屏幕阅读器用户永远不知道文件存没存）。
- 快捷键不依赖鼠标；菜单项标注快捷键。
- 对比度按 WCAG AA（正文 ≥ 4.5:1）。

### 8.5 国际化

- `vue-i18n` + `src/locales/*.json`，键名扁平化（`editor.save.success`）。
- 默认跟随系统语言，中英双语起步。开源后由社区补其他语言。
- 坑：中文/英文的字体与字距不同，行宽 `max-width` 要按语言微调（英文 68ch，中文 48em 封顶）。

---

## 9. 导出方案

### 9.1 导出 HTML（M2，纯前端可行）

`remark-parse → remark-gfm → remark-math → remark-rehype → rehype-katex → rehype-stringify`，套一个内联 CSS 的模板（复用应用主题变量），图片转 base64 或保留相对路径（用户可选）。

### 9.2 导出 PDF（M3，需调研）

Tauri 的 WebView **没有** 与 Electron `printToPDF` 对等的跨平台 API。三条备选：

| 方案 | 实现 | 体积成本 | 质量 | 结论 |
| --- | --- | --- | --- | --- |
| A. 系统打印对话框 | 打开导出后的 HTML，用户 `Ctrl+P` 存为 PDF | 0 | 依赖用户操作，分页不可控 | **M3 默认**，够用 |
| B. Windows WebView2 PrintToPdf | 通过 `webview2-com` 调用 `PrintToPdfAsync` | 小 | 好，仅 Windows | 可选增强，M4 |
| C. Sidecar（Chromium headless / weasyprint） | 打包外部二进制 | +80 MB | 最好 | **否决**，与体积卖点冲突 |

> 结论：M3 走 A（体验诚实、零体积代价），M4 为 Windows 加 B。**不要**为了 PDF 引入 Chromium。

### 9.3 导出图片（P3，暂不做）

需要长图渲染（`html-to-image` + 分页拼接），性价比低，留 issue 收集需求。

---

## 10. 工程规范

### 10.1 分支与提交

- 分支：`main`（保护，禁止直推）+ `feat/*` `fix/*` `docs/*`。
- 提交：Conventional Commits（`feat(editor): 支持行内公式`）。**提交信息用中文**（项目主要面向中文用户，但 `type(scope)` 前缀保留英文）。
- PR 必须：通过 CI、有变更说明、UI 变更附截图或录屏。

### 10.2 代码规范

- ESLint 9 flat config + `eslint-plugin-vue` + `@typescript-eslint`，Prettier 负责格式。
- TypeScript `strict: true`，禁用 `any`（必要时 `unknown` + 收窄）。
- Rust：`cargo fmt` + `cargo clippy -- -D warnings`，CI 强制。
- 命名：组件 PascalCase，组合式函数 `useXxx`，CM6 扩展 `xxxExtension`。

### 10.3 测试策略

| 层 | 方式 | 覆盖目标 |
| --- | --- | --- |
| `core/editor`（装饰计算、快捷键、格式化） | Vitest 纯函数测试 | 80%+，这是 bug 温床 |
| `core/markdown`（TOC、导出、HTML→MD） | Vitest 快照测试 | 关键路径 |
| `stores` | Vitest + 内存 mock `IFileSystem` | 保存/冲突逻辑 |
| Rust commands | `cargo test`（用 `tempfile`） | 原子写、冲突检测、路径穿越防护 |
| UI 组件 | **不写单测**（按项目规范）；改为手工验收清单 | 见附录 C |
| 端到端 | 手工 + 后期考虑 `tauri-driver`（WebDriver） | 发布前回归 |

### 10.4 CI / CD

```yaml
# .github/workflows/ci.yml（要点）
# - lint: pnpm lint && pnpm typecheck
# - test: pnpm test && cargo test --manifest-path src-tauri/Cargo.toml
# - build: 三平台矩阵（ubuntu-22.04 / windows-latest / macos-14）
#   ubuntu 需装 libwebkit2gtk-4.1-dev 等依赖
```

发布：`tauri-apps/tauri-action` 打 tag 触发，产出 `.msi/.exe`（Windows）、`.dmg`（macOS，universal）、`.AppImage/.deb`（Linux）。

**签名现实**：Windows 需 EV 证书（约 $300/年）才能避免 SmartScreen 警告，macOS 需 $99/年开发者账号做公证。首个版本不做签名，README 明确提示"未签名，可能出现系统警告"。这是开源项目的常态（MarkText 同样如此）。

### 10.5 版本与更新

- SemVer；`0.x` 期间允许破坏性变更，但必须在 Release Notes 显著标注。
- 自动更新：`tauri-plugin-updater` + GitHub Releases 的 `latest.json`；设置里默认关闭（开源项目不应默认联网），提供开关。

---

## 11. 开源治理

### 11.1 许可证选择

| 方案 | 允许闭源商用 | 社区友好度 | 适合场景 |
| --- | --- | --- | --- |
| **MIT**（推荐） | 是 | 最高 | 想让人用、让人改、让发行版收录（Homebrew / winget / AUR） |
| Apache-2.0 | 是 | 高（含专利授权） | 有企业贡献者时更稳 |
| AGPL-3.0 | 否（SaaS 也要开源） | 低（部分公司禁止使用） | 担心被白嫖成商业产品 |

> **推荐 MIT**：本项目的护城河是手感与社区，不是代码本身。若日后担心被套壳收费产品白嫖，再考虑把新代码切到 AGPL（需所有贡献者同意，所以这个决定**必须在第一次合并 PR 前定下来**）。

### 11.2 仓库必备文件

```
LICENSE              MIT
README.md            中英双语：截图、特性、下载、开发指引
CONTRIBUTING.md      环境搭建、分支规范、PR 检查清单、翻译流程
CODE_OF_CONDUCT.md   Contributor Covenant v2.1
SECURITY.md          漏洞报告邮箱与响应时限
CHANGELOG.md         由 release-please 自动生成
.github/ISSUE_TEMPLATE/{bug,feature}.yml
.github/PULL_REQUEST_TEMPLATE.md
docs/adr/            架构决策记录（本文件拉出的重大决策）
```

### 11.3 社区运作

- Issue 标签：`good first issue` 专门留给新人（如主题配色、翻译、图标）。
- 不接受的功能请求直接在 issue 里引用本文档 1.4 节，避免范围蔓延。
- 贡献者协议：DCO（`Signed-off-by`）即可，不要求签 CLA。

### 11.4 安全策略

- 前端零原生权限（见 5.4），所有文件操作过 command 白名单。
- `open_in_system` 只允许 `http/https/mailto` 与已存在的本地路径，防命令注入。
- 渲染 Markdown 中的 HTML：**默认不渲染内联 HTML**（只作为文本显示），需要时用户手动开关。这是防 XSS 的第一道闸（虽然 WebView 沙箱已隔离，但 `tauri://` 协议下有攻击面）。

---

## 12. 风险登记册

| # | 风险 | 概率 | 影响 | 缓解 |
| --- | --- | --- | --- | --- |
| R1 | 装饰器与光标交互的边界 bug 层出不穷（隐藏区间被选中、删除异常） | 高 | 高 | `atomicRanges` + 行级激活策略；建 40 条手工回归清单；M2 专门留 1 周打磨 |
| R2 | Linux WebKitGTK 的中文 IME 候选框错位 | 中 | 高 | 早期在 Ubuntu 上验证；提供"关闭内联装饰"降级；README 标注已知问题 |
| R3 | 表格可视化编辑工期失控 | 高 | 中 | 拆 M2（只读）/M4（编辑）两段；M4 允许降级为弹窗编辑器 |
| R4 | 三平台 WebView 渲染差异导致样式错位 | 中 | 中 | 只用基线 CSS；CI 三平台构建 + 截图对比（`playwright` 可选） |
| R5 | Tauri 生态插件缺失（如 watch、PDF） | 中 | 中 | 关键能力用 Rust crate 自研，不赌插件 |
| R6 | 性能不达标（1 MB 文档卡顿） | 中 | 高 | M1 就做压力测试（生成 1 MB 样例），不达标不上新特性 |
| R7 | 范围蔓延（用户要双链、要同步、要移动端） | 高 | 中 | 本文档 1.4 节作为挡箭牌；功能进 roadmap 需先改文档 |
| R8 | 单人维护疲劳，项目烂尾 | 中 | 高 | 严控 MVP 范围；每次发布都有可见进步；尽早引入第二位维护者 |
| R9 | 许可证决策反复（已在贡献后） | 低 | 高 | 第一次 PR 前定死（推荐 MIT），写进 CONTRIBUTING |

---

## 13. 里程碑与排期

> 按「业余时间、单人」估算；全职可除以 2。范围宁可砍，不可拖。

| 里程碑 | 内容 | 预估 | 出口条件 |
| --- | --- | --- | --- |
| **M0 骨架** | 仓库初始化、Tauri 2 + Vite + shadcn 跑通、三平台能出安装包、CI 绿 | 3–5 天 | `pnpm tauri build` 三平台成功 |
| **SPIKE** | 三个可行性验证：① CM6 装饰 + 中文 IME；② 1 MB 文档性能；③ PDF 导出路径 | 2–3 天 | 有结论写进 docs/adr |
| **M1 MVP** | 打开/保存/工作区/标签页/装饰器/代码高亮/公式/主题/自动保存 | 2–3 周 | 3.2 节验收口径通过 |
| **M2 手感** | 查找替换/图片/大纲/表格只读/Mermaid/导出 HTML/i18n | 3–4 周 | 手工回归清单全绿，1 MB 文档可流畅编辑 |
| **M3 完整** | PDF/命令面板/设置/中英双语/打包与 CI | 3–4 周 | 可对外发布 v0.1.0 |
| **M4 打磨** | 表格可视化/自动更新/会话恢复/Windows PDF/性能专项 | 3–5 周 | v1.0.0 |
| 持续 | 主题、快捷键可配置、扩展点、文档站 | — | — |

**发布节奏**：M3 结束发 `v0.1.0`（首个公开版本，README + 截图 + 三平台安装包），之后每月一个 minor。

---

## 14. 待决问题

需要拍板，决定后同步更新本文件。

| # | 问题 | 候选 | 建议 |
| --- | --- | --- | --- |
| Q1 | 项目正式名称 | — | **已定：Tailpiece（尾花）**，理由见附录 D |
| Q2 | 许可证 | MIT / Apache-2.0 / AGPL | **已定：MIT**（2026 dla），仓库根 `LICENSE` 已落地 |
| Q3 | 表格可视化是否进 v1.0 | 是 / 否 | 否（M4 视工期），先把只读做稳 |
| Q4 | 是否做插件系统 | 是 / 否 | 否，但预留 `core/editor` 扩展注册表 |
| Q5 | 默认语言 | 中文 / 跟随系统 | 跟随系统 |
| Q6 | 是否内置 Git 集成 | 是 / 否 | 否（用户用外部工具） |
| Q7 | 平台优先级 | Win 优先 / 三平台同权 | **Windows 优先**（目标用户占比最高），macOS 次之，Linux 保证能跑 |
| Q8 | 是否支持 MDX / Frontmatter 特殊渲染 | 是 / 否 | Frontmatter 折叠成卡片，MDX 当纯文本 |

---

## 15. 附录

### 附录 A：核心依赖草案（package.json 片段）

```json
{
  "dependencies": {
    "vue": "^3.5.0",
    "pinia": "^3.0.0",
    "vue-i18n": "^11.0.0",
    "@codemirror/state": "^6.5.0",
    "@codemirror/view": "^6.34.0",
    "@codemirror/language": "^6.10.0",
    "@codemirror/lang-markdown": "^6.3.0",
    "@codemirror/commands": "^6.7.0",
    "@codemirror/search": "^6.5.0",
    "@codemirror/autocomplete": "^6.18.0",
    "@lezer/markdown": "^1.4.0",
    "@tauri-apps/api": "^2.1.0",
    "@tauri-apps/plugin-dialog": "^2.0.0",
    "@tauri-apps/plugin-opener": "^2.2.0",
    "@tauri-apps/plugin-clipboard-manager": "^2.2.0",
    "unified": "^11.0.0",
    "remark-parse": "^11.0.0",
    "remark-gfm": "^4.0.0",
    "remark-math": "^6.0.0",
    "remark-rehype": "^11.1.0",
    "rehype-katex": "^7.0.0",
    "rehype-stringify": "^10.0.0",
    "katex": "^0.16.0",
    "shiki": "^3.0.0",
    "mermaid": "^11.0.0",
    "lucide-vue-next": "^0.460.0",
    "clsx": "^2.1.0",
    "tailwind-merge": "^2.5.0",
    "reka-ui": "^2.0.0"
  },
  "devDependencies": {
    "vite": "^7.0.0",
    "typescript": "^5.6.0",
    "vue-tsc": "^2.1.0",
    "tailwindcss": "^4.0.0",
    "@tailwindcss/vite": "^4.0.0",
    "@vitejs/plugin-vue": "^5.1.0",
    "vitest": "^3.0.0",
    "@tauri-apps/cli": "^2.1.0",
    "eslint": "^9.0.0",
    "prettier": "^3.3.0"
  }
}
```

### 附录 B：Tauri capabilities 草案

```json
{
  "$schema": "../gen/schemas/desktop-schema.json",
  "identifier": "default",
  "description": "主窗口的最小权限集",
  "windows": ["main"],
  "permissions": [
    "core:default",
    "dialog:default",
    "opener:allow-open-url",
    "clipboard-manager:allow-write-text",
    "clipboard-manager:allow-read-text"
  ]
}
```

> **刻意不给 `fs:*`**：文件读写全部走自定义 command（见 5.4），前端拿不到任意路径的读写能力。

### 附录 C：M1 手工验收清单

- [ ] 打开 1 万字文档，逐段滚动无卡顿
- [ ] 中文输入法连续输入 30 字，候选框跟随光标
- [ ] 在 `**粗体**` 中间点击 → 显示源码；移开 → 隐藏
- [ ] 选中跨段删除 → 内容正确，无残留 marker
- [ ] 撤销 20 步 → 与输入顺序完全一致
- [ ] 粘贴 100 行代码 → 围栏自动识别 + 高亮
- [ ] 粘贴中文富文本 → 转 Markdown 无乱码（M3）
- [ ] 保存后 `git diff` 只有自己改的内容（未被格式化）
- [ ] 断网启动 → 正常（无任何网络请求）
- [ ] 用外部编辑器改文件 → 本应用 1 秒内感知并提示

---

### 附录 D：命名决策记录

**定名：Tailpiece（尾花）**。印刷术语，指文章或章节收尾处的那朵装饰花饰。

命名原则：书中之物 → 英文单词 → 零撞名。核心意象与本产品一致：内容是朴素的纯文本，我们只在边缘添一点装饰。

实测（npm registry 200=已占 / 404=未占；GitHub `q=<name>+in:name` 的 total_count）：

| 候选 | 含义 | npm | GitHub | 同名软件 | 结论 |
| --- | --- | --- | --- | --- | --- |
| **Tailpiece** | 收尾的花饰 | 未占 | 9 | 无（仅一个 Pebble 表盘） | ✅ 采用 |
| Broadside | 单面印刷的大幅传单 | 未占 | 142 | 未发现 | 备选 |
| Emend | 校订 | 已占 | 524 | 未发现 | 备选（动词，不理想） |
| Letterpress | 凸版印刷 | 未占 | 199 | iOS 同名文字游戏 | 否 |
| Catchword | 旧书页脚提示词 | 未占 | 40 | 同名 Chrome 扩展 | 否 |

已否决（均存在同名产品）：inkstone（Mac 同名 Markdown 编辑器）、墨笺 mojian、Stet（App Store 上的 Stet Writer 就是隐藏语法的 Markdown 编辑器）、Flyleaf（阅读器）、Bookplate（AI 小说应用）、Ligature、Quire（微软商店同名 Markdown 编辑器）、Margent（预算应用 + 语录应用）、Endpaper（日记应用）、Quoin（软件公司）、paperdraft、quietype、calamus。

结论：书业与印刷业的英文常用词已被挖空，越往后收益越低。若未来需要第二品牌（如移动端、云端），不要再走同一语义场。

---

## 变更记录

| 版本 | 日期 | 变更 |
| --- | --- | --- |
| v0.1 | 立项 | 初稿：定位、选型、内核设计、里程碑 |
| v0.2 | 定名 | 项目定名 Tailpiece（尾花），Q1 关闭；新增附录 D 命名决策记录 |
| v0.3 | 视觉 | 第 8 章重写：版心 + 双向页边布局、「纸/夜墨」令牌体系、字体内置策略、组件清单；视觉基准 `design/mock-01.html` |
| v0.3 | 配套 | 新增 [开发计划.md](./开发计划.md)、[笔记.md](./笔记.md)、[缺陷.md](./缺陷.md) 三份配套文档 |
