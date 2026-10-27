import type { Row, Span, SpanRule } from '../src/editor/decorate/types.ts'
import assert from 'node:assert/strict'
// 仓库没装 vitest，纯函数测试直接用 node 自带的 test runner 跑
// eslint-disable-next-line test/no-import-node-test
import test from 'node:test'
import { blockSpanRules } from '../src/editor/rules/block.ts'

/** 把整篇文本切成 rows（偏移含换行符，与 CM6 一致） */
function rowsOf(src: string): Row[] {
  let from = 0
  return src.split('\n').map((text) => {
    const row = { from, text }
    from += text.length + 1
    return row
  })
}

function ruleById(id: string): SpanRule {
  const rule = blockSpanRules.find(item => item.id === id)
  if (!rule)
    throw new Error(`未找到规则 ${id}`)
  return rule
}

function spansOf(id: string, src: string): Span[] {
  return ruleById(id).scan({ rows: rowsOf(src) })
}

/** 断言友好的形状：kind:className:覆盖文本 */
function marksOf(id: string, src: string): string[] {
  return spansOf(id, src).map(span => `${span.kind}:${span.className ?? '-'}:${src.slice(span.from, span.to)}`)
}

test('规则表：6 条且 id 唯一', () => {
  const ids = blockSpanRules.map(rule => rule.id)
  assert.equal(ids.length, 6)
  assert.equal(new Set(ids).size, ids.length)
})

test('引用：行首 > 藏掉，整行贴 md-quote', () => {
  assert.deepEqual(marksOf('block-quote', '> 你好'), [
    'line:md-quote md-quote-1:> 你好',
    'hide:-:> ',
  ])
})

test('引用：连续多行各算各的', () => {
  assert.deepEqual(marksOf('block-quote', '> a\n> b'), [
    'line:md-quote md-quote-1:> a',
    'hide:-:> ',
    'line:md-quote md-quote-1:> b',
    'hide:-:> ',
  ])
})

test('引用：>> / > > 都算两层，层数进类名，标记全部藏掉', () => {
  assert.deepEqual(marksOf('block-quote', '>> 深层'), [
    'line:md-quote md-quote-2:>> 深层',
    'hide:-:>> ',
  ])
  assert.deepEqual(marksOf('block-quote', '> > 两层'), [
    'line:md-quote md-quote-2:> > 两层',
    'hide:-:> > ',
  ])
  assert.deepEqual(marksOf('block-quote', '>>> 三层')[0], 'line:md-quote md-quote-3:>>> 三层')
})

test('引用：层数超过 4 收在 md-quote-4', () => {
  assert.deepEqual(marksOf('block-quote', '>>>> 四层')[0], 'line:md-quote md-quote-4:>>>> 四层')
  assert.deepEqual(marksOf('block-quote', '>>>>> 五层')[0], 'line:md-quote md-quote-4:>>>>> 五层')
})

test('引用：不在行首、缩进 4 空格、空行都不匹配', () => {
  assert.deepEqual(marksOf('block-quote', '文字 > 引用'), [])
  assert.deepEqual(marksOf('block-quote', '    > 缩进代码'), [])
  assert.deepEqual(marksOf('block-quote', ''), [])
})

test('引用：空引用行（只有 >）同样藏掉标记，行高交给 min-height', () => {
  assert.deepEqual(marksOf('block-quote', '>'), ['line:md-quote md-quote-1:>', 'hide:-:>'])
  assert.deepEqual(marksOf('block-quote', '> '), ['line:md-quote md-quote-1:> ', 'hide:-:> '])
})

test('无序列表：- * + 三种符号都不藏，符号单独贴 md-li-mark', () => {
  for (const mark of ['-', '*', '+']) {
    assert.deepEqual(marksOf('block-ulist', `${mark} 条目`), [
      `style:md-li md-li-1:${mark} 条目`,
      `style:md-li-mark:${mark}`,
    ])
  }
  assert.equal(spansOf('block-ulist', '- 条目').some(span => span.kind === 'hide'), false)
})

test('无序列表：缩进映射到 md-li-1..4，超过 7 空格不算列表', () => {
  assert.deepEqual(marksOf('block-ulist', '  - 二级'), [
    'style:md-li md-li-2:  - 二级',
    'style:md-li-mark:-',
  ])
  assert.deepEqual(marksOf('block-ulist', '    - 三级')[0], 'style:md-li md-li-3:    - 三级')
  assert.deepEqual(marksOf('block-ulist', '      - 四级')[0], 'style:md-li md-li-4:      - 四级')
  assert.deepEqual(marksOf('block-ulist', '        - 太深'), [])
})

test('无序列表边界：符号后必须有空格，--- 归分割线不归列表', () => {
  assert.deepEqual(marksOf('block-ulist', '-无空格'), [])
  assert.deepEqual(marksOf('block-ulist', '---'), [])
  assert.deepEqual(marksOf('block-ulist', '- - -'), [])
})

test('有序列表：1. 与 2) 符号不藏，整行贴 md-oli', () => {
  assert.deepEqual(marksOf('block-olist', '1. 第一条'), [
    'style:md-oli md-oli-1:1. 第一条',
    'style:md-oli-mark:1.',
  ])
  assert.deepEqual(marksOf('block-olist', '12) 第十二条'), [
    'style:md-oli md-oli-1:12) 第十二条',
    'style:md-oli-mark:12)',
  ])
})

test('有序列表边界：小数点、缺空格、数字过长都不匹配', () => {
  assert.deepEqual(marksOf('block-olist', '1.5 元'), [])
  assert.deepEqual(marksOf('block-olist', '1.'), [])
  assert.deepEqual(marksOf('block-olist', 'a. 字母'), [])
  assert.deepEqual(marksOf('block-olist', '1234567890. 十位'), [])
})

test('任务列表：未完成藏 `- ` 与框后空白，贴 md-task-todo', () => {
  // `[ ]` 不再藏：它由勾选框部件接管（可点），规则只负责把 `- ` 和框后的空格收掉
  assert.deepEqual(marksOf('block-task', '- [ ] 待办'), [
    'style:md-li md-li-1 md-task-todo:- [ ] 待办',
    'hide:md-task-todo:- ',
    'hide:-: ',
  ])
})

test('任务列表：已完成藏 `- ` / `* `，贴 md-task-done', () => {
  assert.deepEqual(marksOf('block-task', '- [x] 已办'), [
    'style:md-li md-li-1 md-task-done:- [x] 已办',
    'hide:md-task-done:- ',
    'hide:-: ',
  ])
  assert.deepEqual(marksOf('block-task', '* [X] 大写')[0], 'style:md-li md-li-1 md-task-done:* [X] 大写')
})

test('任务列表：不被无序列表规则重复贴类', () => {
  assert.deepEqual(marksOf('block-ulist', '- [ ] 待办'), [])
})

test('任务列表边界：方框后必须有空白，[] 不是任务框', () => {
  assert.deepEqual(marksOf('block-task', '- [ ]尾巴'), [])
  assert.deepEqual(marksOf('block-task', '- [] 空框'), [])
})

test('分割线：--- / *** / ___** 与 - - - 都是 md-hr，且不 hide', () => {
  for (const src of ['---', '***', '___', ' - - - ', '-----']) {
    const spans = spansOf('block-hr', src)
    assert.deepEqual(spans.map(span => span.className), ['md-hr'], src)
    assert.equal(spans.every(span => span.kind === 'style'), true, src)
  }
})

test('分割线边界：少于 3 个、混字符、缩进 4 空格都不算', () => {
  assert.deepEqual(marksOf('block-hr', '--'), [])
  assert.deepEqual(marksOf('block-hr', '==='), [])
  assert.deepEqual(marksOf('block-hr', '-*-'), [])
  assert.deepEqual(marksOf('block-hr', '    ---'), [])
})

test('围栏：语言标记藏掉，围栏行贴 md-fence', () => {
  assert.deepEqual(marksOf('block-fence', '```js\nlet a = 1\n```'), [
    'line:md-fence:```js',
    'hide:-:js',
    'line:md-codeblock:let a = 1',
    'line:md-fence:```',
  ])
  assert.deepEqual(marksOf('block-fence', '``` js')[1], 'hide:-: js')
  assert.deepEqual(marksOf('block-fence', '~~~py\nx\n~~~')[1], 'hide:-:py')
})

test('围栏内部行贴 md-codeblock，围栏行只有 md-fence', () => {
  const src = ['```js', 'const a = 1', '', 'console.log(a)', '```'].join('\n')
  const spans = spansOf('block-fence', src)
  assert.deepEqual(spans.map(span => [span.className, src.slice(span.from, span.to)]), [
    ['md-fence', '```js'],
    [undefined, 'js'],
    ['md-codeblock', 'const a = 1'],
    ['md-codeblock', ''],
    ['md-codeblock', 'console.log(a)'],
    ['md-fence', '```'],
  ])
})

test('围栏行不带 md-codeblock，内部行不带 md-fence', () => {
  const src = ['```', 'code', '```'].join('\n')
  const byLine = spansOf('block-fence', src).map(span => [span.from, span.className])
  assert.deepEqual(byLine, [
    [0, 'md-fence'],
    [4, 'md-codeblock'],
    [9, 'md-fence'],
  ])
})

test('围栏未闭合：后面所有行都算围栏内', () => {
  assert.deepEqual(marksOf('block-fence', '```\n- a\n1. b'), [
    'line:md-fence:```',
    'line:md-codeblock:- a',
    'line:md-codeblock:1. b',
  ])
})

test('围栏内不做任何装饰：五类块规则全部跳过', () => {
  const src = ['```md', '- 列表', '> 引用', '---', '1. 有序', '- [ ] 任务', '```'].join('\n')
  for (const id of ['block-quote', 'block-ulist', 'block-olist', 'block-task', 'block-hr'])
    assert.deepEqual(marksOf(id, src), [], id)
})

test('空文档与空行：各规则返回空数组', () => {
  for (const id of ['block-fence', 'block-quote', 'block-hr', 'block-task', 'block-ulist', 'block-olist']) {
    assert.deepEqual(spansOf(id, ''), [], id)
    assert.deepEqual(spansOf(id, '\n\n'), [], id)
  }
})

test('偏移：跨行时 span 的绝对偏移落在正确位置', () => {
  const src = 'a\n- b'
  const spans = spansOf('block-ulist', src)
  assert.deepEqual(spans.map(span => [span.from, span.to, span.className]), [
    [2, 5, 'md-li md-li-1'],
    [2, 3, 'md-li-mark'],
  ])
  assert.equal(src.slice(2, 3), '-')
})
