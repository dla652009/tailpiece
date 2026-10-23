import type { Row } from '../src/editor/decorate/types.ts'
import assert from 'node:assert/strict'
// 仓库没装 vitest，纯函数测试直接用 node 自带的 test runner 跑
// eslint-disable-next-line test/no-import-node-test
import test from 'node:test'
import { tailSpanRules } from '../src/editor/rules/tail.ts'

/** 把整篇文本切成 rows（偏移含换行符，与 CM6 一致） */
function rowsOf(src: string): Row[] {
  const rows: Row[] = []
  let from = 0
  for (const text of src.split('\n')) {
    rows.push({ from, text })
    from += text.length + 1
  }
  return rows
}

function scan(src: string, rows: readonly Row[] = rowsOf(src)) {
  return tailSpanRules[0].scan({ rows, docLength: src.length })
}

test('文末行可见时，尾花贴在最后一行上', () => {
  const src = '# 标题\n\n正文'
  const spans = scan(src)
  assert.equal(spans.length, 1)
  assert.deepEqual(spans[0], {
    from: src.indexOf('正文'),
    to: src.length,
    kind: 'line',
    className: 'md-tail',
  })
})

test('文档以换行结尾时，尾花落在最后的空行上', () => {
  const src = '正文\n'
  const spans = scan(src)
  assert.equal(spans.length, 1)
  assert.equal(spans[0].from, src.length)
})

test('文末行不在可见范围里就不产出', () => {
  const src = '第一行\n第二行\n第三行'
  assert.deepEqual(scan(src, rowsOf(src).slice(0, 1)), [])
})

test('空文档不画尾花', () => {
  assert.deepEqual(scan(''), [])
})

test('规则自测不传 docLength 时安静退出', () => {
  assert.deepEqual(tailSpanRules[0].scan({ rows: rowsOf('正文') }), [])
})
