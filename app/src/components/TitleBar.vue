<script setup lang="ts">
import type { ViewMode } from '../shared/contracts'
import { computed } from 'vue'
import { Button } from '@/components/ui/button'
import { useLang } from '../i18n/vue'
import { isTauri } from '../lib/ipc'

const props = defineProps<{
  name: string
  dirty: boolean
  focus: boolean
  dark: boolean
  viewMode: ViewMode
}>()

const emit = defineEmits<{
  toggleFocus: []
  toggleDark: [point: { x: number, y: number }]
  openFile: []
  openRecent: []
  cycleViewMode: []
}>()

const { t } = useLang()

/** 主题切换的水波从这枚按钮长出去，所以把按钮中心交出去 */
function toggleTheme(event: MouseEvent) {
  const rect = (event.currentTarget as HTMLElement).getBoundingClientRect()
  emit('toggleDark', { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 })
}

/**
 * 正文露多少只用一个汉字表达，悬停给全称——不做菜单、不做分段控件。
 * 汉字在这里是符号不是文案：两种语言都留汉字，保证 32px 条内不跳宽；全称/caption 走 i18n。
 */
const MODE_GLYPH: Record<ViewMode, string> = { follow: '跟', rendered: '渲', source: '源' }
const modeName = computed(() => t(`mode.${props.viewMode}`))
const modeTitle = computed(() => t('titlebar.mode.title', { name: modeName.value }))
const modeAria = computed(() => t('titlebar.mode.aria', { name: modeName.value }))

async function currentWindow() {
  const { getCurrentWindow } = await import('@tauri-apps/api/window')
  return getCurrentWindow()
}

const minimize = async () => (await currentWindow()).minimize()
const toggleMax = async () => (await currentWindow()).toggleMaximize()
const close = async () => (await currentWindow()).close()
const tauri = isTauri()
</script>

<template>
  <header class="bar" data-tauri-drag-region>
    <div class="name" data-tauri-drag-region>
      <span class="file">{{ name }}</span>
      <span v-if="dirty" class="dot" aria-hidden="true" />
      <span class="sr" aria-live="polite">{{ dirty ? t('titlebar.dirty') : t('titlebar.saved') }}</span>
    </div>

    <div class="actions">
      <Button variant="ghost" class="mode" :title="modeTitle" :aria-label="modeAria" @click="emit('cycleViewMode')">
        {{ MODE_GLYPH[viewMode] }}
      </Button>
      <span class="sr" aria-live="polite">{{ modeName }}</span>
      <Button variant="ghost" class="act" :title="t('titlebar.open.title')" @click="emit('openFile')">
        {{ t('titlebar.open') }}
      </Button>
      <Button variant="ghost" class="act" :title="t('titlebar.recent.title')" @click="emit('openRecent')">
        {{ t('titlebar.recent') }}
      </Button>
      <Button variant="ghost" class="act" :aria-pressed="focus" :title="t('titlebar.focus.title')" @click="emit('toggleFocus')">
        {{ focus ? t('titlebar.focus.exit') : t('titlebar.focus') }}
      </Button>
      <Button variant="ghost" class="act" :aria-pressed="dark" :title="t('titlebar.dark.title')" @click="toggleTheme">
        {{ dark ? t('titlebar.dark.off') : t('titlebar.dark') }}
      </Button>
      <template v-if="tauri">
        <span class="sep" />
        <Button variant="ghost" class="win" :title="t('titlebar.minimize')" @click="minimize">
          –
        </Button>
        <Button variant="ghost" class="win" :title="t('titlebar.maximize')" @click="toggleMax">
          □
        </Button>
        <Button variant="ghost" class="win win--close" :title="t('titlebar.close')" @click="close">
          ×
        </Button>
      </template>
    </div>
  </header>
</template>

<style scoped>
.bar {
  height: var(--titlebar-h);
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 8px 0 16px;
  border-bottom: 1px solid var(--rule);
  user-select: none;
  flex: none;
}
.name {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: var(--ink-soft);
  letter-spacing: 0.01em;
}
.dot {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: var(--mark);
}
.actions {
  display: flex;
  align-items: center;
  gap: 2px;
}
/* 标题栏里的动作按钮仍是「一行字」，但现在摸得着：给足高、给底纹、给反馈 */
.actions :deep(.act),
.actions :deep(.win) {
  height: var(--ctl-h-sm);
  padding: 0 8px;
  font-size: 12px;
  font-weight: 400;
  color: var(--ink-faint);
  border-radius: var(--radius-ctl);
}

.actions :deep(.act:hover),
.actions :deep(.win:hover) {
  background: var(--hover);
  color: var(--ink);
}

.actions :deep(.act:active),
.actions :deep(.win:active) {
  background: var(--active);
}

.actions :deep(.act[aria-pressed='true']) {
  color: var(--accent);
}

.actions :deep(.act[aria-pressed='true']:hover) {
  background: var(--hover);
  color: var(--accent);
}

/* 呈现方式：一枚汉字，点一下轮换。它现在也长成控件的样子，否则没人知道它能点 */
.actions :deep(.mode) {
  height: var(--ctl-h-sm);
  min-width: 26px;
  padding: 0 6px;
  color: var(--ink-soft);
  font-size: 12px;
  font-weight: 400;
  line-height: 1;
  letter-spacing: 0.02em;
  border-radius: var(--radius-ctl);
}

.actions :deep(.mode:hover) {
  color: var(--ink);
  background: var(--hover);
}

/* 窗口按钮：三枚等宽的方块，hover 才有底——它们不该比正文抢眼 */
.actions :deep(.win) {
  width: 32px;
  padding: 0;
  text-align: center;
}

.actions :deep(.win--close:hover) {
  background: color-mix(in srgb, var(--mark) 14%, transparent);
  color: var(--mark);
}

.sep {
  width: 1px;
  height: 14px;
  background: var(--rule);
  margin: 0 6px;
}
.sr {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
}
</style>
