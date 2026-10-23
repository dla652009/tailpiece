import type { Row, ScanContext, Span } from './types'

/**
 * 行内规则：标题前缀 / 加粗 / 斜体 / 删除线 / 行内代码 / 链接。
 *
 * 只产出区间，不关心渲染。约定：
 * - 返回的区间相对行首（0 基），由规则自己加上 row.from；
 * - hide 区间与 style 区间永不重叠（样式会被 hide 切掉，避免把 marker 一起套上样式）；
 * - 链接 url 编进 className：`md-link md-url:<encodeURIComponent(url)>`，
 *   内核解析 `md-url:` 前缀转成 title 属性。契约（types.ts）里没有 attrs，这是内核级约定。
 */

export interface InlineScanContext extends ScanContext {
  /** 该偏移是否落在代码围栏内（内核用语法树算好递进来，取不到时退化成行内自己的围栏跟踪） */
  isFenced?: (pos: number) => boolean
}

interface Range {
  from: number
  to: number
}

interface StyleSpan extends Range {
  className: string
}

const FENCE_LINE = /^ {0,3}(?:```|~~~)/

function overlaps(list: readonly Range[], from: number, to: number): boolean {
  for (const item of list) {
    if (from < item.to && to > item.from)
      return true
  }
  return false
}

/** 反斜杠转义的判定：前面有奇数个未转义的 `\` 才算转义 */
export function isEscaped(text: string, index: number): boolean {
  let count = 0
  for (let i = index - 1; i >= 0 && text[i] === '\\'; i--)
    count++
  return count % 2 === 1
}

interface Buffer {
  taken: Range[]
  hides: Range[]
  styles: StyleSpan[]
}

function hide(buf: Buffer, from: number, to: number): void {
  if (to > from)
    buf.hides.push({ from, to })
  buf.taken.push({ from, to })
}

function style(buf: Buffer, from: number, to: number, className: string): void {
  if (to > from)
    buf.styles.push({ from, to, className })
}

/** HTML 换行标签：从 TAPD / Confluence 拷来的文档里常见，渲染态不该露出裸标签 */
const BR_TAG = /<br\s*\/?>/gi

function scanBr(text: string, buf: Buffer): void {
  for (const m of text.matchAll(BR_TAG)) {
    const from = m.index ?? 0
    const to = from + m[0].length
    if (isEscaped(text, from) || overlaps(buf.taken, from, to))
      continue
    hide(buf, from, to)
  }
}

function scanHeading(text: string, buf: Buffer): void {
  const matched = /^(#{1,6})(?:[ \t]+|$)/.exec(text)
  if (!matched || isEscaped(text, 0))
    return
  const start = matched[0].length
  hide(buf, 0, start)
  style(buf, start, text.length, `md-h${matched[1].length}`)
}

function scanCode(text: string, buf: Buffer): void {
  let i = 0
  while (i < text.length) {
    if (text[i] !== '`' || isEscaped(text, i) || overlaps(buf.taken, i, i + 1)) {
      i++
      continue
    }
    let width = 0
    while (text[i + width] === '`')
      width++

    let close = -1
    let j = i + width
    while (j < text.length) {
      if (text[j] === '`' && !isEscaped(text, j)) {
        let run = 0
        while (text[j + run] === '`')
          run++
        if (run === width) {
          close = j
          break
        }
        j += run
        continue
      }
      j++
    }
    if (close < 0) {
      i += width
      continue
    }
    hide(buf, i, i + width)
    hide(buf, close, close + width)
    // 整段占位：行内代码里的星号/下划线不能再被当成 marker
    buf.taken.push({ from: i, to: close + width })
    style(buf, i + width, close, 'md-code')
    i = close + width
  }
}

/** 对称包裹语法：两侧 marker 等宽，藏掉两侧只留中间文字 */
function scanWrapped(text: string, buf: Buffer, pattern: RegExp, width: number, className: string): void {
  for (const matched of text.matchAll(pattern)) {
    const start = matched.index ?? 0
    const end = start + matched[0].length
    const closeStart = end - width
    if (closeStart <= start + width)
      continue
    if (isEscaped(text, start) || isEscaped(text, closeStart))
      continue
    if (overlaps(buf.taken, start, end))
      continue
    const hidden = [{ from: start, to: start + width }, { from: closeStart, to: end }]
    buf.taken.push({ from: start, to: end })
    buf.hides.push(...hidden)
    buf.styles.push({ from: start + width, to: closeStart, className })
  }
}

function scanLink(text: string, buf: Buffer): void {
  for (const matched of text.matchAll(/(!?)\[([^\]\n]*)\]\(([^()\n]*)\)/g)) {
    const start = matched.index ?? 0
    if (matched[1] === '!')
      continue // 图片交给 widget 规则，行内规则不碰
    if (isEscaped(text, start))
      continue
    const label = matched[2]
    const url = matched[3]
    if (!label)
      continue
    const end = start + matched[0].length
    if (overlaps(buf.taken, start, end))
      continue
    const labelFrom = start + 1
    const labelTo = labelFrom + label.length
    const encoded = encodeURIComponent(url)
    buf.taken.push({ from: start, to: end })
    buf.hides.push({ from: start, to: labelFrom }, { from: labelTo, to: end })
    buf.styles.push({ from: labelFrom, to: labelTo, className: `md-link md-url:${encoded}` })
  }
}

/** 把样式区间按 hide 区间切开：任何 style 都不跨过被藏起来的 marker */
function clipStyles(buf: Buffer): Span[] {
  const hides = [...buf.hides].sort((a, b) => a.from - b.from)
  const spans: Span[] = hides.map(item => ({ from: item.from, to: item.to, kind: 'hide' as const }))

  for (const item of buf.styles) {
    let cursor = item.from
    for (const hidden of hides) {
      if (hidden.to <= cursor)
        continue
      if (hidden.from >= item.to)
        break
      if (hidden.from > cursor)
        spans.push({ from: cursor, to: hidden.from, kind: 'style', className: item.className })
      cursor = Math.max(cursor, hidden.to)
    }
    if (cursor < item.to)
      spans.push({ from: cursor, to: item.to, kind: 'style', className: item.className })
  }

  return spans.sort((a, b) => a.from - b.from || a.to - b.to)
}

/** 单行扫描：纯函数，from/to 相对行首。fenced=true 时整行跳过 */
export function scanLineInline(text: string, fenced = false): Span[] {
  if (fenced || !text)
    return []

  const buf: Buffer = { taken: [], hides: [], styles: [] }
  scanHeading(text, buf)
  scanCode(text, buf)
  // 行内代码先占位，`<br>` 落在代码里时不该被当作标签藏掉
  scanBr(text, buf)
  // 顺序即优先级：删除线 / 加粗先占位，斜体只吃剩下的成对单星号
  scanWrapped(text, buf, /~~(?=\S)([^~]+)(?<=\S)~~/g, 2, 'md-del')
  scanWrapped(text, buf, /\b__(?=\S)([^_]+)(?<=\S)__\b/g, 2, 'md-strong')
  scanWrapped(text, buf, /(?<!\*)\*\*(?=\S)([^*]+)(?<=\S)\*\*(?!\*)/g, 2, 'md-strong')
  scanWrapped(text, buf, /(?<!\*)\*(?=[^\s*])([^*]+)(?<=[^\s*])\*(?!\*)/g, 1, 'md-em')
  scanWrapped(text, buf, /\b_(?=[^\s_])([^_]+)(?<=[^\s_])_\b/g, 1, 'md-em')
  scanLink(text, buf)

  return clipStyles(buf)
}

/** 多行扫描：围栏（``` / ~~~）内的行整行跳过，行首偏移由这里补齐 */
export function scanInlineRows(rows: readonly Row[], fenced?: (row: Row) => boolean): Span[] {
  const spans: Span[] = []
  let insideFence = false

  for (const row of rows) {
    if (FENCE_LINE.test(row.text)) {
      insideFence = !insideFence
      continue
    }
    if (insideFence || fenced?.(row))
      continue
    for (const span of scanLineInline(row.text)) {
      spans.push({ from: row.from + span.from, to: row.from + span.to, kind: span.kind, className: span.className })
    }
  }

  return spans
}

export const inlineSpanRules = [
  {
    id: 'inline',
    scan: (ctx: ScanContext): Span[] => {
      const isFenced = (ctx as InlineScanContext).isFenced
      return scanInlineRows(ctx.rows, isFenced ? (row: Row) => !!isFenced(row.from) : undefined)
    },
  },
]
