import type { Row, ScanContext, WidgetContext, WidgetRule, WidgetSpan } from '../decorate/types'

/**
 * 表格只读渲染。只产出 WidgetSpan，不碰 Decoration。
 * 原则：识别不确定就退回源码——宁可少渲染，也绝不把文档显示错。
 *
 * 本文件刻意不引任何运行时依赖（含同目录模块），测试才能用 node 直跑。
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

export interface TableBodyRow {
  /** 该数据行在文档里的起始偏移，点它回源码时用 */
  from: number
  cells: string[]
}

export interface TableBlock {
  from: number
  to: number
  header: string[]
  align: Align[]
  body: TableBodyRow[]
  /** 表格块最后一行的下标，扫描器据此整块跳过 */
  lastIndex: number
}

/** 按未转义的 `|` 切单元格；`\|` 是内容不是分隔符 */
function splitCells(text: string): string[] | null {
  const line = text.trim()
  if (!line)
    return null
  const cells: string[] = []
  let cell = ''
  for (let i = 0; i < line.length; i++) {
    const char = line[i]
    if (char === '\\' && line[i + 1] === '|') {
      cell += '|'
      i++
      continue
    }
    if (char === '|') {
      cells.push(cell)
      cell = ''
      continue
    }
    cell += char
  }
  cells.push(cell)
  // 首尾的管道只是边界，不产出空列
  if (line.startsWith('|'))
    cells.shift()
  if (line.endsWith('|') && line[line.length - 2] !== '\\')
    cells.pop()
  if (cells.length === 0)
    return null
  return cells.map(item => item.trim())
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
  const header = splitCells(headerRow.text)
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
    const cells = splitCells(row.text)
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
  }
}

function alignCss(align: Align): string {
  return align ?? 'left'
}

function createTable(block: TableBlock, ctx: WidgetContext): HTMLElement {
  const wrapper = document.createElement('div')
  // 宽表不该撑破版心：横向滚动留在部件内部
  wrapper.style.cssText = 'display:block; overflow-x:auto; margin:0.6em 0; max-width:100%;'
  wrapper.tabIndex = 0

  const table = document.createElement('table')
  table.style.cssText = 'border-collapse:collapse; min-width:100%; font-family:var(--font-sans); font-size:0.86em; line-height:1.6; text-align:left;'

  const thead = document.createElement('thead')
  const headRow = document.createElement('tr')
  headRow.dataset.from = String(block.from)
  block.header.forEach((cell, index) => {
    const th = document.createElement('th')
    th.textContent = cell
    th.style.cssText = `padding:0.4em 0.7em; font-weight:600; white-space:nowrap; text-align:${alignCss(block.align[index])}; border-bottom:1px solid var(--rule);`
    headRow.append(th)
  })
  thead.append(headRow)
  table.append(thead)

  const tbody = document.createElement('tbody')
  for (const row of block.body) {
    const tr = document.createElement('tr')
    tr.dataset.from = String(row.from)
    row.cells.forEach((cell, index) => {
      const td = document.createElement('td')
      td.textContent = cell
      td.style.cssText = `padding:0.4em 0.7em; vertical-align:top; text-align:${alignCss(block.align[index])}; border-bottom:1px solid var(--rule);`
      tr.append(td)
    })
    tbody.append(tr)
  }
  table.append(tbody)
  wrapper.append(table)

  // 点击 = 回到该行的 pipe 源码；行级激活由内核负责
  wrapper.addEventListener('mousedown', (event) => {
    event.preventDefault()
    const tr = (event.target as Element | null)?.closest('tr')
    const raw = tr?.getAttribute('data-from')
    const from = raw ? Number(raw) : ctx.from
    // CM 在同一轮 mousedown 里会按坐标再设一次选区，等它设完再抢回来
    setTimeout(() => ctx.activate(from), 0)
  })
  wrapper.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      ctx.activate(ctx.from)
    }
  })
  return wrapper
}

function toSpan(block: TableBlock): WidgetSpan {
  return {
    from: block.from,
    to: block.to,
    // 表头 + 每行一行字高，先给个估计，免得构建期间同步布局
    estimatedHeight: (block.body.length + 1) * 32 + 12,
    create: ctx => createTable(block, ctx),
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
