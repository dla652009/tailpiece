# 尾花 Tailpiece

一个只在意你写了什么的 Markdown 编辑器。

正文永远是干净的，一切结构都住在页边。没有侧栏、没有状态栏、没有标签页；磁盘上永远是你自己写的纯文本，一个字符都不会被"顺手格式化"。

> 状态：M0 骨架（能开、能写、能存）。距离可用还有 M1–M3，见 [开发计划](docs/开发计划.md)。

## 技术栈

- **壳**：Tauri 2（Windows 用 WebView2），安装包目标 < 15MB
- **前端**：Vue 3 + TypeScript + Vite + Tailwind 4
- **编辑器**：CodeMirror 6 + 装饰器（纯文本单一真相，不走富文本 AST）
- **IPC**：前端零 `fs` 权限，所有文件操作只走 9 个自定义 command

## 目录

```
docs/          设计文档、开发计划、笔记、缺陷登记
design/        静态视觉稿（mock-01.html）
app/           应用本体（Vue + Vite + src-tauri）
spike/         SPIKE 验证跑场，M1 跑通后删除
```

## 开发

```bash
cd app
pnpm install
pnpm dev          # 纯前端预览（浏览器模式下打开文件是只读的，保存会变成下载）
pnpm tauri dev    # 真正的桌面窗口
pnpm build        # 类型检查 + 构建
pnpm lint
```

Rust 侧：

```bash
cd app/src-tauri
cargo test
cargo check
```

## 文档

| 文档 | 内容 |
| --- | --- |
| [DESIGN.md](docs/DESIGN.md) | 完整设计文档：需求、架构、编辑器内核、视觉、导出、风险 |
| [开发计划.md](docs/开发计划.md) | 阶段路线、SPIKE 结论、任务清单、性能预算 |
| [笔记.md](docs/笔记.md) | 决策日志与待聊事项 |
| [缺陷.md](docs/缺陷.md) | 缺陷登记与预埋风险 |

## 许可证

[MIT](LICENSE)
