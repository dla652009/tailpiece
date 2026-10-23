/**
 * 尾花：文档末尾那枚收尾的花饰（tailpiece 就是书里章节收笔处的装饰）。
 *
 * 它不占字符、不进文档，只是一条行级装饰——`.cm-line.md-tail::after` 用 CSS mask 画出图形。
 * 这样文末照样能打字、能停光标，也不必动内核的零长部件逻辑。
 */
import type { Row, ScanContext, Span, SpanRule } from '../decorate/types'

export const TAIL_CLASS = 'md-tail'

/** 文末那一行在可见范围里吗？不可见就不产出，省一次 DOM 构建 */
function lastLineVisible(rows: readonly Row[], docLength: number): boolean {
  for (const row of rows) {
    if (row.from + row.text.length >= docLength)
      return true
  }
  return false
}

export const tailSpanRules: SpanRule[] = [
  {
    id: 'tail',
    scan(ctx: ScanContext): Span[] {
      const docLength = ctx.docLength
      // 空文档不画：一片空白里冒出个花饰，像没打开
      if (!docLength || !lastLineVisible(ctx.rows, docLength))
        return []
      for (const row of ctx.rows) {
        if (row.from + row.text.length === docLength)
          return [{ from: row.from, to: row.from + row.text.length, kind: 'line', className: TAIL_CLASS }]
      }
      return []
    },
  },
]
