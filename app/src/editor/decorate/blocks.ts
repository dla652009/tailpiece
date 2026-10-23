import type { EditorState, Extension, Range } from '@codemirror/state'
import type { DecorationSet, EditorView } from '@codemirror/view'
import type { Row, ScanContext, WidgetRule, WidgetSpan } from './types'
import { StateField } from '@codemirror/state'
import { Decoration, EditorView as EditorViewApi, WidgetType } from '@codemirror/view'

/**
 * 块级装饰层：接管所有「会吃掉换行」的部件（目前是表格）。
 *
 * 为什么必须单独一层：CM6 把装饰分两类——放在 facet 里的**直值**可以改纵向布局；
 * 而 `view => set` 这种**函数式**装饰（`ViewPlugin.fromClass(..., { decorations })` 就是）
 * 在新视口算完之后才产出，明令禁止块级部件、禁止替换换行。违反时抛 RangeError，
 * 异常发生在 view 更新途中，表现是**整篇白屏**（B-218）。
 *
 * 代价：StateField 看不到视口，只能为整篇文档算一遍，所以加了行数闸门；
 * 超过闸门就不做块级渲染（退回源码），宁可少渲染也不卡输入。
 */

export interface BlockLayerOptions {
  rules: readonly WidgetRule[]
  /** 文档行数超过这个值就不做块级渲染（整篇扫描的兜底闸门） */
  maxLines?: number
}

export interface BlockRange {
  from: number
  to: number
}

export interface BlockLayer {
  field: StateField<BlockValue>
  extension: Extension
  /** 当前被块级部件占住的区间，内核据此避让（行内装饰不许压上去） */
  ranges: (state: EditorState) => readonly BlockRange[]
}

interface BlockEntry extends BlockRange {
  span: WidgetSpan
}

export interface BlockValue {
  decorations: DecorationSet
  atomic: DecorationSet
  entries: readonly BlockEntry[]
  /** 正在被编辑的块（该块露出源码），null 表示全部渲染 */
  active: number | null
}

const DEFAULT_MAX_LINES = 6000

class BlockWidget extends WidgetType {
  private readonly span: WidgetSpan

  constructor(span: WidgetSpan) {
    super()
    this.span = span
  }

  override get estimatedHeight(): number {
    return this.span.estimatedHeight ?? -1
  }

  override eq(other: BlockWidget): boolean {
    return other.span.from === this.span.from && other.span.to === this.span.to
  }

  override toDOM(view: EditorView): HTMLElement {
    const element = this.span.create({
      from: this.span.from,
      to: this.span.to,
      activate: (pos) => {
        const target = Math.min(typeof pos === 'number' ? pos : this.span.from, view.state.doc.length)
        view.dispatch({ selection: { anchor: target }, scrollIntoView: true })
        view.focus()
      },
    })
    element.classList.add('cm-decorate-block')
    return element
  }

  // 部件自己处理点击，CodeMirror 不要往区间里塞光标
  override ignoreEvent(): boolean {
    return true
  }
}

/** 整篇文档的行视图；块级层没有视口信息，只能给全文 */
function docRows(state: EditorState): Row[] {
  const rows: Row[] = []
  const { doc } = state
  for (let number = 1; number <= doc.lines; number++) {
    const line = doc.line(number)
    rows.push({ from: line.from, text: line.text })
  }
  return rows
}

function scanBlocks(state: EditorState, rules: readonly WidgetRule[], maxLines: number): BlockEntry[] {
  if (state.doc.lines === 0 || state.doc.lines > maxLines)
    return []
  const rows = docRows(state)
  // 块级层在文档层面扫描，拿不到视口也拿不到围栏信息；
  // 表格规则自己会避开围栏内的行，这里给个恒 false 的钩子满足契约
  const context: ScanContext & { isFenced: (pos: number) => boolean } = {
    rows,
    isFenced: () => false,
  }
  const entries: BlockEntry[] = []
  for (const rule of rules) {
    for (const span of rule.scan(context)) {
      if (span.to <= span.from || span.to > state.doc.length)
        continue
      // 只接管跨行部件；单行部件（图片）留给 ViewPlugin，它能看到视口
      if (state.doc.lineAt(span.from).to >= span.to)
        continue
      entries.push({ from: span.from, to: span.to, span })
    }
  }
  return entries.sort((a, b) => a.from - b.from || a.to - b.to)
}

function activeOf(entries: readonly BlockEntry[], head: number): number | null {
  for (const entry of entries) {
    if (head >= entry.from && head <= entry.to)
      return entry.from
  }
  return null
}

function build(entries: readonly BlockEntry[], active: number | null): Pick<BlockValue, 'decorations' | 'atomic'> {
  const replacements: Range<Decoration>[] = []
  for (const entry of entries) {
    if (entry.from === active)
      continue
    const decoration = Decoration.replace({ widget: new BlockWidget(entry.span), block: true })
    replacements.push(decoration.range(entry.from, entry.to))
  }
  const set = Decoration.set(replacements, true)
  return { decorations: set, atomic: set }
}

export function createBlockLayer(options: BlockLayerOptions): BlockLayer {
  const rules = options.rules
  const maxLines = options.maxLines ?? DEFAULT_MAX_LINES

  const field = StateField.define<BlockValue>({
    create(state) {
      const entries = scanBlocks(state, rules, maxLines)
      return { ...build(entries, null), entries, active: null }
    },
    update(value, tr) {
      const head = tr.state.selection.main.head
      if (tr.docChanged) {
        const entries = scanBlocks(tr.state, rules, maxLines)
        const active = activeOf(entries, head)
        return { ...build(entries, active), entries, active }
      }
      if (!tr.selection)
        return value
      const active = activeOf(value.entries, head)
      if (active === value.active)
        return value
      return { ...build(value.entries, active), entries: value.entries, active }
    },
    provide: self => EditorViewApi.decorations.from(self, value => value.decorations),
  })

  const extension: Extension = [
    field,
    EditorViewApi.atomicRanges.of(view => view.state.field(field).atomic),
  ]

  return {
    field,
    extension,
    ranges: state => state.field(field).entries,
  }
}
