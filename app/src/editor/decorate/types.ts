/**
 * 装饰器规则契约（Lead 冻结，谁都别改）。
 *
 * 分工：内核负责把规则产出的区间变成 Decoration、处理 atomicRanges 与行级激活；
 * 规则只做「给定行文本 → 区间」的纯计算，不知道也不关心渲染细节。
 * 这样三条轨可以各写各的，唯一的耦合就是这个文件。
 */

export interface Row {
  /** 这一行在文档里的起始偏移 */
  from: number
  /** 行文本，不含换行符 */
  text: string
}

/**
 * `hide` 的区间会被藏起来，光标撞不进去（不能再往里停）；
 * `style` 只贴 class，文字照旧可见可选；
 * `line` 贴到整行（`.cm-line`）上，`from` 必须在行内、`to` 只是给规则自测看的覆盖范围，
 * 内核一律收成行首。整行被藏掉时 `style` 会跟着消失，行高、缩进、竖线这类东西必须挂在行上。
 */
export type SpanKind = 'hide' | 'style' | 'line'

export interface Span {
  from: number
  to: number
  kind: SpanKind
  /** 追加的 class，比如 md-strong / md-quote / md-list */
  className?: string
}

/** 内核在调用 create 时递进去的东西：部件需要能"点进去"回到源码 */
export interface WidgetContext {
  from: number
  to: number
  /** 把光标放到原文某个偏移（默认 from），由内核实现，规则只管调用 */
  activate: (pos?: number) => void
}

export interface WidgetSpan {
  from: number
  to: number
  /** 每次都新建一个 DOM；内核负责替换区间并把它变成不可停留 */
  create: (ctx: WidgetContext) => HTMLElement
  /** 可选：先给个高度，避免构建期间同步布局 */
  estimatedHeight?: number
}

export interface ScanContext {
  /** 只给可见行，别自己遍历全文——大文档会杀掉输入延迟 */
  rows: readonly Row[]
  /** 文档总长（字符数），给"文末"这类规则用；规则自测可以不传 */
  docLength?: number
}

export interface SpanRule {
  id: string
  scan: (ctx: ScanContext) => Span[]
}

export interface WidgetRule {
  id: string
  scan: (ctx: ScanContext) => WidgetSpan[]
}
