import assert from 'node:assert/strict'
// 仓库没装 vitest，纯函数测试直接用 node 自带的 test runner 跑
// eslint-disable-next-line test/no-import-node-test
import test from 'node:test'
import { parseInline } from '../src/editor/widgets/inline-md.ts'

test('parseInline：粗 / 斜 / 行内码 / 删除线 / 链接五种标记', () => {
  assert.deepEqual(parseInline('**粗**'), [{ kind: 'strong', text: '粗' }])
  assert.deepEqual(parseInline('__粗__'), [{ kind: 'strong', text: '粗' }])
  assert.deepEqual(parseInline('*斜*'), [{ kind: 'em', text: '斜' }])
  assert.deepEqual(parseInline('_斜_'), [{ kind: 'em', text: '斜' }])
  assert.deepEqual(parseInline('`码`'), [{ kind: 'code', text: '码' }])
  assert.deepEqual(parseInline('~~删~~'), [{ kind: 'del', text: '删' }])
  assert.deepEqual(parseInline('[文](http://x)'), [{ kind: 'link', text: '文', href: 'http://x' }])
})

test('parseInline：一句话里混着几种标记，按出现顺序切段', () => {
  assert.deepEqual(parseInline('**a** 和 `b` 与 [c](http://x)'), [
    { kind: 'strong', text: 'a' },
    { kind: 'text', text: ' 和 ' },
    { kind: 'code', text: 'b' },
    { kind: 'text', text: ' 与 ' },
    { kind: 'link', text: 'c', href: 'http://x' },
  ])
})

test('parseInline：反斜杠转义，标记当普通字符', () => {
  assert.deepEqual(parseInline('\\*not em\\*'), [{ kind: 'text', text: '*not em*' }])
  // 表格源码里管道写成 \\|，渲染时还原成一根竖线，不能丢
  assert.deepEqual(parseInline('a \\| b'), [{ kind: 'text', text: 'a | b' }])
})

test('parseInline：空标记与未闭合标记原样当文本', () => {
  assert.deepEqual(parseInline('****'), [{ kind: 'text', text: '****' }])
  assert.deepEqual(parseInline('[]()'), [{ kind: 'text', text: '[]()' }])
  assert.deepEqual(parseInline('**abc'), [{ kind: 'text', text: '**abc' }])
  assert.deepEqual(parseInline('`abc'), [{ kind: 'text', text: '`abc' }])
  assert.deepEqual(parseInline('[文](http://x'), [{ kind: 'text', text: '[文](http://x' }])
})

test('parseInline：只做一层，不递归（粗体里的反引号就是字面量）', () => {
  assert.deepEqual(parseInline('**粗 `码`**'), [{ kind: 'strong', text: '粗 `码`' }])
})

test('parseInline：链接地址原样保留，不做协议过滤', () => {
  assert.deepEqual(parseInline('[文档](https://a.b/?q=1&r=2)'), [
    { kind: 'link', text: '文档', href: 'https://a.b/?q=1&r=2' },
  ])
  // 过滤器在渲染层：这里只负责把原文取出来
  assert.deepEqual(parseInline('[x](ftp://a)'), [{ kind: 'link', text: 'x', href: 'ftp://a' }])
})

test('parseInline：纯文本不产生多余节点', () => {
  assert.deepEqual(parseInline('苹果 3 甜'), [{ kind: 'text', text: '苹果 3 甜' }])
  assert.deepEqual(parseInline(''), [])
})
