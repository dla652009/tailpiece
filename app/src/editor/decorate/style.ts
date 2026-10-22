import { EditorView } from '@codemirror/view'

/**
 * 装饰器产出的 md-* 类的样式。颜色/间距一律走设计令牌，不写死色值、不加阴影。
 * 标题字号由 M1 语法高亮（theme.ts 的 HighlightStyle）负责，这里只补字重，
 * 避免 md-h* 与 heading tag 叠加造成字号翻倍。
 */
export const decoratorTheme = EditorView.theme({
  '.md-h1, .md-h2, .md-h3, .md-h4, .md-h5, .md-h6': {
    fontWeight: '600',
  },
  '.md-strong': {
    fontWeight: '600',
  },
  '.md-em': {
    fontStyle: 'italic',
  },
  '.md-del': {
    color: 'var(--ink-soft)',
    textDecoration: 'line-through',
    textDecorationColor: 'var(--ink-faint)',
  },
  '.md-code': {
    fontFamily: 'var(--font-mono)',
    fontSize: '0.92em',
    backgroundColor: 'var(--wash)',
    borderRadius: '2px',
    padding: '0 0.15em',
  },
  '.md-link': {
    color: 'var(--accent)',
    textDecoration: 'underline',
    textDecorationColor: 'var(--rule)',
    cursor: 'pointer',
  },
  // 部件容器：默认行内、不抢焦点
  '.cm-decorate-widget': {
    display: 'inline-block',
    verticalAlign: 'baseline',
  },
})
