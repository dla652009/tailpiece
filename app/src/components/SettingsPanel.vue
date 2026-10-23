<script setup lang="ts">
import type { Settings } from '../lib/settings'
import type { Lang } from '../shared/contracts'
import { computed, onMounted, ref } from 'vue'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Slider } from '@/components/ui/slider'
import { Switch } from '@/components/ui/switch'
import { useLang } from '../i18n/vue'
import { appInfo, isTauri } from '../lib/ipc'
import { RANGES } from '../lib/settings'

/**
 * 设置面板：居中的窄面板（不是侧栏）。外壳用 shadcn 的 Dialog——
 * Esc、遮罩点击、焦点陷阱都由组件负责；内部用 Slider / Switch / Select / Label。
 * 视觉走「克制的精致」：发丝圆角、实一档的分隔线、hover/focus 反馈，不要阴影与彩色。
 */
const props = defineProps<{
  open: boolean
  settings: Settings
  lang: Lang
}>()

const emit = defineEmits<{
  'update:settings': [value: Settings]
  'update:lang': [value: Lang]
  'close': []
}>()

const { t } = useLang()
const version = ref('dev')

/** 只改一个键，其余原样回抛，父级负责应用与落盘 */
function patch(part: Partial<Settings>) {
  emit('update:settings', { ...props.settings, ...part })
}

// Slider 单值模式也回传数组，取首项
function onSlider(key: 'fontSize' | 'measure' | 'autosaveDelay', value: number[] | undefined) {
  const next = value?.[0]
  if (next !== undefined && Number.isFinite(next))
    patch({ [key]: next })
}

// 语言只往上抛，真正切换与落盘由 App.vue 做
function onLang(value: unknown) {
  if (value === 'zh' || value === 'en')
    emit('update:lang', value)
}

/** Dialog 只在关闭方向上回传 false，统一折成 close */
function onOpenChange(value: boolean) {
  if (!value)
    emit('close')
}

/** 800ms 显示成「0.8 秒」，整秒不拖小数尾巴 */
const delayText = computed(() => {
  const ms = props.settings.autosaveDelay
  if (ms < 1000)
    return t('set.millisecond', { ms })
  return t('set.second', { s: Number((ms / 1000).toFixed(1)) })
})

// 版本号要单独成芯片：把整句里的 {ver} 拆成前后两段，位置随语言走
const VER_SLOT = '\u0000'
const licenseText = computed(() => t('set.license', { ver: VER_SLOT }))
const licenseBefore = computed(() => licenseText.value.split(VER_SLOT)[0] ?? '')
const licenseAfter = computed(() => licenseText.value.split(VER_SLOT)[1] ?? '')

onMounted(async () => {
  if (!isTauri())
    return
  try {
    version.value = (await appInfo()).version
  }
  catch {
    version.value = 'dev'
  }
})
</script>

<template>
  <Dialog :open="props.open" @update:open="onOpenChange">
    <DialogContent
      :show-close-button="false"
      class="settings top-[14vh] max-h-[85vh] w-[min(520px,calc(100vw-3rem))] max-w-[520px] translate-y-0 gap-0 overflow-y-auto bg-paper p-0 text-ink shadow-none sm:max-w-[520px]"
    >
      <DialogHeader class="head">
        <DialogTitle class="head__title">
          {{ t('set.title') }}
        </DialogTitle>
        <DialogDescription class="sr-only">
          {{ t('set.motto') }}
        </DialogDescription>
        <DialogClose as-child>
          <button type="button" class="head__esc" :aria-label="t('set.close')">
            <kbd class="ui-kbd">Esc</kbd>
          </button>
        </DialogClose>
      </DialogHeader>

      <section class="group" aria-labelledby="set-type">
        <h3 id="set-type" class="group__title">
          {{ t('set.typography') }}
        </h3>

        <div class="field">
          <div class="field__head">
            <Label class="field__label">{{ t('set.fontSize') }}</Label>
            <span class="field__value">{{ settings.fontSize }} px</span>
          </div>
          <Slider
            :model-value="[settings.fontSize]"
            :min="RANGES.fontSize.min"
            :max="RANGES.fontSize.max"
            :step="RANGES.fontSize.step"
            :aria-label="t('set.fontSize')"
            class="settings__slider"
            @update:model-value="value => onSlider('fontSize', value)"
          />
        </div>

        <div class="field">
          <div class="field__head">
            <Label class="field__label">{{ t('set.measure') }}</Label>
            <span class="field__value">{{ settings.measure }} em</span>
          </div>
          <Slider
            :model-value="[settings.measure]"
            :min="RANGES.measure.min"
            :max="RANGES.measure.max"
            :step="RANGES.measure.step"
            :aria-label="t('set.measure')"
            class="settings__slider"
            @update:model-value="value => onSlider('measure', value)"
          />
        </div>

        <div class="field field--row">
          <div class="field__text">
            <Label class="field__label" for="set-show-tail">{{ t('set.showTail') }}</Label>
            <p class="field__note">
              {{ t('set.showTailNote') }}
            </p>
          </div>
          <Switch
            id="set-show-tail"
            :model-value="settings.showTail"
            :aria-label="t('set.showTail')"
            class="settings__switch"
            @update:model-value="value => patch({ showTail: value })"
          />
        </div>
      </section>

      <section class="group" aria-labelledby="set-behavior">
        <h3 id="set-behavior" class="group__title">
          {{ t('set.behavior') }}
        </h3>

        <div class="field field--row">
          <div class="field__text">
            <Label class="field__label" for="set-autosave">{{ t('set.autosave') }}</Label>
            <p class="field__note">
              {{ t('set.autosaveNote') }}
            </p>
          </div>
          <Switch
            id="set-autosave"
            :model-value="settings.autosave"
            :aria-label="t('set.autosave')"
            class="settings__switch"
            @update:model-value="value => patch({ autosave: value })"
          />
        </div>

        <div class="field" :class="{ 'field--off': !settings.autosave }">
          <div class="field__head field__head--right">
            <span class="field__value">{{ delayText }}</span>
          </div>
          <Slider
            :model-value="[settings.autosaveDelay]"
            :disabled="!settings.autosave"
            :min="RANGES.autosaveDelay.min"
            :max="RANGES.autosaveDelay.max"
            :step="RANGES.autosaveDelay.step"
            :aria-label="t('set.autosave')"
            class="settings__slider"
            @update:model-value="value => onSlider('autosaveDelay', value)"
          />
        </div>

        <div class="field field--row">
          <Label class="field__label" for="set-lang">{{ t('set.lang') }}</Label>
          <Select :model-value="props.lang" @update:model-value="onLang">
            <SelectTrigger id="set-lang" class="settings__select border-rule bg-paper text-ink shadow-none">
              <SelectValue />
            </SelectTrigger>
            <SelectContent class="settings__select-content border-rule bg-paper text-ink shadow-none">
              <SelectItem value="zh" class="settings__select-item">
                中文
              </SelectItem>
              <SelectItem value="en" class="settings__select-item">
                English
              </SelectItem>
            </SelectContent>
          </Select>
        </div>
      </section>

      <section class="group" aria-labelledby="set-about">
        <h3 id="set-about" class="group__title">
          {{ t('set.about') }}
        </h3>
        <p class="about">
          {{ licenseBefore }}<span class="field__value">{{ version }}</span>{{ licenseAfter }}
        </p>
        <p class="about about--quiet">
          {{ t('set.motto') }}
        </p>
      </section>

      <p class="foot">
        {{ t('set.foot') }}
      </p>
    </DialogContent>
  </Dialog>
</template>

<style scoped>
/* 头部：44px 一道细线，标题回到正文字号，右侧是可点的键帽 */
.head {
  flex-direction: row;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  height: 44px;
  padding: 0 16px;
  border-bottom: 1px solid var(--rule);
  text-align: left;
}

.head__title {
  margin: 0;
  font: 500 13px/1.3 var(--font-sans);
  letter-spacing: 0.02em;
  color: var(--ink);
}

.head__esc {
  display: inline-flex;
  align-items: center;
  padding: 0;
  border: 0;
  border-radius: var(--radius-ctl);
  background: none;
  cursor: pointer;
}

.head__esc .ui-kbd {
  transition: background var(--dur) var(--ease), color var(--dur) var(--ease);
}

.head__esc:hover .ui-kbd {
  background: var(--active);
  color: var(--ink);
}

.group {
  padding: 14px 16px 10px;
}

/* 组间一条实一档的线：不靠阴影分层 */
.group + .group {
  border-top: 1px solid var(--rule);
}

.group__title {
  margin: 0 0 10px;
  font: 400 11px/1.4 var(--font-mono);
  letter-spacing: 0.1em;
  color: var(--ink-faint);
}

.field {
  display: grid;
  gap: 6px;
  padding: 3px 0;
}

.field__head {
  display: grid;
  grid-template-columns: 1fr auto;
  align-items: center;
  gap: 12px;
  min-height: 22px;
}

.field__label {
  font: 400 13px/1.5 var(--font-sans);
  color: var(--ink);
}

/* 数值是一枚压进纸里的芯片，不是灰字 */
.field__value {
  justify-self: end;
  padding: 1px 6px;
  border-radius: var(--radius-ctl);
  background: var(--kbd-bg);
  color: var(--ink-soft);
  font: 400 11px/1.5 var(--font-mono);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.field__note {
  margin: 2px 0 0;
  color: var(--ink-faint);
  font: 400 11px/1.5 var(--font-sans);
}

.field--row {
  grid-template-columns: 1fr auto;
  align-items: center;
  min-height: 36px;
}

/* 关掉自动保存后，间隔那一行整块变灰、不吃点击 */
.field--off {
  opacity: 0.45;
  pointer-events: none;
}

.field__head--right {
  grid-template-columns: 1fr;
  justify-items: end;
}

.field__text {
  min-width: 0;
}

/* Slider：3px 轨道、方头滑块；hover / 键盘落点给一圈很淡的强调色 */
.settings__slider {
  padding: 8px 0;
}

.settings__slider[data-disabled] {
  opacity: 1;
}

.settings__slider :deep([data-slot='slider-track']) {
  height: 3px;
  background: var(--rule);
  border-radius: 0;
}

.settings__slider :deep([data-slot='slider-range']) {
  background: var(--accent);
  border-radius: 0;
}

.settings__slider :deep([data-slot='slider-thumb']) {
  width: 13px;
  height: 13px;
  border: 1px solid var(--accent);
  border-radius: var(--radius-ctl);
  background: var(--paper);
  box-shadow: none;
  cursor: grab;
}

.settings__slider :deep([data-slot='slider-thumb']:hover),
.settings__slider :deep([data-slot='slider-thumb']:focus-visible) {
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent) 18%, transparent);
  outline: none;
}

.settings__slider :deep([data-slot='slider-thumb']:active) {
  cursor: grabbing;
}

/* Switch：36×20 的小槽，滑块 14 方，左右各留 3px——位移 16px 正好走到另一端 */
.settings__switch {
  width: 36px;
  height: 20px;
  padding: 0 3px;
  border: 0;
  border-radius: 3px;
  background: var(--rule);
  box-shadow: none;
  cursor: pointer;
  transition: background var(--dur) var(--ease);
}

.settings__switch[data-state='checked'] {
  background: var(--accent);
}

.settings__switch[data-state='unchecked'] {
  background: var(--rule);
}

.settings__switch:hover[data-state='unchecked'] {
  background: var(--line-strong);
}

.settings__switch :deep([data-slot='switch-thumb']) {
  width: 14px;
  height: 14px;
  border-radius: var(--radius-ctl);
  background: var(--paper);
  box-shadow: none;
}

/* Tailwind v4 的位移是 translate 属性，写 transform 会和默认值叠加 */
.settings__switch :deep([data-slot='switch-thumb'][data-state='checked']) {
  translate: 16px 0;
}

/* Select：28px 触发器、发丝边框，hover 才浮起来一层 */
.settings__select {
  height: var(--ctl-h);
  min-width: 104px;
  padding: 0 8px;
  border-radius: var(--radius-ctl);
  font: 400 12px/1.5 var(--font-sans);
  transition: background var(--dur) var(--ease), border-color var(--dur) var(--ease);
}

.settings__select:hover {
  background: var(--hover);
}

.settings__select :deep(svg) {
  opacity: 0.4;
}

.settings__select-content {
  border-radius: var(--radius-ctl);
}

.settings__select-item {
  padding: 4px 20px 4px 8px;
  border-radius: var(--radius-ctl);
  font: 400 12px/1.6 var(--font-sans);
}

.about {
  margin: 6px 0 0;
  color: var(--ink-faint);
  font: 400 11px/1.6 var(--font-sans);
}

.about--quiet {
  margin-top: 4px;
}

.foot {
  margin: 0;
  padding: 8px 16px;
  border-top: 1px solid var(--rule);
  color: var(--ink-faint);
  font: 400 10px/1.5 var(--font-mono);
  letter-spacing: 0.04em;
}
</style>
