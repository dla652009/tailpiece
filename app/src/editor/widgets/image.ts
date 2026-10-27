import type { Row, ScanContext, WidgetContext, WidgetRule, WidgetSpan } from '../decorate/types'

/**
 * 图片渲染：识别独占一行的 `![alt](url)`，换成 <img>。
 * 解析不出来就退回源码——绝不猜、绝不吞掉用户的原字符。
 *
 * 本文件刻意不引任何运行时依赖（含同目录模块），测试才能用 node 直跑。
 */

/** 围栏起点：最多 3 空格缩进 + 3 个以上反引号或波浪号 */
const FENCE = /^\s{0,3}(`{3,}|~{3,})/

/** 4 空格或 tab 开头 = 缩进代码块 */
const INDENTED_CODE = /^(?: {4}|\t)/

/** 标出哪些行处于围栏代码块内（围栏行本身也算）；只按可见行推演，不读全文 */
function fenceMask(rows: readonly Row[]): boolean[] {
  const mask: boolean[] = []
  let open: { char: string, size: number } | null = null
  for (const row of rows) {
    const match = FENCE.exec(row.text)
    if (open) {
      mask.push(true)
      if (match && match[1][0] === open.char && match[1].length >= open.size)
        open = null
      continue
    }
    if (match) {
      mask.push(true)
      open = { char: match[1][0], size: match[1].length }
      continue
    }
    mask.push(false)
  }
  return mask
}

/** 危险 scheme 不渲染（图片 src 不执行脚本，但没必要给坏路径机会） */
const UNSAFE_URL = /^\s*(?:javascript|vbscript|data:text\/html)/i

export interface ImageRef {
  alt: string
  url: string
}

/** 解析括号里的目标地址：支持 <…> 包裹、带空格与成对括号的常规写法 */
function parseDestination(raw: string): string | null {
  const inner = raw.trim()
  if (!inner)
    return null
  if (inner.startsWith('<')) {
    const end = inner.indexOf('>')
    if (end < 2)
      return null
    const url = inner.slice(1, end).trim()
    // `>` 之后还有东西就是 title 之类，暂不支持
    if (!url || inner.slice(end + 1).trim())
      return null
    return url
  }
  // 带引号说明是 title 形式，不渲染
  if (/["']/.test(inner))
    return null
  let url = ''
  let depth = 0
  for (let i = 0; i < inner.length; i++) {
    const char = inner[i]
    if (char === '\\' && i + 1 < inner.length) {
      url += inner[i + 1]
      i++
      continue
    }
    if (char === '(') {
      depth++
    }
    else if (char === ')') {
      if (depth === 0)
        return null
      depth--
    }
    url += char
  }
  return depth === 0 && url.trim() ? url.trim() : null
}

/** 整行（去首尾空白后）就是一个图片语法时返回解析结果 */
export function parseImageLine(text: string): ImageRef | null {
  const line = text.trim()
  if (!line || INDENTED_CODE.test(text))
    return null
  const match = /^!\[([^[\]]*)\]\((.+)\)$/.exec(line)
  if (!match)
    return null
  const url = parseDestination(match[2])
  if (!url || UNSAFE_URL.test(url))
    return null
  return { alt: match[1], url }
}

/**
 * 图片语法必须独占一行才会被渲染成图；混在段落里用户看到的是源码。
 * 插入点本来就在空行就原样，左边不是行首补 `\n`，右边不是行尾补 `\n`。
 * 粘贴落盘后用它规整 snippet，与上面的识别规则是同一份约定。
 */
export function ownLineSnippet(doc: string, pos: number, snippet: string): string {
  const head = pos > 0 && doc[pos - 1] !== '\n'
  const tail = pos < doc.length && doc[pos] !== '\n'
  return `${head ? '\n' : ''}${snippet}${tail ? '\n' : ''}`
}

/**
 * 图片地址解析器：markdown 里存的是相对路径，WebView 却按页面 origin 去取，
 * 所以真机上要换成 `tpimg://` 协议地址。由壳层注入，widget 自己不认识 Tauri。
 */
export type ImageSrcResolver = (url: string) => string

let resolveSrc: ImageSrcResolver = url => url

export function setImageSrcResolver(fn: ImageSrcResolver | null): void {
  resolveSrc = fn ?? (url => url)
}

function createImage(ref: ImageRef, ctx: WidgetContext): HTMLElement {
  const wrapper = document.createElement('div')
  // 块级部件的垂直间距必须用 padding：CM 用 rect 量高度，margin 不计入，
  // 写成 margin 会让部件之后每一行的坐标都偏（点不中、得点偏上）。
  wrapper.style.cssText = 'display:block; padding:0.6em 0; box-sizing:border-box; max-width:100%;'

  // 点图片 = 回到这行源码，换图改路径都走源码
  wrapper.addEventListener('mousedown', (event) => {
    event.preventDefault()
    // CM 在同一轮 mousedown 里会按坐标再设一次选区，等它设完再抢回来
    setTimeout(() => ctx.activate(ctx.from), 0)
  })

  const img = document.createElement('img')
  img.src = resolveSrc(ref.url)
  img.alt = ref.alt
  img.draggable = false
  img.loading = 'lazy'
  img.decoding = 'async'
  img.style.cssText = 'display:block; max-width:100%; height:auto; border:none;'
  img.addEventListener('error', () => {
    // 加载失败给文字占位，不要裂图
    const note = document.createElement('span')
    note.textContent = ref.alt ? `图片未载入：${ref.alt}` : '图片未载入'
    note.style.cssText = 'display:inline-block; padding:0.15em 0.5em; font-family:var(--font-sans); font-size:0.86em; color:var(--ink-faint); border:1px dashed var(--rule);'
    wrapper.replaceChildren(note)
  })
  wrapper.append(img)
  return wrapper
}

function toSpan(row: Row, ref: ImageRef): WidgetSpan {
  const lead = row.text.length - row.text.trimStart().length
  const tail = row.text.trimEnd().length
  return {
    from: row.from + lead,
    to: row.from + tail,
    create: ctx => createImage(ref, ctx),
  }
}

function scanImages(ctx: ScanContext): WidgetSpan[] {
  const { rows } = ctx
  const masked = fenceMask(rows)
  const spans: WidgetSpan[] = []
  for (let i = 0; i < rows.length; i++) {
    if (masked[i])
      continue
    const ref = parseImageLine(rows[i].text)
    if (ref)
      spans.push(toSpan(rows[i], ref))
  }
  return spans
}

export const imageWidgetRules: WidgetRule[] = [
  { id: 'image', scan: scanImages },
]
