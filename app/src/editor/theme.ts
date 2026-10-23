import { HighlightStyle } from '@codemirror/language'
import { EditorView } from '@codemirror/view'
import { tags } from '@lezer/highlight'

/**
 * 视觉全部落在设计令牌上：只用 var(--paper/--ink/--ink-soft/--ink-faint/--rule/--wash/--accent/--mark)。
 * 不写死色值，不用阴影，不用大圆角，过渡 ≤150ms。
 */
export const markdownTheme = EditorView.theme({
  '&': {
    height: '100%',
    fontSize: 'var(--text-size)',
    color: 'var(--ink)',
    backgroundColor: 'transparent',
  },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': {
    fontFamily: 'var(--font-serif)',
    lineHeight: '1.75',
  },
  /* 版心：宽度由 --measure-zh 决定（设置面板可调），居中，页边自然长在两侧 */
  '.cm-content': {
    maxWidth: 'var(--measure-zh)',
    margin: '0 auto',
    padding: '5vh 0 38vh',
    caretColor: 'var(--accent)',
  },
  '.cm-line': { padding: '0', position: 'relative' },
  /* 光标本体：border-left 三个属性写全（base 主题只给了 1.2px solid black）。minHeight 是保险：
     矩形标记的高度由 CM 按行高打进 style，一旦算成 0，边框再粗也画不出这一道。 */
  '.cm-cursor': {
    borderLeft: '1.5px solid var(--accent)',
    minHeight: '1em',
  },
  /* 光标不硬闪：关掉 base 主题那条 steps(1) 的整层闪烁（CM 会把 animation-name 写成行内样式
     来重启动画，所以这里必须 !important），改成每根光标自己竖向收缩/展开，形似 VSCode 的 expand。
     "收"的那一帧不给 0：窗口失焦时 WebView2 会把动画冻在某一帧，冻在 scaleY(0) 上就等于光标凭空没了，
     留 0.12 的道子，观感一致但永远不会彻底消失。 */
  '&.cm-focused > .cm-scroller > .cm-cursorLayer': { animationName: 'none !important' },
  /* base 主题里 `.cm-cursor { display: none }` + 聚焦时才 `display: block`。这里把"聚焦就该显示"
     再说一遍：哪天 Tailwind preflight 或别的样式把那条链子打断，光标也不会整根消失。 */
  '&.cm-focused > .cm-scroller > .cm-cursorLayer .cm-cursor': {
    animation: 'tp-caret-expand 0.56s ease-in-out infinite alternate',
    display: 'block',
  },
  '@keyframes tp-caret-expand': {
    '0%, 20%': { transform: 'scaleY(1)' },
    '80%, 100%': { transform: 'scaleY(0.12)' },
  },
  /* 选中：CM 的 base 主题把底色写死在
     `&light.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground`（淡紫 #d7d4f0），
     选择器太长压不住，只能 !important。选中只换底色，正文颜色一律不动。 */
  '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground': {
    backgroundColor: 'var(--select-focus) !important',
  },
  '> .cm-scroller > .cm-selectionLayer .cm-selectionBackground': {
    backgroundColor: 'var(--select) !important',
  },
  '.cm-panels': { backgroundColor: 'var(--paper)', borderColor: 'var(--rule)' },

  /* 页边行号：绝对定位在版心左留白，不参与排版；默认几乎不可见，hover 才看清 */
  '.cm-margin-num': {
    position: 'absolute',
    left: '-3.1em',
    top: '0.12em',
    fontFamily: 'var(--font-mono)',
    fontSize: '11px',
    fontVariantNumeric: 'tabular-nums',
    lineHeight: '1.75',
    color: 'var(--ink-faint)',
    opacity: '0.3',
    userSelect: 'none',
    cursor: 'default',
    transition: 'opacity var(--dur) var(--ease)',
  },
  '.cm-margin-num:hover': { opacity: '1' },

  /* 页边折叠三角：标题行才有，位置比行号更贴近正文，因为它伸向标题自己 */
  '.cm-fold-mark': {
    position: 'absolute',
    left: '-1.9em',
    top: '0.05em',
    width: '1.2em',
    textAlign: 'center',
    fontFamily: 'var(--font-mono)',
    fontSize: '9px',
    lineHeight: '1.75',
    color: 'var(--ink-faint)',
    opacity: '0.3',
    cursor: 'pointer',
    userSelect: 'none',
    transition: 'opacity var(--dur) var(--ease), color var(--dur) var(--ease)',
  },
  '.cm-fold-mark:hover': { opacity: '1', color: 'var(--ink)' },
  '.cm-fold-mark.is-folded': { opacity: '0.55' },

  /* 折叠后的占位符：不给底色，只当一个安静的省略号 */
  '.cm-foldPlaceholder': {
    margin: '0 0.2em',
    padding: '0 0.2em',
    color: 'var(--ink-faint)',
    backgroundColor: 'transparent',
    border: 'none',
    fontFamily: 'var(--font-mono)',
    fontSize: '0.85em',
  },

  /* 查找命中：底纹是 wash，当前命中用 accent 压实 */
  '.cm-find-match': { backgroundColor: 'var(--wash)', borderRadius: '2px' },
  '.cm-find-current': { backgroundColor: 'var(--accent)', color: 'var(--paper)', borderRadius: '2px' },
})

export const markdownHighlight = HighlightStyle.define([
  { tag: tags.heading1, fontSize: '1.88em', fontWeight: '600', lineHeight: '1.3' },
  { tag: tags.heading2, fontSize: '1.2em', fontWeight: '600' },
  { tag: tags.heading3, fontWeight: '600' },
  { tag: tags.heading4, fontWeight: '600' },
  { tag: tags.heading5, fontWeight: '600' },
  { tag: tags.heading6, fontWeight: '600', color: 'var(--ink-soft)' },
  { tag: tags.strong, fontWeight: '600' },
  { tag: tags.emphasis, fontStyle: 'italic' },
  { tag: tags.strikethrough, textDecoration: 'line-through', color: 'var(--ink-soft)' },
  { tag: tags.link, color: 'var(--accent)' },
  { tag: tags.url, color: 'var(--ink-faint)' },
  { tag: tags.monospace, fontFamily: 'var(--font-mono)', fontSize: '0.86em', background: 'var(--wash)', borderRadius: '2px' },
  { tag: tags.quote, color: 'var(--ink-soft)' },
  { tag: tags.labelName, color: 'var(--ink-soft)' },
  { tag: tags.processingInstruction, color: 'var(--ink-faint)' },
  { tag: tags.contentSeparator, color: 'var(--ink-faint)' },
])
