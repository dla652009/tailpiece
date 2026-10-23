import type { ExportOptions } from '../src/shared/contracts.ts'
import assert from 'node:assert/strict'
// 仓库没装 vitest，纯函数测试直接用 node 自带的 test runner 跑
// eslint-disable-next-line test/no-import-node-test
import test from 'node:test'
import { renderHtml } from '../src/export/html.ts'

const opts = (patch: Partial<ExportOptions> = {}): ExportOptions => ({ images: 'relative', styled: true, ...patch })

const ctx = (title = '测试文档') => ({ title })

test('renderHtml：输出完整 HTML 文档，带 charset 与标题', async () => {
  const html = await renderHtml('# 标题', opts(), ctx('我的文章'))
  assert.ok(html.startsWith('<!doctype html>'))
  assert.match(html, /<meta charset="utf-8">/)
  assert.match(html, /<title>我的文章<\/title>/)
  assert.match(html, /<html lang="zh-CN">/)
  assert.match(html, /<article class="tp-doc">/)
})

test('renderHtml：标题层级与段落', async () => {
  const html = await renderHtml('## 小节\n\n正文一段。', opts(), ctx())
  assert.match(html, /<h2>小节<\/h2>/)
  assert.match(html, /<p>正文一段。<\/p>/)
})

test('renderHtml：无序列表与有序列表', async () => {
  const html = await renderHtml('- 甲\n- 乙\n\n1. 一\n2. 二', opts(), ctx())
  assert.match(html, /<ul>\s*<li>甲<\/li>\s*<li>乙<\/li>\s*<\/ul>/)
  assert.match(html, /<ol>\s*<li>一<\/li>\s*<li>二<\/li>\s*<\/ol>/)
})

test('renderHtml：GFM 表格渲染成 table/thead/tbody', async () => {
  const html = await renderHtml('| 名 | 值 |\n| --- | --- |\n| a | 1 |', opts(), ctx())
  assert.match(html, /<table>/)
  assert.match(html, /<thead>/)
  assert.match(html, /<th>名<\/th>/)
  assert.match(html, /<td>a<\/td>/)
})

test('renderHtml：引用块', async () => {
  const html = await renderHtml('> 引一句', opts(), ctx())
  assert.match(html, /<blockquote>\s*<p>引一句<\/p>\s*<\/blockquote>/)
})

test('renderHtml：围栏代码块保留语言类并转义尖括号', async () => {
  const html = await renderHtml('```js\nconst a = "<script>"\n```', opts(), ctx())
  assert.match(html, /<pre><code class="language-js">/)
  // rehype-stringify 把 < 转成 &#x3C;，两种实体写法都算转义到位
  assert.match(html, /(&#x3C;script>|&lt;script&gt;)/)
  assert.ok(!html.includes('<script>'))
})

test('renderHtml：images=none 去掉图片', async () => {
  const html = await renderHtml('前文\n\n![猫](assets/a.png)\n\n后文', opts({ images: 'none' }), ctx())
  assert.ok(!html.includes('<img'))
  assert.ok(!html.includes('assets/a.png'))
  assert.match(html, /前文/)
})

test('renderHtml：images=base64 调 resolveImage 换成 data URL', async () => {
  const seen: string[] = []
  const html = await renderHtml('![猫](assets/a.png)', opts({ images: 'base64' }), {
    title: 't',
    resolveImage: async (url) => {
      seen.push(url)
      return 'data:image/png;base64,AAAA'
    },
  })
  assert.deepEqual(seen, ['assets/a.png'])
  assert.match(html, /src="data:image\/png;base64,AAAA"/)
})

test('renderHtml：images=base64 拿不到数据时退回原路径', async () => {
  const html = await renderHtml('![猫](assets/a.png)', opts({ images: 'base64' }), {
    title: 't',
    resolveImage: async () => null,
  })
  assert.match(html, /src="assets\/a.png"/)
})

test('renderHtml：images=relative 原样保留相对路径', async () => {
  const html = await renderHtml('![猫](assets/a.png)', opts(), ctx())
  assert.match(html, /src="assets\/a.png"/)
})

test('renderHtml：styled=false 不带 <style> 与导出配色', async () => {
  const html = await renderHtml('# 标题', opts({ styled: false }), ctx())
  assert.ok(!html.includes('<style>'))
  assert.ok(!html.includes('#fbfbf9'))
  assert.match(html, /<title>/)
})

test('renderHtml：正文里的裸 HTML 只以转义形式出现', async () => {
  const html = await renderHtml('一段 <script>alert(1)</script> 文字', opts(), ctx('<script>x</script>'))
  assert.ok(!html.includes('<script>'))
  assert.ok(html.includes('&lt;script&gt;'))
  assert.match(html, /<title>&lt;script&gt;x&lt;\/script&gt;<\/title>/)
})

test('renderHtml：javascript: 链接摘掉 href', async () => {
  const html = await renderHtml('[点我](javascript:alert(1))', opts(), ctx())
  assert.ok(!html.includes('javascript:'))
  assert.match(html, /<a>点我<\/a>/)
})
