/**
 * 点击开花：鼠标松开的位置绽开一朵墨线小花，然后化掉。
 *
 * 三条自我约束：
 * 1. 只认「按下与抬起几乎同一点」的左键——拖选文字、拖动滑杆不该开花；
 * 2. 真正的输入控件里不开（`input` / `textarea` / `select`）——敲键盘的地方不添乱；
 *    文档正文例外：在纸面上点一下也是"手落在纸上"，这里要开；
 * 3. 一屏最多留 8 朵，连点不会堆成一团。
 *
 * 视觉全在 app.css 的 `.tp-bloom` 段里，这里只负责长元素、定位、到点摘除。
 */

const PETALS = 6

/** 同时存在的花朵上限：超过就先把最早的摘掉，不给连点留垃圾 */
const MAX_ALIVE = 8

/** 按下与抬起的位移超过这个数（CSS px）就算拖动，不算点击 */
const DRAG_THRESHOLD = 6

/** 真正的输入控件才跳过。文档正文是 contenteditable，但它是"纸面"，点了要开花 */
const QUIET = 'input, textarea, select'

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
  host.addEventListener('animationend', (event) => {
    if (event.target === host)
      host.remove()
  }, { once: true })
}

/**
 * 装上点击开花，返回卸载函数。
 * 系统要求减少动效时不装——动效是装饰，不是信息。
 */
export function installClickFlourish(): () => void {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches)
    return () => {}

  let downX = 0
  let downY = 0
  let dragged = false

  function onPointerDown(event: PointerEvent): void {
    if (event.button !== 0)
      return
    downX = event.clientX
    downY = event.clientY
    dragged = false
  }

  function onPointerMove(event: PointerEvent): void {
    if (dragged)
      return
    if (Math.hypot(event.clientX - downX, event.clientY - downY) > DRAG_THRESHOLD)
      dragged = true
  }

  function onPointerUp(event: PointerEvent): void {
    if (event.button !== 0 || dragged)
      return
    const target = event.target
    if (target instanceof Element && target.closest(QUIET))
      return
    bloom(event.clientX, event.clientY)
  }

  window.addEventListener('pointerdown', onPointerDown, true)
  window.addEventListener('pointermove', onPointerMove, true)
  window.addEventListener('pointerup', onPointerUp, true)

  return () => {
    window.removeEventListener('pointerdown', onPointerDown, true)
    window.removeEventListener('pointermove', onPointerMove, true)
    window.removeEventListener('pointerup', onPointerUp, true)
  }
}
