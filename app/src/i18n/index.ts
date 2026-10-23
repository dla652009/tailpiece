/**
 * 极简 i18n：零依赖的字典 + {name} 插值。
 * 这里只有状态与纯函数，不引 Vue——所以能直接进 node --test；
 * 组件里请用 i18n/vue.ts 的 useLang()，它返回的 t 会追踪语言变化。
 */
import type { Lang } from '../shared/contracts'
import en from './en.ts'
import zh from './zh.ts'

/** 字典：扁平点分键 → 文案 */
export type Dict = Record<string, string>
/** 全部合法键名，写死字符串时由它兜住拼写 */
export type MessageKey = keyof typeof zh
/** 插值变量：值会 String() 之后替换 {name} */
export type Vars = Record<string, string | number>

const DICTS: Record<Lang, Dict> = { zh, en }
const FALLBACK: Lang = 'zh'

let lang: Lang = FALLBACK
const listeners = new Set<(next: Lang) => void>()

export function getLang(): Lang {
  return lang
}

/** 切语言并通知订阅者；同一个语言重复设置不会触发通知 */
export function setLang(next: Lang): void {
  if (next === lang)
    return
  lang = next
  for (const fn of listeners)
    fn(next)
}

/** 订阅语言切换，返回退订函数 */
export function onLangChange(fn: (next: Lang) => void): () => void {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}

/** 首次启动的默认语言：跟随系统，认不出就中文 */
export function detectLang(): Lang {
  // node 也有 navigator 但可能没有 language，所以两处都兜住
  const nav = typeof navigator === 'undefined' ? '' : (navigator.language || '')
  if (nav.toLowerCase().startsWith('zh'))
    return 'zh'
  return nav ? 'en' : FALLBACK
}

/**
 * 取文案。当前语言缺这个键就回退中文，再缺就把键名原样吐出来——
 * 宁可界面上看见 `cmd.foo`，也不要静默变成空白。
 */
export function t(key: MessageKey, vars?: Vars): string {
  const raw = DICTS[lang][key] ?? DICTS[FALLBACK][key] ?? key
  return vars ? fill(raw, vars) : raw
}

/** 缺变量时保留 {name} 原样，便于一眼看出是漏传还是拼错 */
function fill(template: string, vars: Vars): string {
  return template.replace(/\{(\w+)\}/g, (whole: string, name: string) => {
    const value = vars[name]
    return value === undefined ? whole : String(value)
  })
}
