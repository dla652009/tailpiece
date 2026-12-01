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

/** 每份菜单一对唯一 id（listbox / option）：同一时刻只开一个，但 id 不能靠数量猜 */
let seq = 0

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
  menu.hidden = true

  // 搜索框既过滤列表，也就是这枚 listbox 的 combobox：
  // 「光标停在哪一行」既要有底纹（.is-active），也要有 aria-activedescendant 让读屏念出来。
  // listbox 的角色挂在列表本身而不是外框上——外框里还有搜索框，listbox 不该包着 textbox。
  const uid = `tp-lang-${++seq}`
  const search = document.createElement('input')
  search.type = 'text'
  search.className = 'tp-lang-search'
  search.placeholder = '搜索语言'
  search.spellcheck = false
  search.setAttribute('aria-label', '搜索语言')
  search.setAttribute('role', 'combobox')
  search.setAttribute('aria-autocomplete', 'list')
  search.setAttribute('aria-controls', `${uid}-list`)
  search.setAttribute('aria-expanded', 'false')

  const list = document.createElement('div')
  list.className = 'tp-lang-list'
  list.id = `${uid}-list`
  list.setAttribute('role', 'listbox')
  list.setAttribute('aria-label', '代码语言')

  const empty = document.createElement('div')
  empty.className = 'tp-lang-empty'
  empty.textContent = '没有匹配'
  // 过滤到一条不剩时，除了画面上那行字，也要让读屏说一句
  empty.setAttribute('role', 'status')

  menu.append(search, list, empty)

  interface Row {
    el: HTMLButtonElement
    value: string
    /** 参与搜索的文本：语言名 + 别名 + 缩写 */
    key: string
  }

  const rows: Row[] = []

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

  const visible = (): number[] => rows.reduce<number[]>((acc, row, index) => {
    if (!row.el.hidden)
      acc.push(index)
    return acc
  }, [])

  const paintActive = (): void => {
    rows.forEach((row, index) => {
      row.el.classList.toggle('is-active', index === active)
      row.el.setAttribute('aria-selected', String(row.value === current))
    })
    // 一条都没匹配时没有"当前行"，combobox 就不该指着一个 id
    if (rows.length === 0)
      return
    const row = rows[active]
    if (row && !row.el.hidden)
      search.setAttribute('aria-activedescendant', row.el.id)
    else
      search.removeAttribute('aria-activedescendant')
  }

  // 过滤之后光标要落在第一条可见项上，否则回车会选中一条被藏起来的行
  const applyFilter = (): void => {
    const query = search.value.trim().toLowerCase()
    rows.forEach((row) => {
      row.el.hidden = query !== '' && !row.key.includes(query)
    })
    const shown = visible()
    empty.hidden = shown.length > 0
    list.hidden = shown.length === 0
    active = shown[0] ?? -1
    paintActive()
  }

  const move = (step: number): void => {
    const shown = visible()
    if (shown.length === 0)
      return
    const at = shown.indexOf(active)
    const next = at < 0 ? (step > 0 ? 0 : shown.length - 1) : (at + step + shown.length) % shown.length
    active = shown[next]
    paintActive()
    rows[active]?.el.scrollIntoView({ block: 'nearest' })
  }

  /**
   * 摆位：贴着触发器的右下角，再夹进窗口。
   *
   * 三条都要，缺一条就会"跑出屏幕"：
   * - 水平贴**触发器的右缘**（触发器在代码框右上角，列表右对齐才像从它下面抽出来的），
   *   而不是左缘对齐——左缘对齐在窄窗里会先撞右墙再往回推，看起来和触发器错位一截；
   * - 垂直先翻后夹：下方塞不下就翻到上面，上下都塞不下（窗口很矮）就直接夹在窗口里；
   * - 两个方向都用满 `MARGIN`，别让最后一行贴死窗边。
   */
  const place = (): void => {
    const rect = btn.getBoundingClientRect()
    const width = menu.offsetWidth || 184
    const height = menu.offsetHeight || 292
    const margin = 8
    const gap = 4

    const left = Math.max(margin, Math.min(rect.right - width, window.innerWidth - width - margin))
    const below = rect.bottom + gap
    const above = rect.top - height - gap
    const flipped = below + height > window.innerHeight - margin && above >= margin
    const top = Math.max(margin, Math.min(flipped ? above : below, window.innerHeight - height - margin))

    menu.style.left = `${Math.round(left)}px`
    menu.style.top = `${Math.round(top)}px`
    // 从触发方那一角展开：向下开钉住右上，翻到上方时钉住右下
    menu.style.setProperty('--origin', flipped ? 'bottom right' : 'top right')
  }

  /**
   * 收起。
   *
   * 菜单还持有键盘焦点时，收起后还给触发器。点到其他控件时由该控件接管。
   */
  const close = (restore = false): void => {
    if (!open)
      return
    open = false
    active = -1
    menu.hidden = true
    menu.remove()
    btn.setAttribute('aria-expanded', 'false')
    search.setAttribute('aria-expanded', 'false')
    if (restore)
      btn.focus({ preventScroll: true })
    window.removeEventListener('pointerdown', onOutside, true)
    window.removeEventListener('scroll', onScroll, true)
    window.removeEventListener('resize', onResize)
  }

  // 监听器会把 Event 当实参塞进来，直接挂 close 等于"窗口一动就把焦点抢回触发器"
  function onResize(): void {
    close(menu.contains(document.activeElement))
  }

  function onOutside(event: Event): void {
    const target = event.target
    if (target instanceof Node && (menu.contains(target) || btn.contains(target)))
      return
    close()
  }

  // 页面滚动要收起来，但列表自己滚动（overflow-y）不能算——否则滚一下就没了。
  // 注意 target 可能不是 Node（比如派发在 window 上的事件），直接调 contains 会抛 TypeError
  function onScroll(event: Event): void {
    const target = event.target
    if (target instanceof Node && menu.contains(target))
      return
    close(menu.contains(document.activeElement))
  }

  const pick = (lang: string): void => {
    // 选完把焦点交回触发器：接着按 ↑↓/Tab 的人不该落到 <body> 上
    close(true)
    if (lang === current)
      return
    current = lang
    drawTrigger()
    options.onChange(lang)
  }

  const openMenu = (pointer: boolean): void => {
    if (open)
      return
    open = true
    // 只有鼠标展开才挂入场动效（markdown.css 的 .is-mouse）：键盘展开要立刻能用
    menu.classList.toggle('is-mouse', pointer)
    if (rows.length === 0) {
      for (const item of CODE_LANGS) {
        const row = document.createElement('button')
        row.type = 'button'
        row.tabIndex = -1
        row.className = 'tp-lang-item'
        row.id = `${uid}-${item.value}`
        row.setAttribute('role', 'option')
        const name = document.createElement('span')
        name.className = 'tp-lang-name'
        name.textContent = item.label
        row.append(iconNode(item.value), name, checkNode())
        row.addEventListener('click', () => pick(item.value))
        list.append(row)
        rows.push({ el: row, value: item.value, key: `${item.label} ${item.value} ${shortLang(item.value)}`.toLowerCase() })
      }
    }
    search.value = ''
    menu.hidden = false
    document.body.append(menu)
    applyFilter()
    place()
    btn.setAttribute('aria-expanded', 'true')
    search.setAttribute('aria-expanded', 'true')
    search.focus({ preventScroll: true })
    window.addEventListener('pointerdown', onOutside, true)
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('resize', onResize)
  }

  // 鼠标点开（detail > 0）才带入场动效；键盘 Enter/Space 触发的 click 是 detail = 0
  btn.addEventListener('click', (event: MouseEvent) => (open ? close() : openMenu(event.detail > 0)))

  // 键盘：← → 之类留给正文，这里只管展开、上下选、回车确认、Esc 收起
  const onKey = (event: KeyboardEvent): void => {
    if (event.isComposing || event.keyCode === 229)
      return
    if (event.key === 'Escape') {
      event.preventDefault()
      // 键盘收起要回到触发器，否则焦点随菜单一起消失
      close(true)
      return
    }
    if (!open) {
      if (event.key === 'Enter' || event.key === ' ' || event.key === 'ArrowDown') {
        event.preventDefault()
        openMenu(false)
      }
      return
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      move(event.key === 'ArrowDown' ? 1 : -1)
      return
    }
    if (event.key === 'Enter' || (event.key === ' ' && event.target === btn)) {
      event.preventDefault()
      const row = rows[active]
      if (row)
        pick(row.value)
      return
    }
    if (event.key === 'Tab')
      close(true)
  }

  btn.addEventListener('keydown', onKey)
  search.addEventListener('keydown', onKey)
  search.addEventListener('input', applyFilter)
  // 搜索框里的按键交给 input 自己，别让编辑器抢（也顺手挡掉 CM 的点击命中）
  for (const type of ['pointerdown', 'mousedown', 'click', 'keydown'])
    search.addEventListener(type, event => event.stopPropagation())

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
