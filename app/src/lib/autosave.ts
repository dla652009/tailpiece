export interface AutosaverOptions {
  /** 停笔多久落盘（毫秒），默认 800 */
  delay?: number
  /** 真正的写入动作。可以是异步的，写入期间不会并发触发第二次 */
  save: () => void | Promise<void>
  /** save 抛错时交出来，autosaver 自己不吞也不崩 */
  onError?: (error: unknown) => void
}

export interface Autosaver {
  /** 记一次编辑：重置计时器，delay 之后保存 */
  schedule: () => void
  /** 立刻保存（切窗口 / 关窗前用）。所有待落盘的写入结束后 resolve */
  flush: () => Promise<void>
  /** 放弃还没落盘的定时保存；已经在写的收不回来 */
  cancel: () => void
}

/**
 * 自动保存节流器。纯逻辑，不依赖 Tauri：调用方把"写盘"作为 save 传进来。
 * 同一时刻最多一次 save 在跑，写入期间又来的编辑会在这次结束后补一次。
 */
export function createAutosaver(options: AutosaverOptions): Autosaver {
  const { delay = 800, save, onError } = options

  let timer: ReturnType<typeof setTimeout> | null = null
  let queued = false
  let running = false
  let current: Promise<void> | null = null

  function clearTimer() {
    if (timer !== null) {
      clearTimeout(timer)
      timer = null
    }
  }

  function pump(): Promise<void> {
    if (running && current)
      return current
    running = true
    current = (async () => {
      try {
        while (queued) {
          queued = false
          try {
            await save()
          }
          catch (error) {
            onError?.(error)
          }
        }
      }
      finally {
        running = false
        current = null
      }
    })()
    return current
  }

  function schedule() {
    queued = true
    clearTimer()
    timer = setTimeout(() => {
      timer = null
      void pump()
    }, delay)
  }

  async function flush() {
    queued = true
    clearTimer()
    await pump()
  }

  function cancel() {
    clearTimer()
    queued = false
  }

  return { schedule, flush, cancel }
}
