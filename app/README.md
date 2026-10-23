# 尾花应用本体

Vue 3 + Vite + Tailwind 4 + CodeMirror 6，桌面壳是 Tauri 2。仓库根目录的 [README](../README.md) 讲定位，[CONTRIBUTING](../CONTRIBUTING.md) 讲怎么参与。

## 开发

```bash
pnpm install
pnpm dev          # 浏览器预览，端口 5178（打开文件只读，保存会变下载）
pnpm tauri dev    # 桌面窗口
pnpm build        # vue-tsc + vite build
pnpm lint
```

## 质量门（提交前三条全过）

```bash
npx eslint .
npx vue-tsc -b
pnpm build
```

core 纯逻辑改动时再加 `node --test test/*.test.ts`。

## 打包

```bash
pnpm tauri build
```

Windows 产物在 `src-tauri/target/release/bundle/nsis/Tailpiece_<版本>_x64-setup.exe`，体积预算 < 15 MB。打包配置在 `src-tauri/tauri.conf.json`（NSIS 当前用户安装、LZMA 压缩）与 `src-tauri/Cargo.toml`（`[profile.release]` 的体积组合）。

## 结构

- `src/core/` 与 UI 无关的纯逻辑，必须可单测
- `src/features/` 业务组合式函数
- `src/components/` 视图
- `src/editor/` CodeMirror 6 内核（装饰器、块级部件、行号）
- `src/lib/ipc/` 九道 IPC 命令的 TS 面，Rust 实现在 `src-tauri/src/lib.rs`

设计令牌在 `src/styles/tokens.css`（唯一色彩来源，组件里不许写死色值）；前端与 Rust 的共享契约在 `src/shared/contracts.ts`，**只能由维护者改**。
