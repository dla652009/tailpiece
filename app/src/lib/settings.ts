import type { Prefs } from '../shared/contracts.ts'
import { SETTING_DEFAULTS } from '../shared/contracts.ts'

/**
 * 四个可调项的合法区间，与 contracts.ts 里 SETTING_DEFAULTS 的注释约定一致。
 * UI 滑块和 fromPrefs 的夹紧共用这一份。
 */
export const RANGES = {
  fontSize: { min: 13, max: 22, step: 1 },
  measure: { min: 34, max: 64, step: 1 },
  autosaveDelay: { min: 200, max: 5000, step: 100 },
} as const

export interface Settings {
  /** 正文字号 px */
  fontSize: number
  /** 中文版心，单位 em */
  measure: number
  /** 段末尾花 */
  showTail: boolean
  /** 自动保存总开关 */
  autosave: boolean
  /** 自动保存间隔 ms */
  autosaveDelay: number
}

type NumberKey = 'fontSize' | 'measure' | 'autosaveDelay'

/** 非数字、非有限数、越界一律夹回区间；缺失用默认值兜底 */
function clampNumber(value: unknown, key: NumberKey): number {
  const { min, max } = RANGES[key]
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return SETTING_DEFAULTS[key]
  }
  return Math.min(max, Math.max(min, value))
}

function sanitize(input: Partial<Prefs>): Settings {
  return {
    fontSize: clampNumber(input.fontSize, 'fontSize'),
    measure: clampNumber(input.measure, 'measure'),
    showTail: typeof input.showTail === 'boolean' ? input.showTail : SETTING_DEFAULTS.showTail,
    autosave: typeof input.autosave === 'boolean' ? input.autosave : SETTING_DEFAULTS.autosave,
    autosaveDelay: clampNumber(input.autosaveDelay, 'autosaveDelay'),
  }
}

/** 磁盘配置 → 面板状态。老配置缺字段、手改写错都收敛到合法值 */
export function fromPrefs(prefs: Prefs): Settings {
  return sanitize(prefs)
}

/** 面板初始值，就是 SETTING_DEFAULTS 的合法形态 */
export const DEFAULT_SETTINGS: Settings = sanitize({})

/** 面板状态 → savePrefs 补丁，只带这几个键 */
export function toPrefsPatch(settings: Settings): Partial<Prefs> {
  const next = sanitize(settings)
  return {
    fontSize: next.fontSize,
    measure: next.measure,
    showTail: next.showTail,
    autosave: next.autosave,
    autosaveDelay: next.autosaveDelay,
  }
}

/**
 * 把设置落到 :root：字号、版心、尾花开合都走 CSS 变量与 data 属性。
 * 版心只写用户值（--measure-user）：封顶与窄窗退化在 tokens.css，这里不掺和。
 * data-autosave 暂时只是钩子，留给以后的状态提示。
 */
export function applySettings(
  settings: Settings,
  root: HTMLElement = document.documentElement,
): void {
  const next = sanitize(settings)
  root.style.setProperty('--text-size', `${next.fontSize}px`)
  root.style.setProperty('--measure-user', `${next.measure}em`)
  root.dataset.tail = next.showTail ? 'on' : 'off'
  root.dataset.autosave = next.autosave ? 'on' : 'off'
}
