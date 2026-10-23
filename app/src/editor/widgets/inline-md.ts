/**
 * 单元格里的行内 markdown：**粗** / *斜* / `码` / ~~删~~ / [文字](url)。
 * 只做一层，不递归——渲染是"看着像排版"，不是解析器。
 * 文档里永远是源码，这一层只负责"把看得懂的标成样式"。
 */

export type InlineNode
  = | { kind: 'text', text: string }
    | { kind: 'strong' | 'em' | 'del' | 'code', text: string }
    | { kind: 'link', text: string, href: string }

interface Hit {
  node: InlineNode
  end: number
}

/** 空单元格的占位：零宽字符，撑住命中的那一点面积 */
const EMPTY_CELL_MARK = '\u200B'

/** 行内源码 → 节点序列。认不出的原样当文本，绝不吞字符 */
export function parseInline(source: string): InlineNode[] {
  const nodes: InlineNode[] = []
  let buffer = ''
  const flush = () => {
    if (!buffer)
      return
    nodes.push({ kind: 'text', text: buffer })
    buffer = ''
  }

  let i = 0
  while (i < source.length) {
    // 反斜杠转义：\* 就是一个星号，不参与配对
    if (source[i] === '\\' && i + 1 < source.length) {
      buffer += source[i + 1]
      i += 2
      continue
    }
    const hit = matchAt(source, i)
    if (hit) {
      flush()
      nodes.push(hit.node)
      i = hit.end
      continue
    }
    buffer += source[i]
    i += 1
  }
  flush()
  return nodes
}

/** 在这一位能不能起一个标记；能就给出节点和吃掉的长度 */
function matchAt(source: string, i: number): Hit | null {
  // 行内码最先认：码里的标记都是字面量
  if (source[i] === '`') {
    const close = source.indexOf('`', i + 1)
    if (close > i + 1)
      return { node: { kind: 'code', text: source.slice(i + 1, close) }, end: close + 1 }
    return null
  }
  const pair = delimited(source, i, '~~')
    ?? delimited(source, i, '**')
    ?? delimited(source, i, '__')
    ?? delimited(source, i, '*')
    ?? delimited(source, i, '_')
  if (pair)
    return pair
  if (source[i] === '[')
    return linkAt(source, i)
  return null
}

/** 成对标记取最近一次闭合；内容为空（`****`）就当普通文本，不能让标记消失 */
function delimited(source: string, i: number, marker: string): Hit | null {
  if (!source.startsWith(marker, i))
    return null
  const start = i + marker.length
  const close = source.indexOf(marker, start)
  if (close <= start)
    return null
  const kind = marker === '~~' ? 'del' : marker.length === 2 ? 'strong' : 'em'
  return { node: { kind, text: source.slice(start, close) }, end: close + marker.length }
}

/** [文字](url)：url 原样取出，不做协议过滤——渲染层负责不点开它 */
function linkAt(source: string, i: number): Hit | null {
  const match = /^\[([^\]\n]*)\]\(([^)\n]*)\)/.exec(source.slice(i))
  if (!match || !match[1])
    return null
  return {
    node: { kind: 'link', text: match[1], href: match[2] },
    end: i + match[0].length,
  }
}

/**
 * 把节点画进格子。只用 createElement / createTextNode，绝不拼 innerHTML：
 * 文档内容是不可信输入。链接不设 href，地址只留在 data-href 上（点了不该跳走）。
 */
export function paintInline(el: HTMLElement, nodes: readonly InlineNode[]): void {
  el.textContent = ''
  if (nodes.length === 0) {
    // 空单元格不能塌成一条看不见的细条
    el.append(document.createTextNode(EMPTY_CELL_MARK))
    return
  }
  for (const node of nodes) {
    if (node.kind === 'text') {
      el.append(document.createTextNode(node.text))
      continue
    }
    if (node.kind === 'link') {
      const anchor = document.createElement('a')
      anchor.className = 'tp-md-link'
      anchor.dataset.href = node.href
      anchor.append(document.createTextNode(node.text))
      el.append(anchor)
      continue
    }
    const chip = document.createElement(node.kind === 'code' ? 'code' : node.kind)
    chip.append(document.createTextNode(node.text))
    el.append(chip)
  }
}
