import type { RecentFile } from '../shared/contracts'

/** 最近文件最多记 12 条，和 Rust 侧 RECENT_MAX 对齐 */
export const RECENT_MAX = 12

/**
 * 把一条打开记录推到队首：按 path 去重、新的在前、最多 max 条。
 * 纯函数，不碰 Tauri，node 可以直接测。
 */
export function pushRecent(
  list: readonly RecentFile[],
  entry: RecentFile,
  max = RECENT_MAX,
): RecentFile[] {
  const limit = Number.isFinite(max) ? Math.max(0, Math.floor(max)) : RECENT_MAX
  const rest = list.filter(item => item.path !== entry.path && item.path !== '')
  if (!entry.path || limit === 0) {
    return rest.slice(0, limit)
  }
  return [entry, ...rest].slice(0, limit)
}
