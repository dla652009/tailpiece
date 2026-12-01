# 尾花 Tailpiece

不做富文本的本地 Markdown 编辑器：磁盘上永远是干净的纯文本，结构只在页面上以装饰的形式浮现，光标走到哪里，源码就还原到哪里。

一句话：**Typora 的免费开源替代品**——单栏沉浸式写作，没有侧栏、没有状态栏、没有私有格式，删掉这个应用，你的文件照常可用。

> 状态：M2 功能已接线（装饰器、排版与手感规则），M3（导出、设置、i18n、发布）进行中，v0.1.0 尚未发布。阶段路线看 [开发计划](docs/开发计划.md)。

## 截图

> 待补：v0.1.0 发布前补三样——明色窗口实拍、暗色窗口实拍、一段 10 秒打字 GIF。当前可先看静态视觉稿 [`design/mock-01.html`](design/mock-01.html)。

## 为什么不做所见即所得

| 路线 | 代表作 | 代价 |
| --- | --- | --- |
| 富文本模型 ↔ 源码双向同步 | Typora、部分 Electron 编辑器 | 每次增删都要同步两份状态，格式丢失、光标跳动、撤销错乱是长期 bug 源 |
| contenteditable 自研内核 | MarkText（Muya） | IME、选区、视口渲染全部重写，中文输入法是最深的坑 |
| **纯文本 + 装饰器（本项目）** | 尾花 | 文档始终只有一份：那串字符 |

具体怎么做的：

- **单一真相**：编辑器里从头到尾只有一份纯文本。磁盘上是 `.md`，内存里也是同一串字符，不存在第二份富文本模型。撤销、查找替换、复制粘贴、IME、选中，全部复用浏览器与 CodeMirror 的原生能力。
- **装饰器隐去语法符号**：`# 标题` 这七个字符一直都在。光标不在这一行时，用 `Decoration.replace` 把 `# ` 藏起来；光标进到这一行，符号立刻回来。语法树来自 `@lezer/markdown`，节点精确到 `ATXHeading1`、`Emphasis` 这一级。
- **零迁移成本**：不引入私有语法、私有文件格式、私有目录结构。不写 `.tpj` 之类的工程文件，也不在 `.md` 里塞 HTML 注释做元数据。

代价要认：表格可视化增删行列、块级拖拽这种"富文本才舒服做的事"，得单独开发（见 [DESIGN.md §6.5](docs/DESIGN.md)）。表格目前是只读渲染 + 回源码编辑。

## 技术栈

| 层 | 选型 |
| --- | --- |
| 桌面壳 | Tauri 2（Windows 用系统 WebView2，安装包预算 < 15 MB） |
| 前端 | Vue 3（`<script setup>`）+ TypeScript + Vite + Tailwind 4 |
| 编辑器 | CodeMirror 6 + 装饰器（不做富文本 AST） |
| 样式 | CSS 变量为唯一色彩来源（`app/src/styles/tokens.css`），组件里不写死色值 |
| 原生侧 | Rust；前端零 `fs` 权限，文件操作只走 9 个自定义 command |
| 测试 | `node:test`（只测 core 纯逻辑）+ `cargo test` |

## 开发

前置：Node 22+、pnpm 11+、Rust stable（≥ 1.77）。Windows 还需 WebView2 Runtime（Win11 自带）。

```bash
cd app
pnpm install

pnpm dev          # 纯前端预览，端口 5178（浏览器里打开文件是只读的，保存会变成下载）
pnpm tauri dev    # 真正的桌面窗口，改前端热更新、改 Rust 会重编译
pnpm build        # 类型检查 + 前端构建
```

Rust 侧：

```bash
cd app/src-tauri
cargo test
cargo clippy
```

### 质量门

提交前三条全过（PR 模板里会逐条勾选）：

```bash
cd app
npx eslint .        # 代码风格，antfu 配置
npx vue-tsc -b      # 类型检查
pnpm build          # 前端构建
```

有 core 纯逻辑改动时再加一条：

```bash
cd app && node --test test/*.test.ts
```

测试策略：只测与 UI 无关的纯逻辑（装饰区间计算、Markdown 管线、IPC 参数校验、原子写回滚），组件渲染、主题切换、动画一律不写单测。详见 [CONTRIBUTING.md](CONTRIBUTING.md)。

## 打包与发布

```bash
cd app
pnpm tauri build
```

Windows 产物：`app/src-tauri/target/release/bundle/nsis/Tailpiece_<版本>_x64-setup.exe`。

- 安装包预算 **< 15 MB**（见 [开发计划 §7](docs/开发计划.md) 的性能预算表），超了按缺陷处理。当前实测：`Tailpiece_0.0.1_x64-setup.exe` **2.52 MiB（2,638,899 字节）**，约为预算的 17%（接入 updater 后多了 reqwest/rustls，比原来的 1.42 MiB 增大约 1.1 MiB）。
- 首次打包需要联网下载 NSIS 3.13 与 `nsis_tauri_utils`（约 2.4 MB，缓存在 `%LOCALAPPDATA%\tauri`），之后离线可重复打包。
- NSIS 默认**当前用户安装**（`installMode: "currentUser"`），装到 `%LOCALAPPDATA%`，不需要管理员权限。
- 体积靠三件事压住：`opt-level = "s"` + LTO + `codegen-units = 1` + `strip`、NSIS 的 LZMA 压缩、中文字体不进主包（字体落地时按子集后置加载）。
- 发布：打 `v*` tag 触发 CI 的三平台矩阵构建（Windows NSIS / macOS dmg / Linux AppImage + deb），产物作为 artifact 上传；Release 说明在 tag 之后手写。

## 目录

```
docs/            设计文档、开发计划、决策笔记、缺陷登记（文档是决策记录，先改文档再改代码）
design/          静态视觉稿（mock-01.html）
app/             应用本体
  src/           Vue + TS：lib/ 纯逻辑与 IPC 适配、editor/ CM6 内核、components/ 视图、export/ 导出、i18n/
  src-tauri/     Rust 壳：窗口、9 个 IPC command、打包配置
  test/          node:test 单测（只覆盖纯逻辑）
.github/         CI 与 Issue/PR 模板
spike/           SPIKE 验证跑场，M1 已跑通；M3 做完导出后删（结论已落进 docs）
```

## 文档

| 文档 | 内容 |
| --- | --- |
| [DESIGN.md](docs/DESIGN.md) | 完整设计文档：需求、架构、编辑器内核、视觉、导出、风险 |
| [开发计划.md](docs/开发计划.md) | 阶段路线、SPIKE 结论、任务清单、性能预算 |
| [笔记.md](docs/笔记.md) | 决策日志与待聊事项（每个"为什么这么改"都在这里） |
| [缺陷.md](docs/缺陷.md) | 缺陷登记、预埋风险、里程碑验收记录 |
| [更新.md](docs/更新.md) | 检查更新的实现、签名密钥、发版与合并 latest.json 的步骤 |
| [CONTRIBUTING.md](CONTRIBUTING.md) | 怎么跑起来、代码风格、提交规范、PR 前检查 |

## 参与

欢迎提 Issue 和 PR。先读 [CONTRIBUTING.md](CONTRIBUTING.md)——尤其是"只测核心逻辑、不做无关重构、契约文件只能维护者改"这几条。

## 许可证

[MIT](LICENSE) © 2026 dla
