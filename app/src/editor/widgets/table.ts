import type { Row, ScanContext, WidgetContext, WidgetRule, WidgetSpan } from '../decorate/types'
import type { TableTarget } from './table-ops.ts'
import { EditorView } from '@codemirror/view'
import { paintInline, parseInline } from './inline-md.ts'
import { createTableToolbar } from './table-ops.ts'

/**
 * 表格部件：只读渲染 + 就地编辑 + 悬停操作条。只产出 WidgetSpan，不碰 Decoration。
 * 原则：识别不确定就退回源码——宁可少渲染，也绝不把文档显示错。
 *
 * 运行时依赖只有同目录的 table-ops（纯函数 + 操作条 DOM）与 inline-md（行内渲染）；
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

/** 渲染态：格子显示排版后的行内 markdown，源码原文记在 data-source 上 */
function renderCell(el: HTMLElement, source: string): void {
  el.dataset.source = source
  paintInline(el, parseInline(source))
}

/** 源码态：聚焦/编辑时露出 Markdown 原文（用户一开始改的就是源码） */
function showSource(el: HTMLElement): void {
  el.textContent = el.dataset.source ?? ''
}

/**
 * 换完 DOM 之后把落点补回到鼠标处。
 * 浏览器按坐标落点是在 mousedown 的默认动作里做的，若它这次算空（点在了刚被删掉的节点上），
 * 手动补一个；算得出来也没关系，随后的默认动作会覆盖这里。
 */
function placeCaretAtPoint(el: HTMLElement, x: number, y: number): void {
  const doc = document as Document & { caretRangeFromPoint?: (x: number, y: number) => Range | null }
  const range = doc.caretRangeFromPoint?.(x, y)
  if (!range || !el.contains(range.startContainer))
    return
  const selection = window.getSelection()
  if (!selection)
    return
  selection.removeAllRanges()
  selection.addRange(range)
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
    el.style.textAlign = alignCss(block.align[index % cols])
    // 正在编辑的格子：内容归用户，只记下源码，别覆盖（否则光标会被打回行首）
    if (el.getAttribute('data-editing') === '1') {
      el.dataset.source = cell.text
      return
    }
    // 聚焦中的格子保持源码态，别把它翻回渲染态（用户可能还没敲第一个字）
    if (el === document.activeElement)
      el.dataset.source = cell.text
    else
      renderCell(el, cell.text)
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

/** 测环境的 DOM 替身没有 window / getComputedStyle：摆光标的整套逻辑只在真浏览器里跑 */
function canMeasureCaret(): boolean {
  return typeof window !== 'undefined'
    && typeof window.getSelection === 'function'
    && typeof getComputedStyle === 'function'
}

function createTable(block: TableBlock, ctx: WidgetContext): HTMLElement {
  const wrapper = document.createElement('div')
  wrapper.className = 'tp-table-wrap'
  // 操作条绝对定位在表格右上角，wrapper 得是定位基准。
  // 垂直间距用 padding 不用 margin：block 部件的高度由 CM 量 rect 得来，margin 不计入，
  // 一旦写成 margin，表格之后的行坐标整体偏移。
  wrapper.style.cssText = 'display:block; position:relative; padding:0.6em 0; box-sizing:border-box; max-width:100%;'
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
  /** 鼠标当前停的格子：没有焦点时操作条的 row/col 读它 */
  let hoverCell: HTMLElement | null = null
  /** 最后聚焦过的格子：activeElement 不可靠时兜底 */
  let lastFocused: HTMLElement | null = null
  /** 鼠标正按在某个格子上：这期间焦点挪动是正常的，失焦处理器别把焦点递给正文 */
  let pointerInTable = false
  const releasePointer = () => {
    pointerInTable = false
  }

  const cellOf = (target: EventTarget | null): HTMLElement | null => {
    const el = target as HTMLElement | null
    return el && typeof el.closest === 'function' ? el.closest('td,th') as HTMLElement | null : null
  }

  const makeCell = (tag: 'th' | 'td', cell: Cell, index: number, extra: string): HTMLElement => {
    const el = document.createElement(tag)
    el.className = 'tp-cell'
    // 创建即可编辑：单击就能落光标、直接拖选，不用先"进编辑态"
    el.setAttribute('contenteditable', 'plaintext-only')
    renderCell(el, cell.text)
    el.setAttribute('data-from', String(cell.from))
    el.setAttribute('data-to', String(cell.to))
    // 边线与表头底色交给样式表（markdown.css 的 .tp-table-wrap 一段），这里只管内边距与对齐
    el.style.cssText = `padding:0.45em 0.8em; ${extra} text-align:${alignCss(block.align[index])};`
    // 原生插入符统一交给样式表藏（markdown.css 那段 .cm-editor .cm-content .tp-table-wrap .tp-cell）。
    // 不在这里写内联 `caret-color`：内联样式没有 `!important`，拼不过 CM 的
    // `.cm-content :focus { caret-color: initial !important }`，写了也只是自我安慰。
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

  /**
   * 自绘光标：整张表只有一根，挂在 wrapper 上而不是格子里。
   * 挂在格子里出过两种事故：格子重建时光标节点跟着走丢；失焦后没人收，留下"一短一长"两根。
   */
  const caret = document.createElement('div')
  caret.className = 'tp-caret'
  caret.setAttribute('aria-hidden', 'true')
  caret.style.display = 'none'
  wrapper.append(caret)

  /** 自绘光标的现场：只在格子有焦点时摆，每帧最多一次 */
  let caretFrame = 0
  let caretCell: HTMLElement | null = null

  const hideCaret = () => {
    caret.style.display = 'none'
  }

  /**
   * 把光标条挪到折叠选区的位置，坐标相对 wrapper（光标是 wrapper 的孩子）。
   * 拿不到矩形就藏起来：宁可这一帧没有光标，也不要甩出一根贴在格子左上角的假光标。
   */
  const placeCaret = (cell: HTMLElement) => {
    const selection = window.getSelection()
    if (!selection || selection.rangeCount === 0 || !selection.isCollapsed)
      return hideCaret()
    const range = selection.getRangeAt(0)
    if (!cell.contains(range.startContainer))
      return hideCaret()
    const rect = range.getClientRects()[0]
    if (!rect)
      return hideCaret()
    const style = getComputedStyle(cell)
    const lineHeight = Number.parseFloat(style.lineHeight)
    const height = lineHeight > 0 ? lineHeight : Math.max(cell.clientHeight - 12, 12)
    const box = wrapper.getBoundingClientRect()
    caret.style.display = 'block'
    caret.style.left = `${rect.left - box.left}px`
    caret.style.top = `${rect.top - box.top}px`
    // 高度一律按行高走，不跟随 range 的矩形——空格子或行尾的矩形只有几个像素高，
    // 跟随就会出现"一根很短的竖条"（和正文那根对不上）
    caret.style.height = `${height}px`
  }

  const scheduleCaret = (cell: HTMLElement) => {
    if (!canMeasureCaret())
      return
    caretCell = cell
    if (caretFrame)
      return
    caretFrame = requestAnimationFrame(() => {
      caretFrame = 0
      const target = caretCell
      if (!target || !wrapper.isConnected || !wrapper.contains?.(target))
        return
      // 焦点已经离开表格：收掉光标，别把一根旧的留在失焦的格子上
      const focus = document.activeElement
      if (!focus || !wrapper.contains?.(focus)) {
        hideCaret()
        return
      }
      placeCaret(target)
    })
  }

  const onSelectionChange = () => {
    if (caretCell && wrapper.isConnected)
      scheduleCaret(caretCell)
  }

  /** 选区变化（方向键、拖选、点按）都靠它跟；只在格子聚焦期间挂 */
  const watchSelection = () => {
    (document as unknown as { addEventListener?: (type: string, listener: () => void) => void })
      .addEventListener?.('selectionchange', onSelectionChange)
  }

  const unwatchSelection = () => {
    (document as unknown as { removeEventListener?: (type: string, listener: () => void) => void })
      .removeEventListener?.('selectionchange', onSelectionChange)
  }

  /** 光标所在的格子：焦点优先，其次选区落点，最后才回落鼠标悬停 */
  const focusedCell = (): HTMLElement | null => {
    const active = document.activeElement
    const byActive = active && typeof (active as HTMLElement).closest === 'function'
      ? (active as HTMLElement).closest('td,th') as HTMLElement | null
      : null
    if (byActive && cells.includes(byActive))
      return byActive
    // IME 期间 activeElement 可能不落在格子上，用选区落点兜一次
    const selection = typeof window !== 'undefined' && typeof window.getSelection === 'function' ? window.getSelection() : null
    const node = selection && selection.rangeCount > 0 ? selection.getRangeAt(0).startContainer : null
    const el = node ? (node.nodeType === 1 ? node as Element : node.parentElement) : null
    const bySelection = el && typeof (el as HTMLElement).closest === 'function'
      ? (el as HTMLElement).closest('td,th') as HTMLElement | null
      : null
    if (bySelection && cells.includes(bySelection))
      return bySelection
    if (lastFocused && cells.includes(lastFocused))
      return lastFocused
    return null
  }

  const read = (): TableTarget | null => {
    const view = state.view ?? findView(wrapper)
    const current = view ? parseBlock(view, state.block.from) : state.block
    if (!current)
      return null
    // 缩进留在替换区间之外：操作条只重写管道符本身
    const indent = leadingSpace(current.lines[0] ?? '')
    const target = focusedCell() ?? hoverCell
    const index = target ? cells.indexOf(target) : -1
    const at = index >= 0 ? index : 0
    return {
      from: current.from + indent,
      to: current.to,
      lines: current.lines.map(line => line.slice(Math.min(indent, leadingSpace(line)))),
      row: at < cols ? 0 : 2 + Math.floor((at - cols) / cols),
      col: at % cols,
    }
  }

  // 输入写回文档：只替换这一格的区间，不碰选区，焦点才留得住
  let composing = false
  const commitCell = (target: EventTarget | null) => {
    const cell = cellOf(target)
    if (!cell || !ctx.edit)
      return
    const from = Number(cell.getAttribute('data-from'))
    const to = Number(cell.getAttribute('data-to'))
    if (!Number.isFinite(from) || !Number.isFinite(to))
      return
    const text = normalizeCellText(cell.textContent ?? '')
    // 源码归源码：渲染态可能被系统改写，一切写回都以这里记下的原文为准
    cell.dataset.source = text
    // 标"正在输入"：内核 update 刷新时靠它跳过这一格，光标才不会被抹掉
    cell.setAttribute('data-editing', '1')
    cell.classList.add('tp-cell-editing')
    ctx.edit(from, to, text)
    // 内核只在结构变了时才回调 update，这一格和后面所有格的偏移自己先跟上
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
    const cell = cellOf(event.target)
    if (!cell)
      return
    commitCell(event.target)
    scheduleCaret(cell)
  })

  // 焦点进格子：先露源码，再摆自绘光标、盯着选区变化
  wrapper.addEventListener('focusin', (event) => {
    const cell = cellOf(event.target)
    if (!cell)
      return
    lastFocused = cell
    // 给编辑器根节点打个标记，样式表据此藏掉 CM 那根（:has() 在 WebView2 里有时晚一拍）
    wrapper.closest('.cm-editor')?.setAttribute('data-cell-focus', 'on')
    showSource(cell)
    watchSelection()
    scheduleCaret(cell)
  })

  // 点格子：在浏览器落光标之前把渲染态换成源码，落点与拖选才落在原文上。
  // 绝不能 preventDefault——拦了就选不了字（上一轮的坑）。
  wrapper.addEventListener('mousedown', (event) => {
    const cell = cellOf(event.target)
    if (!cell)
      return
    // 表格内部的这一下点击期间，焦点会从 .cm-content 往格子上迁；
    // 期间的 focusout 不许抢正文（见下面的 focusout）
    if (!pointerInTable)
      document.addEventListener('mouseup', releasePointer, { capture: true, once: true })
    pointerInTable = true
    if (cell === document.activeElement || cell.getAttribute('data-editing') === '1')
      return
    // 换源码会把格子的整棵子树删掉重建，浏览器原本要落的那个点随之失效，
    // 焦点就滑到 .cm-content 上、CM 顺手把光标恢复成“上次表格外的那一行”。
    // 换完立刻把焦点钉在格子上，落点交给浏览器在源码态上重算。
    // 教训同 docs/笔记.md 里代码块那条：部件里点不动，永远是焦点被 .cm-content 抢了。
    showSource(cell)
    cell.focus({ preventScroll: true })
    placeCaretAtPoint(cell, event.clientX, event.clientY)
  })

  // 失焦：收首尾空白、清"正在输入"标记、回渲染态、收起光标
  wrapper.addEventListener('focusout', (event) => {
    const cell = cellOf(event.target)
    if (cell) {
      const text = (cell.textContent ?? '').trim()
      cell.removeAttribute('data-editing')
      cell.classList.remove('tp-cell-editing')
      renderCell(cell, text)
    }
    hideCaret()
    unwatchSelection()
    wrapper.closest('.cm-editor')?.removeAttribute('data-cell-focus')
    // 焦点掉到 body 就没人接管插入符了（Esc 退出格子、点到表格外沿都会这样）。
    // 交还编辑器本体，正文光标才会重新画出来。
    // 但鼠标正按在格子上时不能抢：那一刻焦点正在 .cm-content 与格子之间迁移，
    // 抢一次就变成“点格子却把光标送回了表格外的那一行”。
    if (!pointerInTable && document.activeElement === document.body)
      EditorView.findFromDOM(wrapper)?.focus()
  })

  // 打字与鼠标落点都会改光标位置，各补量一次
  wrapper.addEventListener('keyup', (event) => {
    const cell = cellOf(event.target)
    if (cell)
      scheduleCaret(cell)
  })

  wrapper.addEventListener('mouseup', (event) => {
    const cell = cellOf(event.target)
    if (cell)
      scheduleCaret(cell)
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
      // 交还焦点：失焦处理器负责收空白、清标记
      cell.blur()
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
      next.focus()
      scheduleCaret(next)
      return
    }
    if (event.key === 'Enter') {
      // 最后一行没有下一行可去：留在格子里，换行不入库
      event.preventDefault()
    }
    // Tab 越界：不拦，交给浏览器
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
