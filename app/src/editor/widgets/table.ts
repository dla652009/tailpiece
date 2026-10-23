import type { Row, ScanContext, WidgetContext, WidgetRule, WidgetSpan } from '../decorate/types'
import type { TableTarget } from './table-ops.ts'
import { EditorView } from '@codemirror/view'
import { createTableToolbar } from './table-ops.ts'

/**
 * 表格部件：只读渲染 + 就地编辑 + 悬停操作条。只产出 WidgetSpan，不碰 Decoration。
 * 原则：识别不确定就退回源码——宁可少渲染，也绝不把文档显示错。
 *
 * 运行时依赖只有同目录的 table-ops（纯函数 + 操作条 DOM）；
 * 导入必须带 .ts 后缀，测试才能用 node 直跑。
 */

/** 围栏起点：最多 3 空格缩进 + 3 个以上反引号或波浪号 */
const FENCE = /^\s{0,3}(`{3,}|~{3,})/

/** 4 空格或 tab 开头 = 缩进代码块 */
const INDENTED_CODE = /^(?: {4}|\t)/

/** 标出哪些行处于围栏代码块内（围栏行本身也算）；只按可见行推演，不读全文 */
function fenceMask(rows: readonly Row[]): boolean[] {
  const mask: boolean[] = []
  let open: { char: string, size: number } | null = null
  for (const row of rows) {
    const match = FENCE.exec(row.text)
    if (open) {
      mask.push(true)
      if (match && match[1][0] === open.char && match[1].length >= open.size)
        open = null
      continue
    }
    if (match) {
      mask.push(true)
      open = { char: match[1][0], size: match[1].length }
      continue
    }
    mask.push(false)
  }
  return mask
}

/** 分隔行给的对齐：null 表示没写冒号，按默认（左） */
export type Align = 'left' | 'center' | 'right' | null

/**
 * 单元格：`text` 是语义内容（`\|` 已还原成 `|`），`from/to` 是它在文档里的**原始**区间，
 * `doc.sliceString(from, to)` 拿到的是文档里那一格的字面写法。
 */
export interface Cell {
  text: string
  from: number
  to: number
}

export interface TableBodyRow {
  /** 该数据行在文档里的起始偏移，点它回源码时用 */
  from: number
  cells: Cell[]
}

export interface TableBlock {
  from: number
  to: number
  header: Cell[]
  align: Align[]
  body: TableBodyRow[]
  /** 表格块最后一行的下标，扫描器据此整块跳过 */
  lastIndex: number
  /** 块内每行的原始行文本（表头、分隔行、数据行，不含结尾换行），操作条按整块重写 */
  lines: string[]
}

/** 行内切出来的一格：text 是语义内容，start/end 是它在行文本里的原始区间 */
interface RawCell {
  text: string
  start: number
  end: number
}

/**
 * 按未转义的 `|` 切单元格，顺手记下每格的原始区间。
 * `\|` 在文档里占两个字符、语义是一个，区间按文档实际长度走，
 * 这样拿它去切片或替换都对得上文档。
 */
function scanCells(text: string): RawCell[] | null {
  const line = text.trim()
  if (!line)
    return null
  const raw: RawCell[] = []
  let start = 0
  let cell = ''
  for (let i = 0; i < line.length; i++) {
    const char = line[i]
    if (char === '\\' && line[i + 1] === '|') {
      cell += '|'
      i++
      continue
    }
    if (char === '|') {
      raw.push({ text: cell, start, end: i })
      start = i + 1
      cell = ''
      continue
    }
    cell += char
  }
  raw.push({ text: cell, start, end: line.length })
  // 首尾的管道只是边界，不产出空列
  if (line.startsWith('|'))
    raw.shift()
  if (line.endsWith('|') && line[line.length - 2] !== '\\')
    raw.pop()
  if (raw.length === 0)
    return null
  // 内容两侧的空白不算格内容：区间收紧，写回时才不会顺手吃掉空格
  const indent = text.length - text.trimStart().length
  return raw.map((item) => {
    const lead = item.text.length - item.text.trimStart().length
    const trail = item.text.length - item.text.trimEnd().length
    const begin = indent + item.start + lead
    return {
      text: item.text.trim(),
      start: begin,
      // 空格子收成一个空区间，别让 end 跑到 start 前面
      end: Math.max(begin, indent + item.end - trail),
    }
  })
}

/** 只要文本的切分（分隔行用） */
function splitCells(text: string): string[] | null {
  const cells = scanCells(text)
  return cells ? cells.map(cell => cell.text) : null
}

/** 行内切出带绝对偏移的单元格 */
function cellList(row: Row): Cell[] | null {
  const raw = scanCells(row.text)
  return raw
    ? raw.map(cell => ({ text: cell.text, from: row.from + cell.start, to: row.from + cell.end }))
    : null
}

/** 分隔行单格 → 对齐；undefined 表示这格不是合法分隔符 */
function parseAlign(cell: string): Align | undefined {
  if (!/^:?-+:?$/.test(cell))
    return undefined
  const left = cell.startsWith(':')
  const right = cell.endsWith(':')
  if (left && right)
    return 'center'
  if (left)
    return 'left'
  if (right)
    return 'right'
  return null
}

/**
 * 从 rows[start] 尝试解析一个 GFM 表格块。
 * 以下情况一律返回 null（退回源码）：
 * - 表头不带管道（否则 `标题` + `---` 会被误判成表格）
 * - 分隔行不合法，或与表头列数不一致
 * - 数据行列数与表头不一致
 * - 没有数据行 / 缩进代码块 / 块尾跑出可见行（可能还有后续行，不能猜）
 */
export function parseTableBlock(rows: readonly Row[], start: number): TableBlock | null {
  const headerRow = rows[start]
  if (!headerRow || INDENTED_CODE.test(headerRow.text))
    return null
  // 表头必须是管道行，否则就是 setext 标题的分隔线
  if (!headerRow.text.includes('|'))
    return null
  const header = cellList(headerRow)
  if (!header)
    return null

  const delimiterRow = rows[start + 1]
  if (!delimiterRow)
    return null
  const delimiter = splitCells(delimiterRow.text)
  if (!delimiter || delimiter.length !== header.length)
    return null
  const align: Align[] = []
  for (const cell of delimiter) {
    const parsed = parseAlign(cell)
    if (parsed === undefined)
      return null
    align.push(parsed)
  }

  const body: TableBodyRow[] = []
  let index = start + 2
  while (index < rows.length) {
    const row = rows[index]
    const cells = cellList(row)
    // 空行或非管道行：表格到此为止
    if (!cells || !row.text.includes('|'))
      break
    if (INDENTED_CODE.test(row.text))
      return null
    // 列数对不上：整表放弃，别渲染半张错表
    if (cells.length !== header.length)
      return null
    body.push({ from: row.from, cells })
    index++
  }
  if (body.length === 0)
    return null
  // 表格可能还在视口外继续，缺行就是错表，先不渲染
  if (index >= rows.length)
    return null

  const last = rows[index - 1]
  return {
    from: headerRow.from,
    to: last.from + last.text.length,
    header,
    align,
    body,
    lastIndex: index - 1,
    lines: rows.slice(start, index).map(row => row.text),
  }
}

/** 部件只用得到这几样：真 EditorView 与测试替身都满足 */
interface LineLike {
  number: number
  from: number
  to: number
  text: string
}
interface DocLike {
  length: number
  lineAt: (pos: number) => LineLike
  line: (number: number) => LineLike
}
interface ViewLike {
  state: { doc: DocLike }
}

function leadingSpace(text: string): number {
  return text.length - text.trimStart().length
}

/**
 * 从 state 里取够 reparse 这块表格的行：表格行之后再收一行非管道行，
 * parseTableBlock 靠它确认表格确实到此结束。
 */
function blockRows(view: ViewLike, from: number): Row[] | null {
  const { doc } = view.state
  if (from < 0 || from > doc.length)
    return null
  const rows: Row[] = []
  let line = doc.lineAt(from)
  for (;;) {
    rows.push({ from: line.from, text: line.text })
    if (line.to >= doc.length)
      break
    line = doc.line(line.number + 1)
    if (!line.text.includes('|')) {
      rows.push({ from: line.from, text: line.text })
      break
    }
  }
  return rows
}

/** 按当前文档重新解析这块表格；from 是 scan 时算好的块起点 */
function parseBlock(view: ViewLike, from: number): TableBlock | null {
  const rows = blockRows(view, from)
  return rows ? parseTableBlock(rows, 0) : null
}

/**
 * 从 DOM 找回 view：create 拿不到 view，内核的 eq 也可能漏掉等长改动，
 * 操作条要写回文档，就必须现读一次真实文档。拿不到就退回扫描时的快照。
 */
function findView(el: HTMLElement): ViewLike | null {
  try {
    return (EditorView.findFromDOM(el) ?? null) as ViewLike | null
  }
  catch {
    return null
  }
}

/** 表头 + 数据行的单元格，按 DOM 顺序排 */
function blockCells(block: TableBlock): Cell[] {
  return [...block.header, ...block.body.flatMap(row => row.cells)]
}

/** 部件的 DOM 现场：create 只跑一次，DOM 却会被内核一直复用，所以挂 DOM 上 */
interface TableState {
  cells: HTMLElement[]
  view: ViewLike | null
  block: TableBlock
}

const tableState = new WeakMap<HTMLElement, TableState>()

function alignCss(align: Align): string {
  return align ?? 'left'
}

/**
 * 把一份解析结果刷到 DOM 上：区间一律重算，内容只刷不在编辑中的格子。
 * 返回 false 表示结构对不上（行列变了），交给内核重建。
 */
function paint(state: TableState, block: TableBlock): boolean {
  const next = blockCells(block)
  if (next.length !== state.cells.length)
    return false
  const cols = block.header.length
  next.forEach((cell, index) => {
    const el = state.cells[index]
    el.setAttribute('data-from', String(cell.from))
    el.setAttribute('data-to', String(cell.to))
    // 正在编辑的格子：内容归用户，别动，否则光标会被打回行首
    if (el.getAttribute('data-editing') === '1')
      return
    el.textContent = cell.text
    el.style.textAlign = alignCss(block.align[index % cols])
  })
  return true
}

/** 文档变了但结构没变：把 DOM 刷成新内容。返回 false 让内核重建。 */
function syncTable(dom: HTMLElement, view: ViewLike, from: number): boolean {
  const state = tableState.get(dom)
  if (!state)
    return false
  state.view = view
  const block = parseBlock(view, from)
  if (!block)
    return false
  state.block = block
  return paint(state, block)
}

/** 写回后同步 DOM 上的区间：本格长度变了，它后面的每一格整体平移 */
function shiftCells(cells: HTMLElement[], edited: HTMLElement, from: number, delta: number, length: number): void {
  for (const el of cells) {
    const elFrom = Number(el.getAttribute('data-from'))
    if (!Number.isFinite(elFrom))
      continue
    if (el === edited) {
      el.setAttribute('data-to', String(from + length))
      continue
    }
    if (elFrom > from) {
      el.setAttribute('data-from', String(elFrom + delta))
      el.setAttribute('data-to', String(Number(el.getAttribute('data-to')) + delta))
    }
  }
}

/** 写回前的规范化：单元格不能跨行，管道要转义，首尾空白不入库 */
function normalizeCellText(raw: string): string {
  return raw
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\|/g, '\\|')
}

/** 进编辑态时把光标放到内容末尾：mousedown 被拦下了，浏览器不会自己放 */
function caretToEnd(el: HTMLElement): void {
  // 测试里的 DOM 替身没有选区 API，取不到就安静退出
  const doc: { getSelection?: () => Selection | null, createRange: () => Range } | undefined = el.ownerDocument
  const selection = doc?.getSelection?.()
  if (!doc || !selection)
    return
  const range = doc.createRange()
  range.selectNodeContents(el)
  range.collapse(false)
  selection.removeAllRanges()
  selection.addRange(range)
}

/** 点哪儿就落哪儿：mousedown 被拦下后浏览器不会自己摆光标，只能按坐标反查 */
function caretToPoint(el: HTMLElement, x: number, y: number): boolean {
  const doc = el.ownerDocument as (Document & {
    caretRangeFromPoint?: (x: number, y: number) => Range | null
    caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node, offset: number } | null
  }) | undefined
  const selection = doc?.getSelection?.()
  if (!doc || !selection)
    return false
  const range = doc.caretRangeFromPoint?.(x, y)
    ?? (() => {
      const pos = doc.caretPositionFromPoint?.(x, y)
      if (!pos)
        return null
      const fallback = doc.createRange()
      fallback.setStart(pos.offsetNode, pos.offset)
      return fallback
    })()
  // 点到的不是这一格（点在 padding 或行末空白）就退回末尾，别把光标扔到别的格子里
  if (!range || !el.contains(range.startContainer))
    return false
  selection.removeAllRanges()
  selection.addRange(range)
  return true
}

function createTable(block: TableBlock, ctx: WidgetContext): HTMLElement {
  const wrapper = document.createElement('div')
  wrapper.className = 'tp-table-wrap'
  // 操作条绝对定位在表格右上角，wrapper 得是定位基准
  wrapper.style.cssText = 'display:block; position:relative; margin:0.6em 0; max-width:100%;'
  wrapper.tabIndex = 0

  // 宽表不该撑破版心：横向滚动放内层，wrapper 自己开滚动会把操作条裁掉
  const scroller = document.createElement('div')
  scroller.style.cssText = 'overflow-x:auto; max-width:100%;'

  const table = document.createElement('table')
  table.style.cssText = 'border-collapse:collapse; min-width:100%; font-family:var(--font-sans); font-size:0.86em; line-height:1.6; text-align:left;'

  const cols = block.header.length
  const cells: HTMLElement[] = []
  const state: TableState = { cells, view: null, block }
  tableState.set(wrapper, state)
  /** 鼠标当前停的格子：操作条的 row/col 现读它 */
  let hoverCell: HTMLElement | null = null

  const cellOf = (target: EventTarget | null): HTMLElement | null => {
    const el = target as HTMLElement | null
    return el && typeof el.closest === 'function' ? el.closest('td,th') as HTMLElement | null : null
  }

  const makeCell = (tag: 'th' | 'td', cell: Cell, index: number, extra: string): HTMLElement => {
    const el = document.createElement(tag)
    el.className = 'tp-cell'
    el.textContent = cell.text
    el.setAttribute('data-from', String(cell.from))
    el.setAttribute('data-to', String(cell.to))
    // 边线与表头底色交给样式表（markdown.css 的 .tp-table-wrap 一段），这里只管内边距与对齐
    el.style.cssText = `padding:0.45em 0.8em; ${extra} text-align:${alignCss(block.align[index])};`
    cells.push(el)
    return el
  }

  const thead = document.createElement('thead')
  const headRow = document.createElement('tr')
  headRow.dataset.from = String(block.from)
  block.header.forEach((cell, index) => {
    headRow.append(makeCell('th', cell, index, 'font-weight:600; white-space:nowrap;'))
  })
  thead.append(headRow)
  table.append(thead)

  const tbody = document.createElement('tbody')
  for (const row of block.body) {
    const tr = document.createElement('tr')
    tr.dataset.from = String(row.from)
    row.cells.forEach((cell, index) => {
      tr.append(makeCell('td', cell, index, 'vertical-align:top;'))
    })
    tbody.append(tr)
  }
  table.append(tbody)
  scroller.append(table)
  wrapper.append(scroller)

  /** 进出编辑态：只在格子上挂 contenteditable，绝不调 ctx.activate（那会整块退回源码） */
  const setEditing = (cell: HTMLElement, on: boolean, at?: { x: number, y: number }) => {
    if (on) {
      cell.setAttribute('contenteditable', 'plaintext-only')
      cell.setAttribute('data-editing', '1')
      cell.classList.add('tp-cell-editing')
      cell.focus()
      // 有坐标就按坐标摆，摆不成才退回末尾
      if (!at || !caretToPoint(cell, at.x, at.y))
        caretToEnd(cell)
      return
    }
    cell.removeAttribute('contenteditable')
    cell.removeAttribute('data-editing')
    cell.classList.remove('tp-cell-editing')
    // 首尾空白不入库，退出编辑时把显示也抹平，免得和文档对不上
    cell.textContent = (cell.textContent ?? '').trim()
  }

  /** 现取一次文档现场：外部改动（撤销、别处编辑）后 DOM 上的区间可能已经过期 */
  const resync = () => {
    const view = state.view ?? findView(wrapper)
    if (!view)
      return
    const fresh = parseBlock(view, state.block.from)
    if (fresh && paint(state, fresh))
      state.block = fresh
  }

  const read = (): TableTarget | null => {
    const view = state.view ?? findView(wrapper)
    const current = view ? parseBlock(view, state.block.from) : state.block
    if (!current)
      return null
    // 缩进留在替换区间之外：操作条只重写管道符本身
    const indent = leadingSpace(current.lines[0] ?? '')
    const index = hoverCell ? cells.indexOf(hoverCell) : -1
    const at = index >= 0 ? index : 0
    return {
      from: current.from + indent,
      to: current.to,
      lines: current.lines.map(line => line.slice(Math.min(indent, leadingSpace(line)))),
      row: at < cols ? 0 : 2 + Math.floor((at - cols) / cols),
      col: at % cols,
    }
  }

  // 单击格子即进编辑；表格空白处只拦一下事件，别把焦点抖出去
  wrapper.addEventListener('mousedown', (event) => {
    const cell = cellOf(event.target)
    if (!cell) {
      event.preventDefault()
      return
    }
    // 已经在编辑的格子：让浏览器自己放光标，别抢
    if (cell.getAttribute('data-editing') === '1')
      return
    event.preventDefault()
    resync()
    setEditing(cell, true, { x: event.clientX, y: event.clientY })
  })

  // 输入写回文档：只替换这一格的区间，不碰选区，焦点才留得住
  let composing = false
  const commitCell = (target: EventTarget | null) => {
    const cell = cellOf(target)
    if (!cell || cell.getAttribute('data-editing') !== '1' || !ctx.edit)
      return
    const from = Number(cell.getAttribute('data-from'))
    const to = Number(cell.getAttribute('data-to'))
    if (!Number.isFinite(from) || !Number.isFinite(to))
      return
    const text = normalizeCellText(cell.textContent ?? '')
    ctx.edit(from, to, text)
    // 内核只在结构变了时才回调 update，所以这一格和后面所有格的偏移自己先跟上
    shiftCells(cells, cell, from, text.length - (to - from), text.length)
  }

  wrapper.addEventListener('compositionstart', () => {
    composing = true
  })

  // 中文/日文输入法：合成期间不动文档，落地时一次性写回，避免每个候选拼音都 dispatch 一次
  wrapper.addEventListener('compositionend', (event) => {
    composing = false
    commitCell(event.target)
  })

  wrapper.addEventListener('input', (event) => {
    if (composing || (event as InputEvent).isComposing)
      return
    commitCell(event.target)
  })

  // 失焦（点表格外、点别的格子）就退出编辑态
  wrapper.addEventListener('focusout', (event) => {
    const cell = cellOf(event.target)
    if (cell && cell.getAttribute('data-editing') === '1')
      setEditing(cell, false)
  })

  wrapper.addEventListener('mousemove', (event) => {
    const cell = cellOf(event.target)
    if (cell)
      hoverCell = cell
  })

  wrapper.addEventListener('keydown', (event) => {
    const cell = cellOf(event.target)
    if (!cell) {
      // 部件自身聚焦时的键盘入口：回源码（操作条上的按键不拦）
      if (event.target === wrapper && (event.key === 'Enter' || event.key === ' ')) {
        event.preventDefault()
        ctx.activate(ctx.from)
      }
      return
    }
    if (event.key === 'Escape') {
      event.preventDefault()
      setEditing(cell, false)
      wrapper.focus()
      return
    }
    if (event.key !== 'Tab' && event.key !== 'Enter')
      return
    const index = cells.indexOf(cell)
    if (index < 0)
      return
    // Enter 下移一行同列，Tab 左右走
    const step = event.key === 'Tab' ? (event.shiftKey ? -1 : 1) : cols
    const next: HTMLElement | undefined = cells[index + step]
    if (next) {
      event.preventDefault()
      setEditing(cell, false)
      setEditing(next, true)
      return
    }
    if (event.key === 'Enter') {
      // 最后一行没有下一行可去：留在格子里，换行不入库
      event.preventDefault()
      return
    }
    // Tab 越界：退出编辑态，把焦点交还给浏览器
    setEditing(cell, false)
  })

  wrapper.append(createTableToolbar({
    read,
    edit: (from, to, text) => ctx.edit?.(from, to, text),
  }))

  return wrapper
}

function toSpan(block: TableBlock): WidgetSpan {
  return {
    from: block.from,
    to: block.to,
    // 表头 + 每行一行字高，先给个估计，免得构建期间同步布局
    estimatedHeight: (block.body.length + 1) * 32 + 12,
    // 结构签名：只写会改变 DOM 长相的维度；正文变化走 update 与 DOM 上的区间
    signature: `${block.from}:${block.header.length}:${block.body.length}:${block.align.join(',')}`,
    create: ctx => createTable(block, ctx),
    update: (dom, view) => syncTable(dom, view, block.from),
  }
}

function scanTables(ctx: ScanContext): WidgetSpan[] {
  const { rows } = ctx
  const masked = fenceMask(rows)
  const spans: WidgetSpan[] = []
  for (let i = 0; i < rows.length; i++) {
    if (masked[i])
      continue
    const block = parseTableBlock(rows, i)
    if (!block)
      continue
    spans.push(toSpan(block))
    i = block.lastIndex
  }
  return spans
}

export const tableWidgetRules: WidgetRule[] = [
  { id: 'table', scan: scanTables },
]
