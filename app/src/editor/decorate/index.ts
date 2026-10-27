import type { EditorState, Extension, Range } from '@codemirror/state'
import type { DecorationSet, ViewUpdate } from '@codemirror/view'
import type { ViewMode } from '../../shared/contracts'
import type { Row, ScanContext, Span, SpanRule, WidgetRule, WidgetSpan } from './types'
import { syntaxTree } from '@codemirror/language'
import { StateEffect } from '@codemirror/state'
import { Decoration, EditorView, ViewPlugin, WidgetType } from '@codemirror/view'
import { decoratorTheme } from './style'

/**
 * 装饰器内核：只扫可见行，把规则产出的区间变成 Decoration。
 *
 * 三条硬约束（来自 SPIKE）：
 * 1. 只扫 view.visibleRanges 覆盖的行——全文重算是视口的 400 倍以上；
 * 2. hide 区间与 widget 区间同时进 atomicRanges，被藏的 marker 光标停不进去；
 * 3. 光标/选区所在的行「不藏」，只重排装饰、不重跑规则（relight）。
 *
 * 跨轨约定（types.ts 冻结，只能加内核级的约定）：
 * - Span.className 里 `md-url:<encodeURIComponent(url)>` 会被摘出来变成 title 属性，
 *   其余 token 照旧作为 class。链接靠这个把 url 挂到 title 上。
 * - ScanContext 在运行时还会带上 `isFenced(pos)`，行内规则用它判断代码围栏；
 *   契约类型保持原样，规则侧可自行收窄读取。
 *
 * 呈现模式（ViewMode）只影响「生成装饰」这一步：
 * - follow：光标所在行露出源码（行级激活，默认）；
 * - rendered：全部渲染，光标进去也不露；
 * - source：一条装饰都不出，连规则都不扫。
 * 切换走 StateEffect（setViewModeEffect），不重建 EditorState、不动撤销栈。
 */

/**
 * 切换呈现模式的效果。用插件内部字段而不是 Compartment：
 * Compartment reconfigure 会重建扩展数组，顺手清掉 viewport 缓存与 atomicRanges 快照。
 */
export const setViewModeEffect = StateEffect.define<ViewMode>()

/**
 * 内容没变、但装饰必须重画（例如图片基址跟着文档路径换了）。
 * 与 setViewModeEffect 一样只改插件状态，不重建 EditorState。
 */
export const refreshDecorationsEffect = StateEffect.define<null>()

export interface DecoratorMetrics {
  /** 规则全量扫描次数（换行 / 换视口 / 换文档） */
  builds: number
  /** 只按光标重排的次数（复用上次扫描结果，不跑规则） */
  relights: number
  /** 最近一次全量构建耗时（ms） */
  lastBuildMs: number
  /** 最近一次构建产出的 marker 数（hide + style + widget） */
  markers: number
  /** 最近一次构建覆盖的可见行数 */
  visibleLines: number
  /** 当前呈现模式（排查用） */
  mode: ViewMode
}

declare global {
  interface Window {
    __tailpieceMetrics?: DecoratorMetrics
  }
}

const metrics: DecoratorMetrics = { mode: 'follow', builds: 0, relights: 0, lastBuildMs: 0, markers: 0, visibleLines: 0 }

export function decoratorMetrics(): Readonly<DecoratorMetrics> {
  return metrics
}

export interface DecoratorConfig {
  spans?: readonly SpanRule[]
  widgets?: readonly WidgetRule[]
  /** 初始呈现模式；之后用 setViewModeEffect 切换。缺省 follow */
  mode?: ViewMode
  /**
   * 块级部件占住的区间（见 blocks.ts）。这些区间内不再产出行内装饰：
   * 块级 replace 已经把整段替换掉了，里面的 mark 既画不出来，也会和它抢区间。
   */
  blockRanges?: (state: EditorState) => readonly { from: number, to: number }[]
}

interface LineInterval {
  from: number
  to: number
}

interface Entry {
  from: number
  to: number
  fromLine: number
  toLine: number
}

interface SpanEntry extends Entry {
  span: Span
}

interface WidgetEntry extends Entry {
  span: WidgetSpan
}

interface Snapshot {
  spans: SpanEntry[]
  widgets: WidgetEntry[]
  lines: SpanEntry[]
}

/** 解析 className：抽出 md-url:<encoded> 转 title，其余保留为 class */
export function parseClassName(raw?: string): { classes: string, title?: string } {
  if (!raw)
    return { classes: '' }
  const kept: string[] = []
  let title: string | undefined
  for (const token of raw.split(/\s+/)) {
    if (!token)
      continue
    if (token.startsWith('md-url:')) {
      try {
        title = decodeURIComponent(token.slice('md-url:'.length))
      }
      catch {
        kept.push(token)
      }
      continue
    }
    kept.push(token)
  }
  return { classes: kept.join(' '), title }
}

/** 部件：替换区间，点击默认回到源码（activate 由内核实现） */
class SpanWidget extends WidgetType {
  readonly span: WidgetSpan

  constructor(span: WidgetSpan) {
    super()
    this.span = span
  }

  override eq(other: WidgetType): boolean {
    // signature 必须参与判等：勾选框这类部件区间长度不变、只有内容变了（`[ ]`→`[x]`），
    // 不看签名就会复用旧 DOM，界面停在原状态
    return other instanceof SpanWidget
      && other.span.create === this.span.create
      && other.span.from === this.span.from
      && other.span.to === this.span.to
      && other.span.signature === this.span.signature
  }

  override get estimatedHeight(): number {
    return this.span.estimatedHeight ?? -1
  }

  override toDOM(view: EditorView): HTMLElement {
    const { from, to } = this.span
    const activate = (pos?: number): void => {
      const anchor = Math.max(0, Math.min(view.state.doc.length, pos ?? from))
      view.dispatch({ selection: { anchor }, scrollIntoView: true, userEvent: 'select' })
      view.focus()
    }
    // 最小替换，不碰选区：勾选框这类部件点一下只改文档，光标不该跟着跳
    const edit = (editFrom: number, editTo: number, text: string): void => {
      view.dispatch({ changes: { from: editFrom, to: editTo, insert: text } })
    }
    const element = this.span.create({ from, to, activate, edit })
    element.classList.add('cm-decorate-widget')
    return element
  }

  // 部件自己处理点击，CodeMirror 不要往区间里塞光标
  override ignoreEvent(): boolean {
    return true
  }
}

/** 可见行：只取 view.visibleRanges 覆盖到的行，去重后按文档顺序返回 */
function visibleRows(state: EditorState, ranges: readonly { from: number, to: number }[]): Row[] {
  const rows: Row[] = []
  const seen = new Set<number>()
  const doc = state.doc
  for (const range of ranges) {
    const first = doc.lineAt(range.from).number
    const last = doc.lineAt(Math.min(range.to, doc.length)).number
    for (let number = first; number <= last; number++) {
      if (seen.has(number))
        continue
      seen.add(number)
      const line = doc.line(number)
      rows.push({ from: line.from, text: line.text })
    }
  }
  return rows
}

/** 光标/选区覆盖到的行区间（行号区间，通常 1~2 段） */
function activeLineIntervals(state: EditorState): LineInterval[] {
  const intervals: LineInterval[] = []
  for (const range of state.selection.ranges) {
    intervals.push({
      from: state.doc.lineAt(range.from).number,
      to: state.doc.lineAt(range.to).number,
    })
  }
  return intervals
}

function touchesActive(active: readonly LineInterval[], fromLine: number, toLine: number): boolean {
  for (const item of active) {
    if (fromLine <= item.to && toLine >= item.from)
      return true
  }
  return false
}

/** 用 Markdown 语法树判断是否在围栏/缩进代码块内；SyntaxNode 由语法树 API 推导，免装 @lezer/common */
type SyntaxNode = ReturnType<ReturnType<typeof syntaxTree>['resolveInner']>
function inFence(state: EditorState, pos: number): boolean {
  let node: SyntaxNode | null = syntaxTree(state).resolveInner(pos, -1)
  for (let depth = 0; node && depth < 12; depth++) {
    if (node.name === 'FencedCode' || node.name === 'CodeBlock')
      return true
    node = node.parent
  }
  return false
}

function overlaps(lastTo: number, from: number): boolean {
  return from < lastTo
}

function inReplaced(replaced: readonly LineInterval[], from: number, to: number): boolean {
  for (const item of replaced) {
    if (from < item.to && to > item.from)
      return true
  }
  return false
}

/** 整段都被替换掉了才算「彻底看不见」；只压到一半的 style 要留着 */
function fullyReplaced(replaced: readonly LineInterval[], from: number, to: number): boolean {
  for (const item of replaced) {
    if (item.from <= from && item.to >= to)
      return true
  }
  return false
}

export function createDecoratorExtension(config: DecoratorConfig = {}): Extension {
  const spanRules = config.spans ?? []
  const widgetRules = config.widgets ?? []
  const initialMode: ViewMode = config.mode ?? 'follow'
  const hideDeco = Decoration.replace({})

  class DecoratorState {
    decorations: DecorationSet = Decoration.none
    atomic: DecorationSet = Decoration.none
    mode: ViewMode = initialMode
    private snapshot: Snapshot | null = null

    constructor(view: EditorView) {
      this.rebuild(view)
    }

    update(update: ViewUpdate): void {
      let modeChanged = false
      let refresh = false
      for (const tr of update.transactions) {
        for (const effect of tr.effects) {
          if (effect.is(refreshDecorationsEffect)) {
            refresh = true
            continue
          }
          if (!effect.is(setViewModeEffect) || effect.value === this.mode)
            continue
          this.mode = effect.value
          modeChanged = true
        }
      }
      // 换模式立刻按当前可见行重算：source 走空集短路，其余走正常扫描
      if (refresh || modeChanged || update.docChanged || update.viewportChanged || !this.snapshot)
        this.rebuild(update.view)
      else if (update.selectionSet && this.mode === 'follow')
        // rendered 下光标不影响任何装饰，source 下 snapshot 为空，都不必重排
        this.relight(update.state)
    }

    /** 全量：扫规则 → 记下区间与所在行 → 重排 */
    private rebuild(view: EditorView): void {
      metrics.mode = this.mode
      // 源码态：不扫规则、不产装饰（decorations 与 atomicRanges 同时空旷），几乎零成本
      if (this.mode === 'source') {
        this.snapshot = null
        this.decorations = Decoration.none
        this.atomic = Decoration.none
        metrics.markers = 0
        metrics.visibleLines = 0
        if (typeof window !== 'undefined')
          window.__tailpieceMetrics = metrics
        return
      }

      const started = performance.now()
      const state = view.state
      const rows = visibleRows(state, view.visibleRanges)
      const scanContext: ScanContext & { isFenced: (pos: number) => boolean } = {
        rows,
        docLength: state.doc.length,
        isFenced: pos => inFence(state, pos),
      }

      const spans: SpanEntry[] = []
      const lines: SpanEntry[] = []
      for (const rule of spanRules) {
        for (const span of rule.scan(scanContext)) {
          if (span.kind === 'line') {
            const entry = this.measureLine(state, span)
            if (entry)
              lines.push({ ...entry, span })
            continue
          }
          const entry = this.measure(state, span)
          if (entry)
            spans.push({ ...entry, span })
        }
      }

      const widgets: WidgetEntry[] = []
      for (const rule of widgetRules) {
        for (const span of rule.scan(scanContext)) {
          const entry = this.measure(state, span)
          if (entry)
            widgets.push({ ...entry, span })
        }
      }

      // 块级部件（表格）已经把整段换成 DOM，里面的行内装饰既看不见也会撞区间，一律避开
      const blocked = config.blockRanges ? config.blockRanges(state) : []
      if (blocked.length > 0) {
        this.snapshot = {
          spans: spans.filter(entry => !inReplaced(blocked, entry.from, entry.to)),
          widgets: widgets.filter(entry => !inReplaced(blocked, entry.from, entry.to)),
          lines: lines.filter(entry => !inReplaced(blocked, entry.from, entry.to)),
        }
      }
      else {
        this.snapshot = { spans, widgets, lines }
      }
      this.compose(state)

      metrics.builds++
      metrics.lastBuildMs = performance.now() - started
      metrics.visibleLines = rows.length
      if (typeof window !== 'undefined')
        window.__tailpieceMetrics = metrics
    }

    /** 轻量：规则结果还在，只按新光标重排（行级激活的「不藏」在这里生效） */
    private relight(state: EditorState): void {
      if (!this.snapshot)
        return
      this.compose(state)
      metrics.relights++
      if (typeof window !== 'undefined')
        window.__tailpieceMetrics = metrics
    }

    private measure<T extends { from: number, to: number }>(state: EditorState, span: T): (T & Entry) | null {
      if (span.to <= span.from || span.from < 0 || span.to > state.doc.length)
        return null
      return {
        ...span,
        fromLine: state.doc.lineAt(span.from).number,
        toLine: state.doc.lineAt(span.to).number,
      }
    }

    /** 行装饰：CM 要求落在行首，`to` 一律收成 `from` */
    private measureLine<T extends { from: number, to: number }>(state: EditorState, span: T): (T & Entry) | null {
      if (span.from < 0 || span.from > state.doc.length)
        return null
      const line = state.doc.lineAt(span.from)
      return { ...span, from: line.from, to: line.from, fromLine: line.number, toLine: line.number }
    }

    private compose(state: EditorState): void {
      const snapshot = this.snapshot
      if (!snapshot) {
        this.decorations = Decoration.none
        this.atomic = Decoration.none
        return
      }
      // rendered：没有「行级激活」这回事，光标进去也不露 marker
      const active = this.mode === 'rendered' ? [] : activeLineIntervals(state)
      const marks: Range<Decoration>[] = []
      const atomics: Range<Decoration>[] = []
      const replaced: LineInterval[] = []

      // 先过 replace 类（hide / widget）：按位置排序后逐个放，重叠的丢弃
      const candidates: { from: number, to: number, decoration: Decoration }[] = []
      for (const entry of snapshot.spans) {
        if (entry.span.kind !== 'hide' || touchesActive(active, entry.fromLine, entry.toLine))
          continue
        candidates.push({ from: entry.from, to: entry.to, decoration: hideDeco })
      }
      for (const entry of snapshot.widgets) {
        if (touchesActive(active, entry.fromLine, entry.toLine))
          continue
        // CodeMirror 只允许"直接提供"的装饰替换换行；ViewPlugin 里跨行的 replace 会抛
        // RangeError 并把整篇渲染打白。跨行部件（表格）暂时退回源码，等块级层落地。
        if (state.doc.lineAt(entry.from).to < entry.to)
          continue
        candidates.push({
          from: entry.from,
          to: entry.to,
          decoration: Decoration.replace({ widget: new SpanWidget(entry.span) }),
        })
      }
      candidates.sort((a, b) => a.from - b.from || a.to - b.to)

      let lastTo = -1
      for (const candidate of candidates) {
        if (overlaps(lastTo, candidate.from))
          continue
        lastTo = candidate.to
        marks.push(candidate.decoration.range(candidate.from, candidate.to))
        atomics.push(candidate.decoration.range(candidate.from, candidate.to))
        replaced.push({ from: candidate.from, to: candidate.to })
      }

      // 再贴 style：整行 style（列表/任务）常与被藏的 marker 重叠，
      // 只有整条都被替换掉才丢——否则渲染态会连方框、缩进一起没（B-223）
      let styleCount = 0
      for (const entry of snapshot.spans) {
        if (entry.span.kind !== 'style')
          continue
        const parsed = parseClassName(entry.span.className)
        if (!parsed.classes && parsed.title === undefined)
          continue
        if (fullyReplaced(replaced, entry.from, entry.to))
          continue
        const decoration = Decoration.mark({
          class: parsed.classes || undefined,
          attributes: parsed.title === undefined ? undefined : { title: parsed.title },
        })
        marks.push(decoration.range(entry.from, entry.to))
        styleCount++
      }

      // 行装饰贴在 .cm-line 上：整行被替换（只有 > 的空引用行）也照样有线、有行高
      let lineCount = 0
      for (const entry of snapshot.lines) {
        const parsed = parseClassName(entry.span.className)
        if (!parsed.classes && parsed.title === undefined)
          continue
        marks.push(Decoration.line({
          class: parsed.classes || undefined,
          attributes: parsed.title === undefined ? undefined : { title: parsed.title },
        }).range(entry.from))
        lineCount++
      }

      this.decorations = Decoration.set(marks, true)
      this.atomic = Decoration.set(atomics, true)
      metrics.markers = replaced.length + styleCount + lineCount
    }
  }

  const plugin = ViewPlugin.fromClass(DecoratorState, {
    decorations: value => value.decorations,
  })

  return [
    plugin,
    EditorView.atomicRanges.of(view => view.plugin(plugin)?.atomic ?? Decoration.none),
    decoratorTheme,
  ]
}
