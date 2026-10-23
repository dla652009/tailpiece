import type { Row, Span } from '../src/editor/decorate/types.ts'
import assert from 'node:assert/strict'
// 仓库没装 vitest，纯函数测试直接用 node 自带的 test runner 跑
// eslint-disable-next-line test/no-import-node-test
import test from 'node:test'
import { scanInlineRows, scanLineInline } from '../src/editor/decorate/inline.ts'

const hides = (spans: Span[]) => spans.filter(span => span.kind === 'hide').map(span => [span.from, span.to])
const styles = (spans: Span[]) => spans.filter(span => span.kind === 'style').map(span => [span.from, span.to, span.className])

function assertNoHideStyleOverlap(spans: Span[]) {
  for (const hide of spans) {
    if (hide.kind !== 'hide')
      continue
    for (const style of spans) {
      if (style.kind !== 'style')
        continue
      const overlap = hide.from < style.to && hide.to > style.from
      assert.equal(overlap, false, `hide ${hide.from}-${hide.to} 与 style ${style.from}-${style.to} 重叠`)
    }
  }
}

test('加粗：星号被藏、文字加粗，不产出斜体', () => {
  const spans = scanLineInline('**粗**')
  assert.deepEqual(hides(spans), [[0, 2], [3, 5]])
  assert.deepEqual(styles(spans), [[2, 3, 'md-strong']])
  assert.equal(spans.some(span => span.className === 'md-em'), false)
})

test('斜体：单星号只贴 md-em，不误吃加粗的两个星号', () => {
  const spans = scanLineInline('*斜* 与 **粗**')
  const styleList = styles(spans)
  assert.deepEqual(styleList, [[1, 2, 'md-em'], [8, 9, 'md-strong']])
  assert.deepEqual(hides(spans), [[0, 1], [2, 3], [6, 8], [9, 11]])
})

test('下划线斜体：snake_case 不算 marker', () => {
  assert.deepEqual(scanLineInline('a_b_c'), [])
  assert.deepEqual(styles(scanLineInline('_斜_')), [[1, 2, 'md-em']])
})

test('删除线与行内代码', () => {
  const struck = scanLineInline('~~删~~')
  assert.deepEqual(hides(struck), [[0, 2], [3, 5]])
  assert.deepEqual(styles(struck), [[2, 3, 'md-del']])

  const code = scanLineInline('`码`')
  assert.deepEqual(hides(code), [[0, 1], [2, 3]])
  assert.deepEqual(styles(code), [[1, 2, 'md-code']])
})

test('行内代码优先：反引号里的星号不做加粗', () => {
  const spans = scanLineInline('`**not bold**`')
  assert.deepEqual(styles(spans), [[1, 13, 'md-code']])
  assert.equal(spans.some(span => span.className === 'md-strong'), false)
})

test('反斜杠转义：\\* 不算 marker', () => {
  assert.deepEqual(scanLineInline('\\*不是斜体\\*'), [])
  assert.deepEqual(scanLineInline('\\**不是加粗\\**'), [])
  // 转义之外的成对 marker 照常生效
  assert.deepEqual(styles(scanLineInline('\\*说明\\* 与 *斜*')), [[10, 11, 'md-em']])
})

test('标题：藏前缀，剩余部分贴 md-hN', () => {
  const spans = scanLineInline('## 小节')
  assert.deepEqual(hides(spans), [[0, 3]])
  assert.deepEqual(styles(spans), [[3, 5, 'md-h2']])
})

test('链接：只留文字，url 编进 className 的 md-url:', () => {
  const spans = scanLineInline('[文档](https://a.b)')
  assert.deepEqual(hides(spans), [[0, 1], [3, 17]])
  assert.deepEqual(styles(spans), [[1, 3, 'md-link md-url:https%3A%2F%2Fa.b']])
})

test('图片不是行内规则的活（交给 widget 规则）', () => {
  assert.deepEqual(scanLineInline('![图](u.png)'), [])
})

test('围栏内的行整行跳过', () => {
  const rows: Row[] = [
    { from: 0, text: '# 标题' },
    { from: 3, text: '```' },
    { from: 6, text: '**不是加粗**' },
    { from: 12, text: '```' },
    { from: 15, text: '**是加粗**' },
  ]
  const spans = scanInlineRows(rows)
  // 第一行（标题）与最后一行（加粗）各有装饰，中间围栏内容一行都不碰
  assert.equal(spans.some(span => span.from >= 6 && span.to <= 12), false)
  assert.deepEqual(hides(spans).filter(([from]) => from >= 15), [[15, 17], [20, 22]])
})

test('多行偏移：区间按 row.from 补齐', () => {
  const spans = scanInlineRows([{ from: 100, text: '**a**' }])
  assert.deepEqual(hides(spans), [[100, 102], [103, 105]])
  assert.deepEqual(styles(spans), [[102, 103, 'md-strong']])
})

test('hide 与 style 永不重叠', () => {
  const samples = [
    '**粗**',
    '*斜* 与 **粗**',
    '# **标题** 和 [链接](https://a.b)',
    '~~删~~ `码` **粗**',
    '## `code` *斜*',
  ]
  for (const sample of samples) {
    const spans = scanLineInline(sample)
    assertNoHideStyleOverlap(spans)
    assert.deepEqual(spans, [...spans].sort((a, b) => a.from - b.from || a.to - b.to))
  }
})

test('未成对 marker 保持原样', () => {
  assert.deepEqual(scanLineInline('**没闭合'), [])
  assert.deepEqual(scanLineInline('*没闭合'), [])
  assert.deepEqual(scanLineInline('`没闭合'), [])
})

test('HTML 换行标签在渲染态被收起', () => {
  for (const tag of ['<br>', '<br/>', '<br />', '<BR>']) {
    const spans = scanLineInline(`上一行${tag}`)
    assert.deepEqual(
      spans.filter(s => s.kind === 'hide').map(s => [s.from, s.to]),
      [[3, 3 + tag.length]],
      tag,
    )
  }
})

test('行内代码里的 <br> 不当标签处理', () => {
  const spans = scanLineInline('`a<br>b`')
  const hides = spans.filter(s => s.kind === 'hide').map(s => [s.from, s.to])
  assert.deepEqual(hides, [[0, 1], [7, 8]])
})
