<script setup lang="ts">
import type { DocTab } from '../lib/tabs'
import type { ViewMode } from '../shared/contracts'
import { computed, nextTick, ref, watch } from 'vue'
import { Button } from '@/components/ui/button'
import { useLang } from '../i18n/vue'
import { isTauri } from '../lib/ipc'

const props = defineProps<{
  name: string
  dirty: boolean
  dark: boolean
  viewMode: ViewMode
  /** 多签时的签组；单签或空态为 null，标题栏回到「一行名 + 朱点」 */
  tabs: DocTab[] | null
  activeTab: number
}>()

const emit = defineEmits<{
  toggleDark: [point: { x: number, y: number }]
  openFile: []
  openRecent: []
  cycleViewMode: []
  selectTab: [index: number]
  closeTab: [index: number]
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

// —— 活跃签的底边墨线：跟随签条几何滑动，单签/空态隐藏 ——

const tabzone = ref<HTMLElement | null>(null)
const ind = ref({ left: 0, width: 0, visible: false })

/** 墨线贴着活跃签：签容器 padding 左 7px 起，宽度 = 签宽 − 14（两侧各留 7px） */
function moveIndicator() {
  const zone = tabzone.value
  if (!zone || !props.tabs || props.tabs.length < 2 || props.activeTab < 0) {
    ind.value = { left: 0, width: 0, visible: false }
    return
  }
  const el = zone.children[props.activeTab] as HTMLElement | undefined
  if (!el) {
    ind.value = { left: 0, width: 0, visible: false }
    return
  }
  ind.value = {
    left: el.offsetLeft + 7,
    width: el.offsetWidth - 14,
    visible: true,
  }
}

watch(
  () => [props.tabs, props.activeTab, props.name],
  () => nextTick(moveIndicator),
  { deep: false },
)

/** 签名超宽截断；字宽变化（窗口缩放、字号）也要重算墨线 */
defineExpose({ moveIndicator })
</script>

<template>
  <header class="bar" data-tauri-drag-region>
    <!-- 多签：签条区不带 drag-region，点签才是切文档；空白处仍可拖窗 -->
    <nav v-if="tabs && tabs.length > 1" ref="tabzone" class="tabzone" :aria-label="t('titlebar.tab.aria')">
      <button
        v-for="(tab, i) in tabs"
        :key="tab.path"
        class="tab"
        :class="{ 'tab--on': i === activeTab }"
        :title="tab.dirty ? t('titlebar.tab.dirty.title', { name: tab.name }) : undefined"
        @click="emit('selectTab', i)"
        @click.middle.prevent="emit('closeTab', i)"
      >
        <span class="tab__name">{{ tab.name }}</span>
        <span v-if="tab.dirty" class="dot" aria-hidden="true" />
        <span
          class="tab__close"
          role="button"
          :aria-label="t('titlebar.tab.close')"
          @click.stop="emit('closeTab', i)"
        >×</span>
      </button>
      <span
        v-if="ind.visible"
        class="ind"
        :style="{ left: `${ind.left}px`, width: `${ind.width}px` }"
        aria-hidden="true"
      />
    </nav>

    <!-- 单签 / 空态：回到一行名 + 朱点 -->
    <div v-else class="name" data-tauri-drag-region>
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

/* —— 文档签：一行文件名 + 细竖线分隔，活跃签由底边墨线指示（DESIGN §7.4） —— */
.tabzone {
  position: relative;
  display: flex;
  align-items: stretch;
  height: 100%;
  min-width: 0;
  overflow: hidden;
  flex: 1;
  margin-right: 8px;
}
.tab {
  position: relative;
  display: flex;
  align-items: center;
  gap: 5px;
  height: auto;
  padding: 0 9px;
  max-width: 180px;
  border: 0;
  background: none;
  border-radius: 0;
  font-size: 12px;
  font-weight: 400;
  color: var(--ink-soft);
  letter-spacing: 0.01em;
  cursor: pointer;
  flex: none;
  transition: background var(--dur) var(--ease), color var(--dur) var(--ease);
}
/* 签间细竖线：跟标题栏 hairline 同源，落在前签右缘 */
.tab + .tab::before {
  content: '';
  position: absolute;
  left: 0;
  top: 9px;
  width: 1px;
  height: 14px;
  background: var(--rule);
}
.tab:hover {
  background: var(--hover);
  color: var(--ink);
}
.tab--on {
  color: var(--ink);
}
.tab__name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.tab__close {
  width: 14px;
  height: 14px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 12px;
  line-height: 1;
  color: var(--ink-faint);
  border-radius: var(--radius-ctl);
  opacity: 0;
  transition: opacity var(--dur) var(--ease);
}
.tab:hover .tab__close {
  opacity: 0.65;
}
.tab__close:hover {
  opacity: 1;
  background: var(--hover);
  color: var(--ink);
}
/* 底边墨线：压在标题栏 hairline 上，像书签丝带搭在书口 */
.ind {
  position: absolute;
  bottom: -1px;
  height: 2px;
  background: var(--ink);
  transition: left 250ms var(--ease), width 250ms var(--ease), opacity var(--dur) var(--ease);
  pointer-events: none;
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
  color: var(--brand);
}

.actions :deep(.act[aria-pressed='true']:hover) {
  background: var(--hover);
  color: var(--brand);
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
