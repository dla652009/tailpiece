# 参与尾花

先看 [README.md](README.md) 和 [DESIGN.md](docs/DESIGN.md)，再动代码。这个项目有一条不能破的底线：**磁盘上永远是用户亲手写的纯文本**。任何会让文件悄悄变样的改动（自动格式化、补末行换行、改行尾符、塞私有元数据）都不接受。

## 1. 跑起来

前置：

- Node 22+、pnpm 11+
- Rust stable（≥ 1.77，`rustup default stable`）
- Windows：WebView2 Runtime（Win11 自带）+ MSVC 生成工具
- macOS：Xcode Command Line Tools
- Linux：`libwebkit2gtk-4.1-dev libgtk-3-dev libayatana-appindicator3-dev librsvg2-dev`

```bash
cd app
pnpm install
pnpm tauri dev      # 桌面窗口
pnpm dev            # 只跑前端，浏览器里预览（打开文件只读，保存会变下载）
```

Rust 侧从 `app/src-tauri` 跑 `cargo test` / `cargo clippy`。

## 2. 代码风格

- ESLint 用 [@antfu/eslint-config](https://github.com/antfu/eslint-config)：2 空格、单引号、无分号、import 自动排序。`cd app && npx eslint . --fix` 一把梭。
- TypeScript strict。不要用 `as any` 绕类型；确实绕不过去就写清为什么。
- 颜色、字体、间距只从 `app/src/styles/tokens.css` 的 CSS 变量取，组件里不写死色值。
- 注释写"为什么"，不写"是什么"；一眼能看懂的代码不要注释。
- 不做顺手重构：一个 PR 只做一件事，diff 里每一行都能解释。

## 3. 目录边界

- `app/src/lib/`：与 UI 无关的纯逻辑（自动保存、最近文件、命令表、IPC 适配层），必须可单测。
- `app/src/editor/`：CodeMirror 6 内核（`decorate/` 装饰器与规则、`widgets/` 块级部件、`gutter.ts` 行号、`blocks.ts` 块级层）。
- `app/src/export/`：导出 HTML 与打印。
- `app/src/components/`：只放视图，不放业务逻辑。
- `app/src/shared/`：前端与 Rust 的共享契约。

**契约文件 `app/src/shared/contracts.ts` 只能由维护者改。** 它是前端与 Rust 的共享面，改一处要同步改 `app/src-tauri/src/lib.rs`、IPC 适配层与测试。需要新命令或改参数，先开 Issue 说清楚，别直接在 PR 里扩契约。

## 4. 测试策略

只测核心逻辑，不测像素：

- 要测：装饰区间计算（给定文本 → 期望区间）、Markdown 管线（md → html）、IPC 参数校验、原子写失败回滚、行号/结构标记的偏移计算。
- 不测：组件渲染、主题切换、动画、样式。
- 不开浏览器截图、不引入 Playwright / Cypress / vitest 浏览器模式。

跑法（Node 自带的 test runner，仓库不装 vitest）：

```bash
cd app && node --test test/*.test.ts
```

UI 与手感类改动没法自动测，请在 PR 里写清手测步骤（点哪里、什么输入、什么窗口宽度、结果如何）。

## 5. 提交

- 中文 commit message，**一行说清改了什么**。
- 不写 `feat:` / `fix:` 前缀（等真有社区协作再上 Conventional Commits）。
- 一个 commit 做一件事；不把重构和功能改动混在一起。
- 不提交构建产物、编辑器临时文件、个人路径。

## 6. PR 前必须全过

```bash
cd app
npx eslint .        # 零错
npx vue-tsc -b      # 零错
pnpm build          # 通过
```

有 core 纯逻辑改动时再加 `node --test test/*.test.ts`。CI 会跑同样的命令，本地过了 CI 一定过（CI 还多一条 `cargo test`）。

PR 模板里有勾选清单，照着填。质量门没过的 PR 不评审。

## 7. 大改动先对齐

- 新增功能先开 Issue 说清场景；砍功能、改架构、加依赖，先在 [docs/笔记.md](docs/笔记.md) 记一条决策（"为什么这么做、代价是什么"），再动代码。
- 涉及视觉的改动，先对 [DESIGN.md §8](docs/DESIGN.md) 的视觉主张：一切结构住在页边、不用阴影和卡片、只有一种表面色。不符合的要先讨论。

## 8. 许可证

项目是 MIT。提交 PR 即表示你同意以 MIT 协议授权你的贡献。
