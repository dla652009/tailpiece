# 尾花应用本体

Vue 3 + Vite + Tailwind 4 + CodeMirror 6，桌面壳是 Tauri 2。

```bash
pnpm install
pnpm dev          # 浏览器预览，端口 5178
pnpm tauri dev    # 桌面窗口
pnpm build        # vue-tsc + vite build
pnpm lint
```

设计令牌在 `src/styles/tokens.css`（唯一色彩来源，组件里不许写死色值）；
九道 IPC 命令的 TS 面在 `src/lib/ipc/index.ts`，Rust 实现在 `src-tauri/src/lib.rs`。
