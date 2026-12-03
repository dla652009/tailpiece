/**
 * 围栏代码块：整块渲染成代码框，右上角语言选择器改 info string。
 *
 * 纯文本单一真相：部件只覆盖跨行的围栏块，body 原样进 <pre>，绝不解析、绝不 innerHTML；
 * 改语言也只替换围栏行 info 那一小段。识别不确定（闭合点判不准）时直接退回源码。
 */

import type { EditorView } from '@codemirror/view'
import type { Row, ScanContext, WidgetContext, WidgetRule, WidgetSpan } from '../decorate/types.ts'
import type { LangMenu } from './lang-menu.ts'
import { normLang } from './code-lang.ts'
import { highlightFragment } from './highlight.ts'
import { createLangMenu } from './lang-menu.ts'

export interface FenceBlock {
  /** 开围栏行首（含缩进的那个偏移） */
  from: number
  /** 最后一行行尾；未闭合时是文档末尾 */
  to: number
  /** 整块原始行（含围栏行） */
  lines: string[]
  /** 开围栏行标记之后的原始串 */
  info: string
  /** info 归一后的语言 */
  lang: string
  /** 开围栏行的前导空格数 */
  indent: number
  /** 开场标记（3 个以上反引号或波浪号） */
  marker: string
  /** 围栏之间的原始文本：不去缩进、不 trim */
  body: string
  /** 块末行在输入源里的下标（规则防重复扫描用） */
  lastIndex: number
}

/** 能按行取文本就行：真 EditorState 的 doc 满足。 */
export interface FenceDoc {
  readonly length: number
  readonly lines: number
  line: (number: number) => Row
  lineAt: (pos: number) => { number: number }
}

/** 围栏解析的输入：内核扫出来的可见行，或真 EditorState 的 doc。 */
export type FenceSource = ScanContext | { doc: FenceDoc }

interface LineSource {
  count: number
  line: (index: number) => Row
  docLength: number | null
  /** 行批是否覆盖到文档末尾（没覆盖就不能断定"未闭合"） */
  coversDocEnd: boolean
  indexOf: (pos: number) => number
}

/** 围栏行拆三段：前导空格、连续的标记字符、标记之后剩下的原文。 */
interface FenceMark {
  indent: number
  marker: string
  rest: string
}

function fenceMark(text: string): FenceMark | null {
  let indent = 0
  while (indent < text.length && text[indent] === ' ') indent += 1
  if (indent > 3)
    return null
  const head = text[indent]
  if (head !== '`' && head !== '~')
    return null
  let end = indent
  while (end < text.length && text[end] === head) end += 1
  if (end - indent < 3)
    return null
  return { indent, marker: text.slice(indent, end), rest: text.slice(end) }
}

function openingOf(text: string): { indent: number, marker: string, info: string } | null {
  const mark = fenceMark(text)
  if (!mark)
    return null
  // 反引号围栏的 info 里不能再有反引号，否则是行内代码不是围栏
  if (mark.marker[0] === '`' && mark.rest.includes('`'))
    return null
  return { indent: mark.indent, marker: mark.marker, info: mark.rest }
}

function closingOf(text: string, marker: string): boolean {
  const mark = fenceMark(text)
  if (!mark)
    return false
  if (mark.marker[0] !== marker[0] || mark.marker.length < marker.length)
    return false
  return mark.rest.trim() === ''
}

function rowsSource(ctx: ScanContext): LineSource | null {
  const rows = ctx.rows
  if (rows.length === 0)
    return null
  const last = rows[rows.length - 1]
  const end = last.from + last.text.length
  return {
    count: rows.length,
    line: index => rows[index],
    docLength: ctx.docLength ?? null,
    coversDocEnd: ctx.docLength != null && end >= ctx.docLength,
    indexOf: (pos) => {
      if (pos < rows[0].from)
        return -1
      let lo = 0
      let hi = rows.length - 1
      while (lo < hi) {
        const mid = Math.floor((lo + hi + 1) / 2)
        if (rows[mid].from <= pos)
          lo = mid
        else hi = mid - 1
      }
      return lo
    },
  }
}

function docSource(doc: FenceDoc): LineSource {
  return {
    count: doc.lines,
    line: index => doc.line(index + 1),
    docLength: doc.length,
    coversDocEnd: true,
    indexOf: pos => Math.min(Math.max(doc.lineAt(pos).number - 1, 0), doc.lines - 1),
  }
}

/**
 * 解析 from 处的围栏代码块。
 * 不是围栏、或者行批没覆盖到文档末尾（闭合点判不准）时返回 null，宁可退回源码。
 */
export function parseFenceBlock(source: FenceSource, from: number): FenceBlock | null {
  const src = 'doc' in source ? docSource(source.doc) : rowsSource(source)
  if (!src)
    return null
  const start = src.indexOf(from)
  if (start < 0)
    return null
  return scanFence(src, start)
}

function scanFence(src: LineSource, start: number): FenceBlock | null {
  const first = src.line(start)
  const open = openingOf(first.text)
  if (!open)
    return null

  let close = -1
  for (let i = start + 1; i < src.count; i++) {
    if (closingOf(src.line(i).text, open.marker)) {
      close = i
      break
    }
  }
  if (close < 0 && !src.coversDocEnd)
    return null

  const end = close >= 0 ? close : src.count - 1
  const lines: string[] = []
  for (let i = start; i <= end; i++) lines.push(src.line(i).text)
  const lastRow = src.line(end)

  return {
    from: first.from,
    to: close >= 0
      ? lastRow.from + lastRow.text.length
      : (src.docLength ?? lastRow.from + lastRow.text.length),
    lines,
    info: open.info,
    lang: normLang(open.info),
    indent: open.indent,
    marker: open.marker,
    body: lines.slice(1, close >= 0 ? -1 : undefined).join('\n'),
    lastIndex: end,
  }
}

/** 围栏之间那段文本在文档里的绝对区间——写回就是替换这一段。 */
export function bodyRange(block: FenceBlock): { from: number, to: number } {
  const from = Math.min(block.from + (block.lines[0]?.length ?? 0) + 1, block.to)
  return { from, to: Math.max(from, from + block.body.length) }
}

interface CodeState {
  lang: string
  from: number
  to: number
}

/** 每个代码框的编辑态挂在 DOM 上，`updateCode` 里才拿得到。 */
const states = new WeakMap<HTMLElement, CodeState>()
/** 语言下拉的实例：`update()` 里要调 `setLang`，`destroy` 时要关掉挂在 body 上的列表。 */
const menus = new WeakMap<HTMLElement, LangMenu>()
/**
 * 每个代码框最近一次的解析结果。
 * `create` 里的闭包会一直活着，但文档一改偏移就旧了——切语言是拿偏移做替换的，
 * 用旧偏移就会替错位置、把围栏行和后面的内容吃掉，所以每次 `update()` 都把新块存进来。
 */
const blocks = new WeakMap<HTMLElement, FenceBlock>()

/** 纯文本先上屏，分色 token 等语法文件下载完再替换——不阻塞输入，也不闪白。 */
function paint(code: HTMLElement, text: string, lang: string): void {
  code.textContent = text === '' ? '\u200B' : text
  void highlightFragment(text, lang).then((frag) => {
    if (!frag || !code.isConnected)
      return
    // 用户正在里面打字：别把 DOM 换掉（光标会跳、IME 会断）
    if (code.closest('.tp-code')?.getAttribute('data-editing') === '1')
      return
    // 分色回来时淡入一档：纯文本先上屏、颜色随后接上，不该是一次"跳变"
    code.style.opacity = '0.55'
    code.replaceChildren(frag)
    requestAnimationFrame(() => {
      code.style.opacity = '1'
    })
  })
}

/** 文档偏移 → 文本节点 + 偏移，跨 token span 也算得准。 */
function offsetToPoint(code: HTMLElement, offset: number): { node: Text, offset: number } | null {
  const walker = code.ownerDocument.createTreeWalker(code, NodeFilter.SHOW_TEXT)
  let left = offset
  let node = walker.nextNode() as Text | null
  while (node) {
    const length = (node.nodeValue ?? '').length
    if (left <= length)
      return { node, offset: left }
    left -= length
    node = walker.nextNode() as Text | null
  }
  return null
}

/** 点击落在第几行（0 基）：行高固定，按 y 算比问浏览器稳。 */
function lineIndexAt(code: HTMLElement, y: number): number {
  const view = code.ownerDocument.defaultView
  const style = view?.getComputedStyle(code)
  const lineHeight = Number.parseFloat(style?.lineHeight ?? '') || 20
  const paddingTop = Number.parseFloat(style?.paddingTop ?? '') || 0
  const lines = (code.textContent ?? '').split('\n').length
  const box = code.getBoundingClientRect()
  // 点在这块上下方的空白里（<pre> 比 <code> 高）时按最近的一行算
  const offset = y < box.top ? 0 : y > box.bottom ? (lines - 1) * lineHeight + lineHeight - 1 : y - box.top - paddingTop
  const index = Math.floor(offset / lineHeight)
  return Math.min(Math.max(index, 0), Math.max(lines - 1, 0))
}

/** 第 index 行末尾在整块正文里的偏移。 */
function lineEndOffset(code: HTMLElement, index: number): number {
  const lines = (code.textContent ?? '').split('\n')
  let offset = 0
  for (let i = 0; i < index && i < lines.length; i++)
    offset += lines[i].length + 1
  return offset + (lines[index] ?? '').length
}

/**
 * 行尾的「文本点」。
 * 直接把偏移落在换行符上，浏览器会把光标画到下一行行首（视觉上就"跳到下一行了"），
 * 所以退一个字符、落在行内最后一个可见字符之后。
 */
function lineEndPoint(code: HTMLElement, index: number): { node: Text, offset: number } | null {
  const lines = (code.textContent ?? '').split('\n')
  const line = lines[index] ?? ''
  if (line.length === 0)
    return offsetToPoint(code, lineEndOffset(code, index))
  const last = offsetToPoint(code, lineEndOffset(code, index) - 1)
  if (!last)
    return null
  return { node: last.node, offset: last.offset + 1 }
}

/** 把选区放到第 index 行末尾——点在行尾空白（或某行水平更靠右的空白）时用这条。 */
function selectLineEnd(code: HTMLElement, index: number): void {
  const selection = code.ownerDocument.getSelection?.()
  if (!selection)
    return
  const point = lineEndPoint(code, index)
  if (!point)
    return
  const range = code.ownerDocument.createRange()
  range.setStart(point.node, point.offset)
  range.collapse(true)
  selection.removeAllRanges()
  selection.addRange(range)
}

/**
 * 点击落点。
 * `caretRangeFromPoint` 在「点在文字右侧的空白」时会给出奇怪的位置（这次实测给了字符串 token 的开头），
 * 所以先用行尾的坐标判断：点在行尾右侧 → 直接落到本行末尾；否则才信命中点，且必须落在同一行。
 */
function placeCaret(code: HTMLElement, x: number, y: number): void {
  const doc = code.ownerDocument as Document & {
    caretRangeFromPoint?: (x: number, y: number) => Range | null
    caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node, offset: number } | null
  }
  const selection = doc.getSelection?.()
  if (!selection)
    return
  const line = lineIndexAt(code, y)

  // 行尾锚点：点它的右侧就等于"点在这行最后"
  const endPoint = offsetToPoint(code, lineEndOffset(code, line))
  if (endPoint) {
    const endRange = doc.createRange()
    endRange.setStart(endPoint.node, endPoint.offset)
    endRange.collapse(true)
    const endRect = endRange.getClientRects()[0] ?? endRange.getBoundingClientRect()
    if (endRect && endRect.height > 0 && x >= endRect.left) {
      selection.removeAllRanges()
      selection.addRange(endRange)
      return
    }
  }

  const hit = doc.caretRangeFromPoint?.(x, y)
  if (hit && code.contains(hit.startContainer)) {
    const rect = hit.getClientRects()[0] ?? hit.getBoundingClientRect()
    if (rect.height > 0 && Math.abs(rect.top + rect.height / 2 - y) <= rect.height * 0.7) {
      selection.removeAllRanges()
      selection.addRange(hit)
      return
    }
  }
  const point = doc.caretPositionFromPoint?.(x, y)
  if (point && code.contains(point.offsetNode)) {
    const range = doc.createRange()
    range.setStart(point.offsetNode, point.offset)
    range.collapse(true)
    const rect = range.getClientRects()[0]
    if (rect && rect.height > 0 && Math.abs(rect.top + rect.height / 2 - y) <= rect.height * 0.7) {
      selection.removeAllRanges()
      selection.addRange(range)
      return
    }
  }
  selectLineEnd(code, line)
}

function createCode(block: FenceBlock, ctx: WidgetContext): HTMLElement {
  // 外层只承担上下间距。CM 用 rect 量 block 部件的高度，垂直 margin 不计入，
  // 间距一写成 margin，代码块之后所有行的坐标就整体偏移（点不中、得点偏上）。
  const outer = document.createElement('div')
  outer.className = 'tp-code-outer'

  const wrap = document.createElement('div')
  wrap.className = 'tp-code'

  const bar = document.createElement('div')
  bar.className = 'tp-code-bar'
  // 语言选择：官方单色图标 + 语言名，自己画的列表（原生 select 的展开列表跟纸面不搭）
  const menu = createLangMenu({
    lang: block.lang,
    onChange: (lang) => {
      // 用最近一次 update 存下的块，而不是 create 那一刻的闭包值：文档改过之后偏移就不对了
      const fresh = blocks.get(outer) ?? block
      const langFrom = fresh.from + fresh.indent + fresh.marker.length
      const langTo = fresh.from + (fresh.lines[0]?.length ?? 0)
      ctx.edit?.(langFrom, langTo, lang)
    },
  })
  bar.append(menu.el)

  const pre = document.createElement('pre')
  pre.className = 'tp-code-body'
  const code = document.createElement('code')
  pre.append(code)
  // 自绘光标：原生插入符在 <pre> 里会跟着行高/块高乱长，且没法做展开动画
  const caret = document.createElement('div')
  caret.className = 'tp-code-caret'
  caret.setAttribute('aria-hidden', 'true')
  wrap.append(bar, pre, caret)

  const range = bodyRange(block)
  const state: CodeState = { lang: block.lang, from: range.from, to: range.to }
  states.set(outer, state)
  menus.set(outer, menu)
  blocks.set(outer, block)
  // 部件被丢弃时（换文件、改结构）把挂在 body 上的列表一起收掉，否则会留一个孤儿节点
  ;(outer as HTMLElement & { __cleanup?: () => void }).__cleanup = () => menu.destroy()

  /*
   * 渲染模式下这块是 atomic 的整段部件，光标根本进不来。
   * 要让正文能改，只能自己把 <code> 变成可编辑区，改完用 ctx.edit 精确写回围栏之间那段。
   * 只在 pointerdown 那一刻才切 contenteditable：平时是纯渲染，不抢键盘、不进 tab 序列。
   */
  let composing = false
  const text = () => (code.textContent ?? '').replace(/\u200B/g, '')
  const commit = () => {
    const next = text()
    ctx.edit?.(state.from, state.to, next)
    // 文档已经变了，后续按键的区间要跟着位移，否则第二下就写到旧位置
    state.to = state.from + next.length
  }

  code.addEventListener('compositionstart', () => {
    composing = true
  })
  code.addEventListener('compositionend', () => {
    composing = false
    commit()
  })
  code.addEventListener('input', () => {
    if (!composing)
      commit()
  })
  /*
   * 关键一步：`preventDefault()`。
   * `.cm-content` 自己是 contenteditable，真实鼠标点下来时浏览器会把焦点交给它、
   * CM 顺手把光标放到部件区间里——于是这一下点击被编辑器"吃掉"，
   * 我们只是把 contenteditable 挂上却拿不到焦点（WebView2 上就是这个现象）。
   * 先拦掉默认行为，再自己 focus 到 `<code>`。
   */
  const enterEdit = (event: MouseEvent): void => {
    if (wrap.getAttribute('data-editing') === '1')
      return
    event.preventDefault()
    event.stopPropagation()
    wrap.setAttribute('data-editing', '1')
    code.setAttribute('contenteditable', 'plaintext-only')
    // plaintext-only 是较新的值，万一不认就退回 true（粘贴时我们自己清洗）
    if (!code.isContentEditable)
      code.setAttribute('contenteditable', 'true')
    code.focus()
    placeCaret(code, event.clientX, event.clientY)
    scheduleCaret()
  }

  /*
   * 自绘光标：位置跟选区走，高度固定成一行。
   * 原生插入符在 `<pre>` 里会按整块内容盒算高度（用户看到"光标有一整块那么高"），
   * 也没法做 expand 动画，所以藏掉它、自己画一根，跟正文那根同一条曲线。
   */
  let caretFrame = 0
  const hideCaret = () => {
    caret.style.display = 'none'
  }
  const syncCaret = () => {
    caretFrame = 0
    const selection = wrap.ownerDocument.getSelection?.()
    if (wrap.getAttribute('data-editing') !== '1' || !selection || selection.rangeCount === 0 || !selection.isCollapsed) {
      hideCaret()
      return
    }
    const range = selection.getRangeAt(0)
    if (!code.contains(range.startContainer)) {
      hideCaret()
      return
    }
    const rect = range.getClientRects()[0] ?? range.getBoundingClientRect()
    if (!rect || rect.height <= 0) {
      hideCaret()
      return
    }
    const style = code.ownerDocument.defaultView?.getComputedStyle(code)
    const lineHeight = Number.parseFloat(style?.lineHeight ?? '') || rect.height
    const box = wrap.getBoundingClientRect()
    caret.style.display = 'block'
    caret.style.left = `${rect.left - box.left}px`
    // 竖直居中在行内：光标永远只有一行高，不跟代码块高度走
    caret.style.top = `${rect.top - box.top + (rect.height - lineHeight) / 2}px`
    caret.style.height = `${lineHeight}px`
  }
  function scheduleCaret(): void {
    if (caretFrame)
      return
    caretFrame = requestAnimationFrame(syncCaret)
  }
  const onSelectionChange = () => scheduleCaret()

  /*
   * 监听挂在 `<pre>` 上而不是 `<code>`：
   * 渲染态 `<code>` 是行内元素，宽度只等于文字宽度，用户在行右侧的空白处点下去根本点不到它。
   * 挂在块级的 `<pre>` 上，点哪一行都能进编辑，再由 placeCaret 决定落在哪个字符旁边。
   */
  pre.addEventListener('pointerdown', enterEdit)
  // 兜底：个别环境只派发 mousedown（enterEdit 里有 data-editing 守卫，不会重复进）
  pre.addEventListener('mousedown', enterEdit)
  code.addEventListener('focus', () => {
    wrap.ownerDocument.addEventListener('selectionchange', onSelectionChange)
    scheduleCaret()
  })
  code.addEventListener('blur', () => {
    wrap.ownerDocument.removeEventListener('selectionchange', onSelectionChange)
    hideCaret()
    wrap.removeAttribute('data-editing')
    code.removeAttribute('contenteditable')
    paint(code, text(), state.lang)
  })

  outer.append(wrap)
  /*
   * 首屏高亮必须在挂进文档之后再 paint：highlightFragment 是异步的，
   * 它回来时要过 `code.isConnected` 这一关——在 append 之前调用，那一关必然为假，
   * 高亮结果会被整份丢掉，用户看到的就是"只有等宽字、没有颜色"（B-280）。
   */
  paint(code, block.body, block.lang)
  return outer
}

function updateCode(dom: HTMLElement, view: EditorView, block: FenceBlock): boolean {
  /*
   * dom 是外层 .tp-code-outer：outer → .tp-code → [.tp-code-bar → [.tp-lang], pre>code]。
   * 按结构取，不用 querySelector——单测里的假 DOM 没有选择器引擎，且结构就在这个文件里定义。
   */
  const wrap = dom.firstElementChild as HTMLElement | null
  const pre = (wrap?.children[1] ?? null) as HTMLElement | null
  const code = (pre?.firstElementChild ?? null) as HTMLElement | null
  if (!code)
    return false

  const fresh = parseFenceBlock({ doc: view.state.doc }, block.from)
  if (!fresh)
    return false

  blocks.set(dom, fresh)
  menus.get(dom)?.setLang(fresh.lang)
  const state = states.get(dom)
  if (state)
    state.lang = fresh.lang

  // 正在里面打字：内容归用户，这里一个字符都别动（编辑态记号在 .tp-code 上，不在外层）
  if (wrap?.getAttribute('data-editing') === '1')
    return true

  const range = bodyRange(fresh)
  if (state) {
    state.from = range.from
    state.to = range.to
  }
  paint(code, fresh.body, fresh.lang)
  return true
}

function toSpan(block: FenceBlock): WidgetSpan {
  return {
    from: block.from,
    to: block.to,
    create: ctx => createCode(block, ctx),
    estimatedHeight: Math.max(56, (block.body.split('\n').length + 2) * 22),
    signature: `${block.from}:${block.to}:${block.lang}`,
    update: (dom, view) => updateCode(dom, view, block),
  }
}

function scan(ctx: ScanContext): WidgetSpan[] {
  const spans: WidgetSpan[] = []
  let index = 0
  while (index < ctx.rows.length) {
    const block = parseFenceBlock(ctx, ctx.rows[index].from)
    if (!block) {
      index += 1
      continue
    }
    spans.push(toSpan(block))
    index = block.lastIndex + 1
  }
  return spans
}

export const codeWidgetRules: WidgetRule[] = [{ id: 'code-fence', scan }]
