import { HighlightStyle } from '@codemirror/language'
import { EditorView } from '@codemirror/view'
import { tags } from '@lezer/highlight'

/**
 * 视觉全部落在设计令牌上：只用 var(--paper/--ink/--ink-soft/--ink-faint/--rule/--wash/--brand/--mark)。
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
    caretColor: 'var(--brand)',
  },
  '.cm-line': { padding: '0', position: 'relative' },
  /* 光标本体：border-left 三个属性写全（base 主题只给了 1.2px solid black）。minHeight 是保险：
     矩形标记的高度由 CM 按行高打进 style，一旦算成 0，边框再粗也画不出这一道。 */
  '.cm-cursor': {
    borderLeft: '1.5px solid var(--brand)',
    minHeight: '1em',
  },
  /* base 主题里 `.cm-cursor { display: none }` + 聚焦时才 `display: block`。这里把"聚焦就该显示"
     再说一遍：哪天别的样式把那条链子打断，光标也不会整根消失。
     闪烁换成「慢慢收细、再长回来」——CM 默认是 steps(1) 的硬闪。动画只能挂在 .cm-cursor 上：
     挂在 layer 上会被 cursorLayer.update() 在每次选区变化时用行内 style.animationName 改回
     cm-blink，所以 layer 这边只管把默认动画停掉。 */
  '&.cm-focused > .cm-scroller > .cm-cursorLayer': {
    animationName: 'none !important',
  },
  '&.cm-focused > .cm-scroller > .cm-cursorLayer .cm-cursor': {
    display: 'block',
    animation: 'tp-caret-expand 0.56s ease-in-out infinite alternate',
    transformOrigin: 'center center',
  },
  '@keyframes tp-caret-expand': {
    '0%, 20%': { transform: 'scaleY(1)' },
    /* 收势不落到 0：WebView2 偶发把动画冻在最后一帧，落到 0 就是"光标消失" */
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

  /* 折叠开关：标题行左侧一笔细 chevron。
     平时很低，摸上去才立起来；折起来的那几节保持可见（那是你必须能撤销的状态）。 */
  '.cm-fold-mark': {
    position: 'absolute',
    left: '-27px',
    // 行盒中线：h1 的行高比正文高，钉 top 会偏上
    top: '50%',
    translate: '0 -50%',
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    width: '24px',
    height: '26px',
    borderRadius: '3px',
    color: 'var(--ink-faint)',
    opacity: '0.28',
    cursor: 'pointer',
    userSelect: 'none',
    transition: 'opacity var(--dur) var(--ease), color var(--dur) var(--ease), background-color var(--dur) var(--ease)',
  },
  '.cm-fold-mark svg': {
    width: '12px',
    height: '12px',
    display: 'block',
    // 收起时朝下，展开时朝右；转的是图标本身，热区不动
    transform: 'rotate(0deg)',
    transition: 'transform var(--dur) var(--ease-out)',
  },
  '.cm-fold-mark:not(.is-folded) svg': { transform: 'rotate(90deg)' },
  // 鼠标扫到标题那一行就亮起来：不必先瞄准一枚 24px 的小方块
  '.cm-line:hover .cm-fold-mark': { opacity: '0.85', color: 'var(--ink-soft)' },
  '.cm-fold-mark:hover': { opacity: '1', color: 'var(--ink)', backgroundColor: 'var(--hover)' },
  '.cm-fold-mark:focus-visible': {
    opacity: '1',
    color: 'var(--ink)',
    outline: '2px solid var(--focus)',
    outlineOffset: '1px',
  },
  '.cm-fold-mark.is-folded': { opacity: '0.8', color: 'var(--ink-soft)' },

  /* 折叠后的占位符：一枚安静的省略号，不给底色、不加框 */
  '.cm-foldPlaceholder': {
    margin: '0 0.22em',
    padding: '0',
    color: 'var(--ink-faint)',
    backgroundColor: 'transparent',
    border: 'none',
    fontFamily: 'var(--font-serif)',
    fontSize: '0.95em',
    letterSpacing: '0.08em',
  },

  /* 查找命中：底纹是 wash，当前命中用 --brand 压实 */
  '.cm-find-match': { backgroundColor: 'var(--wash)', borderRadius: '2px' },
  '.cm-find-current': { backgroundColor: 'var(--brand)', color: 'var(--paper)', borderRadius: '2px' },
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
  { tag: tags.link, color: 'var(--brand)' },
  { tag: tags.url, color: 'var(--ink-faint)' },
  { tag: tags.monospace, fontFamily: 'var(--font-mono)', fontSize: '0.86em', background: 'var(--wash)', borderRadius: '2px' },
  { tag: tags.quote, color: 'var(--ink-soft)' },
  { tag: tags.labelName, color: 'var(--ink-soft)' },
  { tag: tags.processingInstruction, color: 'var(--ink-faint)' },
  { tag: tags.contentSeparator, color: 'var(--ink-faint)' },
])
