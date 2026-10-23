/**
 * 表格的文本手术：只改 markdown 行，不碰 DOM、不碰编辑器。
 *
 * 为什么单独一层：渲染态表格上那排「+行 / -列 / 对齐」按钮，
 * 每个动作的本质都是「把这十几行管道符重写一遍」；写成纯函数才能在 node 里直跑测试。
 *
 * 一条纪律：**没被操作动到的单元格，字节保持原样**。
 * 所以这里按"原始分段"切（含两侧空格），join 回去能逐字节还原——用户手写的对齐空格不许被重排。
 */

/** 单元格对齐；null = 分隔行没写冒号（GFM 默认左对齐） */
export type Align = 'left' | 'center' | 'right' | null

/** 一行管道符的原始切分：lead/trail 记录首尾有没有 `|`，segs 是管道之间的原始文本 */
export interface RowParts {
  lead: boolean
  trail: boolean
  segs: string[]
}

export type TableOp
  = | { kind: 'addRow', at?: number }
    | { kind: 'appendRow' }
    | { kind: 'removeRow', at: number }
    | { kind: 'addCol', at: number }
    | { kind: 'removeCol', at: number }
    | { kind: 'alignCol', at: number, align: Align }

/** 空单元格：三个空格，跟手写 `|   |` 观感一致 */
const EMPTY_CELL = '   '

/** 分隔行插入的新格：左对齐，两侧留空格 */
const NEW_DIVIDER = ' --- '

/** 按未转义的 `|` 切成原始分段；`\|` 属于内容，不切 */
export function splitRow(line: string): RowParts {
  const segs: string[] = []
  let current = ''
  let index = 0
  while (index < line.length) {
    const char = line[index]
    if (char === '\\' && line[index + 1] === '|') {
      current += '\\|'
      index += 2
      continue
    }
    if (char === '|') {
      segs.push(current)
      current = ''
      index++
      continue
    }
    current += char
    index++
  }
  segs.push(current)

  // 首尾带管道符时，首段和末段都是空串（或者只有空白）
  const lead = segs.length > 1 && segs[0].trim() === ''
  const trail = segs.length > 1 && segs[segs.length - 1].trim() === ''
  if (lead)
    segs.shift()
  if (trail)
    segs.pop()
  return { lead, trail, segs }
}

/** splitRow 的逆操作：不动任何分段内容，逐字节还原 */
export function joinRow(parts: RowParts): string {
  const body = parts.segs.join('|')
  return `${parts.lead ? '|' : ''}${body}${parts.trail ? '|' : ''}`
}

/** 分隔行的一格判读：非法返回 undefined（表格识别要退回源码） */
export function parseAlignSegment(segment: string): Align | undefined {
  const text = segment.trim()
  if (!/^:?-+:?$/.test(text))
    return undefined
  const left = text.startsWith(':')
  const right = text.endsWith(':')
  if (left && right)
    return 'center'
  if (left)
    return 'left'
  if (right)
    return 'right'
  return null
}

/** 按对齐写出一格分隔符（带两侧空格，长度对齐手写习惯） */
export function emitAlign(align: Align): string {
  if (align === 'center')
    return ' :---: '
  if (align === 'right')
    return ' ---: '
  if (align === 'left')
    return ' :--- '
  return NEW_DIVIDER
}

/** 表格的列数 = 表头分段数 */
export function columnCount(lines: readonly string[]): number {
  const header = lines[0]
  return header ? splitRow(header).segs.length : 0
}

/**
 * 执行一个表格操作，返回重写后的整块行；不该执行时返回 null（按钮据此置灰）。
 * `lines[0]` 是表头、`lines[1]` 是分隔行、其余是数据行——调用方负责保证这个前提。
 */
export function applyTableOp(lines: readonly string[], op: TableOp): string[] | null {
  const header = lines[0]
  const divider = lines[1]
  if (!header || !divider)
    return null

  const cols = columnCount(lines)
  if (cols === 0)
    return null

  const out = lines.slice()
  const bodyStart = 2

  switch (op.kind) {
    case 'appendRow':
    case 'addRow': {
      const at = op.kind === 'addRow' && op.at !== undefined
        ? Math.max(bodyStart, Math.min(op.at, out.length))
        : out.length
      const { lead, trail } = splitRow(header)
      const cells = Array.from({ length: cols }).fill(EMPTY_CELL) as string[]
      out.splice(at, 0, joinRow({ lead, trail, segs: cells }))
      return out
    }

    case 'removeRow': {
      if (op.at < bodyStart || op.at >= out.length)
        return null
      // 只剩一行数据时不清空表格：把这一行的格子清空，留着给用户接着打（Typora 同款行为）
      if (out.length - bodyStart === 1) {
        const { lead, trail } = splitRow(out[op.at])
        out[op.at] = joinRow({ lead, trail, segs: Array.from({ length: cols }).fill(EMPTY_CELL) as string[] })
        return out
      }
      out.splice(op.at, 1)
      return out
    }

    case 'addCol': {
      const at = Math.max(0, Math.min(op.at, cols))
      return out.map((line, index) => {
        const parts = splitRow(line)
        parts.segs.splice(at, 0, index === 1 ? NEW_DIVIDER : EMPTY_CELL)
        return joinRow(parts)
      })
    }

    case 'removeCol': {
      // 最后一列不走：删完就不是表格了
      if (cols <= 1)
        return null
      const at = Math.max(0, Math.min(op.at, cols - 1))
      return out.map((line) => {
        const parts = splitRow(line)
        parts.segs.splice(at, 1)
        return joinRow(parts)
      })
    }

    case 'alignCol': {
      const at = Math.max(0, Math.min(op.at, cols - 1))
      const parts = splitRow(out[1])
      if (!parts.segs[at])
        return null
      parts.segs[at] = emitAlign(op.align)
      out[1] = joinRow(parts)
      return out
    }
  }
}

/** 点一下对齐按钮的轮转顺序：左 → 中 → 右 → 左 */
export function nextAlign(current: Align): Align {
  if (current === 'left')
    return 'center'
  if (current === 'center')
    return 'right'
  if (current === 'right')
    return null
  return 'left'
}

/** 重排表格的上限：最多 12 列、30 行数据；至少留 1 列 1 行 */
export const MAX_TABLE_COLS = 12
export const MAX_TABLE_ROWS = 30

/**
 * 把整块表格重排到 cols × rows（rows 指数据行数，表头与分隔行不动）。
 * 多了在末尾补空行/空格，少了从末尾截；对齐跟着列走：扩列补左对齐，缩列截尾。
 * 返回 null 表示当前行不构成表格（调用方不该执行）。
 */
export function resizeTable(lines: readonly string[], cols: number, rows: number): string[] | null {
  const header = lines[0]
  const divider = lines[1]
  if (!header || !divider)
    return null
  if (columnCount(lines) === 0)
    return null

  const targetCols = Math.max(1, Math.min(MAX_TABLE_COLS, Math.trunc(cols) || 0))
  const targetRows = Math.max(1, Math.min(MAX_TABLE_ROWS, Math.trunc(rows) || 0))

  const out = lines.map((line, index) => {
    const parts = splitRow(line)
    while (parts.segs.length > targetCols)
      parts.segs.pop()
    while (parts.segs.length < targetCols)
      parts.segs.push(index === 1 ? NEW_DIVIDER : EMPTY_CELL)
    return joinRow(parts)
  })

  while (out.length - 2 > targetRows)
    out.pop()
  const { lead, trail } = splitRow(header)
  const blank = joinRow({ lead, trail, segs: Array.from({ length: targetCols }).fill(EMPTY_CELL) as string[] })
  while (out.length - 2 < targetRows)
    out.push(blank)

  return out
}

/** 工具栏要读的现场：整块行 + 光标停在哪一格（row 0 = 表头，1 = 分隔行） */
export interface TableTarget {
  from: number
  to: number
  lines: string[]
  row: number
  col: number
}

export interface TableToolbarOptions {
  /** 每次点击现取——文档可能正在变，闭包里的旧值会把表格改坏 */
  read: () => TableTarget | null
  /** 整块替换：把 [from, to) 换成新文本 */
  edit: (from: number, to: number, text: string) => void
}

/** 尺寸选择器的网格：8 列 × 10 行，每格 12px、间距 2px */
const PICKER_COLS = 8
const PICKER_ROWS = 10
const PICKER_CELL = 12

/** 选尺寸要做的事：caller 负责按 pick 的结果重排文档 */
interface SizePickerOptions {
  /** 当前表格真实尺寸（可能超过 8×10，标签要如实显示） */
  current: () => { cols: number, rows: number }
  pick: (cols: number, rows: number) => void
}

/**
 * Typora 式表格尺寸选择器：一个 8×10 的小方格浮层，鼠标划到哪就长到哪，
 * 点击按矩形重排当前表格；点外部或 Esc 关闭。样式全内联，不依赖样式表。
 */
function createSizePicker(options: SizePickerOptions): { picker: HTMLElement, toggle: () => void } {
  const picker = document.createElement('div')
  picker.dataset.role = 'size-picker'
  picker.style.cssText = [
    'position:absolute',
    'top:100%',
    'left:0',
    'margin-top:0.35em',
    'padding:0.5em',
    'display:none',
    'background:var(--paper)',
    'border:1px solid var(--rule)',
    'box-shadow:0 6px 18px rgb(0 0 0 / 0.12)',
    'z-index:20',
    'cursor:default',
  ].join(';')

  const grid = document.createElement('div')
  grid.style.cssText = `display:grid; grid-template-columns:repeat(${PICKER_COLS}, ${PICKER_CELL}px); gap:2px;`
  const label = document.createElement('div')
  label.dataset.role = 'size-label'
  label.style.cssText = 'margin-top:0.45em; text-align:center; font-size:10px; font-family:var(--font-sans); color:var(--ink-faint);'
  picker.append(grid, label)

  const squares: HTMLElement[] = []
  let open = false
  let hovered: { cols: number, rows: number } | null = null
  /** 打开时挂的"点外部关闭"摘钩 */
  let detach: (() => void) | null = null

  const render = (size: { cols: number, rows: number }) => {
    label.textContent = `${size.cols} × ${size.rows}`
    for (const square of squares) {
      const active = Number(square.dataset.col) < size.cols && Number(square.dataset.row) < size.rows
      square.style.background = active ? 'var(--wash)' : ''
    }
  }

  const close = () => {
    if (!open)
      return
    open = false
    hovered = null
    picker.style.display = 'none'
    detach?.()
    detach = null
  }

  const openPicker = () => {
    open = true
    hovered = null
    render(options.current())
    picker.style.display = 'block'
    if (typeof window === 'undefined')
      return
    // 先把这次点击放过去，再挂关闭钩子，否则刚点开就被自己关掉
    window.setTimeout(() => {
      if (!open)
        return
      const doc = document as unknown as {
        addEventListener?: (type: string, listener: (event: Event) => void, capture?: boolean) => void
        removeEventListener?: (type: string, listener: (event: Event) => void, capture?: boolean) => void
      }
      const onDown = (event: Event) => {
        const target = event.target as Node | null
        if (!target || !picker.contains?.(target))
          close()
      }
      const onKey = (event: Event) => {
        if ((event as KeyboardEvent).key === 'Escape')
          close()
      }
      doc.addEventListener?.('mousedown', onDown, true)
      doc.addEventListener?.('keydown', onKey)
      detach = () => {
        doc.removeEventListener?.('mousedown', onDown)
        doc.removeEventListener?.('keydown', onKey)
      }
    }, 0)
  }

  for (let row = 0; row < PICKER_ROWS; row++) {
    for (let col = 0; col < PICKER_COLS; col++) {
      const square = document.createElement('div')
      square.style.cssText = `width:${PICKER_CELL}px; height:${PICKER_CELL}px; border:1px solid var(--rule); box-sizing:border-box; cursor:pointer;`
      square.dataset.col = String(col)
      square.dataset.row = String(row)
      square.addEventListener('mouseenter', () => {
        // 表格可能比 8×10 还大：标签如实显示实际尺寸，方块只画到网格上限
        const real = options.current()
        hovered = { cols: Math.max(real.cols, col + 1), rows: Math.max(real.rows, row + 1) }
        render(hovered)
      })
      square.addEventListener('click', (event) => {
        event.stopPropagation?.()
        close()
        options.pick(col + 1, row + 1)
      })
      squares.push(square)
      grid.append(square)
    }
  }
  grid.addEventListener('mouseleave', () => {
    if (!open)
      return
    hovered = null
    render(options.current())
  })

  return {
    picker,
    toggle: () => {
      if (open)
        close()
      else
        openPicker()
    },
  }
}

/** 表头那一行不允许删（删了整个表格结构就散了） */
function isHeaderRow(row: number): boolean {
  return row === 0
}

/**
 * 表格悬停操作条。纯文字、11px、无底纹——它只是表格的页边注，
 * 不该长得像一排按钮。位置由外层（表格 wrapper）负责，这里只管内容与点击。
 */
export function createTableToolbar(options: TableToolbarOptions): HTMLElement {
  const bar = document.createElement('div')
  bar.className = 'tp-table-bar'
  bar.style.cssText = [
    'position:absolute',
    'top:-1.55em',
    'right:0',
    'display:flex',
    'gap:0.9em',
    'font-family:var(--font-sans)',
    'font-size:11px',
    'line-height:1',
    'letter-spacing:0.04em',
    'color:var(--ink-faint)',
    'user-select:none',
    'transition:opacity var(--dur) var(--ease)',
  ].join(';')

  const commit = (next: string[] | null) => {
    const target = options.read()
    if (!target || !next)
      return
    const text = next.join('\n')
    if (text === target.lines.join('\n'))
      return
    options.edit(target.from, target.to, text)
  }

  const apply = (op: TableOp) => {
    const target = options.read()
    if (target)
      commit(applyTableOp(target.lines, op))
  }

  const makeButton = (label: string, title: string, run: () => void) => {
    const button = document.createElement('button')
    button.type = 'button'
    button.textContent = label
    button.title = title
    button.style.cssText = [
      'all:unset',
      'cursor:pointer',
      'padding:0.15em 0.1em',
      'color:inherit',
      'transition:color var(--dur) var(--ease)',
    ].join(';')
    button.addEventListener('mouseenter', () => {
      button.style.color = 'var(--ink)'
    })
    button.addEventListener('mouseleave', () => {
      button.style.color = ''
    })
    // 关键：mousedown 一旦漏到编辑器，表格就会被当成"点了一下"而丢焦点
    button.addEventListener('mousedown', (event) => {
      event.preventDefault()
      event.stopPropagation()
    })
    button.addEventListener('click', (event) => {
      event.preventDefault()
      event.stopPropagation()
      run()
    })
    return button
  }

  const add = (label: string, title: string, run: () => void) => {
    bar.append(makeButton(label, title, run))
  }

  add('+行', '在下方插入一行', () => {
    const target = options.read()
    if (!target)
      return
    apply({ kind: 'addRow', at: Math.max(2, target.row + 1) })
  })
  add('-行', '删掉这一行', () => {
    const target = options.read()
    if (!target || isHeaderRow(target.row))
      return
    apply({ kind: 'removeRow', at: Math.max(2, target.row) })
  })
  add('+列', '在右侧插入一列', () => {
    const target = options.read()
    if (!target)
      return
    apply({ kind: 'addCol', at: target.col + 1 })
  })
  add('-列', '删掉这一列', () => {
    const target = options.read()
    if (!target)
      return
    apply({ kind: 'removeCol', at: target.col })
  })
  add('对齐', '左 / 中 / 右 轮转', () => {
    const target = options.read()
    if (!target)
      return
    const divider = splitRow(target.lines[1] ?? '')
    const current = parseAlignSegment(divider.segs[target.col] ?? '') ?? null
    apply({ kind: 'alignCol', at: target.col, align: nextAlign(current) })
  })

  // 尺寸选择器：点按钮弹出 8×10 方格，划到哪就长到哪（Typora 同款）
  const size = createSizePicker({
    current: () => {
      const target = options.read()
      if (!target)
        return { cols: 2, rows: 2 }
      return { cols: columnCount(target.lines), rows: Math.max(1, target.lines.length - 2) }
    },
    pick: (cols, rows) => {
      const target = options.read()
      if (target)
        commit(resizeTable(target.lines, cols, rows))
    },
  })
  const holder = document.createElement('span')
  holder.style.cssText = 'position:relative; display:inline-flex'
  holder.append(makeButton('大小', '调整行数与列数', size.toggle), size.picker)
  bar.append(holder)

  return bar
}
