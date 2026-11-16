import type { EditorState, Extension, Range } from '@codemirror/state'
import type { DecorationSet, EditorView } from '@codemirror/view'
import type { ViewMode } from '../../shared/contracts'
import type { Row, ScanContext, WidgetRule, WidgetSpan } from './types'
import { foldedRanges, foldEffect, unfoldEffect } from '@codemirror/language'
import { StateEffect, StateField } from '@codemirror/state'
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
  /** 呈现方式；source 下整层不产出装饰，rendered 下永远不露出源码 */
  mode: ViewMode
}

/** 与内核的 setViewModeEffect 同步派发；块级层自己持有模式，才能区分「点进去」与「不该露」 */
export const setBlockModeEffect = StateEffect.define<ViewMode>()

const DEFAULT_MAX_LINES = 6000

class BlockWidget extends WidgetType {
  private readonly span: WidgetSpan
  /** 只有 follow 模式允许点进块内看源码；rendered 下点击什么都不做，免得光标落进看不见的区间 */
  private readonly interactive: boolean

  constructor(span: WidgetSpan, interactive: boolean) {
    super()
    this.span = span
    this.interactive = interactive
  }

  override get estimatedHeight(): number {
    return this.span.estimatedHeight ?? -1
  }

  override eq(other: BlockWidget): boolean {
    if (other.interactive !== this.interactive)
      return false
    // 有签名（表格）的部件连 to 一起比：正文一变就判不等，交给 updateDOM 就地刷新，
    // 撤销与外部改动都能自愈；CM 复用同一个 DOM 节点，contenteditable 焦点不丢
    if (this.span.signature !== undefined || other.span.signature !== undefined) {
      return other.span.from === this.span.from
        && other.span.to === this.span.to
        && other.span.signature === this.span.signature
    }
    return other.span.from === this.span.from && other.span.to === this.span.to
  }

  // 判等为假但 DOM 还能用时分到这条：部件自己刷新内容，返回 false 则重建
  override updateDOM(dom: HTMLElement, view: EditorView): boolean {
    return this.span.update?.(dom, view) ?? false
  }

  // 部件真被丢掉时（换文件、改了结构）让部件自己收尾——比如代码块挂在 body 上的语言列表
  override destroy(dom: HTMLElement): void {
    ;(dom as HTMLElement & { __cleanup?: () => void }).__cleanup?.()
  }

  override toDOM(view: EditorView): HTMLElement {
    const element = this.span.create({
      from: this.span.from,
      to: this.span.to,
      activate: (pos) => {
        if (!this.interactive)
          return
        const target = Math.min(typeof pos === 'number' ? pos : this.span.from, view.state.doc.length)
        view.dispatch({ selection: { anchor: target }, scrollIntoView: true })
        view.focus()
      },
      // 只做一次最小替换：不看选区、不 scrollIntoView，焦点留在部件自己的输入框上
      edit: (from, to, text) => {
        view.dispatch({ changes: { from, to, insert: text } })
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
  // 折起来的节里的表格/代码块不再产出部件：那段文本已经被替换掉了，
  // 再给它造一个 widget 既占内存，也可能因为区间超出可见范围而算错位置
  const folds: BlockRange[] = []
  foldedRanges(state).between(0, state.doc.length, (from, to) => {
    folds.push({ from, to })
  })
  // 块级层在文档层面扫描，拿不到视口也拿不到围栏信息；
  // 表格规则自己会避开围栏内的行，这里给个恒 false 的钩子满足契约。
  // docLength 必须给：规则靠它判断「行批是否覆盖到文档末尾」，
  // 缺了它未闭合的围栏会被当成「闭合点判不准」整块退回源码（行级灰底，B-234）。
  const context: ScanContext & { isFenced: (pos: number) => boolean } = {
    rows,
    docLength: state.doc.length,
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
      if (folds.some(fold => fold.from <= span.to && fold.to >= span.from))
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

/** 该模式下的有效 active：只有 follow 才允许「点进去露源码」 */
function effectiveActive(entries: readonly BlockEntry[], head: number, mode: ViewMode): number | null {
  return mode === 'follow' ? activeOf(entries, head) : null
}

function build(entries: readonly BlockEntry[], active: number | null, mode: ViewMode): Pick<BlockValue, 'decorations' | 'atomic'> {
  if (mode === 'source') {
    const empty = Decoration.none
    return { decorations: empty, atomic: empty }
  }
  const replacements: Range<Decoration>[] = []
  for (const entry of entries) {
    if (entry.from === active)
      continue
    const decoration = Decoration.replace({ widget: new BlockWidget(entry.span, mode === 'follow'), block: true })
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
      const mode: ViewMode = 'follow'
      return { ...build(entries, null, mode), entries, active: null, mode }
    },
    update(value, tr) {
      const head = tr.state.selection.main.head
      const modeEffect = tr.effects.find(effect => effect.is(setBlockModeEffect))
      const mode = modeEffect ? modeEffect.value : value.mode
      // 折叠会藏掉整段文本，藏在里面的表格/代码块要跟着撤掉，所以也算「重扫」
      const foldChanged = tr.effects.some(effect => effect.is(foldEffect) || effect.is(unfoldEffect))

      if (modeEffect || tr.docChanged || foldChanged) {
        const entries = scanBlocks(tr.state, rules, maxLines)
        const active = effectiveActive(entries, head, mode)
        return { ...build(entries, active, mode), entries, active, mode }
      }
      if (!tr.selection || mode !== 'follow')
        return mode === value.mode ? value : { ...value, ...build(value.entries, null, mode), active: null, mode }
      const active = activeOf(value.entries, head)
      if (active === value.active)
        return value
      return { ...build(value.entries, active, mode), entries: value.entries, active, mode }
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
