import { CODE_LANGS } from './code-lang.ts'
import { LANG_ICON_PATHS } from './lang-icon-paths.ts'

/** 语言缩写：给没有官方图标的语言兜底（也有 aria 用不上但要认得出的情况）。 */
const SHORT: Record<string, string> = {
  c: 'C',
  cpp: 'C++',
  csharp: 'C#',
  css: 'CSS',
  diff: 'DIFF',
  ini: 'INI',
  java: 'JAVA',
  kotlin: 'KT',
  markdown: 'MD',
  powershell: 'PS',
  python: 'PY',
  ruby: 'RB',
  rust: 'RS',
  scss: 'SCSS',
  sql: 'SQL',
  swift: 'SW',
  text: 'TXT',
  plaintext: 'TXT',
  vue: 'VUE',
}

export function shortLang(lang: string): string {
  return SHORT[lang] ?? lang.slice(0, 3).toUpperCase()
}

const SVG_NS = 'http://www.w3.org/2000/svg'

/** 官方单色图标；没有就退成一枚缩写小牌。 */
function iconNode(lang: string): SVGElement | HTMLElement {
  const path = LANG_ICON_PATHS[lang]
  if (!path) {
    const chip = document.createElement('span')
    chip.className = 'tp-lang-chip'
    chip.textContent = shortLang(lang)
    return chip
  }
  const svg = document.createElementNS(SVG_NS, 'svg')
  svg.setAttribute('class', 'tp-lang-icon')
  svg.setAttribute('viewBox', '0 0 24 24')
  svg.setAttribute('aria-hidden', 'true')
  const p = document.createElementNS(SVG_NS, 'path')
  p.setAttribute('d', path)
  p.setAttribute('fill', 'currentColor')
  svg.append(p)
  return svg
}

function checkNode(): SVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg')
  svg.setAttribute('class', 'tp-lang-check')
  svg.setAttribute('viewBox', '0 0 24 24')
  svg.setAttribute('aria-hidden', 'true')
  const p = document.createElementNS(SVG_NS, 'path')
  p.setAttribute('d', 'M20 6 9 17l-5-5')
  p.setAttribute('fill', 'none')
  p.setAttribute('stroke', 'currentColor')
  p.setAttribute('stroke-width', '2')
  p.setAttribute('stroke-linecap', 'round')
  p.setAttribute('stroke-linejoin', 'round')
  svg.append(p)
  return svg
}

function labelOf(lang: string): string {
  return CODE_LANGS.find(item => item.value === lang)?.label ?? lang
}

export interface LangMenu {
  el: HTMLElement
  setLang: (lang: string) => void
  destroy: () => void
}

/**
 * 代码块右上角的语言选择。
 *
 * 为什么不用原生 `<select>`：它的展开列表由系统绘制，字体、间距、底色都跟纸面不搭，
 * 能改的只有闭合态那一格。这里自己画：触发器是一枚「图标 + 语言名 + 三角」的小牌，
 * 列表挂到 `document.body`（`position: fixed`）——代码块有 `overflow: hidden` 切圆角，
 * 列表放里面会被裁掉。图标来自 simple-icons（单色，跟 ink 走）。
 */
export function createLangMenu(options: {
  lang: string
  onChange: (lang: string) => void
}): LangMenu {
  let current = options.lang
  let open = false
  let active = -1

  const el = document.createElement('div')
  el.className = 'tp-lang'

  const btn = document.createElement('button')
  btn.type = 'button'
  btn.className = 'tp-lang-btn'
  btn.setAttribute('aria-haspopup', 'listbox')
  btn.setAttribute('aria-expanded', 'false')
  el.append(btn)

  const menu = document.createElement('div')
  menu.className = 'tp-lang-menu'
  menu.setAttribute('role', 'listbox')
  menu.hidden = true

  const drawTrigger = (): void => {
    btn.replaceChildren(iconNode(current))
    const name = document.createElement('span')
    name.className = 'tp-lang-name'
    name.textContent = labelOf(current)
    const caret = document.createElement('span')
    caret.className = 'tp-lang-caret'
    btn.append(name, caret)
    btn.setAttribute('aria-label', `代码语言：${labelOf(current)}`)
    btn.title = '切换代码语言'
  }

  // 单测里的假 DOM 没有选择器引擎，这里做一次存在性判断即可（真机上永远是函数）
  const items = (): HTMLElement[] =>
    typeof menu.querySelectorAll === 'function'
      ? Array.from(menu.querySelectorAll<HTMLElement>('.tp-lang-item'))
      : []

  const paintActive = (): void => {
    items().forEach((item, index) => {
      item.classList.toggle('is-active', index === active)
      item.setAttribute('aria-selected', String(item.dataset.lang === current))
    })
  }

  const place = (): void => {
    const rect = btn.getBoundingClientRect()
    const width = menu.offsetWidth || 184
    const height = menu.offsetHeight || 292
    // 贴着触发器的右下角，两边各夹一次：靠窗边的代码块也别把列表挤出屏幕
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8))
    const below = rect.bottom + 4
    const above = rect.top - height - 4
    const top = below + height > window.innerHeight - 8 && above > 8 ? above : below
    menu.style.left = `${Math.round(left)}px`
    menu.style.top = `${Math.round(top)}px`
  }

  const close = (): void => {
    if (!open)
      return
    open = false
    active = -1
    menu.hidden = true
    menu.remove()
    btn.setAttribute('aria-expanded', 'false')
    window.removeEventListener('pointerdown', onOutside, true)
    window.removeEventListener('scroll', close, true)
    window.removeEventListener('resize', close)
  }

  function onOutside(event: Event): void {
    const target = event.target as Node | null
    if (target && (menu.contains(target) || btn.contains(target)))
      return
    close()
  }

  const pick = (lang: string): void => {
    close()
    if (lang === current)
      return
    current = lang
    drawTrigger()
    options.onChange(lang)
  }

  const openMenu = (): void => {
    if (open)
      return
    open = true
    menu.replaceChildren(...CODE_LANGS.map((item) => {
      const row = document.createElement('button')
      row.type = 'button'
      row.className = 'tp-lang-item'
      row.dataset.lang = item.value
      row.setAttribute('role', 'option')
      const name = document.createElement('span')
      name.className = 'tp-lang-name'
      name.textContent = item.label
      row.append(iconNode(item.value), name, checkNode())
      row.addEventListener('click', () => pick(item.value))
      return row
    }))
    menu.hidden = false
    document.body.append(menu)
    place()
    active = CODE_LANGS.findIndex(item => item.value === current)
    paintActive()
    btn.setAttribute('aria-expanded', 'true')
    window.addEventListener('pointerdown', onOutside, true)
    window.addEventListener('scroll', close, true)
    window.addEventListener('resize', close)
  }

  btn.addEventListener('click', () => (open ? close() : openMenu()))

  // 键盘：← → 之类留给正文，这里只管展开、上下选、回车确认、Esc 收起
  btn.addEventListener('keydown', (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      close()
      return
    }
    if (!open) {
      if (event.key === 'Enter' || event.key === ' ' || event.key === 'ArrowDown') {
        event.preventDefault()
        openMenu()
      }
      return
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      const step = event.key === 'ArrowDown' ? 1 : -1
      active = (active + step + CODE_LANGS.length) % CODE_LANGS.length
      paintActive()
      items()[active]?.scrollIntoView({ block: 'nearest' })
      return
    }
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      pick(CODE_LANGS[active]?.value ?? current)
      return
    }
    if (event.key === 'Tab')
      close()
  })

  // 别让 CM 把操作条上的点击当成"点进正文"
  for (const type of ['pointerdown', 'mousedown'])
    el.addEventListener(type, event => event.stopPropagation())

  drawTrigger()

  return {
    el,
    setLang: (lang: string) => {
      if (lang === current)
        return
      current = lang
      drawTrigger()
      paintActive()
      if (open)
        place()
    },
    destroy: () => {
      close()
      menu.remove()
    },
  }
}
