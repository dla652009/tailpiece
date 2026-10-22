import type { EditorState } from '@codemirror/state'
import type { DecorationSet, EditorView, ViewUpdate } from '@codemirror/view'
import { RangeSetBuilder } from '@codemirror/state'
import { Decoration, ViewPlugin, WidgetType } from '@codemirror/view'
import { blockAround } from './headings'

/**
 * 页边行号，自绘。
 *
 * 签名交互：行号只在光标所在块浮现，其余时间整列不可见；软换行不产生额外行号，
 * 因为 widget 钉在真实行的行首；<640px 整列隐藏（见 theme / EditorPane 的媒体查询）。
 * 行号不参与排版：绝对定位在版心左侧的留白里，插删都不改变正文位置。
 */
class MarginNumber extends WidgetType {
  readonly lineNo: number

  constructor(lineNo: number) {
    super()
    this.lineNo = lineNo
  }

  eq(other: MarginNumber) {
    return other.lineNo === this.lineNo
  }

  toDOM() {
    const el = document.createElement('span')
    el.className = 'cm-margin-num'
    el.textContent = String(this.lineNo)
    el.contentEditable = 'false'
    el.setAttribute('aria-hidden', 'true')
    return el
  }
}

function buildDecorations(state: EditorState): DecorationSet {
  const block = blockAround(state, state.selection.main.from)
  const first = state.doc.lineAt(block.from).number
  const last = state.doc.lineAt(block.to).number
  const builder = new RangeSetBuilder<Decoration>()
  for (let n = first; n <= last; n++) {
    const line = state.doc.line(n)
    const widget = Decoration.widget({ widget: new MarginNumber(n), side: -1 })
    builder.add(line.from, line.from, widget)
  }
  return builder.finish()
}

export const marginNumbers = ViewPlugin.fromClass(class {
  decorations: DecorationSet

  constructor(view: EditorView) {
    this.decorations = buildDecorations(view.state)
  }

  update(update: ViewUpdate) {
    const touched = update.docChanged || update.selectionSet || update.viewportChanged
    if (touched)
      this.decorations = buildDecorations(update.state)
  }
}, {
  decorations: (plugin: { decorations: DecorationSet }) => plugin.decorations,
})
