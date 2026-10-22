import type { EditorState } from '@codemirror/state'
import type { DecorationSet, EditorView, ViewUpdate } from '@codemirror/view'
import { StateEffect, StateField } from '@codemirror/state'
import { Decoration, ViewPlugin } from '@codemirror/view'
import { blockAround } from './headings'

/**
 * 专注模式：非当前块压到 33% 墨色，绝不隐藏——隐藏会让页面塌陷、让人丢失位置。
 * 用行装饰器实现的理由：块级透明度只能落在行上，且不改变文档内容。
 */
export const setFocusMode = StateEffect.define<boolean>()

export const focusMode = StateField.define<boolean>({
  create: () => false,
  update(value, tr) {
    for (const effect of tr.effects) {
      if (effect.is(setFocusMode))
        return effect.value
    }
    return value
  },
})

const faded = Decoration.line({ class: 'cm-block-faded' })

function buildDecorations(state: EditorState): DecorationSet {
  if (!state.field(focusMode))
    return Decoration.none
  const block = blockAround(state, state.selection.main.from)
  const first = state.doc.lineAt(block.from).number
  const last = state.doc.lineAt(block.to).number
  const ranges = []
  for (let n = 1; n <= state.doc.lines; n++) {
    if (n < first || n > last)
      ranges.push(faded.range(state.doc.line(n).from))
  }
  return Decoration.set(ranges, true)
}

export const focusDecorations = ViewPlugin.fromClass(class {
  decorations: DecorationSet

  constructor(view: EditorView) {
    this.decorations = buildDecorations(view.state)
  }

  update(update: ViewUpdate) {
    const touched = update.docChanged || update.selectionSet || update.transactions.some(tr => tr.effects.length > 0)
    if (touched)
      this.decorations = buildDecorations(update.state)
  }
}, {
  decorations: (plugin: { decorations: DecorationSet }) => plugin.decorations,
})
