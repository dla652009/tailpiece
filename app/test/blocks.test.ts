import assert from 'node:assert/strict'
// 仓库没装 vitest，纯函数测试直接用 node 自带的 test runner 跑
// eslint-disable-next-line test/no-import-node-test
import test from 'node:test'
import { EditorState } from '@codemirror/state'
import { createBlockLayer, setBlockModeEffect } from '../src/editor/decorate/blocks.ts'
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
