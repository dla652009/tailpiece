<script setup lang="ts">
import type { Settings } from '../lib/settings'
import type { Lang } from '../shared/contracts'
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { useLang } from '../i18n/vue'
import { appInfo, isTauri } from '../lib/ipc'
import { RANGES } from '../lib/settings'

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
const sheet = ref<HTMLElement | null>(null)

/** 只改一个键，其余原样回抛，父级负责应用与落盘 */
function patch(part: Partial<Settings>) {
  emit('update:settings', { ...props.settings, ...part })
}

function onRange(key: 'fontSize' | 'measure' | 'autosaveDelay', e: Event) {
  const value = (e.target as HTMLInputElement).valueAsNumber
  if (Number.isFinite(value))
    patch({ [key]: value })
}

function onShowTail(e: Event) {
  patch({ showTail: (e.target as HTMLInputElement).checked })
}

function onAutosave(e: Event) {
  patch({ autosave: (e.target as HTMLInputElement).checked })
}

// 语言只往上抛，真正切换与落盘由 App.vue 做
function onLang(e: Event) {
  emit('update:lang', (e.target as HTMLSelectElement).value as Lang)
}

/** 800ms 显示成「0.8 秒」，整秒不拖小数尾巴 */
const delayText = computed(() => {
  const ms = props.settings.autosaveDelay
  if (ms < 1000)
    return t('set.millisecond', { ms })
  return t('set.second', { s: Number((ms / 1000).toFixed(1)) })
})

// 打开时把焦点收进面板，Esc 才有个落点
watch(
  () => props.open,
  async (open) => {
    if (!open)
      return
    await nextTick()
    sheet.value?.focus()
  },
)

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
  <Teleport to="body">
    <Transition name="sheet">
      <div
        v-if="open"
        class="veil"
        role="dialog"
        aria-modal="true"
        :aria-label="t('set.title')"
        @click.self="emit('close')"
        @keydown.esc="emit('close')"
      >
        <section ref="sheet" class="sheet" tabindex="-1">
          <header class="head">
            <h2 class="head__title">
              {{ t('set.title') }}
            </h2>
            <button
              class="head__esc"
              type="button"
              :aria-label="t('set.close')"
              @click="emit('close')"
            >
              Esc
            </button>
          </header>

          <section class="group" aria-labelledby="set-type">
            <h3 id="set-type" class="group__title">
              {{ t('set.typography') }}
            </h3>

            <div class="field">
              <div class="field__head">
                <label class="field__label" for="set-font-size">{{ t('set.fontSize') }}</label>
                <span class="field__value">{{ settings.fontSize }} px</span>
              </div>
              <input
                id="set-font-size"
                class="field__range"
                type="range"
                :min="RANGES.fontSize.min"
                :max="RANGES.fontSize.max"
                :step="RANGES.fontSize.step"
                :value="settings.fontSize"
                @input="onRange('fontSize', $event)"
              >
            </div>

            <div class="field">
              <div class="field__head">
                <label class="field__label" for="set-measure">{{ t('set.measure') }}</label>
                <span class="field__value">{{ settings.measure }} em</span>
              </div>
              <input
                id="set-measure"
                class="field__range"
                type="range"
                :min="RANGES.measure.min"
                :max="RANGES.measure.max"
                :step="RANGES.measure.step"
                :value="settings.measure"
                @input="onRange('measure', $event)"
              >
            </div>

            <div class="field field--row">
              <div class="field__text">
                <label class="field__label" for="set-show-tail">{{ t('set.showTail') }}</label>
                <p class="field__note">
                  {{ t('set.showTailNote') }}
                </p>
              </div>
              <input
                id="set-show-tail"
                class="field__check"
                type="checkbox"
                :checked="settings.showTail"
                @change="onShowTail"
              >
            </div>
          </section>

          <section class="group" aria-labelledby="set-behavior">
            <h3 id="set-behavior" class="group__title">
              {{ t('set.behavior') }}
            </h3>

            <div class="field field--row">
              <div class="field__text">
                <label class="field__label" for="set-autosave">{{ t('set.autosave') }}</label>
                <p class="field__note">
                  {{ t('set.autosaveNote') }}
                </p>
              </div>
              <input
                id="set-autosave"
                class="field__check"
                type="checkbox"
                :checked="settings.autosave"
                @change="onAutosave"
              >
            </div>

            <div class="field" :class="{ 'field--off': !settings.autosave }">
              <div class="field__head field__head--right">
                <span class="field__value">{{ delayText }}</span>
              </div>
              <input
                id="set-autosave-delay"
                class="field__range"
                type="range"
                :aria-label="t('set.autosave')"
                :disabled="!settings.autosave"
                :min="RANGES.autosaveDelay.min"
                :max="RANGES.autosaveDelay.max"
                :step="RANGES.autosaveDelay.step"
                :value="settings.autosaveDelay"
                @input="onRange('autosaveDelay', $event)"
              >
            </div>

            <div class="field field--row">
              <label class="field__label" for="set-lang">{{ t('set.lang') }}</label>
              <select id="set-lang" class="field__select" :value="props.lang" @change="onLang">
                <option value="zh">
                  中文
                </option>
                <option value="en">
                  English
                </option>
              </select>
            </div>
          </section>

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
        </section>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.veil {
  position: fixed;
  inset: 0;
  z-index: 40;
  display: flex;
  justify-content: center;
  align-items: flex-start;
  padding: 14vh 0 0;
  background: color-mix(in srgb, var(--paper) 45%, transparent);
}

.sheet {
  display: flex;
  flex-direction: column;
  width: min(520px, calc(100vw - 3rem));
  max-height: 70vh;
  overflow-y: auto;
  background: var(--paper);
  border: 1px solid var(--rule);
  outline: none;
  transition: transform var(--dur) var(--ease);
}

.head {
  position: sticky;
  top: 0;
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px 20px;
  background: var(--paper);
  border-bottom: 1px solid var(--rule);
}

.head__title {
  flex: 1 1 auto;
  margin: 0;
  font: 400 11px/1.4 var(--font-mono);
  letter-spacing: 0.18em;
  color: var(--ink-soft);
}

.head__esc {
  flex: none;
  padding: 1px 6px;
  background: none;
  border: 1px solid var(--rule);
  color: var(--ink-faint);
  font: 400 10px/1.5 var(--font-mono);
  letter-spacing: 0.04em;
  cursor: pointer;
  transition: color var(--dur) var(--ease), border-color var(--dur) var(--ease);
}

.head__esc:hover {
  color: var(--ink);
  border-color: var(--ink-faint);
}

.group {
  padding: 12px 20px 6px;
}

.group + .group {
  border-top: 1px solid var(--rule);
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

.field__range {
  width: 100%;
  height: 14px;
  margin: 0;
  background: transparent;
  accent-color: var(--accent);
  cursor: pointer;
}

.field__check {
  flex: none;
  width: 14px;
  height: 14px;
  margin: 0;
  accent-color: var(--accent);
  cursor: pointer;
}

.field__select {
  flex: none;
  padding: 2px 6px;
  background: var(--paper);
  border: 1px solid var(--rule);
  border-radius: 0;
  color: var(--ink);
  font: 400 12px/1.5 var(--font-sans);
  cursor: pointer;
}

.field__select:hover {
  border-color: var(--ink-faint);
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
  flex: none;
  margin: 0;
  padding: 8px 20px;
  border-top: 1px solid var(--rule);
  color: var(--ink-faint);
  font: 400 10px/1.5 var(--font-mono);
  letter-spacing: 0.04em;
}

.sheet-enter-active,
.sheet-leave-active {
  transition: opacity var(--dur) var(--ease);
}

.sheet-enter-from,
.sheet-leave-to {
  opacity: 0;
}

.sheet-enter-from .sheet,
.sheet-leave-to .sheet {
  transform: translateY(-4px);
}
</style>
