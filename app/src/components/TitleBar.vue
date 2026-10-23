<script setup lang="ts">
import type { ViewMode } from '../shared/contracts'
import { computed } from 'vue'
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
      <button class="mode" :title="modeTitle" :aria-label="modeAria" @click="emit('cycleViewMode')">
        {{ MODE_GLYPH[viewMode] }}
      </button>
      <span class="sr" aria-live="polite">{{ modeName }}</span>
      <button class="act" :title="t('titlebar.open.title')" @click="emit('openFile')">
        {{ t('titlebar.open') }}
      </button>
      <button class="act" :title="t('titlebar.recent.title')" @click="emit('openRecent')">
        {{ t('titlebar.recent') }}
      </button>
      <button class="act" :aria-pressed="focus" :title="t('titlebar.focus.title')" @click="emit('toggleFocus')">
        {{ focus ? t('titlebar.focus.exit') : t('titlebar.focus') }}
      </button>
      <button class="act" :aria-pressed="dark" :title="t('titlebar.dark.title')" @click="toggleTheme">
        {{ dark ? t('titlebar.dark.off') : t('titlebar.dark') }}
      </button>
      <template v-if="tauri">
        <span class="sep" />
        <button class="win" :title="t('titlebar.minimize')" @click="minimize">
          –
        </button>
        <button class="win" :title="t('titlebar.maximize')" @click="toggleMax">
          □
        </button>
        <button class="win win--close" :title="t('titlebar.close')" @click="close">
          ×
        </button>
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
.act,
.win {
  font-size: 11px;
  color: var(--ink-faint);
  padding: 3px 8px;
  border-radius: 3px;
  transition: color var(--dur) var(--ease), background var(--dur) var(--ease);
}
.act:hover,
.win:hover {
  color: var(--ink);
  background: var(--wash);
}
.act[aria-pressed="true"] {
  color: var(--accent);
}
/* 呈现方式状态灯：一枚汉字，点一下轮换；hover 只变墨色，不加底纹（它不是动作，是状态） */
.mode {
  min-width: 22px;
  padding: 3px 4px;
  color: var(--ink-faint);
  font-size: 12px;
  line-height: 1;
  letter-spacing: 0.02em;
  transition: color var(--dur) var(--ease);
}
.mode:hover {
  color: var(--ink);
}
.win {
  width: 30px;
  text-align: center;
}
.win--close:hover {
  color: var(--mark);
}
.sep {
  width: 1px;
  height: 12px;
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
