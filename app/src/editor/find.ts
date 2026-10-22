import type { EditorState, Extension, Range } from '@codemirror/state'
import type { Command, DecorationSet, EditorView, ViewUpdate } from '@codemirror/view'
import { findNext, findPrevious, getSearchQuery, search, SearchQuery } from '@codemirror/search'
import { StateEffect, StateField } from '@codemirror/state'
import { Decoration, ViewPlugin } from '@codemirror/view'
import { reactive } from 'vue'

/**
 * 查找状态住在编辑内核里，FindBar 只负责输入与按键。
 * 这样 App / 命令面板只需要 api.openFind()，不用来回传 n/m 计数。
 */
export const findStatus = reactive({
  active: false,
  /** 全文命中数 */
  total: 0,
  /** 当前命中是第几个；0 = 光标不在命中上 */
  current: 0,
  /** 正则等输入错误的人话提示 */
  error: null as string | null,
  /** 每次打开自增，FindBar 据此重新聚焦输入框 */
  openCount: 0,
})

/** 跨开关保留的输入；regex 对应 Prefs.findRegex */
export const findMemory = reactive({
  query: '',
  replace: '',
  regex: false,
})

const COUNT_CAP = 5000

/** 打开查找条即点亮命中底纹 */
export const setFindActive = StateEffect.define<boolean>()

const findActiveField = StateField.define<boolean>({
  create: () => false,
  update(value, tr) {
    for (const effect of tr.effects) {
      if (effect.is(setFindActive))
        return effect.value
    }
    return value
  },
})

const matchMark = Decoration.mark({ class: 'cm-find-match' })
const currentMark = Decoration.mark({ class: 'cm-find-current' })

function buildDecorations(view: EditorView): DecorationSet {
  if (!view.state.field(findActiveField))
    return Decoration.none
  const query = getSearchQuery(view.state)
  if (!query.valid || !query.search)
    return Decoration.none
  const selection = view.state.selection.main
  const ranges: Range<Decoration>[] = []
  for (const visible of view.visibleRanges) {
    const cursor = query.getCursor(view.state, visible.from, visible.to)
    for (let next = cursor.next(); !next.done; next = cursor.next()) {
      const { from, to } = next.value
      const isCurrent = from === selection.from && to === selection.to
      ranges.push((isCurrent ? currentMark : matchMark).range(from, to))
    }
  }
  return Decoration.set(ranges, true)
}

export const findDecorations = ViewPlugin.fromClass(class {
  decorations: DecorationSet

  constructor(view: EditorView) {
    this.decorations = buildDecorations(view)
  }

  update(update: ViewUpdate) {
    const touched = update.docChanged
      || update.selectionSet
      || update.viewportChanged
      || update.transactions.some(tr => tr.effects.some(e => e.is(setFindActive)))
    if (touched)
      this.decorations = buildDecorations(update.view)
  }
}, {
  decorations: (plugin: { decorations: DecorationSet }) => plugin.decorations,
})

/** 重新数一遍命中，并标出光标当前落在第几个 */
export function syncFindStatus(state: EditorState): void {
  const query = getSearchQuery(state)
  if (!query.search) {
    findStatus.total = 0
    findStatus.current = 0
    findStatus.error = null
    return
  }
  if (!query.valid) {
    findStatus.total = 0
    findStatus.current = 0
    findStatus.error = '正则无效'
    return
  }
  findStatus.error = null
  const selection = state.selection.main
  let total = 0
  let current = 0
  const cursor = query.getCursor(state)
  for (let next = cursor.next(); !next.done; next = cursor.next()) {
    total++
    if (next.value.from === selection.from && next.value.to === selection.to)
      current = total
    if (total >= COUNT_CAP)
      break
  }
  findStatus.total = total
  findStatus.current = current
}

/** 由 FindBar 的输入拼出查询；正则写错不会抛，交给 syncFindStatus 报错 */
export function queryFromMemory() {
  return new SearchQuery({ search: findMemory.query, replace: findMemory.replace, regexp: findMemory.regex })
}

/** 查询可用才走内置命令：非法正则时 findNext 会掀开 CM 自带的搜索面板，与我们无关 */
function canQuery(view: EditorView): boolean {
  const query = getSearchQuery(view.state)
  return query.valid && !!query.search
}

export const stepNext: Command = view => canQuery(view) ? findNext(view) : false
export const stepPrevious: Command = view => canQuery(view) ? findPrevious(view) : false

export const openFindCommand: Command = (view) => {
  findStatus.active = true
  findStatus.openCount++
  view.dispatch({ effects: setFindActive.of(true) })
  syncFindStatus(view.state)
  return true
}

export const closeFindCommand: Command = (view) => {
  findStatus.active = false
  findStatus.total = 0
  findStatus.current = 0
  view.dispatch({ effects: setFindActive.of(false) })
  view.focus()
  return true
}

/** 编辑器里的 Esc 只在查找条开着时生效，其余情况把键让给别人 */
export const escapeFind: Command = view => findStatus.active ? closeFindCommand(view) : false

export const findExtension: Extension = [search(), findActiveField, findDecorations]
