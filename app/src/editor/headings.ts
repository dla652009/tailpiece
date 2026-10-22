import type { EditorState } from '@codemirror/state'
import type { HeadingInfo } from '../shared/contracts'
import { syntaxTree } from '@codemirror/language'

/** 一段真实文本的区间：段落、标题、代码块……它决定行号与专注模式下「当前块」的边界 */
export interface BlockRange {
  from: number
  to: number
}

const FENCE = /^ {0,3}(`{3,}|~{3,})/
const ATX = /^(#{1,6})(?:[ \t]+|$)/
const SETEXT = /^ {0,3}(=+|-+)[ \t]*$/
/** 语法树里可以作为「当前块」的节点；列表、引用这类容器不算，取最内层的段落 */
const BLOCK = /^(?:Paragraph|ATXHeading[1-6]|SetextHeading[12]|FencedCode|IndentedCode|Table|HTMLBlock)$/

/**
 * 标题列表。手扫真实行而不是走语法树：跳转目录只关心「这行是不是真标题」，
 * 而且必须跳过代码围栏里的 `# 注释`。
 */
export function collectHeadings(state: EditorState): HeadingInfo[] {
  const headings: HeadingInfo[] = []
  let n = 1
  while (n <= state.doc.lines) {
    const line = state.doc.line(n)
    const fence = FENCE.exec(line.text)
    if (fence) {
      const marker = fence[1][0]
      n++
      // 围栏内部一律跳过
      while (n <= state.doc.lines) {
        if (state.doc.line(n).text.trimStart().startsWith(marker.repeat(3)))
          break
        n++
      }
      n++
      continue
    }
    const atx = ATX.exec(line.text)
    if (atx) {
      const rest = line.text.slice(atx[0].length)
      const title = rest.replace(/[ \t]+#+[ \t]*$/, '').trim()
      headings.push({ text: title || '未命名标题', pos: line.from, line: n, level: atx[1].length })
      n++
      continue
    }
    if (n < state.doc.lines && line.text.trim()) {
      const under = SETEXT.exec(state.doc.line(n + 1).text)
      if (under) {
        headings.push({ text: line.text.trim(), pos: line.from, line: n, level: under[1][0] === '=' ? 1 : 2 })
        n += 2
        continue
      }
    }
    n++
  }
  return headings
}

/**
 * 光标所在的块。优先问语法树（能正确处理标题、围栏），拿不到就退回「空行切段」，
 * 保证专注模式与页边始终有确定的着力点，不会因为解析滞后而闪。
 */
export function blockAround(state: EditorState, pos: number): BlockRange {
  const start = syntaxTree(state).resolveInner(pos, -1)
  let node: typeof start | null = start
  for (let i = 0; i < 6 && node; i++) {
    if (BLOCK.test(node.name) && node.to > node.from)
      return { from: node.from, to: node.to }
    if (!node.parent || node.parent.name === 'Document')
      break
    node = node.parent
  }

  let line = state.doc.lineAt(pos)
  let from = line.from
  let to = line.to
  while (line.number > 1) {
    const prev = state.doc.line(line.number - 1)
    if (!prev.text.trim())
      break
    from = prev.from
    line = prev
  }
  line = state.doc.lineAt(pos)
  while (line.number < state.doc.lines) {
    const next = state.doc.line(line.number + 1)
    if (!next.text.trim())
      break
    to = next.to
    line = next
  }
  return { from, to }
}
