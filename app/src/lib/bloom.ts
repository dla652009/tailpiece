/**
 * 点击开花：鼠标松开的位置绽开一朵墨线小花，然后化掉。
 *
 * 只有鼠标左键点到纸面空白时才开花，拖选与控件点击保持安静。
 * 视觉实现在 app.css 的 `.tp-bloom` 段里。
 */

const PETALS = 6

/** 同时存在的花朵上限：超过就先把最早的摘掉，不给连点留垃圾 */
const MAX_ALIVE = 3

/** 按下与抬起的位移超过这个数（CSS px）就算拖动，不算点击 */
const DRAG_THRESHOLD = 6

function isBlankPaper(target: EventTarget | null): boolean {
  if (!(target instanceof Element) || !target.closest('.stage'))
    return false
  return target.matches('.stage, .empty, .pane-root, .pane, .cm-scroller, .cm-content')
    || (target.matches('.cm-line') && target.textContent?.trim() === '')
}

function bloom(x: number, y: number): void {
  const alive = document.querySelectorAll('.tp-bloom')
  if (alive.length >= MAX_ALIVE)
    alive[0].remove()

  const host = document.createElement('div')
  host.className = 'tp-bloom'
  host.setAttribute('aria-hidden', 'true')
  host.style.left = `${x}px`
  host.style.top = `${y}px`

  for (let i = 0; i < PETALS; i += 1) {
    const petal = document.createElement('span')
    petal.className = 'tp-petal'
    petal.style.setProperty('--a', `${(360 / PETALS) * i}deg`)
    // 花瓣依次开，差 16ms；这 80ms 的错峰是"绽放"和"放大"的区别
    petal.style.setProperty('--delay', `${i * 16}ms`)
    petal.append(document.createElement('i'))
    host.append(petal)
  }

  document.body.append(host)
  const remove = (event: AnimationEvent) => {
    if (event.target === host)
      host.remove()
  }
  host.addEventListener('animationend', remove)
  host.addEventListener('animationcancel', remove)
}

/**
 * 装上点击开花，返回卸载函数。
 * 系统要求减少动效时停用。
 */
export function installClickFlourish(): () => void {
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)')
  let press: { id: number, x: number, y: number } | null = null

  function onPointerDown(event: PointerEvent): void {
    if (!reduced.matches && event.pointerType === 'mouse' && event.button === 0 && isBlankPaper(event.target))
      press = { id: event.pointerId, x: event.clientX, y: event.clientY }
  }

  function moved(event: PointerEvent, origin: NonNullable<typeof press>): boolean {
    return Math.hypot(event.clientX - origin.x, event.clientY - origin.y) > DRAG_THRESHOLD
  }

  function onPointerMove(event: PointerEvent): void {
    if (press?.id === event.pointerId && moved(event, press))
      press = null
  }

  function onPointerUp(event: PointerEvent): void {
    if (press?.id !== event.pointerId || event.button !== 0)
      return
    const origin = press
    press = null
    if (!reduced.matches && !moved(event, origin) && isBlankPaper(event.target))
      bloom(event.clientX, event.clientY)
  }

  function onPointerCancel(event: PointerEvent): void {
    if (press?.id === event.pointerId)
      press = null
  }

  const listeners = new AbortController()
  const options = { capture: true, signal: listeners.signal }
  window.addEventListener('pointerdown', onPointerDown, options)
  window.addEventListener('pointermove', onPointerMove, options)
  window.addEventListener('pointerup', onPointerUp, options)
  window.addEventListener('pointercancel', onPointerCancel, options)
  window.addEventListener('blur', () => {
    press = null
  }, options)
  return () => {
    listeners.abort()
    document.querySelectorAll('.tp-bloom').forEach(host => host.remove())
  }
}
