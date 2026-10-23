/**
 * Vue 侧的薄壳：纯模块只管语言状态，这里补一个响应式镜像，
 * 让模板与 computed 能把「当前语言」登记成依赖，切语言就重渲染。
 */
import type { Lang } from '../shared/contracts'
import type { MessageKey, Vars } from './index.ts'
import { shallowRef } from 'vue'
import { getLang, onLangChange, setLang, t as translate } from './index.ts'

/** 当前语言（响应式）：模板里读它、或在 computed 里 t() 一次，都会跟着切 */
export const lang = shallowRef<Lang>(getLang())

onLangChange((next) => {
  lang.value = next
})

export { setLang }

/**
 * 组件里取 t：先读一下 lang，把语言登记成调用处的依赖（模板 render 或 computed），
 * 所以 `computed(() => t('cmd.file.new'))` 会在切语言后自动重算。
 */
export function useLang() {
  const tr = (key: MessageKey, vars?: Vars): string => {
    void lang.value
    return translate(key, vars)
  }
  return { lang, t: tr, setLang }
}
