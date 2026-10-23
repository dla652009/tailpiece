import type { EditorState, StateEffect } from '@codemirror/state'
import type { EditorView } from '@codemirror/view'
import type { BlockRange } from './headings'
import { codeFolding, foldedRanges, foldEffect, foldService, foldState, unfoldEffect } from '@codemirror/language'

/** 折叠区间：与 foldEffect / unfoldEffect 的载荷同形 */
interface FoldRange {
  from: number
  to: number
}

/**
 * 标题折叠：折的是「这一节」，不是这一行。
 *
 * 判定完全基于文本行（和 headings.ts 同一套正则），不走语法树——语法树在打字过程中
 * 会滞后一拍，折叠范围跟着抖一下反而不如稳定的行扫描。
 *
 * 折叠状态交给 `@codemirror/language` 的 foldState 保管：它已经在 StateField 里产出
 * 替换换行的装饰（这是唯一合法的路子，ViewPlugin 干这事会抛 RangeError，见 B-218）。
 */

const ATX = /^(#{1,6})(?:[ \t]+|$)/
const FENCE = /^ {0,3}(`{3,}|~{3,})/

export interface HeadingSection extends BlockRange {
  /** 标题级别 1–6 */
  level: number
  /** 标题行首偏移，折叠三角按它定位 */
  lineFrom: number
}

/** 同一份 doc 会被页边逐行问价，缓存一次扫描的结果 */
let memoDoc: EditorState['doc'] | null = null
let memo = new Map<number, HeadingSection | null>()

/** 标题所在的节：从标题行尾到「下一个同级或更高级标题」的前一行行尾 */
export function sectionOf(state: EditorState, lineStart: number): HeadingSection | null {
  if (memoDoc !== state.doc) {
    memoDoc = state.doc
    memo = new Map()
  }
  const hit = memo.get(lineStart)
  if (hit !== undefined)
    return hit
  const section = computeSection(state, lineStart)
  memo.set(lineStart, section)
  return section
}

function computeSection(state: EditorState, lineStart: number): HeadingSection | null {
  const line = state.doc.lineAt(lineStart)
  if (lineStart !== line.from)
    return null
  const atx = ATX.exec(line.text)
  if (!atx)
    return null
  const level = atx[1].length
  const total = state.doc.lines
  let number = line.number + 1
  while (number <= total) {
    const next = state.doc.line(number)
    // 围栏里的 `#` 不是标题：整段跳过，别让代码块里的注释提前截断这一节
    const fence = FENCE.exec(next.text)
    if (fence) {
      const marker = fence[1][0]
      number++
      while (number <= total && !state.doc.line(number).text.trimStart().startsWith(marker.repeat(3)))
        number++
      number++
      continue
    }
    const other = ATX.exec(next.text)
    if (other && other[1].length <= level) {
      const end = state.doc.line(number - 1).to
      return settle(state, line, line.to, end, level)
    }
    number++
  }
  return settle(state, line, line.to, state.doc.length, level)
}

/** 空节（下面只剩空行）不算可折叠：折起来只会少一行空白，反而让人以为内容丢了 */
function settle(state: EditorState, line: { from: number, to: number }, from: number, to: number, level: number): HeadingSection | null {
  if (to <= from)
    return null
  if (!state.sliceDoc(from, to).trim())
    return null
  return { from, to, level, lineFrom: line.from }
}

/** 折叠服务：给 foldCode / foldable 用 */
export const headingFoldService = foldService.of((state, lineStart) => {
  const section = sectionOf(state, lineStart)
  return section ? { from: section.from, to: section.to } : null
})

export function headingFolding() {
  return [codeFolding(), headingFoldService]
}

/** 这一行能不能折（页边据此决定画不画三角） */
export function foldableAt(state: EditorState, lineStart: number): boolean {
  return sectionOf(state, lineStart) !== null
}

/** 这一行的节当前是不是折着的 */
export function foldedAt(state: EditorState, lineStart: number): boolean {
  const section = sectionOf(state, lineStart)
  if (!section)
    return false
  let folded = false
  foldedRanges(state).between(section.from, section.to, (from) => {
    // 起点落在节内即视为折着（foldEffect 的区间与节一致）
    if (from >= section.from)
      folded = true
  })
  return folded
}

/** 切换某一行的折叠状态；返回切换后是不是折着的 */
export function toggleFoldAt(view: EditorView, lineStart: number): boolean {
  const section = sectionOf(view.state, lineStart)
  if (!section)
    return false
  const folded = foldedAt(view.state, lineStart)
  view.dispatch({
    effects: folded
      ? unfoldEffect.of({ from: section.from, to: section.to })
      : foldEffect.of({ from: section.from, to: section.to }),
  })
  return !folded
}

/** 折起全部可折的标题（命令面板用） */
export function foldAll(view: EditorView): boolean {
  const effects: StateEffect<FoldRange>[] = []
  const { doc } = view.state
  for (let number = 1; number <= doc.lines; number++) {
    const line = doc.line(number)
    const section = sectionOf(view.state, line.from)
    if (section && !foldedAt(view.state, line.from))
      effects.push(foldEffect.of({ from: section.from, to: section.to }))
  }
  if (effects.length === 0)
    return false
  view.dispatch({ effects })
  return true
}

/** 展开全部（连用户手动折的也一起） */
export function unfoldAll(view: EditorView): boolean {
  const effects: StateEffect<FoldRange>[] = []
  foldedRanges(view.state).between(0, view.state.doc.length, (from, to) => {
    effects.push(unfoldEffect.of({ from, to }))
  })
  if (effects.length === 0)
    return false
  view.dispatch({ effects })
  return true
}

/** 折着的区间列表：块级装饰层要据此跳过被藏起来的表格与代码块 */
export function foldedList(state: EditorState): BlockRange[] {
  const list: BlockRange[] = []
  foldedRanges(state).between(0, state.doc.length, (from, to) => {
    list.push({ from, to })
  })
  return list
}

/** 光标所在的标题行开合（快捷键入口；点在页边三角上是同一个动作） */
export function toggleFoldAtCursor(view: EditorView): boolean {
  const line = view.state.doc.lineAt(view.state.selection.main.head)
  if (!foldableAt(view.state, line.from))
    return false
  toggleFoldAt(view, line.from)
  return true
}

export { foldState }
