import type { ExportOptions } from '../shared/contracts'

/**
 * 导出专用的自包含排版样式。
 *
 * 这份 CSS 会写进导出的 HTML，在别人的浏览器里打开时没有设计令牌可用，所以色值只能是字面量。
 * 色值与 `src/styles/tokens.css` 一一对应——**改设计令牌时记得同步这里**。
 * 只有这个文件允许出现色值字面量（print.css 走 var()/系统色）。
 */
const EXPORT_CSS = `:root { color-scheme: light; }
* { box-sizing: border-box; }
body {
  margin: 0;
  background: #fbfbf9;
  color: #17191c;
  font-family: "Source Serif 4", "Noto Serif SC", "Songti SC", Georgia, serif;
  font-size: 17px;
  line-height: 1.75;
  -webkit-font-smoothing: antialiased;
  print-color-adjust: exact;
}
.tp-doc { max-width: 48em; margin: 0 auto; padding: 3rem 2rem 5rem; }
.tp-doc > :first-child { margin-top: 0; }
h1, h2, h3, h4, h5, h6 {
  margin: 2.2em 0 0.8em;
  line-height: 1.35;
  font-weight: 600;
  letter-spacing: 0.01em;
  break-after: avoid;
}
h1 { margin-top: 1.4em; font-size: 1.9em; }
h2 { font-size: 1.5em; padding-bottom: 0.25em; border-bottom: 1px solid rgb(23 25 28 / 8%); }
h3 { font-size: 1.25em; }
h4 { font-size: 1.1em; }
h5 { font-size: 1em; }
h6 { font-size: 0.9em; color: #5c6166; }
p, ul, ol, dl, table, pre, blockquote, figure { margin: 0 0 1.1em; }
ul, ol { padding-left: 1.6em; }
li { margin: 0.25em 0; }
li > ul, li > ol { margin: 0.25em 0 0; }
a { color: #26415e; text-decoration: underline; text-underline-offset: 0.18em; }
strong { font-weight: 600; }
del { color: #8a9096; }
hr { height: 0; margin: 2.4em 0; border: 0; border-top: 1px solid rgb(23 25 28 / 8%); }
blockquote {
  margin-right: 0;
  margin-left: 0;
  padding: 0.1em 0 0.1em 1.1em;
  border-left: 3px solid rgb(23 25 28 / 18%);
  color: #5c6166;
}
blockquote > :last-child { margin-bottom: 0; }
code {
  padding: 0.12em 0.32em;
  border-radius: 2px;
  background: rgb(23 25 28 / 4.5%);
  font-family: "JetBrains Mono", "Cascadia Code", Consolas, monospace;
  font-size: 0.86em;
}
pre {
  padding: 0.9em 1.1em;
  border: 1px solid rgb(23 25 28 / 8%);
  border-radius: 3px;
  background: rgb(23 25 28 / 4.5%);
  overflow-x: auto;
  line-height: 1.6;
  break-inside: avoid;
}
pre code { padding: 0; background: none; font-size: 0.86em; }
table { width: 100%; border-collapse: collapse; font-size: 0.94em; break-inside: avoid; }
th, td {
  padding: 0.45em 0.7em;
  border: 1px solid rgb(23 25 28 / 8%);
  text-align: left;
  vertical-align: top;
}
th { background: rgb(23 25 28 / 4.5%); font-weight: 600; }
thead { display: table-header-group; }
img { display: block; max-width: 100%; height: auto; margin: 1.2em 0; break-inside: avoid; }
img + em { display: block; margin-top: -0.8em; color: #8a9096; font-size: 0.86em; text-align: center; }
input[type="checkbox"] { margin: 0 0.4em 0 0; }
li > input[type="checkbox"] { margin-left: -1.2em; }
@page { margin: 18mm 16mm; }
@media print {
  body { background: #fff; font-size: 11.5pt; }
  .tp-doc { max-width: none; padding: 0; }
  a { color: inherit; }
}
`

export interface RenderContext {
  /** 文档标题，写进 <title> */
  title: string
  /** 把文档里的图片地址换成 data: URL；拿不到返回 null（退回原路径） */
  resolveImage?: (url: string) => Promise<string | null>
}

/** hast 的最小子集：只用到元素、文本与 raw 三种节点，不额外引 @types/hast */
interface HastNode {
  type: string
  tagName?: string
  properties?: Record<string, unknown>
  children?: HastNode[]
  value?: string
}

/** mdast 的最小子集，只为了拆掉内嵌的原始 HTML */
interface MdNode {
  type: string
  children?: MdNode[]
}

/** 图片 src 不执行脚本，但导出文件可能被转发，危险 scheme 一律不写进去 */
const UNSAFE_URL = /^\s*(?:javascript|vbscript|data:text\/html)/i

const HTML_ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  '\'': '&#39;',
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, char => HTML_ESCAPES[char] ?? char)
}

/**
 * 拆掉 Markdown 里内嵌的原始 HTML（`<script>`、`<img onerror>` 这类）。
 * remark-rehype 默认也会丢，这里先拆一遍，保证「原文里的尖括号只以转义形式出现」。
 */
function stripRawHtml(node: MdNode): void {
  if (!node.children)
    return
  node.children = node.children.filter(child => child.type !== 'html')
  for (const child of node.children)
    stripRawHtml(child)
}

/** 按 opts.images 处理 hast 里的 <img>：none 删掉，base64 换 data: URL，relative 原样 */
async function rewriteImages(node: HastNode, opts: ExportOptions, ctx: RenderContext): Promise<void> {
  if (!node.children)
    return
  const kept: HastNode[] = []
  for (const child of node.children) {
    if (child.type === 'element' && child.tagName === 'img') {
      if (opts.images === 'none')
        continue
      if (opts.images === 'base64')
        await inlineImage(child, ctx)
      kept.push(child)
      continue
    }
    kept.push(child)
    await rewriteImages(child, opts, ctx)
  }
  node.children = kept
}

async function inlineImage(node: HastNode, ctx: RenderContext): Promise<void> {
  const src = node.properties?.src
  if (typeof src !== 'string' || !src || /^data:/i.test(src) || !ctx.resolveImage)
    return
  try {
    const data = await ctx.resolveImage(src)
    if (data && node.properties)
      node.properties.src = data
  }
  catch {
    // 读盘失败就退回原路径：导出不能因为一张图整份失败
  }
}

/** 链接与图片的危险 scheme 直接摘掉属性（保留节点本身） */
function sanitizeUrls(node: HastNode): void {
  if (node.properties) {
    for (const key of ['href', 'src']) {
      const value = node.properties[key]
      if (typeof value === 'string' && UNSAFE_URL.test(value))
        delete node.properties[key]
    }
  }
  if (node.children) {
    for (const child of node.children)
      sanitizeUrls(child)
  }
}

/**
 * Markdown → 自包含 HTML 文档。
 *
 * unified 管线（remark-parse → remark-gfm → remark-rehype → rehype-stringify）全部动态 import：
 * 导出是低频动作，不该把这几十 KB 塞进首包（性能预算见 docs/开发计划.md §7）。
 */
export async function renderHtml(
  markdown: string,
  opts: ExportOptions,
  ctx: RenderContext,
): Promise<string> {
  const [
    { unified },
    { default: remarkParse },
    { default: remarkGfm },
    { default: remarkRehype },
    { default: rehypeStringify },
  ] = await Promise.all([
    import('unified'),
    import('remark-parse'),
    import('remark-gfm'),
    import('remark-rehype'),
    import('rehype-stringify'),
  ])

  // 先 parse 再 run，是为了在 mdast → hast 之间改图片；不用插件就能保持纯函数、可直测
  const processor = unified().use(remarkParse).use(remarkGfm).use(remarkRehype)
  const mdast = processor.parse(markdown) as unknown as MdNode
  stripRawHtml(mdast)
  const hast = (await processor.run(mdast as never)) as unknown as HastNode
  await rewriteImages(hast, opts, ctx)
  sanitizeUrls(hast)

  // 必须留着 processor 调方法：stringify 内部会 `this.freeze()`，把方法摘出来 this 就丢了
  const printer = unified().use(rehypeStringify)
  const body = printer.stringify(hast as never)
  const style = opts.styled ? `<style>\n${EXPORT_CSS}</style>\n` : ''
  const title = escapeHtml(ctx.title.trim() || '未命名')

  return [
    '<!doctype html>',
    '<html lang="zh-CN">',
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<title>${title}</title>`,
    style,
    '</head>',
    '<body>',
    '<article class="tp-doc">',
    body,
    '</article>',
    '</body>',
    '</html>',
    '',
  ].join('\n')
}
