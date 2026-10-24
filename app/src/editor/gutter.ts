import type { DecorationSet, EditorView, ViewUpdate } from '@codemirror/view'
import { RangeSetBuilder } from '@codemirror/state'
import { Decoration, ViewPlugin, WidgetType } from '@codemirror/view'
import { foldableAt, foldedAt, toggleFoldAt } from './fold'
import { blockAround } from './headings'

/**
 * 页边，自绘。
 *
 * 两种记号共用左页边这一列，因为它们回答的是同一类问题——「我在文档的哪里」：
 * - 行号：只在光标所在块浮现，软换行不产生额外行号，<640px 整列隐藏。
 * - 折叠三角：只出现在标题行，平时 0.3 透明度，hover 压到 1；这一列同时是开合口，
 *   所以结构不需要侧栏。
 * 两者都不参与排版：绝对定位在版心左侧的留白里，插删都不改变正文位置。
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

class FoldMark extends WidgetType {
  readonly lineStart: number
  readonly folded: boolean

  constructor(lineStart: number, folded: boolean) {
    super()
    this.lineStart = lineStart
    this.folded = folded
  }

  eq(other: FoldMark) {
    return other.lineStart === this.lineStart && other.folded === this.folded
  }

  toDOM(view: EditorView) {
    const el = document.createElement('span')
    el.className = this.folded ? 'cm-fold-mark is-folded' : 'cm-fold-mark'
    // 三角用 CSS 画（border 拼），不依赖字体里有没有 ▸/▾——9px 的字形在 WebView2 里糊成一道横线
    el.textContent = ''
    el.contentEditable = 'false'
    el.setAttribute('role', 'button')
    el.setAttribute('aria-expanded', String(!this.folded))
    el.setAttribute('aria-label', this.folded ? '展开这一节' : '收起这一节')
    el.title = this.folded ? '展开这一节' : '收起这一节'
    // 别让点三角把光标拽到标题行上——点的是什么，就只发生什么
    el.addEventListener('mousedown', event => event.preventDefault())
    el.addEventListener('click', (event) => {
      event.preventDefault()
      event.stopPropagation()
      toggleFoldAt(view, this.lineStart)
    })
    return el
  }
}

function buildDecorations(view: EditorView): DecorationSet {
  const state = view.state
  const block = blockAround(state, state.selection.main.from)
  const builder = new RangeSetBuilder<Decoration>()
  for (const { from, to } of view.visibleRanges) {
    let line = state.doc.lineAt(from)
    for (;;) {
      if (foldableAt(state, line.from)) {
        const folded = foldedAt(state, line.from)
        builder.add(line.from, line.from, Decoration.widget({ widget: new FoldMark(line.from, folded), side: -1 }))
      }
      else if (line.from >= block.from && line.to <= block.to) {
        builder.add(line.from, line.from, Decoration.widget({ widget: new MarginNumber(line.number), side: -1 }))
      }
      if (line.number >= state.doc.lines || line.to + 1 > to)
        break
      line = state.doc.line(line.number + 1)
    }
  }
  return builder.finish()
}

export const marginNumbers = ViewPlugin.fromClass(class {
  decorations: DecorationSet

  constructor(view: EditorView) {
    this.decorations = buildDecorations(view)
  }

  update(update: ViewUpdate) {
    // 折叠是 effect 改的状态，doc/selection/viewport 三个标志都捕捉不到，得看 transactions
    const touched = update.docChanged
      || update.selectionSet
      || update.viewportChanged
      || update.transactions.some(tr => tr.effects.length > 0)
    if (touched)
      this.decorations = buildDecorations(update.view)
  }
}, {
  decorations: (plugin: { decorations: DecorationSet }) => plugin.decorations,
})
