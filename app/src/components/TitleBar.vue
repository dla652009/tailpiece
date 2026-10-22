<script setup lang="ts">
import { isTauri } from '../lib/ipc'

defineProps<{ name: string, dirty: boolean, focus: boolean, dark: boolean }>()
const emit = defineEmits<{ toggleFocus: [], toggleDark: [], openRecent: [] }>()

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
      <button class="act" title="最近文件" @click="emit('openRecent')">
        最近
      </button>
      <button class="act" :aria-pressed="focus" title="专注模式" @click="emit('toggleFocus')">
        {{ focus ? "退出专注" : "专注" }}
      </button>
      <button class="act" :aria-pressed="dark" title="夜墨主题" @click="emit('toggleDark')">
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
