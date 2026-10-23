import assert from 'node:assert/strict'
// 仓库没装 vitest，纯函数测试直接用 node 自带的 test runner 跑
// eslint-disable-next-line test/no-import-node-test
import test from 'node:test'
import { applyTableOp, emitAlign, joinRow, nextAlign, parseAlignSegment, splitRow } from '../src/editor/widgets/table-ops.ts'

const TABLE = [
  '| 项 | 内容 |',
  '| --- | --- |',
  '| 需求名称 | 基础线 |',
  '| 优先级 | High |',
]

test('splitRow / joinRow 逐字节还原，不重排用户的空格', () => {
  for (const line of [
    '| a | b |',
    '|a|b|',
    'a | b',
    '| 项 | 内容 |',
    '|   |   |',
    '| `a\\|b` | c |',
  ]) {
    assert.equal(joinRow(splitRow(line)), line)
  }
})

test('splitRow 不把 \\| 当分隔符', () => {
  const parts = splitRow('| a\\|b | c |')
  assert.deepEqual(parts.segs, [' a\\|b ', ' c '])
})

test('加一列：表头与数据行插空格，分隔行插 ---，其余字节不动', () => {
  const out = applyTableOp(TABLE, { kind: 'addCol', at: 1 })
  assert.ok(out)
  assert.equal(out[0], '| 项 |   | 内容 |')
  assert.equal(out[1], '| --- | --- | --- |')
  assert.equal(out[2], '| 需求名称 |   | 基础线 |')
})

test('删一列', () => {
  const out = applyTableOp(TABLE, { kind: 'removeCol', at: 0 })
  assert.ok(out)
  assert.deepEqual(out, ['| 内容 |', '| --- |', '| 基础线 |', '| High |'])
})

test('只剩一列时拒绝删列（删完就不是表格了）', () => {
  assert.equal(applyTableOp(['| a |', '| --- |', '| b |'], { kind: 'removeCol', at: 0 }), null)
})

test('末尾追加行：列数与表头一致，首尾管道符跟着表头', () => {
  const out = applyTableOp(TABLE, { kind: 'appendRow' })
  assert.ok(out)
  assert.equal(out.length, TABLE.length + 1)
  assert.equal(out.at(-1), '|   |   |')
})

test('在指定位置插入行', () => {
  const out = applyTableOp(TABLE, { kind: 'addRow', at: 2 })
  assert.ok(out)
  assert.equal(out[2], '|   |   |')
  assert.equal(out[3], '| 需求名称 | 基础线 |')
})

test('删最后一行数据不清空表格，只清格子', () => {
  const single = ['| a | b |', '| --- | --- |', '| 1 | 2 |']
  const out = applyTableOp(single, { kind: 'removeRow', at: 2 })
  assert.ok(out)
  assert.equal(out.length, 3)
  assert.equal(out[2], '|   |   |')
})

test('删中间的行', () => {
  const out = applyTableOp(TABLE, { kind: 'removeRow', at: 2 })
  assert.ok(out)
  assert.deepEqual(out, ['| 项 | 内容 |', '| --- | --- |', '| 优先级 | High |'])
})

test('对齐：只改分隔行那一格', () => {
  const out = applyTableOp(TABLE, { kind: 'alignCol', at: 1, align: 'right' })
  assert.ok(out)
  assert.equal(out[1], '| --- | ---: |')
  assert.equal(out[0], TABLE[0])
})

test('对齐写法可往返', () => {
  for (const align of ['left', 'center', 'right', null] as const) {
    assert.equal(parseAlignSegment(emitAlign(align)), align)
  }
  assert.equal(parseAlignSegment('---x'), undefined)
})

test('对齐轮转：左 → 中 → 右 → 默认 → 左', () => {
  assert.equal(nextAlign('left'), 'center')
  assert.equal(nextAlign('center'), 'right')
  assert.equal(nextAlign('right'), null)
  assert.equal(nextAlign(null), 'left')
})

test('缺分隔行时一律拒绝', () => {
  assert.equal(applyTableOp(['| a |'], { kind: 'appendRow' }), null)
})
