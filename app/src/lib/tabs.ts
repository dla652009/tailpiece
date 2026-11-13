/**
 * 文档签的纯逻辑：打开 / 关闭 / 激活邻接规则，不碰 Tauri 与 CM6。
 * 形态与交互约定见 docs/DESIGN.md §7.4。
 */

/** 签名超宽就截断，超过这个数量提示走命令面板，不做滚动条 */
export const TAB_MAX_VISIBLE = 8

/** 一根签 = 一个已打开的文档。光标与滚动在切换时保存，切回来恢复 */
export interface DocTab {
  /** 磁盘绝对路径；未命名的空文档没有签（不擅自落盘的语义同 App.vue） */
  path: string
  /** 显示用文件名，含扩展名 */
  name: string
  /** 有未保存改动（朱点）。由 App.vue 在 doc 变化时维护，纯逻辑不判定 */
  dirty: boolean
  /** CM 光标偏移；-1 表示还没记录过（恢复时落回 0） */
  selection: number
  /** 滚动偏移；-1 同上 */
  scrollTop: number
}

export interface TabsState {
  tabs: DocTab[]
  active: number
}

export const emptyTabs = (): TabsState => ({ tabs: [], active: -1 })

/** 文件名取路径最后一段，Windows 分隔符一并处理 */
export function tabName(path: string): string {
  const parts = path.split(/[\\/]/)
  return parts[parts.length - 1] || path
}

/**
 * 打开（或激活）一根签：按 path 去重，已开即激活；新签追加并激活。
 * 光标/滚动由调用方在切换时机保存进 tab 对象，这里不做 IO。
 */
export function openTab(state: TabsState, path: string, dirty = false): TabsState {
  if (!path)
    return state
  const existing = state.tabs.findIndex(tab => tab.path === path)
  if (existing >= 0)
    return { tabs: state.tabs, active: existing }
  const tab: DocTab = { path, name: tabName(path), dirty, selection: -1, scrollTop: -1 }
  return { tabs: [...state.tabs, tab], active: state.tabs.length }
}

/** 把光标与滚动写进当前签（纯函数：不改入参） */
export function saveTabView(state: TabsState, patch: { selection: number, scrollTop: number }): TabsState {
  if (state.active < 0 || state.active >= state.tabs.length)
    return state
  const tabs = state.tabs.map((tab, i) =>
    i === state.active ? { ...tab, selection: patch.selection, scrollTop: patch.scrollTop } : tab,
  )
  return { tabs, active: state.active }
}

/** 改某根签的脏标记（纯函数：不改入参） */
export function setTabDirty(state: TabsState, index: number, dirty: boolean): TabsState {
  if (index < 0 || index >= state.tabs.length)
    return state
  const tabs = state.tabs.map((tab, i) => (i === index ? { ...tab, dirty } : tab))
  return { tabs, active: state.active }
}

/**
 * 关闭第 index 根签，返回新状态与「应该转向哪根签」：
 * 关的是活跃签 → 先试右侧，右侧没有试左侧；关的是别的签 → 活跃索引按删除位置平移。
 * 关到空 = active -1（回到空态由调用方处理）。
 */
export function closeTab(state: TabsState, index: number): TabsState & { next: number } {
  const count = state.tabs.length
  if (index < 0 || index >= count)
    return { ...state, next: state.active }
  const tabs = state.tabs.filter((_, i) => i !== index)
  if (tabs.length === 0)
    return { tabs, active: -1, next: -1 }
  if (index < state.active)
    return { tabs, active: state.active - 1, next: state.active - 1 }
  if (index > state.active)
    return { tabs, active: state.active, next: state.active }
  // 关的是活跃签：先右后左
  const next = index < tabs.length ? index : index - 1
  return { tabs, active: next, next }
}

/** 循环切换：+1 / -1，到头绕回 */
export function cycleTab(state: TabsState, dir: 1 | -1): number {
  const count = state.tabs.length
  if (count <= 1 || state.active < 0)
    return state.active
  return (state.active + dir + count) % count
}

/** 可见签集合：不做滚动条，超上限的由命令面板兜底 */
export function visibleTabs(state: TabsState): DocTab[] {
  return state.tabs.slice(0, TAB_MAX_VISIBLE)
}
