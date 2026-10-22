import type { Row } from '../src/editor/decorate/types.ts'
import assert from 'node:assert/strict'
// 仓库没装 vitest，纯函数测试直接用 node 自带的 test runner 跑
// eslint-disable-next-line test/no-import-node-test
import test from 'node:test'
import { imageWidgetRules, ownLineSnippet, parseImageLine } from '../src/editor/widgets/image.ts'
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

test('表格：表头 + 分隔行 + 数据行，对齐三态与区间', () => {
  const lines = ['| 名字 | 数量 | 备注 |', '|:---|:---:|---:|', '| 苹果 | 3 | 甜 |', '| 梨 | 5 | 酸 |', '']
  const input = rows(lines)
  const block = parseTableBlock(input, 0)
  assert.ok(block)
  assert.deepEqual(block.header, ['名字', '数量', '备注'])
  assert.deepEqual(block.align, ['left', 'center', 'right'])
  assert.deepEqual(block.body.map(row => row.cells), [['苹果', '3', '甜'], ['梨', '5', '酸']])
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
  assert.deepEqual(block.body[0].cells, ['a | b', '1'])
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
  target?: FakeEl
  key?: string
}

class FakeEl {
  children: FakeEl[] = []
  parent: FakeEl | null = null
  textContent = ''
  style = { cssText: '' }
  listeners: Record<string, Array<(event: FakeEvent) => void>> = {}
  attrs: Record<string, string> = {}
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

  closest(tag: string): FakeEl | null {
    if (this.tagName === tag)
      return this
    return this.parent ? this.parent.closest(tag) : null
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
}

const sleep = () => new Promise(resolve => setTimeout(resolve, 0))

test('表格 widget：表头/对齐/数据行，行上带源码偏移', () => {
  const lines = ['| a | b |', '|:--|--:|', '| 1 | 2 |', '| 3 | 4 |', '']
  const input = rows(lines)
  const span = scanTable(lines)[0]
  const wrapper = span.create({ from: span.from, to: span.to, activate: () => {} }) as unknown as FakeEl

  assert.match(wrapper.style.cssText, /overflow-x:auto/)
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

test('表格 widget：点某一行回该行源码，键盘回车回表头', async () => {
  const lines = ['| a | b |', '|:--|--:|', '| 1 | 2 |', '| 3 | 4 |', '']
  const input = rows(lines)
  const span = scanTable(lines)[0]
  const hits: Array<number | undefined> = []
  const wrapper = span.create({ from: span.from, to: span.to, activate: pos => hits.push(pos) }) as unknown as FakeEl

  // 点第 2 个数据行的单元格：事件从 td 冒泡上来，得认出所在 tr
  wrapper.fire('mousedown', { preventDefault: () => {}, target: wrapper.all('td')[2] })
  // 延后一拍，等 CM 自己按坐标设完选区再抢回光标
  assert.deepEqual(hits, [])
  await sleep()
  assert.deepEqual(hits, [input[3].from])

  wrapper.fire('keydown', { preventDefault: () => {}, key: 'Enter' })
  wrapper.fire('keydown', { preventDefault: () => {}, key: 'a' })
  assert.deepEqual(hits, [input[3].from, span.from])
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
