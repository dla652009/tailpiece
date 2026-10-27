import type { Row, ScanContext, Span, SpanRule } from '../decorate/types'

/**
 * 块级装饰规则（M2-B）：纯函数，输入行文本，输出区间。
 * 不碰 EditorState / DOM；每条规则自己判断围栏状态，规则之间不共享状态。
 *
 * 约定：整行装饰用 [row.from, row.from + text.length]，内核据此贴行级 class。
 */

/** 列表缩进上限（tab 记 2）：0–7 对应 1–4 级，再深按代码/续行处理 */
const MAX_LIST_INDENT = 7
/** 列表最多 4 级，与 md-li-1..4 / md-oli-1..4 对应 */
const MAX_LIST_LEVEL = 4
/** 围栏与引用允许的最大行首缩进（再多就是缩进代码块） */
const MAX_BLOCK_INDENT = 3

/** 内核 CSS 照这张表写，别改字符串 */
export const blockClass = {
  quote: 'md-quote',
  ulist: 'md-li',
  ulistMark: 'md-li-mark',
  olist: 'md-oli',
  olistMark: 'md-oli-mark',
  taskTodo: 'md-task-todo',
  taskDone: 'md-task-done',
  hr: 'md-hr',
  fence: 'md-fence',
  codeblock: 'md-codeblock',
} as const

interface Indent {
  /** 前导宽度，tab 记 2 */
  indent: number
  /** 第一个非空白字符的下标 */
  at: number
}

function indentOf(text: string): Indent {
  let indent = 0
  let at = 0
  for (; at < text.length; at++) {
    const ch = text[at]
    if (ch === ' ')
      indent += 1
    else if (ch === '\t')
      indent += 2
    else
      break
  }
  return { indent, at }
}

function listLevel(indent: number): number {
  return Math.min(MAX_LIST_LEVEL, Math.floor(indent / 2) + 1)
}

function styleLine(row: Row, className: string): Span {
  return { from: row.from, to: row.from + row.text.length, kind: 'style', className }
}

/** 整行装饰：贴到 .cm-line 上。整行文字被藏掉时 style 会跟着丢，所以行高/缩进/竖线走这条 */
function lineMark(row: Row, className: string): Span {
  return { from: row.from, to: row.from + row.text.length, kind: 'line', className }
}

function styleMark(row: Row, from: number, to: number, className: string): Span {
  return { from: row.from + from, to: row.from + to, kind: 'style', className }
}

function hideMark(row: Row, from: number, to: number, className?: string): Span {
  const span: Span = { from: row.from + from, to: row.from + to, kind: 'hide' }
  if (className)
    span.className = className
  return span
}

/** 行内剩余部分是否全是空白 */
function blankFrom(text: string, from: number): boolean {
  for (let i = from; i < text.length; i++) {
    const ch = text[i]
    if (ch !== ' ' && ch !== '\t')
      return false
  }
  return true
}

interface FenceRun {
  char: string
  end: number
  len: number
}

/** 行首的围栏串（``` 或 ~~~，≥3 个）；不是围栏返回 null */
function fenceRunAt(text: string): FenceRun | null {
  const { indent, at } = indentOf(text)
  if (indent > MAX_BLOCK_INDENT)
    return null
  const char = text[at]
  if (char !== '`' && char !== '~')
    return null
  let end = at
  while (text[end] === char)
    end++
  const len = end - at
  return len >= 3 ? { char, end, len } : null
}

type RowZone = 'fence' | 'inside' | 'text'

/** 每行归属：围栏行 / 围栏内 / 普通行。各规则独立调用，不缓存。 */
function classifyRows(rows: readonly Row[]): RowZone[] {
  const zones: RowZone[] = []
  let open: FenceRun | null = null
  for (const row of rows) {
    const run = fenceRunAt(row.text)
    if (open) {
      const closes = run !== null && run.char === open.char && run.len >= open.len && blankFrom(row.text, run.end)
      zones.push(closes ? 'fence' : 'inside')
      if (closes)
        open = null
      continue
    }
    if (run) {
      zones.push('fence')
      open = run
    }
    else {
      zones.push('text')
    }
  }
  return zones
}

/** 整行只有 ≥3 个同类分割字符（允许行首 ≤3 空格与字符间空白） */
function isHr(text: string): boolean {
  const { indent, at } = indentOf(text)
  if (indent > MAX_BLOCK_INDENT)
    return false
  let char = ''
  let count = 0
  for (let i = at; i < text.length; i++) {
    const ch = text[i]
    if (ch === ' ' || ch === '\t')
      continue
    if (!char) {
      if (ch !== '-' && ch !== '*' && ch !== '_')
        return false
      char = ch
    }
    else if (ch !== char) {
      return false
    }
    count++
  }
  return count >= 3
}

interface QuoteMatch {
  from: number
  to: number
  /** 嵌套层数：`>` 的个数，用来决定缩进 */
  level: number
}

/** 引用前缀：行首 ≤3 空格 + 若干 `>`（`>` 后各吞一个空格） */
function matchQuote(text: string): QuoteMatch | null {
  const { indent, at } = indentOf(text)
  if (indent > MAX_BLOCK_INDENT || text[at] !== '>')
    return null
  let i = at
  let level = 0
  while (i < text.length && text[i] === '>') {
    level++
    i++
    if (text[i] === ' ' || text[i] === '\t')
      i++
  }
  return { from: at, to: i, level }
}

interface ListMatch {
  indent: number
  level: number
  markFrom: number
  markTo: number
  contentStart: number
}

/** 无序列表符号：`- ` `* ` `+ `，符号后必须有空白 */
function matchUl(text: string): ListMatch | null {
  const { indent, at } = indentOf(text)
  if (indent > MAX_LIST_INDENT)
    return null
  const ch = text[at]
  if (ch !== '-' && ch !== '*' && ch !== '+')
    return null
  const next = text[at + 1]
  if (next !== ' ' && next !== '\t')
    return null
  return { indent, level: listLevel(indent), markFrom: at, markTo: at + 1, contentStart: at + 2 }
}

/** 有序列表符号：`1. ` `2) `，数字 1–9 位，符号后必须有空白 */
function matchOl(text: string): ListMatch | null {
  const { indent, at } = indentOf(text)
  if (indent > MAX_LIST_INDENT)
    return null
  let i = at
  while (i < text.length && text[i] >= '0' && text[i] <= '9')
    i++
  const digits = i - at
  if (digits < 1 || digits > 9)
    return null
  const sep = text[i]
  if (sep !== '.' && sep !== ')')
    return null
  const next = text[i + 1]
  if (next !== ' ' && next !== '\t')
    return null
  return { indent, level: listLevel(indent), markFrom: at, markTo: i + 1, contentStart: i + 2 }
}

export interface TaskMatch extends ListMatch {
  boxFrom: number
  boxTo: number
  done: boolean
}

/** 任务列表：无序符号后紧跟 `[ ]` / `[x]` / `[X]`。勾选框部件也要用它，故导出 */
export function matchTask(text: string): TaskMatch | null {
  const ul = matchUl(text)
  if (!ul)
    return null
  const box = text.slice(ul.contentStart, ul.contentStart + 3)
  if (box !== '[ ]' && box !== '[x]' && box !== '[X]')
    return null
  const after = text[ul.contentStart + 3]
  if (after !== undefined && after !== ' ' && after !== '\t')
    return null
  return { ...ul, boxFrom: ul.contentStart, boxTo: ul.contentStart + 3, done: box !== '[ ]' }
}

const fenceRule: SpanRule = {
  id: 'block-fence',
  scan(ctx: ScanContext): Span[] {
    const zones = classifyRows(ctx.rows)
    const spans: Span[] = []
    ctx.rows.forEach((row, i) => {
      // 围栏内的行只贴 md-codeblock（含空行，否则代码块中间露白缝）。
      // 用行级 class 而不是行内 mark：上下留白必须撑在行盒上。行内元素的垂直 padding
      // 不参与排版，底色会比可点区域高出一截，点下半截就聚焦不到。
      if (zones[i] === 'inside') {
        spans.push(lineMark(row, blockClass.codeblock))
        return
      }
      if (zones[i] !== 'fence')
        return
      const run = fenceRunAt(row.text)
      if (!run)
        return
      spans.push(lineMark(row, blockClass.fence))
      // 语言标记（含前导空格）藏掉，围栏字符本身留着
      if (run.end < row.text.length)
        spans.push(hideMark(row, run.end, row.text.length))
    })
    return spans
  },
}

const quoteRule: SpanRule = {
  id: 'block-quote',
  scan(ctx: ScanContext): Span[] {
    const zones = classifyRows(ctx.rows)
    const spans: Span[] = []
    ctx.rows.forEach((row, i) => {
      if (zones[i] !== 'text')
        return
      const quote = matchQuote(row.text)
      if (!quote)
        return
      const level = Math.min(quote.level, 4)
      spans.push(lineMark(row, `${blockClass.quote} md-quote-${level}`))
      // 标记一律收起；空引用行的行高由 markdown.css 的 min-height 撑住
      spans.push(hideMark(row, quote.from, quote.to))
    })
    return spans
  },
}

const hrRule: SpanRule = {
  id: 'block-hr',
  scan(ctx: ScanContext): Span[] {
    const zones = classifyRows(ctx.rows)
    const spans: Span[] = []
    ctx.rows.forEach((row, i) => {
      if (zones[i] === 'text' && isHr(row.text))
        spans.push(styleLine(row, blockClass.hr))
    })
    return spans
  },
}

const taskRule: SpanRule = {
  id: 'block-task',
  scan(ctx: ScanContext): Span[] {
    const zones = classifyRows(ctx.rows)
    const spans: Span[] = []
    ctx.rows.forEach((row, i) => {
      if (zones[i] !== 'text')
        return
      const task = matchTask(row.text)
      if (!task)
        return
      const state = task.done ? blockClass.taskDone : blockClass.taskTodo
      spans.push(styleLine(row, `${blockClass.ulist} md-li-${task.level} ${state}`))
      // 只藏 `- `，`[ ]` 三个字符留给勾选框部件接管（它要可点，藏了就点不到了）
      spans.push(hideMark(row, task.markFrom, task.boxFrom, state))
      // 方括号后那个空格一并藏掉：框与正文的间距统一交给部件的 margin，不叠两个空白
      if (row.text[task.boxTo] === ' ' || row.text[task.boxTo] === '\t')
        spans.push(hideMark(row, task.boxTo, task.boxTo + 1))
    })
    return spans
  },
}

const ulistRule: SpanRule = {
  id: 'block-ulist',
  scan(ctx: ScanContext): Span[] {
    const zones = classifyRows(ctx.rows)
    const spans: Span[] = []
    ctx.rows.forEach((row, i) => {
      if (zones[i] !== 'text' || isHr(row.text))
        return
      const ul = matchUl(row.text)
      // 任务列表归 block-task，这里不重复贴
      if (!ul || matchTask(row.text))
        return
      spans.push(styleLine(row, `${blockClass.ulist} md-li-${ul.level}`))
      spans.push(styleMark(row, ul.markFrom, ul.markTo, blockClass.ulistMark))
    })
    return spans
  },
}

const olistRule: SpanRule = {
  id: 'block-olist',
  scan(ctx: ScanContext): Span[] {
    const zones = classifyRows(ctx.rows)
    const spans: Span[] = []
    ctx.rows.forEach((row, i) => {
      if (zones[i] !== 'text' || isHr(row.text))
        return
      const ol = matchOl(row.text)
      if (!ol)
        return
      spans.push(styleLine(row, `${blockClass.olist} md-oli-${ol.level}`))
      spans.push(styleMark(row, ol.markFrom, ol.markTo, blockClass.olistMark))
    })
    return spans
  },
}

export const blockSpanRules: SpanRule[] = [
  fenceRule,
  quoteRule,
  hrRule,
  taskRule,
  ulistRule,
  olistRule,
]
