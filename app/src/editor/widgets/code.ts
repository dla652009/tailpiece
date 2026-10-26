/**
 * 围栏代码块：整块渲染成代码框，右上角语言选择器改 info string。
 *
 * 纯文本单一真相：部件只覆盖跨行的围栏块，body 原样进 <pre>，绝不解析、绝不 innerHTML；
 * 改语言也只替换围栏行 info 那一小段。识别不确定（闭合点判不准）时直接退回源码。
 */

import type { EditorView } from '@codemirror/view'
import type { Row, ScanContext, WidgetContext, WidgetRule, WidgetSpan } from '../decorate/types.ts'
import { CODE_LANGS, normLang } from './code-lang.ts'
import { highlightFragment } from './highlight.ts'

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

function langOptions(lang: string): readonly { value: string, label: string }[] {
  if (CODE_LANGS.some(item => item.value === lang))
    return CODE_LANGS
  // 表外语言临时补一项，label 用原文
  return [...CODE_LANGS, { value: lang, label: lang }]
}

function fillLangOptions(select: HTMLSelectElement, lang: string): void {
  select.replaceChildren(...langOptions(lang).map((item) => {
    const option = document.createElement('option')
    option.value = item.value
    option.textContent = item.label
    return option
  }))
  select.value = lang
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

/** 纯文本先上屏，分色 token 等语法文件下载完再替换——不阻塞输入，也不闪白。 */
function paint(code: HTMLElement, text: string, lang: string): void {
  code.textContent = text === '' ? '\u200B' : text
  void highlightFragment(text, lang).then((frag) => {
    if (!frag || !code.isConnected)
      return
    // 用户正在里面打字：别把 DOM 换掉（光标会跳、IME 会断）
    if (code.closest('.tp-code')?.getAttribute('data-editing') === '1')
      return
    code.replaceChildren(frag)
  })
}

/** 点击落点：能算出来就按点击点摆光标，算不出来退回末尾。 */
function placeCaret(code: HTMLElement, x: number, y: number): void {
  const doc = code.ownerDocument as Document & {
    caretRangeFromPoint?: (x: number, y: number) => Range | null
    caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node, offset: number } | null
  }
  const selection = doc.getSelection?.()
  if (!selection)
    return
  const hit = doc.caretRangeFromPoint?.(x, y)
  if (hit && code.contains(hit.startContainer)) {
    selection.removeAllRanges()
    selection.addRange(hit)
    return
  }
  const point = doc.caretPositionFromPoint?.(x, y)
  if (point && code.contains(point.offsetNode)) {
    const range = doc.createRange()
    range.setStart(point.offsetNode, point.offset)
    range.collapse(true)
    selection.removeAllRanges()
    selection.addRange(range)
    return
  }
  const end = doc.createRange()
  end.selectNodeContents(code)
  end.collapse(false)
  selection.removeAllRanges()
  selection.addRange(end)
}

function createCode(block: FenceBlock, ctx: WidgetContext): HTMLElement {
  const wrap = document.createElement('div')
  wrap.className = 'tp-code'

  const bar = document.createElement('div')
  bar.className = 'tp-code-bar'
  const select = document.createElement('select')
  select.className = 'tp-code-lang'
  select.setAttribute('aria-label', '代码语言')
  fillLangOptions(select, block.lang)
  // 别让 CM 把操作条上的点击当成"点进正文"
  select.addEventListener('mousedown', (event: Event) => event.stopPropagation())
  select.addEventListener('change', () => {
    const langFrom = block.from + block.indent + block.marker.length
    const langTo = block.from + (block.lines[0]?.length ?? 0)
    ctx.edit?.(langFrom, langTo, select.value)
  })
  bar.append(select)

  const pre = document.createElement('pre')
  pre.className = 'tp-code-body'
  const code = document.createElement('code')
  pre.append(code)
  wrap.append(bar, pre)

  const range = bodyRange(block)
  const state: CodeState = { lang: block.lang, from: range.from, to: range.to }
  states.set(wrap, state)
  paint(code, block.body, block.lang)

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
    // 分色 span 要先摊平成纯文本，光标落点才准
    code.textContent = text()
    code.focus()
    placeCaret(code, event.clientX, event.clientY)
  }

  code.addEventListener('pointerdown', enterEdit)
  // 兜底：个别环境只派发 mousedown（enterEdit 里有 data-editing 守卫，不会重复进）
  code.addEventListener('mousedown', enterEdit)
  code.addEventListener('blur', () => {
    wrap.removeAttribute('data-editing')
    code.removeAttribute('contenteditable')
    paint(code, text(), state.lang)
  })

  return wrap
}

function updateCode(dom: HTMLElement, view: EditorView, block: FenceBlock): boolean {
  const select = (dom.firstElementChild?.firstElementChild ?? null) as HTMLSelectElement | null
  const code = (dom.lastElementChild?.firstElementChild ?? null) as HTMLElement | null
  if (!select || !code)
    return false

  const fresh = parseFenceBlock({ doc: view.state.doc }, block.from)
  if (!fresh)
    return false

  fillLangOptions(select, fresh.lang)
  const state = states.get(dom)
  if (state)
    state.lang = fresh.lang

  // 正在里面打字：内容归用户，这里一个字符都别动
  if (dom.getAttribute('data-editing') === '1')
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
