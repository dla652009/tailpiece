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

/** 某个文档位置所在的可见行元素 */
function lineElement(view: EditorView, pos: number): HTMLElement | null {
  const node = view.domAtPos(pos).node
  const el = node.nodeType === Node.TEXT_NODE ? node.parentElement : node as HTMLElement | null
  return el?.closest<HTMLElement>('.cm-line') ?? null
}

/**
 * 折叠 / 展开的过渡：记下每行的屏幕顶部，改完再量一次，用 transform 把差值补上再滑回 0。
 *
 * 关键是用真实 DOM 的 `getBoundingClientRect()` 而不是 CM 的 `lineBlockAt`：
 * 折叠会连带换掉占位符高度，CM 的布局数字要等下一轮测量才准，
 * 拿旧数字做动画，中途再被重排一次就会抖——那就是上一版"弹一下"的来源。
 */
export function animateFold(view: EditorView, mutate: () => void) {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    mutate()
    return
  }
  const tops = new Map<number, number>()
  const collect = (target: Map<number, number>) => {
    for (const range of view.visibleRanges) {
      let pos = range.from
      for (;;) {
        const line = view.state.doc.lineAt(pos)
        const el = lineElement(view, line.from)
        if (el)
          target.set(line.number, el.getBoundingClientRect().top)
        if (line.to + 1 > range.to)
          break
        pos = line.to + 1
      }
    }
  }

  collect(tops)
  mutate()

  for (const range of view.visibleRanges) {
    let pos = range.from
    for (;;) {
      const line = view.state.doc.lineAt(pos)
      const before = tops.get(line.number)
      const el = lineElement(view, line.from)
      if (before !== undefined && el) {
        const delta = before - el.getBoundingClientRect().top
        if (delta !== 0) {
          el.animate(
            [{ transform: `translateY(${delta}px)` }, { transform: 'translateY(0)' }],
            { duration: 170, easing: 'cubic-bezier(.23, 1, .32, 1)' },
          )
        }
      }
      if (line.to + 1 > range.to)
        break
      pos = line.to + 1
    }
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
    el.contentEditable = 'false'
    el.tabIndex = 0
    el.setAttribute('role', 'button')
    el.setAttribute('aria-expanded', String(!this.folded))
    el.setAttribute('aria-label', this.folded ? '展开这一节' : '收起这一节')
    el.title = this.folded ? '展开这一节' : '收起这一节'
    // 一笔 chevron：两段 1.4px 描边，比实心三角轻，和页边刻度、尾花是同一种笔法
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    svg.setAttribute('viewBox', '0 0 12 12')
    svg.setAttribute('aria-hidden', 'true')
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path')
    path.setAttribute('d', 'M4.6 2.6 8.2 6l-3.6 3.4')
    path.setAttribute('fill', 'none')
    path.setAttribute('stroke', 'currentColor')
    path.setAttribute('stroke-width', '1.4')
    path.setAttribute('stroke-linecap', 'round')
    path.setAttribute('stroke-linejoin', 'round')
    svg.append(path)
    el.append(svg)
    // 别让点这里把光标拽到标题行上——点的是什么，就只发生什么
    el.addEventListener('mousedown', event => event.preventDefault())
    const toggle = (event: Event) => {
      event.preventDefault()
      event.stopPropagation()
      animateFold(view, () => toggleFoldAt(view, this.lineStart))
    }
    el.addEventListener('click', toggle)
    // 键盘：能 Tab 到、回车/空格能开合，和命令面板里那几条快捷键是一套语义
    el.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.stopPropagation()
        toggle(event)
      }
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
