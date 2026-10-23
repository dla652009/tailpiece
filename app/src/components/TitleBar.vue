<script setup lang="ts">
import type { ViewMode } from '../shared/contracts'
import { computed } from 'vue'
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

/** 主题切换的水波从这枚按钮长出去，所以把按钮中心交出去 */
function toggleTheme(event: MouseEvent) {
  const rect = (event.currentTarget as HTMLElement).getBoundingClientRect()
  emit('toggleDark', { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 })
}

/** 正文露多少只用一个汉字表达，悬停给全称——不做菜单、不做分段控件 */
const MODE_GLYPH: Record<ViewMode, string> = { follow: '跟', rendered: '渲', source: '源' }
const MODE_NAME: Record<ViewMode, string> = { follow: '跟随光标', rendered: '全部渲染', source: '源码视图' }
const modeTitle = computed(() => `呈现方式：${MODE_NAME[props.viewMode]} · 点击切换`)
const modeAria = computed(() => `切换正文呈现方式，当前${MODE_NAME[props.viewMode]}`)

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
      <span class="sr" aria-live="polite">{{ dirty ? "未保存" : "已保存" }}</span>
    </div>

    <div class="actions">
      <button class="mode" :title="modeTitle" :aria-label="modeAria" @click="emit('cycleViewMode')">
        {{ MODE_GLYPH[viewMode] }}
      </button>
      <span class="sr" aria-live="polite">{{ MODE_NAME[viewMode] }}</span>
      <button class="act" title="打开文件" @click="emit('openFile')">
        打开
      </button>
      <button class="act" title="最近文件" @click="emit('openRecent')">
        最近
      </button>
      <button class="act" :aria-pressed="focus" title="专注模式" @click="emit('toggleFocus')">
        {{ focus ? "退出专注" : "专注" }}
      </button>
      <button class="act" :aria-pressed="dark" title="夜墨主题" @click="toggleTheme">
        {{ dark ? "纸" : "夜墨" }}
      </button>
      <template v-if="tauri">
        <span class="sep" />
        <button class="win" title="最小化" @click="minimize">
          –
        </button>
        <button class="win" title="最大化" @click="toggleMax">
          □
        </button>
        <button class="win win--close" title="关闭" @click="close">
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
