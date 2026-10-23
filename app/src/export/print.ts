/**
 * 打印：把要打印的 HTML 放进隐藏 iframe，等它自己 load 完再调 print()。
 * 绝不直接 `window.print()`——那会把标题栏、页边一起印出来。
 */

/** 系统打印对话框可能开很久；超时只是兜底，防止 iframe 永远留在 DOM 里 */
const PRINT_TIMEOUT = 5 * 60 * 1000

export function printHtml(html: string): void {
  if (typeof document === 'undefined')
    return

  const frame = document.createElement('iframe')
  frame.setAttribute('aria-hidden', 'true')
  frame.tabIndex = -1
  // 不能用 display:none：宿主会给它 0 尺寸，部分引擎会跳过排版导致打印空白
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:1px;height:1px;border:0;opacity:0;pointer-events:none'

  let done = false
  let timer: ReturnType<typeof setTimeout> | undefined
  const cleanup = (): void => {
    if (done)
      return
    done = true
    clearTimeout(timer)
    frame.remove()
  }
  timer = setTimeout(cleanup, PRINT_TIMEOUT)

  frame.addEventListener('load', () => {
    const win = frame.contentWindow
    if (!win) {
      cleanup()
      return
    }
    // afterprint 是标准事件；WebView2 偶尔不派发，靠超时兜底收尾
    win.addEventListener('afterprint', cleanup, { once: true })
    try {
      win.focus()
      win.print()
    }
    catch (error) {
      console.warn('[print] 调起打印失败', error)
      cleanup()
    }
  }, { once: true })

  frame.srcdoc = html
  document.body.append(frame)
}
