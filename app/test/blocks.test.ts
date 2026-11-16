import assert from 'node:assert/strict'
// 仓库没装 vitest，纯函数测试直接用 node 自带的 test runner 跑
// eslint-disable-next-line test/no-import-node-test
import test from 'node:test'
import { EditorState } from '@codemirror/state'
import { createBlockLayer, setBlockModeEffect } from '../src/editor/decorate/blocks.ts'
import { codeWidgetRules } from '../src/editor/widgets/code.ts'
import { tableWidgetRules } from '../src/editor/widgets/table.ts'

const TABLE = [
  '# 标题',
  '',
  '| 名称 | 说明 |',
  '| --- | --- |',
  '| a | 甲 |',
  '| b | 乙 |',
  '',
  '收尾段落。',
].join('\n')

function replaced(state: EditorState, field: ReturnType<typeof createBlockLayer>['field']): { from: number, to: number }[] {
  const out: { from: number, to: number }[] = []
  state.field(field).decorations.between(0, state.doc.length, (from, to) => {
    out.push({ from, to })
  })
  return out
}

test('跨行表格产出一条块级 replace，只覆盖表格本身', () => {
  const layer = createBlockLayer({ rules: tableWidgetRules })
  const state = EditorState.create({ doc: TABLE, extensions: layer.extension })
  const value = state.field(layer.field)
  assert.equal(value.entries.length, 1)
  const [entry] = value.entries
  assert.equal(state.doc.sliceString(entry.from, entry.to), '| 名称 | 说明 |\n| --- | --- |\n| a | 甲 |\n| b | 乙 |')
  assert.deepEqual(replaced(state, layer.field), [{ from: entry.from, to: entry.to }])
})

test('光标进入表格时该表露出源码，其他块不受影响', () => {
  const layer = createBlockLayer({ rules: tableWidgetRules })
  const base = EditorState.create({ doc: TABLE, extensions: layer.extension })
  const inside = base.doc.toString().indexOf('| a | 甲 |')
  const next = base.update({ selection: { anchor: inside } }).state
  assert.equal(next.field(layer.field).entries.length, 1)
  assert.equal(next.field(layer.field).active, base.field(layer.field).entries[0].from)
  assert.deepEqual(replaced(next, layer.field), [])
})

test('光标移出表格后又重新渲染', () => {
  const layer = createBlockLayer({ rules: tableWidgetRules })
  const base = EditorState.create({ doc: TABLE, extensions: layer.extension })
  const inside = base.doc.toString().indexOf('| a | 甲 |')
  const moved = base.update({ selection: { anchor: inside } }).state
  const back = moved.update({ selection: { anchor: 0 } }).state
  assert.equal(back.field(layer.field).active, null)
  assert.equal(replaced(back, layer.field).length, 1)
})

test('单行规则（图片）不归块级层管', () => {
  const layer = createBlockLayer({ rules: tableWidgetRules })
  const state = EditorState.create({ doc: '![图](assets/a.png)', extensions: layer.extension })
  assert.equal(state.field(layer.field).entries.length, 0)
})

test('超过行数闸门时不做块级渲染', () => {
  const layer = createBlockLayer({ rules: tableWidgetRules, maxLines: 3 })
  const state = EditorState.create({ doc: TABLE, extensions: layer.extension })
  assert.equal(state.field(layer.field).entries.length, 0)
})

test('rendered 模式下光标进表格也不露源码', () => {
  const layer = createBlockLayer({ rules: tableWidgetRules })
  const base = EditorState.create({ doc: TABLE, extensions: layer.extension })
  const rendered = base.update({ effects: setBlockModeEffect.of('rendered') }).state
  const inside = base.doc.toString().indexOf('| a | 甲 |')
  const clicked = rendered.update({ selection: { anchor: inside } }).state
  assert.equal(clicked.field(layer.field).active, null)
  assert.equal(replaced(clicked, layer.field).length, 1)
})

test('source 模式下块级层一条装饰都不产出', () => {
  const layer = createBlockLayer({ rules: tableWidgetRules })
  const base = EditorState.create({ doc: TABLE, extensions: layer.extension })
  const source = base.update({ effects: setBlockModeEffect.of('source') }).state
  assert.equal(source.field(layer.field).entries.length, 1)
  assert.deepEqual(replaced(source, layer.field), [])
})

test('从 source 切回 follow 时，表格在当前可见范围内就重新渲染', () => {
  const layer = createBlockLayer({ rules: tableWidgetRules })
  const base = EditorState.create({ doc: TABLE, extensions: layer.extension })
  const source = base.update({ effects: setBlockModeEffect.of('source') }).state
  const follow = source.update({ effects: setBlockModeEffect.of('follow') }).state
  assert.equal(replaced(follow, layer.field).length, 1)
})
// ---- 块级部件 DOM 复用（M2.6-A 内核） ----

interface FakeSpanOptions {
  signature?: string
  update?: WidgetSpan['update']
  create?: WidgetSpan['create']
}

const FAKE_DOC = 'a | b\nc | d'

/** 假规则：文本里有 | 就把整篇当一个跨行块，便于测 eq / updateDOM / edit */
function fakeTableRule(options: FakeSpanOptions = {}): WidgetRule {
  return {
    id: 'fake-table',
    scan: (ctx) => {
      const text = ctx.rows.map(row => row.text).join('\n')
      if (!text.includes('|'))
        return []
      return [{
        from: 0,
        to: text.length,
        create: options.create ?? (() => ({ classList: { add() {} } }) as unknown as HTMLElement),
        signature: options.signature,
        update: options.update,
      }]
    },
  }
}

interface BlockWidgetLike {
  eq: (other: BlockWidgetLike) => boolean
  updateDOM: (dom: HTMLElement, view: EditorView) => boolean
  toDOM: (view: EditorView) => HTMLElement
}

function firstWidget(state: EditorState, field: BlockLayer['field']): BlockWidgetLike {
  let widget: BlockWidgetLike | undefined
  state.field(field).decorations.between(0, state.doc.length, (_from, _to, value) => {
    widget = (value.spec as { widget: BlockWidgetLike }).widget
  })
  if (!widget)
    throw new Error('没有块级部件')
  return widget
}

function widgetOf(rule: WidgetRule, doc = FAKE_DOC): BlockWidgetLike {
  const layer = createBlockLayer({ rules: [rule] })
  return firstWidget(stateWith(layer, doc), layer.field)
}

function stateWith(layer: BlockLayer, doc: string): EditorState {
  return EditorState.create({ doc, extensions: layer.extension })
}

test('eq：有 signature 时连 to 一起比，正文一变就走 updateDOM 就地刷新', () => {
  const rule = fakeTableRule({ signature: 'table:0:2x2' })
  const a = widgetOf(rule, 'a | b\nc | d')
  const b = widgetOf(rule, 'a | b\nc | ddd')
  // 长度变了必须判不等，否则 CM 复用旧 DOM 且不调 updateDOM，撤销后会显示旧文字
  assert.equal(a.eq(b), false)
  assert.equal(b.eq(a), false)
  // 完全没变才复用
  const same = widgetOf(rule, 'a | b\nc | d')
  assert.equal(a.eq(same), true)
})

test('eq：signature 变了就重建（行列数 / 对齐变化）', () => {
  const a = widgetOf(fakeTableRule({ signature: 'table:0:2x2' }))
  const b = widgetOf(fakeTableRule({ signature: 'table:0:3x2' }))
  assert.equal(a.eq(b), false)
})

test('eq：没有 signature 的部件（图片）仍按 from/to 判等', () => {
  const rule = fakeTableRule()
  const same = widgetOf(rule, FAKE_DOC)
  const longer = widgetOf(rule, 'a | b\nc | ddd')
  assert.equal(same.eq(same), true)
  assert.equal(same.eq(longer), false)
})

test('eq：interactive 不同不判等（rendered 与 follow 的部件不能复用）', () => {
  const layer = createBlockLayer({ rules: [fakeTableRule({ signature: 'table:0:2x2' })] })
  const base = stateWith(layer, FAKE_DOC)
  const rendered = base.update({ effects: setBlockModeEffect.of('rendered') }).state
  assert.equal(firstWidget(base, layer.field).eq(firstWidget(rendered, layer.field)), false)
})

test('updateDOM：没有 update 返回 false，有 update 原样透传', () => {
  const dom = {} as HTMLElement
  const view = {} as EditorView
  assert.equal(widgetOf(fakeTableRule({ signature: 's' })).updateDOM(dom, view), false)

  let called = 0
  const update: WidgetSpan['update'] = () => {
    called++
    return true
  }
  assert.equal(widgetOf(fakeTableRule({ signature: 's', update })).updateDOM(dom, view), true)
  assert.equal(called, 1)
})

test('edit 通道：只派发最小 changes，不碰选区、不 scrollIntoView', () => {
  let ctx: WidgetContext | undefined
  const create: WidgetSpan['create'] = (context) => {
    ctx = context
    return { classList: { add() {} } } as unknown as HTMLElement
  }
  const layer = createBlockLayer({ rules: [fakeTableRule({ signature: 's', create })] })
  const state = stateWith(layer, FAKE_DOC)
  const dispatched: unknown[] = []
  const view = {
    state,
    dispatch: (spec: unknown) => {
      dispatched.push(spec)
    },
    focus: () => {},
  } as unknown as EditorView

  firstWidget(state, layer.field).toDOM(view)
  assert.ok(ctx?.edit)
  ctx.edit(0, 5, 'X')
  assert.deepEqual(dispatched, [{ changes: { from: 0, to: 5, insert: 'X' } }])
})

test('未闭合的围栏代码块也能产出一条块级部件', () => {
  // 块级层是整篇文档扫描，必须把 docLength 递进去，否则规则判不出「行批覆盖到文末」，
  // 未闭合围栏会被当成判不准而整块退回源码（B-234）。
  const layer = createBlockLayer({ rules: codeWidgetRules })
  const source = ['## 代码', '', '```dart', 'void main() {}', '## 分割线', '', '---', '', '文末一句。'].join('\n')
  const state = EditorState.create({ doc: source, extensions: layer.extension })
  const value = state.field(layer.field)
  assert.equal(value.entries.length, 1)
  const [entry] = value.entries
  // 部件区间从围栏行起，一直到文档末尾（未闭合就是末尾）
  assert.equal(entry.from, source.indexOf('```dart'))
  assert.equal(entry.to, source.length)
})

test('已闭合的围栏代码块只覆盖到闭合行，不吃后面的正文', () => {
  const layer = createBlockLayer({ rules: codeWidgetRules })
  const source = ['```dart', 'void main() {}', '```', '', '后面的正文。'].join('\n')
  const state = EditorState.create({ doc: source, extensions: layer.extension })
  const value = state.field(layer.field)
  assert.equal(value.entries.length, 1)
  const [entry] = value.entries
  assert.equal(state.doc.sliceString(entry.from, entry.to), '```dart\nvoid main() {}\n```')
})
