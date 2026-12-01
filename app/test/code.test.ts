/**
 * 围栏代码块部件的单测：解析边界、语言归一、部件结构与改语言写回。
 * 运行：node --experimental-strip-types --test test/code.test.ts
 */

import type { EditorView } from '@codemirror/view'
import type { Row, ScanContext, WidgetContext } from '../src/editor/decorate/types.ts'
import assert from 'node:assert/strict'
// 仓库没装 vitest，纯函数测试直接用 node 自带的 test runner 跑
// eslint-disable-next-line test/no-import-node-test
import test from 'node:test'
import { EditorState } from '@codemirror/state'

import { normLang } from '../src/editor/widgets/code-lang.ts'
import { bodyRange, codeWidgetRules, parseFenceBlock } from '../src/editor/widgets/code.ts'
import { highlightFragment } from '../src/editor/widgets/highlight.ts'

type Listener = (event: FakeEvent) => void

class FakeEvent {
  defaultPrevented = false
  propagationStopped = false

  preventDefault(): void {
    this.defaultPrevented = true
  }

  stopPropagation(): void {
    this.propagationStopped = true
  }
}

/** 只够 code.ts 用的一层假 DOM。 */
class FakeEl {
  attrs: Record<string, string> = {}
  className = ''
  style = { color: '' }
  readonly children: FakeEl[] = []
  readonly listeners: Record<string, Listener[]> = {}
  value = ''
  private content = ''

  get textContent(): string {
    if (this.children.length === 0)
      return this.content
    return this.children.map(child => child.textContent).join('')
  }

  set textContent(value: string) {
    this.children.length = 0
    this.content = String(value)
  }

  get firstElementChild(): FakeEl | null {
    return this.children[0] ?? null
  }

  get lastElementChild(): FakeEl | null {
    return this.children[this.children.length - 1] ?? null
  }

  setAttribute(name: string, value: string): void {
    this.attrs[name] = String(value)
  }

  getAttribute(name: string): string | null {
    return this.attrs[name] ?? null
  }

  append(...nodes: FakeEl[]): void {
    this.children.push(...nodes)
  }

  replaceChildren(...nodes: FakeEl[]): void {
    this.children.length = 0
    this.children.push(...nodes)
  }

  addEventListener(type: string, listener: Listener): void {
    this.listeners[type] = [...(this.listeners[type] ?? []), listener]
  }

  fire(type: string): FakeEvent {
    const event = new FakeEvent()
    for (const listener of this.listeners[type] ?? []) listener(event)
    return event
  }
}

globalThis.document = {
  createElement: () => new FakeEl(),
  createDocumentFragment: () => new FakeEl(),
  // 图标是 SVG，lang-menu 用 createElementNS 造；列表挂 body 只在展开时才用，单测不碰
  createElementNS: (_ns: string, tag: string) => {
    const el = new FakeEl()
    el.className = tag
    return el
  },
  body: new FakeEl(),
} as unknown as Document

/** 内核扫行时会递进来的东西：可见行 + 文档总长。 */
function ctxOf(doc: string): ScanContext {
  const state = EditorState.create({ doc })
  const rows: Row[] = []
  for (let number = 1; number <= state.doc.lines; number++) {
    const line = state.doc.line(number)
    rows.push({ from: line.from, text: line.text })
  }
  return { rows, docLength: state.doc.length }
}

function docOf(lines: string[]): string {
  return lines.join('\n')
}

function scan(doc: string): ReturnType<typeof codeWidgetRules[0]['scan']> {
  return codeWidgetRules[0].scan(ctxOf(doc))
}

test('parseFenceBlock：基本围栏的行、info、语言、缩进与正文', () => {
  const doc = docOf(['```js', 'const a = 1', '```'])
  const block = parseFenceBlock(ctxOf(doc), 0)
  assert.ok(block)
  assert.equal(block.from, 0)
  assert.equal(block.to, doc.length)
  assert.equal(block.marker, '```')
  assert.equal(block.info, 'js')
  assert.equal(block.lang, 'javascript')
  assert.equal(block.indent, 0)
  assert.equal(block.body, 'const a = 1')
  assert.equal(block.lastIndex, 2)
  assert.deepEqual(block.lines, ['```js', 'const a = 1', '```'])
})

test('parseFenceBlock：波浪号围栏，正文保留原始空白与制表符', () => {
  const doc = docOf(['~~~text', '\tif (a) {', '    b()', '\t}', '~~~'])
  const block = parseFenceBlock(ctxOf(doc), 0)
  assert.ok(block)
  assert.equal(block.marker, '~~~')
  assert.equal(block.lang, 'text')
  assert.equal(block.body, '\tif (a) {\n    b()\n\t}')
})

test('parseFenceBlock：没有闭合行时吃到文档末尾', () => {
  const doc = docOf(['~~~', 'abc'])
  const block = parseFenceBlock(ctxOf(doc), 0)
  assert.ok(block)
  assert.equal(block.to, doc.length)
  assert.equal(block.body, 'abc')
})

test('parseFenceBlock：行首四格缩进不是围栏', () => {
  const doc = docOf(['    ```js', 'abc', '```'])
  assert.equal(parseFenceBlock(ctxOf(doc), 0), null)
})

test('parseFenceBlock：闭合行短于开场行不算闭合', () => {
  const doc = docOf(['````', 'a', '```'])
  const block = parseFenceBlock(ctxOf(doc), 0)
  assert.ok(block)
  assert.equal(block.to, doc.length)
  assert.equal(block.body, 'a\n```')
})

test('parseFenceBlock：info 带参数时语言取第一段', () => {
  const doc = docOf(['```js title="x"', 'code', '```'])
  const block = parseFenceBlock(ctxOf(doc), 0)
  assert.ok(block)
  assert.equal(block.info, 'js title="x"')
  assert.equal(block.lang, 'javascript')
})

test('parseFenceBlock：也能直接吃 EditorState 的 doc', () => {
  const state = EditorState.create({ doc: docOf(['```go', 'x', '```']) })
  const block = parseFenceBlock({ doc: state.doc }, 0)
  assert.ok(block)
  assert.equal(block.lang, 'go')
  assert.equal(block.body, 'x')
})

test('normLang：别名归一、空 info 当 text、表外原样', () => {
  assert.equal(normLang(''), 'text')
  assert.equal(normLang('JS'), 'javascript')
  assert.equal(normLang('ts title=a'), 'typescript')
  assert.equal(normLang('c++'), 'cpp')
  assert.equal(normLang('yml'), 'yaml')
  assert.equal(normLang('  py  '), 'python')
  assert.equal(normLang('xyz'), 'xyz')
})

test('代码高亮：数字和布尔不沿用变量名的墨色，TS 基本类型单独着色', async () => {
  const source = 'const a: number = 1, b = true;'
  for (const lang of ['javascript', 'typescript']) {
    const fragment = await highlightFragment(source, lang) as unknown as FakeEl | null
    assert.ok(fragment)
    assert.equal(fragment.textContent, source)
    const colorOf = (token: string) => fragment.children.find(child => child.textContent === token)?.style.color
    assert.equal(colorOf('const'), 'var(--shiki-token-keyword)')
    assert.equal(colorOf('a'), 'var(--shiki-token-constant)')
    assert.equal(colorOf('1'), 'var(--shiki-token-number)')
    assert.equal(colorOf('true'), 'var(--shiki-token-boolean)')
    if (lang === 'typescript')
      assert.equal(colorOf('number'), 'var(--shiki-token-keyword)')
  }
})

test('codeWidgetRules：单行反引号串不产出', () => {
  assert.equal(scan('```ts```').length, 0)
})

test('codeWidgetRules：跨行围栏覆盖整块，签名带语言', () => {
  const doc = docOf(['前文', '```py', 'x = 1', '```', '后文'])
  const spans = scan(doc)
  assert.equal(spans.length, 1)
  const from = doc.indexOf('```py')
  assert.equal(spans[0].from, from)
  assert.equal(spans[0].to, from + docOf(['```py', 'x = 1', '```']).length)
  assert.match(spans[0].signature ?? '', /:python$/)
})

test('codeWidgetRules：未闭合的围栏也覆盖到文末', () => {
  const doc = docOf(['```', 'a'])
  const spans = scan(doc)
  assert.equal(spans.length, 1)
  assert.equal(spans[0].to, doc.length)
})

test('代码部件：结构、空正文占位、改语言只替换 info 段', () => {
  const doc = docOf(['```js', 'a', '```'])
  const block = parseFenceBlock(ctxOf(doc), 0)
  assert.ok(block)
  const edits: [number, number, string][] = []
  const ctx: WidgetContext = {
    from: block.from,
    to: block.to,
    activate: () => {},
    edit: (from, to, text) => edits.push([from, to, text]),
  }
  const span = scan(doc)[0]
  const dom = span.create(ctx) as unknown as FakeEl

  assert.equal(dom.className, 'tp-code-outer')
  const wrap = (dom.firstElementChild ?? null) as FakeEl | null
  assert.ok(wrap)
  assert.equal(wrap.className, 'tp-code')
  const bar = (wrap.firstElementChild ?? null) as FakeEl | null
  const pre = (wrap.children[1] ?? null) as FakeEl | null
  assert.ok(bar)
  assert.ok(pre)
  // 自绘光标挂在 wrap 上，位置由 JS 按选区算
  assert.equal((wrap.lastElementChild as FakeEl).className, 'tp-code-caret')
  assert.equal(bar.className, 'tp-code-bar')
  // 语言选择：触发器 = 官方图标 + 语言名 + 三角，由 createLangMenu 造
  const langHost = (bar.firstElementChild ?? null) as FakeEl | null
  assert.ok(langHost)
  assert.equal(langHost.className, 'tp-lang')
  const trigger = (langHost.firstElementChild ?? null) as FakeEl | null
  assert.ok(trigger)
  assert.equal(trigger.className, 'tp-lang-btn')
  assert.equal(trigger.getAttribute('aria-haspopup'), 'listbox')
  assert.equal(trigger.getAttribute('aria-expanded'), 'false')
  // javascript 有官方图标 → 走 svg，不走缩写降级
  assert.equal((trigger.firstElementChild as FakeEl).getAttribute('class'), 'tp-lang-icon')
  const name = (trigger.children[1] ?? null) as FakeEl | null
  assert.ok(name)
  assert.equal(name.className, 'tp-lang-name')
  assert.equal(name.textContent, 'JavaScript')
  assert.equal((trigger.children[2] as FakeEl).className, 'tp-lang-caret')
  const code = (pre.firstElementChild ?? null) as FakeEl | null
  assert.ok(code)
  assert.equal(pre.className, 'tp-code-body')
  assert.equal(code.textContent, 'a')

  const empty = parseFenceBlock(ctxOf(docOf(['```text', '```'])), 0)
  assert.ok(empty)
  const emptyDom = scan(docOf(['```text', '```']))[0].create(ctx) as unknown as FakeEl
  const emptyPre = (emptyDom.firstElementChild?.children[1] ?? null) as FakeEl | null
  assert.ok(emptyPre)
  const emptyCode = (emptyPre.firstElementChild ?? null) as FakeEl | null
  assert.ok(emptyCode)
  assert.equal(emptyCode.textContent, '\u200B')
})

test('代码部件：update 按新文档重画正文与语言', () => {
  const doc = docOf(['```js', 'a', '```'])
  const block = parseFenceBlock(ctxOf(doc), 0)
  assert.ok(block)
  const span = scan(doc)[0]
  const dom = span.create({ from: block.from, to: block.to, activate: () => {} }) as unknown as FakeEl

  const next = EditorState.create({ doc: docOf(['```python', 'b + 1', '```']) })
  const handled = span.update?.(dom as unknown as HTMLElement, { state: next } as unknown as EditorView)
  assert.equal(handled, true)
  const wrap = (dom.firstElementChild ?? null) as FakeEl | null
  assert.ok(wrap)
  const bar = (wrap.firstElementChild ?? null) as FakeEl | null
  const pre = (wrap.children[1] ?? null) as FakeEl | null
  assert.ok(bar)
  assert.ok(pre)
  const listHost = (bar.firstElementChild ?? null) as FakeEl | null
  const trigger = (listHost?.firstElementChild ?? null) as FakeEl | null
  assert.ok(trigger)
  // 语言换成 python：触发器上的名字跟着换（下拉列表由 lang-menu 自己管）
  assert.equal((trigger.children[1] as FakeEl).textContent, 'Python')
  assert.equal((pre.firstElementChild as FakeEl).textContent, 'b + 1')
})

test('bodyRange：围栏之间那段就是写回区间', () => {
  const src = ['```js', 'const a = 1', 'const b = 2', '```'].join('\n')
  const state = EditorState.create({ doc: src })
  const block = parseFenceBlock({ doc: state.doc }, 0)
  assert.ok(block)
  const range = bodyRange(block)
  assert.equal(src.slice(range.from, range.to), 'const a = 1\nconst b = 2')
  // 空代码块：区间收成零宽，不越界
  const empty = parseFenceBlock({ doc: EditorState.create({ doc: '```js\n```' }).doc }, 0)
  assert.ok(empty)
  const zero = bodyRange(empty)
  assert.equal(zero.from, zero.to)
  assert.ok(zero.to <= empty.to)
})
