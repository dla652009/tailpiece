<script setup lang="ts">
import type { Settings } from '../lib/settings'
import type { Lang } from '../shared/contracts'
import { computed, onMounted, ref } from 'vue'
import { Button } from '@/components/ui/button'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Separator } from '@/components/ui/separator'
import { Slider } from '@/components/ui/slider'
import { Switch } from '@/components/ui/switch'
import { useLang } from '../i18n/vue'
import { appInfo, isTauri } from '../lib/ipc'
import { RANGES } from '../lib/settings'

/**
 * 设置面板：外观是居中窄面板（不是侧栏），外壳用 shadcn 的 Dialog——
 * Esc、遮罩点击、焦点陷阱都由组件负责；内部用 Slider / Switch / Select / Label。
 * 视觉一律服从设计令牌：去阴影、去圆角、纸色底、细线分组。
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
      class="settings top-[14vh] max-h-[85vh] w-[min(520px,calc(100vw-3rem))] max-w-[520px] translate-y-0 gap-0 overflow-y-auto rounded-none border-rule bg-paper p-0 text-ink shadow-none sm:max-w-[520px]"
    >
      <DialogHeader class="head">
        <DialogTitle class="head__title">
          {{ t('set.title') }}
        </DialogTitle>
        <DialogDescription class="sr-only">
          {{ t('set.motto') }}
        </DialogDescription>
        <DialogClose as-child>
          <Button class="head__esc" variant="ghost" size="xs" :aria-label="t('set.close')">
            Esc
          </Button>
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
            <Label class="field__label">{{ t('set.showTail') }}</Label>
            <p class="field__note">
              {{ t('set.showTailNote') }}
            </p>
          </div>
          <Switch
            :model-value="settings.showTail"
            :aria-label="t('set.showTail')"
            class="settings__switch"
            @update:model-value="value => patch({ showTail: value })"
          />
        </div>
      </section>

      <Separator class="bg-rule" />

      <section class="group" aria-labelledby="set-behavior">
        <h3 id="set-behavior" class="group__title">
          {{ t('set.behavior') }}
        </h3>

        <div class="field field--row">
          <div class="field__text">
            <Label class="field__label">{{ t('set.autosave') }}</Label>
            <p class="field__note">
              {{ t('set.autosaveNote') }}
            </p>
          </div>
          <Switch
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
          <Label class="field__label">{{ t('set.lang') }}</Label>
          <Select :model-value="props.lang" @update:model-value="onLang">
            <SelectTrigger class="settings__select rounded-none border-rule bg-paper text-ink shadow-none">
              <SelectValue />
            </SelectTrigger>
            <SelectContent class="rounded-none border-rule bg-paper text-ink shadow-none">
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

      <Separator class="bg-rule" />

      <section class="group" aria-labelledby="set-about">
        <h3 id="set-about" class="group__title">
          {{ t('set.about') }}
        </h3>
        <p class="about">
          {{ t('set.license', { ver: version }) }}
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
/* 组件默认的阴影/圆角/字号在这里收掉：面板一律纸上细线，不要浮层感 */
.head {
  flex-direction: row;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 20px;
  border-bottom: 1px solid var(--rule);
  text-align: left;
}

.head__title {
  margin: 0;
  font: 400 11px/1.4 var(--font-mono);
  letter-spacing: 0.18em;
  color: var(--ink-soft);
}

.head__esc {
  height: auto;
  padding: 1px 6px;
  border: 1px solid var(--rule);
  border-radius: 0;
  background: none;
  color: var(--ink-faint);
  font: 400 10px/1.5 var(--font-mono);
  letter-spacing: 0.04em;
  box-shadow: none;
  transition: color var(--dur) var(--ease), border-color var(--dur) var(--ease);
}

.head__esc:hover {
  background: none;
  color: var(--ink);
  border-color: var(--ink-faint);
}

.group {
  padding: 12px 20px 6px;
}

.group__title {
  margin: 0 0 4px;
  font: 400 10px/1.4 var(--font-mono);
  letter-spacing: 0.14em;
  color: var(--ink-faint);
}

.field {
  padding: 8px 0;
}

.field__head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 16px;
  margin-bottom: 6px;
}

.field__label {
  font: 400 13px/1.5 var(--font-sans);
  color: var(--ink);
}

.field__value {
  flex: none;
  color: var(--ink-faint);
  font: 400 11px/1.5 var(--font-mono);
  font-variant-numeric: tabular-nums;
}

.field__note {
  margin: 2px 0 0;
  color: var(--ink-faint);
  font: 400 11px/1.5 var(--font-sans);
}

.field--row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
}

/* 关掉自动保存后，间隔那一行整块变灰、不吃点击 */
.field--off {
  opacity: 0.45;
  pointer-events: none;
}

.field__head--right {
  justify-content: flex-end;
}

.field__text {
  flex: 1 1 auto;
  min-width: 0;
}

/* Slider：轨道一条细线、填充用强调色、滑块方形无阴影 */
.settings__slider {
  padding: 6px 0;
}

.settings__slider :deep([data-slot='slider-track']) {
  height: 2px;
  background: var(--rule);
  border-radius: 0;
}

.settings__slider :deep([data-slot='slider-range']) {
  background: var(--accent);
  border-radius: 0;
}

.settings__slider :deep([data-slot='slider-thumb']) {
  width: 9px;
  height: 9px;
  border: 1px solid var(--accent);
  background: var(--paper);
  border-radius: 0;
  box-shadow: none;
}

.settings__slider :deep([data-slot='slider-thumb']:hover),
.settings__slider :deep([data-slot='slider-thumb']:focus-visible) {
  box-shadow: none;
  outline: 1px solid var(--accent);
  outline-offset: 2px;
}

/* Switch：方形滑块，选中态用强调色，未选中用细线色 */
.settings__switch {
  width: 30px;
  height: 16px;
  border: 0;
  border-radius: 0;
  background: var(--rule);
  box-shadow: none;
}

.settings__switch[data-state='checked'] {
  background: var(--accent);
}

.settings__switch[data-state='unchecked'] {
  background: var(--rule);
}

.settings__switch :deep([data-slot='switch-thumb']) {
  width: 12px;
  height: 12px;
  border-radius: 0;
  background: var(--paper);
  box-shadow: none;
}

/* 轨道 30px、滑块 12px，留在两端各 2px；移动量写 translate 而不是 transform */
.settings__switch :deep([data-slot='switch-thumb'][data-state='checked']) {
  translate: 16px 0;
}

/* Select：触发器 12px / 28px 高，下拉去圆角 */
.settings__select {
  height: 28px;
  padding: 0 8px;
  gap: 6px;
  font: 400 12px/1.5 var(--font-sans);
}

.settings__select :deep(svg) {
  opacity: 0.35;
}

.settings__select-item {
  padding: 4px 20px 4px 8px;
  border-radius: 0;
  font: 400 12px/1.6 var(--font-sans);
}

.about {
  margin: 8px 0 0;
  color: var(--ink-soft);
  font: 400 12px/1.6 var(--font-sans);
}

.about--quiet {
  margin-top: 4px;
  color: var(--ink-faint);
  font-size: 11px;
}

.foot {
  margin: 0;
  padding: 8px 20px;
  border-top: 1px solid var(--rule);
  color: var(--ink-faint);
  font: 400 10px/1.5 var(--font-mono);
  letter-spacing: 0.04em;
}
</style>
