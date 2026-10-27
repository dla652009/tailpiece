import type { Row } from '../src/editor/decorate/types.ts'
import assert from 'node:assert/strict'
// 仓库没装 vitest，纯函数测试直接用 node 自带的 test runner 跑
// eslint-disable-next-line test/no-import-node-test
import test from 'node:test'
import { imageWidgetRules, ownLineSnippet, parseImageLine } from '../src/editor/widgets/image.ts'
import { resizeTable } from '../src/editor/widgets/table-ops.ts'
import { parseTableBlock, tableWidgetRules } from '../src/editor/widgets/table.ts'

/** 把行文本拼成内核递进来的 Row[]，偏移按真实换行累加 */
function rows(lines: string[]): Row[] {
  let from = 0
  return lines.map((text) => {
    const row = { from, text }
    from += text.length + 1
    return row
  })
}

function scanTable(lines: string[]) {
  return tableWidgetRules[0].scan({ rows: rows(lines) })
}

/** 行拼成文档：验证单元格区间能不能正确切片 */
function docOf(lines: string[]): string {
  return lines.join('\n')
}

/**
 * 极简 EditorView 替身：widget 的 update/read 只用到 state.doc 的 length / line / lineAt。
 * 没有 querySelector，findView 拿不到 view，正好走「扫描快照」那条退路。
 */
function fakeView(lines: string[]) {
  const starts: number[] = []
  let at = 0
  for (const line of lines) {
    starts.push(at)
    at += line.length + 1
  }
  const lineAt = (pos: number) => {
    for (let i = starts.length - 1; i >= 0; i--) {
      if (starts[i] <= pos)
        return { number: i + 1, from: starts[i], to: starts[i] + lines[i].length, text: lines[i] }
    }
    throw new Error(`position ${pos} out of range`)
  }
  return {
    state: {
      doc: {
        length: docOf(lines).length,
        line: (number: number) => lineAt(starts[number - 1]),
        lineAt,
      },
    },
  }
}

test('表格：表头 + 分隔行 + 数据行，对齐三态与区间', () => {
  const lines = ['| 名字 | 数量 | 备注 |', '|:---|:---:|---:|', '| 苹果 | 3 | 甜 |', '| 梨 | 5 | 酸 |', '']
  const input = rows(lines)
  const block = parseTableBlock(input, 0)
  assert.ok(block)
  assert.deepEqual(block.header.map(cell => cell.text), ['名字', '数量', '备注'])
  assert.deepEqual(block.align, ['left', 'center', 'right'])
  assert.deepEqual(block.body.map(row => row.cells.map(cell => cell.text)), [['苹果', '3', '甜'], ['梨', '5', '酸']])
  // 操作条按整块重写，原始行文本也要带上
  assert.deepEqual(block.lines, lines.slice(0, 4))
  // 区间恰好覆盖四行源码，不吃后面的空行
  assert.equal(block.from, input[0].from)
  assert.equal(block.to, input[3].from + input[3].text.length)
  assert.equal(block.lastIndex, 3)

  const spans = scanTable(lines)
  assert.equal(spans.length, 1)
  assert.equal(spans[0].from, block.from)
  assert.equal(spans[0].to, block.to)
  assert.equal(typeof spans[0].create, 'function')
})

test('表格：数据行列数与表头不一致时整表退回源码', () => {
  const lines = ['| a | b | c |', '|---|---|---|', '| 1 | 2 |', '']
  assert.equal(parseTableBlock(rows(lines), 0), null)
  assert.deepEqual(scanTable(lines), [])
})

test('表格：分隔行列数与表头不一致、或分隔符不合法时退回源码', () => {
  assert.equal(parseTableBlock(rows(['| a | b |', '|---|', '| 1 | 2 |', '']), 0), null)
  assert.equal(parseTableBlock(rows(['| a | b |', '| xx | --- |', '| 1 | 2 |', '']), 0), null)
})

test('表格：`\\|` 是单元格内容，不拆列', () => {
  const lines = ['| 表达式 | 值 |', '|---|---|', '| a \\| b | 1 |', '']
  const block = parseTableBlock(rows(lines), 0)
  assert.ok(block)
  assert.deepEqual(block.body[0].cells.map(cell => cell.text), ['a | b', '1'])
  // 区间按文档长度算：切片拿回的是原始写法 `a \| b`
  const cell = block.body[0].cells[0]
  assert.equal(docOf(lines).slice(cell.from, cell.to), 'a \\| b')
})

test('表格：围栏代码块里的管道行不渲染', () => {
  const lines = ['```md', '| a | b |', '|---|---|', '| 1 | 2 |', '```', '']
  assert.deepEqual(scanTable(lines), [])
})

test('表格：块尾跑到可见行之外就先不渲染', () => {
  // 没有后续行：不知道表格是否还继续，缺行就是错表
  assert.equal(parseTableBlock(rows(['| a | b |', '|---|---|', '| 1 | 2 |']), 0), null)
  assert.deepEqual(scanTable(['| a | b |', '|---|---|', '| 1 | 2 |']), [])
  // 补一行空行（说明表格确实到此结束）才渲染
  assert.ok(parseTableBlock(rows(['| a | b |', '|---|---|', '| 1 | 2 |', '']), 0))
})

test('表格：setext 标题不被误判成表格', () => {
  assert.equal(parseTableBlock(rows(['标题', '---', '']), 0), null)
})

test('表格：没有数据行不渲染', () => {
  assert.equal(parseTableBlock(rows(['| a | b |', '|---|---|', '']), 0), null)
})

test('表格：表格后面的普通段落不进 widget', () => {
  const lines = ['| a | b |', '|---|---|', '| 1 | 2 |', '', '正文一行', '']
  const block = parseTableBlock(rows(lines), 0)
  assert.ok(block)
  assert.equal(block.lastIndex, 2)
  const input = rows(lines)
  assert.equal(block.to, input[2].from + input[2].text.length)
})

test('图片：整行图片语法解析 alt 与 url', () => {
  assert.deepEqual(parseImageLine('![架构图](assets/a.png)'), { alt: '架构图', url: 'assets/a.png' })
  assert.deepEqual(parseImageLine('  ![](a.png)  '), { alt: '', url: 'a.png' })
})

test('图片：尖括号包裹的带空格与括号路径', () => {
  assert.deepEqual(
    parseImageLine('![x](<assets/my shot (1).png>)'),
    { alt: 'x', url: 'assets/my shot (1).png' },
  )
})

test('图片：无尖括号但路径带空格与成对括号', () => {
  assert.deepEqual(
    parseImageLine('![x](assets/my shot (1).png)'),
    { alt: 'x', url: 'assets/my shot (1).png' },
  )
})

test('图片：title 形式与危险 scheme 一律退回源码', () => {
  assert.equal(parseImageLine('![x](a.png "标题")'), null)
  assert.equal(parseImageLine('![x](javascript:alert(1))'), null)
})

test('图片：非独占一行 / 缩进代码 / 围栏内都不渲染', () => {
  assert.equal(parseImageLine('见 ![x](a.png)'), null)
  assert.equal(parseImageLine('    ![x](a.png)'), null)
  const masked = imageWidgetRules[0].scan({
    rows: rows(['```', '![x](a.png)', '```', '']),
  })
  assert.deepEqual(masked, [])
})

test('图片：widget 覆盖整行（含缩进外的内容），未转义管道不影响', () => {
  const lines = ['  ![x](a.png)  ', '']
  const spans = imageWidgetRules[0].scan({ rows: rows(lines) })
  assert.equal(spans.length, 1)
  assert.equal(spans[0].from, 2)
  assert.equal(spans[0].to, 2 + '![x](a.png)'.length)
  assert.equal(typeof spans[0].create, 'function')
})

// ---- create() 的 DOM 结构：极简 DOM 替身，只实现 widget 用到的 API ----

interface FakeEvent {
  preventDefault?: () => void
  stopPropagation?: () => void
  target?: FakeEl
  key?: string
  shiftKey?: boolean
}

class FakeEl {
  children: FakeEl[] = []
  parent: FakeEl | null = null
  /** 文本节点的内容；有子节点时 textContent 由它们拼出来（照真 DOM 的行为） */
  text = ''
  className = ''
  focused = false
  style = { cssText: '' }
  listeners: Record<string, Array<(event: FakeEvent) => void>> = {}
  attrs: Record<string, string> = {}
  classes = new Set<string>()
  classList = {
    add: (name: string) => { this.classes.add(name) },
    remove: (name: string) => { this.classes.delete(name) },
    contains: (name: string) => this.classes.has(name),
  }

  get textContent(): string {
    return this.children.length > 0 ? this.children.map(child => child.textContent).join('') : this.text
  }

  set textContent(value: string) {
    this.children = []
    this.text = String(value)
  }

  dataset: Record<string, string>
  src = ''
  alt = ''
  draggable = true
  loading = ''
  decoding = ''
  tabIndex = -1
  tagName: string

  constructor(tagName: string) {
    this.tagName = tagName
    // 真 DOM 里 dataset.x 就是 data-x 属性，这里照抄这层关系
    this.dataset = new Proxy({}, {
      get: (_target, key: string | symbol) => this.attrs[`data-${String(key)}`],
      set: (_target, key: string | symbol, value: unknown) => {
        this.attrs[`data-${String(key)}`] = String(value)
        return true
      },
    })
  }

  append(...nodes: FakeEl[]) {
    for (const node of nodes) {
      node.parent = this
      this.children.push(node)
    }
  }

  replaceChildren(...nodes: FakeEl[]) {
    this.children = []
    this.append(...nodes)
  }

  addEventListener(type: string, listener: (event: FakeEvent) => void) {
    (this.listeners[type] ??= []).push(listener)
  }

  getAttribute(name: string) {
    return this.attrs[name] ?? null
  }

  setAttribute(name: string, value: string) {
    this.attrs[name] = String(value)
  }

  removeAttribute(name: string) {
    delete this.attrs[name]
  }

  focus() {
    this.focused = true
  }

  blur() {
    this.focused = false
  }

  closest(selector: string): FakeEl | null {
    // 只支持标签选择器列表（widget 里用的是 'td,th'）
    const tags = selector.split(',').map(tag => tag.trim())
    if (tags.includes(this.tagName))
      return this
    return this.parent ? this.parent.closest(selector) : null
  }

  querySelector() {
    return null
  }

  fire(type: string, event: FakeEvent = {}) {
    for (const listener of this.listeners[type] ?? [])
      listener(event)
  }

  all(tag: string): FakeEl[] {
    return this.children.flatMap(child => [
      ...(child.tagName === tag ? [child] : []),
      ...child.all(tag),
    ])
  }

  find(tag: string): FakeEl | null {
    return this.all(tag)[0] ?? null
  }
}

// widget 的 create() 用的是全局 document
;(globalThis as unknown as { document: unknown }).document = {
  createElement: (tagName: string) => new FakeEl(tagName),
  createTextNode: (text: string) => {
    const node = new FakeEl('#text')
    node.text = String(text)
    return node
  },
  // 表格在 mousedown 期间会挂一个一次性 mouseup 收尾，假 DOM 给两个空实现即可
  addEventListener: () => {},
  removeEventListener: () => {},
}

const sleep = () => new Promise(resolve => setTimeout(resolve, 0))

test('表格 widget：表头/对齐/数据行，行上带源码偏移', () => {
  const lines = ['| a | b |', '|:--|--:|', '| 1 | 2 |', '| 3 | 4 |', '']
  const input = rows(lines)
  const span = scanTable(lines)[0]
  const wrapper = span.create({ from: span.from, to: span.to, activate: () => {} }) as unknown as FakeEl

  // wrapper 只当操作条的定位基准，横向滚动放内层，免得把操作条裁掉
  assert.equal(wrapper.className, 'tp-table-wrap')
  assert.match(wrapper.style.cssText, /position:relative/)
  assert.match(wrapper.children[0].style.cssText, /overflow-x:auto/)
  const head = wrapper.all('th')
  assert.deepEqual(head.map(el => el.textContent), ['a', 'b'])
  assert.match(head[0].style.cssText, /text-align:left/)
  assert.match(head[1].style.cssText, /text-align:right/)
  const trs = wrapper.all('tr')
  assert.equal(trs.length, 3)
  assert.equal(trs[0].getAttribute('data-from'), String(input[0].from))
  assert.equal(trs[2].getAttribute('data-from'), String(input[3].from))
  assert.deepEqual(wrapper.all('td').map(el => el.textContent), ['1', '2', '3', '4'])
})

test('表格 widget：格子创建即可编辑、可直接拖选，部件聚焦时回车/空格回源码', () => {
  const lines = ['| a | b |', '|:--|--:|', '| 1 | 2 |', '| 3 | 4 |', '']
  const span = scanTable(lines)[0]
  const hits: Array<number | undefined> = []
  const wrapper = span.create({ from: span.from, to: span.to, activate: pos => hits.push(pos), edit: () => {} }) as unknown as FakeEl

  // 每个 td/th 都是 tp-cell（选区色靠它），且创建即可编辑，不用先"进编辑态"
  const td = wrapper.all('td')[2]
  assert.equal(td.className, 'tp-cell')
  assert.ok(wrapper.all('th').every(el => el.className === 'tp-cell'))
  assert.equal(td.getAttribute('contenteditable'), 'plaintext-only')
  assert.equal(td.getAttribute('data-editing'), null)

  // mousedown 不再 preventDefault：拦了就掐掉原生落点，格子没法直接拖选
  let prevented = false
  wrapper.fire('mousedown', {
    preventDefault: () => {
      prevented = true
    },
    target: td,
  })
  assert.equal(prevented, false)
  assert.deepEqual(hits, [])

  // 点表格空白处（wrapper 自己）：也不跳源码
  wrapper.fire('mousedown', { preventDefault: () => {}, target: wrapper })
  assert.deepEqual(hits, [])

  // 部件聚焦时回车 / 空格回源码，别的键不动
  wrapper.fire('keydown', { preventDefault: () => {}, target: wrapper, key: 'Enter' })
  wrapper.fire('keydown', { preventDefault: () => {}, target: wrapper, key: ' ' })
  wrapper.fire('keydown', { preventDefault: () => {}, target: wrapper, key: 'a' })
  assert.deepEqual(hits, [span.from, span.from])
})

test('图片 widget：img 属性与加载失败占位', async () => {
  const lines = ['![架构图](assets/a.png)', '']
  const span = imageWidgetRules[0].scan({ rows: rows(lines) })[0]
  const hits: Array<number | undefined> = []
  const wrapper = span.create({ from: span.from, to: span.to, activate: pos => hits.push(pos) }) as unknown as FakeEl

  const img = wrapper.find('img')
  assert.ok(img)
  assert.equal(img.src, 'assets/a.png')
  assert.equal(img.alt, '架构图')
  assert.equal(img.draggable, false)
  assert.equal(img.loading, 'lazy')

  wrapper.fire('mousedown', { preventDefault: () => {} })
  await sleep()
  assert.deepEqual(hits, [span.from])

  // 加载失败：换成文字占位，不留裂图
  img.fire('error')
  assert.equal(wrapper.find('img'), null)
  assert.equal(wrapper.children[0].textContent, '图片未载入：架构图')
})

// ---- 粘贴：图片语法必须独占一行，否则渲染不出来 ----

test('粘贴：snippet 按插入点规整成独占一行', () => {
  const snippet = '![图片](assets/a.png)'
  assert.equal(ownLineSnippet('', 0, snippet), snippet) // 空文档
  assert.equal(ownLineSnippet('abc', 0, snippet), `${snippet}\n`) // 行首（右侧还有字）
  assert.equal(ownLineSnippet('abc', 3, snippet), `\n${snippet}`) // 行尾（左侧还有字）
  assert.equal(ownLineSnippet('abc', 1, snippet), `\n${snippet}\n`) // 段落中间
  assert.equal(ownLineSnippet('a\n\nb', 2, snippet), snippet) // 本来就在空行，不多补
  assert.equal(ownLineSnippet('a\nb\n', 4, snippet), snippet) // 文末空行
})

test('粘贴：段落中间补行后确实能识别成图片 widget', () => {
  const doc = '正文abc'
  const pos = 2
  const snippet = ownLineSnippet(doc, pos, '![图片](assets/a.png)')
  const next = doc.slice(0, pos) + snippet + doc.slice(pos)
  const lines = next.split('\n')
  assert.deepEqual(lines, ['正文', '![图片](assets/a.png)', 'abc'])
  const spans = imageWidgetRules[0].scan({ rows: rows(lines) })
  assert.equal(spans.length, 1)
  assert.equal(spans[0].from, rows(lines)[1].from)
})

// ---- 就地编辑：区间、写回、退出 ----

test('表格：单元格区间能在文档里正确切片，空格子是空区间', () => {
  const lines = ['| 名字 | 数量 |', '|:---|:---:|', '| 苹果 | 3 |', '|  | 7 |', '']
  const block = parseTableBlock(rows(lines), 0)
  assert.ok(block)
  const doc = docOf(lines)
  for (const cell of [...block.header, ...block.body.flatMap(row => row.cells)])
    assert.equal(doc.slice(cell.from, cell.to), cell.text)

  // 空格子收成空区间：写回是插入，不会顺手吃掉右边的空格
  const empty = block.body[1].cells[0]
  assert.equal(empty.text, '')
  assert.equal(empty.from, empty.to)
})

test('表格 widget：格内输入按原始区间写回，失焦收空白', () => {
  const lines = ['| a | b |', '|:--|--:|', '| 1 | 2 |', '']
  const span = scanTable(lines)[0]
  const edits: Array<[number, number, string]> = []
  let activates = 0
  const wrapper = span.create({
    from: span.from,
    to: span.to,
    activate: () => { activates++ },
    edit: (from: number, to: number, text: string) => edits.push([from, to, text]),
  }) as unknown as FakeEl

  const block = parseTableBlock(rows(lines), 0)
  assert.ok(block)
  const cell = block.body[0].cells[0]
  const next = block.body[0].cells[1]
  const td = wrapper.all('td')[0]

  // 管道转义、首尾空白、换行都按文档规则收敛
  td.textContent = ' a|b '
  wrapper.fire('input', { target: td })
  assert.deepEqual(edits, [[cell.from, cell.to, 'a\\|b']])
  assert.equal(activates, 0) // 输入不跳源码
  // 标"正在输入"：内核 update 刷新时靠它跳过这一格
  assert.equal(td.getAttribute('data-editing'), '1')
  assert.equal(td.classList.contains('tp-cell-editing'), true)
  // 写回后这一格变长：后面格子的区间自己跟上（内核 eq 可能不重算）
  assert.equal(td.getAttribute('data-to'), String(cell.from + 4))
  assert.equal(wrapper.all('td')[1].getAttribute('data-from'), String(next.from + 3))

  td.textContent = '  x\ny  '
  wrapper.fire('input', { target: td })
  assert.deepEqual(edits[1], [cell.from, cell.from + 4, 'x y'])

  // 失焦：收空白、清标记
  td.textContent = '  z  '
  wrapper.fire('focusout', { target: td })
  assert.equal(td.getAttribute('data-editing'), null)
  assert.equal(td.classList.contains('tp-cell-editing'), false)
  assert.equal(td.textContent, 'z')
})

test('表格 widget：Tab / Shift+Tab / Enter 在格子间走，Esc 交还焦点', () => {
  const lines = ['| a | b |', '|:--|--:|', '| 1 | 2 |', '| 3 | 4 |', '']
  const span = scanTable(lines)[0]
  const wrapper = span.create({ from: span.from, to: span.to, activate: () => {}, edit: () => {} }) as unknown as FakeEl
  const cells = wrapper.all('th').concat(wrapper.all('td'))
  assert.equal(cells.length, 6)

  const press = (el: FakeEl, key: string, shiftKey = false) => {
    let prevented = false
    wrapper.fire('keydown', {
      target: el,
      key,
      shiftKey,
      preventDefault: () => { prevented = true },
    })
    return prevented
  }

  // Tab 走下一个格
  assert.equal(press(cells[1], 'Tab'), true)
  assert.equal(cells[2].focused, true)
  // Shift+Tab 回上一个
  press(cells[2], 'Tab', true)
  assert.equal(cells[1].focused, true)
  // Enter 下移一行同列；最后一行留在原地，不往格子里塞换行
  press(cells[1], 'Enter')
  assert.equal(cells[3].focused, true)
  press(cells[3], 'Enter')
  assert.equal(cells[5].focused, true)
  assert.equal(press(cells[5], 'Enter'), true)
  // Tab 越过最后一格：不拦，把 Tab 交还浏览器
  assert.equal(press(cells[5], 'Tab'), false)

  // Esc：交还焦点（blur），空白与标记由失焦处理器收
  cells[0].focused = true
  assert.equal(press(cells[0], 'Escape'), true)
  assert.equal(cells[0].focused, false)
})

test('表格 widget：update 按新文档刷新内容与区间，编辑中的格子不动', () => {
  const lines = ['| a | b |', '|:--|--:|', '| 1 | 2 |', '']
  const span = scanTable(lines)[0]
  const wrapper = span.create({ from: span.from, to: span.to, activate: () => {}, edit: () => {} }) as unknown as FakeEl
  assert.ok(span.update)
  const update = span.update as (dom: FakeEl, view: unknown) => boolean

  // 正文变长：表头变宽，后面所有格子的区间右移
  const next = ['| aa | b |', '|:--|--:|', '| 11 | 2 |', '']
  assert.equal(update(wrapper, fakeView(next)), true)
  const cells = wrapper.all('th').concat(wrapper.all('td'))
  assert.deepEqual(cells.map(el => el.textContent), ['aa', 'b', '11', '2'])
  assert.equal(cells[0].getAttribute('data-from'), '2')
  assert.equal(cells[0].getAttribute('data-to'), '4')

  // 编辑中的格子：内容归用户，区间照样刷新
  cells[2].setAttribute('data-editing', '1')
  cells[2].textContent = '用户正在输入'
  assert.equal(update(wrapper, fakeView(['| aa | b |', '|:--|--:|', '| 99 | 2 |', ''])), true)
  assert.equal(cells[2].textContent, '用户正在输入')
  assert.equal(cells[2].getAttribute('data-from'), '23')
  assert.equal(cells[2].getAttribute('data-to'), '25')

  // 行列数变了：交给内核重建
  assert.equal(update(wrapper, fakeView(['| a | b | c |', '|:--|--:|---|', '| 1 | 2 | 3 |', ''])), false)
  // 表格还没写完（缺尾行）：宁可不渲染，也不动 DOM
  assert.equal(update(wrapper, fakeView(['| a | b |', '|:--|--:|', '| 1 | 2 |'])), false)
})

test('表格 widget：操作条按整块重写，缩进不进替换区间', () => {
  const lines = ['  | a | b |', '  |:--|--:|', '  | 1 | 2 |', '  | 3 | 4 |', '']
  const span = scanTable(lines)[0]
  const calls: Array<[number, number, string]> = []
  const wrapper = span.create({
    from: span.from,
    to: span.to,
    activate: () => {},
    edit: (from: number, to: number, text: string) => calls.push([from, to, text]),
  }) as unknown as FakeEl

  // 鼠标停在第一条数据行的第一格
  wrapper.fire('mousemove', { target: wrapper.all('td')[0] })
  const buttons = wrapper.all('button')
  assert.deepEqual(buttons.map(el => el.textContent), ['+行', '-行', '+列', '-列', '对齐', '大小'])

  buttons[0].fire('click', { preventDefault: () => {}, stopPropagation: () => {} }) // +行：在当前行后面插一行
  assert.equal(calls.length, 1)
  const [from, to, text] = calls[0]
  assert.equal(from, span.from + 2) // 缩进留在替换区间外面
  assert.equal(to, span.to)
  const linesNext = text.split('\n')
  assert.equal(linesNext.length, 5)
  assert.equal(linesNext[0], '| a | b |')
  assert.equal(linesNext[2], '| 1 | 2 |')
  assert.equal(linesNext[4], '| 3 | 4 |')
  assert.equal((linesNext[3].match(/\|/g) ?? []).length, 3) // 插进来的是同列数的空行
})

// ---- 尺寸选择器：纯函数 + 浮层接线 ----

test('resizeTable：扩列补空格、缩列从末尾截，表头与分隔行跟着走', () => {
  const lines = ['| a | b |', '|:--|--:|', '| 1 | 2 |', '| 3 | 4 |']
  assert.deepEqual(resizeTable(lines, 4, 2), [
    '| a | b |   |   |',
    '|:--|--:| --- | --- |',
    '| 1 | 2 |   |   |',
    '| 3 | 4 |   |   |',
  ])
  assert.deepEqual(resizeTable(lines, 1, 2), [
    '| a |',
    '|:--|',
    '| 1 |',
    '| 3 |',
  ])
})

test('resizeTable：行数在末尾增删，边界截到 1 列 1 行 / 12 列 30 行', () => {
  const base = ['| a | b |', '|:--|--:|', '| 1 | 2 |']
  const grown = resizeTable(base, 2, 3)
  assert.ok(grown)
  assert.equal(grown.length, 5) // 表头 + 分隔行 + 3 行数据
  assert.equal(grown[4], '|   |   |')
  // 行数没变：原样返回
  assert.deepEqual(resizeTable(base, 2, 1), base)
  // 0 行 0 列兜到 1 行 1 列
  assert.deepEqual(resizeTable(base, 0, 0), ['| a |', '|:--|', '| 1 |'])
  // 超过上限：截到 12 列 30 行数据
  const huge = resizeTable(base, 99, 99)
  assert.ok(huge)
  assert.equal(huge.length, 32)
  assert.equal((huge[0].match(/\|/g) ?? []).length, 13)
})

test('表格 widget：大小选择器按矩形重排表格', () => {
  const lines = ['| a | b |', '|:--|--:|', '| 1 | 2 |', '']
  const span = scanTable(lines)[0]
  const calls: Array<[number, number, string]> = []
  const wrapper = span.create({
    from: span.from,
    to: span.to,
    activate: () => {},
    edit: (from: number, to: number, text: string) => calls.push([from, to, text]),
  }) as unknown as FakeEl

  // 点「大小」弹出 8×10 方格，标签先显示当前真实尺寸
  wrapper.all('button')[5].fire('click', { preventDefault: () => {}, stopPropagation: () => {} })
  const picker = wrapper.all('div').find(el => el.getAttribute('data-role') === 'size-picker')
  assert.ok(picker)
  const squares = picker.all('div').filter(el => el.getAttribute('data-col') !== null)
  assert.equal(squares.length, 80)
  const label = picker.all('div').find(el => el.getAttribute('data-role') === 'size-label')
  assert.equal(label?.textContent, '2 × 1')

  // 划到 3 列 2 行：标签先列后行，点下去按 3×2 重排
  squares[1 * 8 + 2].fire('mouseenter')
  assert.equal(label?.textContent, '3 × 2')
  squares[1 * 8 + 2].fire('click', { preventDefault: () => {}, stopPropagation: () => {} })
  assert.equal(calls.length, 1)
  assert.equal(calls[0][0], span.from)
  assert.deepEqual(calls[0][2].split('\n'), [
    '| a | b |   |',
    '|:--|--:| --- |',
    '| 1 | 2 |   |',
    '|   |   |   |',
  ])
})

test('表格 widget：操作条按当前焦点格定位，没有焦点才回落鼠标', () => {
  const lines = ['| a | b |', '|:--|--:|', '| 1 | 2 |', '| 3 | 4 |', '']
  const span = scanTable(lines)[0]
  const calls: Array<[number, number, string]> = []
  const wrapper = span.create({
    from: span.from,
    to: span.to,
    activate: () => {},
    edit: (from: number, to: number, text: string) => calls.push([from, to, text]),
  }) as unknown as FakeEl
  const cells = wrapper.all('th').concat(wrapper.all('td'))

  // 鼠标停在表头，焦点却在第二行第二格：以焦点为准（插在第二行之后，而非表头之后）
  wrapper.fire('mousemove', { target: cells[1] })
  ;(document as unknown as { activeElement: FakeEl | null }).activeElement = cells[3]
  wrapper.all('button')[0].fire('click', { preventDefault: () => {}, stopPropagation: () => {} })
  assert.equal(calls.length, 1)
  const next = calls[0][2].split('\n')
  assert.equal(next.length, 5)
  assert.equal(next[3], '|   |   |')
})

// ---- 单元格行内 markdown：非聚焦渲染，聚焦露源码 ----

test('表格 widget：非聚焦渲染行内 markdown，聚焦退回源码', () => {
  const lines = ['| 说明 | 值 |', '|---|---|', '| **粗** 和 `码` | 1 |', '']
  const span = scanTable(lines)[0]
  const wrapper = span.create({ from: span.from, to: span.to, activate: () => {}, edit: () => {} }) as unknown as FakeEl
  const td = wrapper.all('td')[0]

  // 渲染态：真的是 strong / code 元素，不是带星号的纯文本
  assert.equal(td.textContent, '粗 和 码')
  assert.equal(td.all('strong')[0]?.textContent, '粗')
  assert.equal(td.all('code')[0]?.textContent, '码')
  assert.equal(td.getAttribute('data-source'), '**粗** 和 `码`')

  // 聚焦：露出源码，方便直接改
  wrapper.fire('focusin', { target: td })
  assert.equal(td.textContent, '**粗** 和 `码`')
  assert.equal(td.all('strong').length, 0)

  // 失焦：按源码重画回渲染态
  wrapper.fire('focusout', { target: td })
  assert.equal(td.all('strong')[0]?.textContent, '粗')
  assert.equal(td.all('code')[0]?.textContent, '码')
})

test('表格 widget：空单元格渲染态留零宽占位，不会塌成看不见的细条', () => {
  const lines = ['| a | b |', '|---|---|', '|  |   |', '']
  const span = scanTable(lines)[0]
  const wrapper = span.create({ from: span.from, to: span.to, activate: () => {}, edit: () => {} }) as unknown as FakeEl

  assert.equal(wrapper.all('td')[0].textContent, '\u200B')
  assert.equal(wrapper.all('td')[1].textContent, '\u200B')
})
