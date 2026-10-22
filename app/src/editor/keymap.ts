import type { ChangeSpec, EditorState, Line } from '@codemirror/state'
import type { Command, KeyBinding } from '@codemirror/view'
import { EditorSelection } from '@codemirror/state'

/**
 * Typora 对齐的 Markdown 快捷键。所有命令只改纯文本标记，不写 HTML、不替换正文。
 */

/** 选区覆盖到的真实行（去重、升序） */
function selectedLines(state: EditorState): Line[] {
  const lines = new Map<number, Line>()
  for (const range of state.selection.ranges) {
    const first = state.doc.lineAt(range.from).number
    const last = state.doc.lineAt(range.to).number
    for (let n = first; n <= last; n++)
      lines.set(n, state.doc.line(n))
  }
  return [...lines.values()]
}

/** 用标记包住选区；已经包住就脱掉。空选区插入占位词并选中，方便直接写 */
function toggleWrap(open: string, close: string, placeholder: string): Command {
  return (view) => {
    const { state } = view
    const tr = state.changeByRange((range) => {
      const inner = state.sliceDoc(range.from, range.to)
      const wrapped = inner.length >= open.length + close.length
        && inner.slice(0, open.length) === open
        && inner.slice(inner.length - close.length) === close
      if (wrapped) {
        const text = inner.slice(open.length, inner.length - close.length)
        return {
          changes: { from: range.from, to: range.to, insert: text },
          range: EditorSelection.range(range.from, range.from + text.length),
        }
      }
      const before = state.sliceDoc(Math.max(0, range.from - open.length), range.from)
      const after = state.sliceDoc(range.to, Math.min(state.doc.length, range.to + close.length))
      if (before === open && after === close) {
        return {
          changes: [
            { from: range.from - open.length, to: range.from },
            { from: range.to, to: range.to + close.length },
          ],
          range: EditorSelection.range(range.from - open.length, range.to - open.length),
        }
      }
      const text = inner || placeholder
      return {
        changes: { from: range.from, to: range.to, insert: open + text + close },
        range: EditorSelection.range(range.from + open.length, range.from + open.length + text.length),
      }
    })
    view.dispatch(tr)
    return true
  }
}

const toggleBold = toggleWrap('**', '**', '粗体')
const toggleItalic = toggleWrap('*', '*', '斜体')
const toggleInlineCode = toggleWrap('`', '`', '代码')

/** 行首标记（引用、列表）的开合。行首缩进原样保留 */
function toggleLinePrefix(prefix: string, pattern: RegExp): Command {
  return (view) => {
    const { state } = view
    const changes: ChangeSpec[] = []
    for (const line of selectedLines(state)) {
      const match = pattern.exec(line.text)
      if (match) {
        changes.push({ from: line.from, to: line.from + match[0].length })
        continue
      }
      const indent = /^[ \t]*/.exec(line.text)?.[0].length ?? 0
      changes.push({ from: line.from + indent, insert: prefix })
    }
    if (changes.length === 0)
      return false
    view.dispatch({ changes })
    return true
  }
}

const toggleQuote = toggleLinePrefix('> ', /^ {0,3}> ?/)
const toggleBulletList = toggleLinePrefix('- ', /^[ \t]*[-*+] /)
const toggleOrderedList = toggleLinePrefix('1. ', /^[ \t]*\d+\. /)

/** 标题：同级别再按一次退回正文，不同级别原地替换标记 */
function setHeading(level: number): Command {
  return (view) => {
    const { state } = view
    const marks = '#'.repeat(level)
    const changes: ChangeSpec[] = []
    for (const line of selectedLines(state)) {
      const heading = /^(#{1,6})(?:[ \t]+|$)/.exec(line.text)
      if (heading && heading[1].length === level) {
        changes.push({ from: line.from, to: line.from + heading[0].length })
      }
      else if (heading) {
        changes.push({ from: line.from, to: line.from + heading[1].length, insert: marks })
      }
      else {
        changes.push({ from: line.from, insert: `${marks} ` })
      }
    }
    if (changes.length === 0)
      return false
    view.dispatch({ changes })
    return true
  }
}

/** 代码块：选区每一行都包进围栏；已在围栏里就拆掉 */
const toggleCodeBlock: Command = (view) => {
  const { state } = view
  const tr = state.changeByRange((range) => {
    const first = state.doc.lineAt(range.from)
    const last = state.doc.lineAt(range.to)
    const fenced = first.number !== last.number
      && /^ {0,3}```/.test(first.text)
      && /^ {0,3}```[ \t]*$/.test(last.text)
    if (fenced) {
      const head = Math.min(state.doc.length, first.to + 1) - first.from
      return {
        changes: [
          { from: first.from, to: Math.min(state.doc.length, first.to + 1) },
          { from: last.from, to: Math.min(state.doc.length, last.to + 1) },
        ],
        range: EditorSelection.range(
          Math.max(first.from, range.from - head),
          Math.max(first.from, range.to - head),
        ),
      }
    }
    if (first.from === last.to) {
      const inner = state.sliceDoc(first.from, last.to)
      const start = first.from + 4 + (range.from - first.from)
      return {
        changes: { from: first.from, to: last.to, insert: `\`\`\`\n${inner}\n\`\`\`` },
        range: EditorSelection.range(start, start + (range.to - range.from)),
      }
    }
    return {
      changes: [
        { from: first.from, insert: '```\n' },
        { from: last.to, insert: '\n```' },
      ],
      range: EditorSelection.range(range.from + 4, range.to + 4),
    }
  })
  view.dispatch(tr)
  return true
}

/** 链接：有选区就用选区做文字，否则插入占位并选中文字 */
const insertLink: Command = (view) => {
  const { state } = view
  const tr = state.changeByRange((range) => {
    const selected = state.sliceDoc(range.from, range.to)
    const text = selected || '文字'
    return {
      changes: { from: range.from, to: range.to, insert: `[${text}](url)` },
      range: selected
        ? EditorSelection.range(range.from + text.length + 3, range.from + text.length + 6)
        : EditorSelection.range(range.from + 1, range.from + 1 + text.length),
    }
  })
  view.dispatch(tr)
  return true
}

export const markdownKeymap: readonly KeyBinding[] = [
  { key: 'Mod-b', run: toggleBold, preventDefault: true },
  { key: 'Mod-i', run: toggleItalic, preventDefault: true },
  { key: 'Mod-Shift-`', run: toggleInlineCode, preventDefault: true },
  { key: 'Mod-Shift-l', run: insertLink, preventDefault: true },
  { key: 'Mod-Shift-k', run: toggleCodeBlock, preventDefault: true },
  { key: 'Mod-Shift-q', run: toggleQuote, preventDefault: true },
  { key: 'Mod-Shift-u', run: toggleBulletList, preventDefault: true },
  { key: 'Mod-Shift-o', run: toggleOrderedList, preventDefault: true },
  { key: 'Mod-1', run: setHeading(1), preventDefault: true },
  { key: 'Mod-2', run: setHeading(2), preventDefault: true },
  { key: 'Mod-3', run: setHeading(3), preventDefault: true },
  { key: 'Mod-4', run: setHeading(4), preventDefault: true },
  { key: 'Mod-5', run: setHeading(5), preventDefault: true },
  { key: 'Mod-6', run: setHeading(6), preventDefault: true },
]
