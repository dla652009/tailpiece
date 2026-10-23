## 这个 PR 做了什么

（一句话说清，和 commit message 对得上）

## 类型

- [ ] 修 bug
- [ ] 新功能
- [ ] 重构 / 性能
- [ ] 文档 / CI / 打包
- [ ] 样式与视觉

## 质量门（三条必须全过）

- [ ] `cd app && npx eslint .` 零错
- [ ] `cd app && npx vue-tsc -b` 零错
- [ ] `cd app && pnpm build` 通过
- [ ] 有 core 纯逻辑改动时：`cd app && node --test test/*.test.ts` 全过

## 自查

- [ ] 没有顺手重构无关文件（diff 里每一行都能解释）
- [ ] 没有新增依赖；如新增，在下面写清为什么现成的不能用
- [ ] 没有改 `app/src/shared/contracts.ts`（契约只能由维护者改；确需改动请在下面说明）
- [ ] UI / 手感类改动写明了手测步骤（不要求截图）
- [ ] 提交信息是中文、一行说清、没有 `feat:`/`fix:` 前缀
- [ ] 已阅读 CONTRIBUTING.md（仓库根目录），同意以 MIT 协议贡献

## 手测记录（UI / 手感类必填）

（怎么点的、什么输入、什么窗口宽度，结果如何）
