/**
 * 检查更新：一层薄适配，业务只认这里的状态与两个动作。
 *
 * - 插件与进程接口都是动态 import：浏览器预览里根本不会加载它们；
 * - 失败一律折成人话（网络、签名、未配置更新源），不把 Rust 报错原文甩给用户；
 * - 状态放模块级 reactive，设置面板关掉再打开不会丢掉「已下载待重启」。
 */

import { reactive } from 'vue'
import { isTauri } from './ipc'

export type UpdatePhase = 'idle' | 'checking' | 'latest' | 'available' | 'downloading' | 'ready' | 'error'

export interface UpdateState {
  phase: UpdatePhase
  /** 远端版本号；没有检查出结果时是空串 */
  version: string
  /** 下载进度 0–1，仅 downloading 有意义 */
  progress: number
  /** 失败原因（已翻译的 key 之外只有网络这类通用文案） */
  failure: 'network' | 'unconfigured' | 'other' | null
}

export const updateState = reactive<UpdateState>({
  phase: 'idle',
  version: '',
  progress: 0,
  failure: null,
})

/** 插件返回的 Update 句柄：只在本次会话里有效，重开面板还要能接着装 */
let pending: { downloadAndInstall: (cb: (event: UpdateEvent) => void) => Promise<void> } | null = null

interface UpdateEvent {
  event: 'Started' | 'Progress' | 'Finished'
  data?: { contentLength?: number, chunkLength?: number }
}

/** 支持检查更新：桌面端且更新源已在 tauri.conf.json 里配置 */
export function canCheckUpdate(): boolean {
  return isTauri()
}

function reset() {
  updateState.version = ''
  updateState.progress = 0
  updateState.failure = null
}

function classify(error: unknown): UpdateState['failure'] {
  const text = String(error ?? '').toLowerCase()
  if (/network|connect|timeout|timed out|dns|request/.test(text))
    return 'network'
  if (/updater|endpoint|pubkey|signature/.test(text))
    return 'unconfigured'
  return 'other'
}

/** 检查有没有新版本。已经在下载/待重启时不重复查 */
export async function checkForUpdate(): Promise<void> {
  if (updateState.phase === 'downloading' || updateState.phase === 'ready')
    return
  reset()
  updateState.phase = 'checking'
  try {
    const { check } = await import('@tauri-apps/plugin-updater')
    const update = await check()
    if (!update) {
      updateState.phase = 'latest'
      return
    }
    pending = update
    updateState.version = update.version
    updateState.phase = 'available'
  }
  catch (error) {
    pending = null
    // 仓库还没发过 Release 时来源就是 404——这不是错误，是"还没有新版本"
    if (/\b404\b|not found/i.test(String(error ?? ''))) {
      updateState.phase = 'latest'
      return
    }
    updateState.failure = classify(error)
    updateState.phase = 'error'
  }
}

/** 下载并安装；完成后停在 ready，等用户自己按重启（不擅自打断正在写的文档） */
export async function installUpdate(): Promise<void> {
  if (!pending || updateState.phase === 'downloading')
    return
  updateState.phase = 'downloading'
  updateState.progress = 0
  updateState.failure = null
  try {
    await pending.downloadAndInstall((event) => {
      if (event.event === 'Started') {
        updateState.progress = 0
        return
      }
      if (event.event === 'Progress') {
        const total = event.data?.contentLength ?? 0
        const chunk = event.data?.chunkLength ?? 0
        if (total > 0)
          updateState.progress = Math.min(1, updateState.progress + chunk / total)
      }
    })
    updateState.progress = 1
    updateState.phase = 'ready'
  }
  catch (error) {
    updateState.failure = classify(error)
    updateState.phase = 'error'
  }
}

/** 重启到新版本。只在 ready 之后调用 */
export async function relaunchApp(): Promise<void> {
  const { relaunch } = await import('@tauri-apps/plugin-process')
  await relaunch()
}
