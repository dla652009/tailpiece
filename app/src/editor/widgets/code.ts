/**
 * 围栏代码块：整块渲染成代码框，右上角语言选择器改 info string。
 *
 * 纯文本单一真相：部件只覆盖跨行的围栏块，body 原样进 <pre>，绝不解析、绝不 innerHTML；
 * 改语言也只替换围栏行 info 那一小段。识别不确定（闭合点判不准）时直接退回源码。
 */

import type { EditorView } from '@codemirror/view'
import type { Row, ScanContext, WidgetContext, WidgetRule, WidgetSpan } from '../decorate/types.ts'
import { CODE_LANGS, normLang } from './code-lang.ts'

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

function codeBody(block: FenceBlock): string {
  return block.body === '' ? '\u200B' : block.body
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
  code.textContent = codeBody(block)
  pre.append(code)

  wrap.append(bar, pre)

  // 点代码正文回源码（点选择器不算）：内核不给块级部件做激活路径，这里自己补
  wrap.addEventListener('click', (event: Event) => {
    const target = event.target as Node | null
    if (target && (target === select || select.contains(target)))
      return
    ctx.activate()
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
  code.textContent = codeBody(fresh)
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
