<script setup lang="ts">
import type { DocTab } from '../lib/tabs'
import type { ViewMode } from '../shared/contracts'
import { Ellipsis, Minus, Search, Square, X } from '@lucide/vue'
import { computed, nextTick, ref, watch } from 'vue'
import { Button } from '@/components/ui/button'
import { useLang } from '../i18n/vue'
import { isTauri } from '../lib/ipc'

const props = defineProps<{
  name: string
  dirty: boolean
  dark: boolean
  viewMode: ViewMode
  hasDocument: boolean
  /** 多签时的签组；单签或空态为 null，标题栏回到「一行名 + 朱点」 */
  tabs: DocTab[] | null
  activeTab: number
}>()

const emit = defineEmits<{
  toggleDark: [point?: { x: number, y: number }]
  openFile: []
  openRecent: []
  openFind: []
  openCommand: []
  cycleViewMode: []
  selectTab: [index: number, keepTabFocus?: boolean]
  closeTab: [index: number]
}>()

const { t } = useLang()

// —— 快捷键：与 lib/commands.ts 同一套口径（mac 连写成 ⌘O，其余拼成 Ctrl+O）——
// 只读不改；命令表仍是唯一事实源，这里只是给 title / aria 补一个"怎么按"

const MAC = typeof navigator !== 'undefined' && /mac/i.test(navigator.platform)
const MOD = MAC ? '⌘' : 'Ctrl'
const combo = (letter: string) => (MAC ? `${MOD}${letter}` : `${MOD}+${letter}`)
/** aria-keyshortcuts 只认规范名：Control / Meta，不认 Ctrl / ⌘ */
const ariaCombo = (letter: string) => `${MAC ? 'Meta' : 'Control'}+${letter}`

const OPEN_KEY = combo('O')
const MODE_KEY = combo('/')

function toggleTheme(event: MouseEvent) {
  emit('toggleDark', event.detail > 0 ? { x: event.clientX, y: event.clientY } : undefined)
}

/**
 * 正文露多少只用一个汉字表达，悬停给全称——不做菜单、不做分段控件。
 * 汉字在这里是符号不是文案：两种语言都留汉字，保证 47px 条内不跳宽；全称/caption 走 i18n。
 */
const MODE_GLYPH: Record<ViewMode, string> = { follow: '跟', rendered: '渲', source: '源' }
const modeName = computed(() => t(`mode.${props.viewMode}`))
/** 全称 + 快捷键走 title；读屏读 aria，快捷键另有 aria-keyshortcuts（DESIGN §8.4） */
const modeTitle = computed(() => `${t('titlebar.mode.title', { name: modeName.value })} · ${MODE_KEY}`)
const modeAria = computed(() => t('titlebar.mode.aria', { name: modeName.value }))
const openTitle = computed(() => `${t('titlebar.open.title')} · ${OPEN_KEY}`)

/** 屏读的保存状态：朱点纯视觉，必须另有一条播报节点（DESIGN §8.4） */
const saveState = computed(() => {
  const state = props.dirty ? t('titlebar.dirty') : t('titlebar.saved')
  const tab = props.tabs?.[props.activeTab]
  return tab ? `${tab.name}：${state}` : state
})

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
const inkline = ref<HTMLElement | null>(null)
const ind = ref({ left: 0, width: 0, visible: false })

/** 墨线两侧各让出 7px：读作一条搭在书口的书签丝带，而不是签条的底边 */
const INK_INSET = 7

/**
 * 只有鼠标点签才滑（150ms transform）；键盘切换、窗口缩放、程序性切换一律立即落位。
 * 记的是「点的是哪根签」，不是一次性的布尔：点签之后 App 会先改签组的身份（存光标/滚动）、
 * 再改活跃索引，中间那次落位几何没变，不该把待滑的意图吃掉。
 * reduced motion 由令牌兜住（--dur 被压到 0ms，见 motion()）。
 */
let slideTo = -1

/** 签元素：按 DOM 顺序与 props.tabs 对齐（墨线是兄弟节点，别拿 children 下标算） */
function tabItems(): HTMLElement[] {
  return Array.from(tabzone.value?.querySelectorAll<HTMLElement>('.tab') ?? [])
}

function tabLabels(): HTMLElement[] {
  return Array.from(tabzone.value?.querySelectorAll<HTMLElement>('.tab__label') ?? [])
}

/** 动效参数只从令牌读：不自己编曲线和时长，reduced motion 也就自动即时 */
function motion(): { duration: number, easing: string } | null {
  const el = inkline.value
  if (!el)
    return null
  const style = getComputedStyle(el)
  const duration = Number.parseFloat(style.getPropertyValue('--dur'))
  if (!duration)
    return null
  return { duration, easing: style.getPropertyValue('--ease').trim() || 'cubic-bezier(0.2, 0, 0, 1)' }
}

/** animate 默认 = 「这次落的正是鼠标点的那根签」；App 那句 moveIndicator() 原样调就对了 */
function moveIndicator(animate: boolean = props.activeTab === slideTo) {
  if (animate)
    slideTo = -1
  const zone = tabzone.value
  const ink = inkline.value
  const previousX = zone && ink
    ? ink.getBoundingClientRect().left - zone.getBoundingClientRect().left + zone.scrollLeft
    : null
  ink?.getAnimations().forEach(animation => animation.cancel())
  const el = props.tabs && props.tabs.length > 1 && props.activeTab >= 0
    ? tabItems()[props.activeTab]
    : undefined
  if (!el) {
    ind.value = { left: 0, width: 0, visible: false }
    return
  }
  const next = { left: el.offsetLeft + INK_INSET, width: el.offsetWidth - INK_INSET * 2, visible: true }
  if (zone && el.offsetLeft < zone.scrollLeft)
    zone.scrollLeft = el.offsetLeft
  if (zone && el.offsetLeft + el.offsetWidth > zone.scrollLeft + zone.clientWidth)
    zone.scrollLeft = el.offsetLeft + el.offsetWidth - zone.clientWidth
  ind.value = next
  if (!animate || previousX === null || previousX === next.left)
    return
  const timing = motion()
  if (!timing)
    return
  inkline.value?.animate([
    { transform: `translateX(${previousX}px)` },
    { transform: `translateX(${next.left}px)` },
  ], timing)
}

watch(
  () => [props.tabs, props.activeTab, props.name],
  () => nextTick(() => moveIndicator()),
  { immediate: true },
)

/** 点签切文档：只有鼠标（detail > 0）且换签才滑；键盘 Enter 触发时 detail 是 0 */
function pickTab(index: number, event: MouseEvent) {
  slideTo = index !== props.activeTab && event.detail > 0 ? index : -1
  emit('selectTab', index)
}

/** 签条方向键：roving tabindex 的配套，不给就只有活跃签能用键盘到达 */
function onTablistKey(event: KeyboardEvent) {
  const count = props.tabs?.length ?? 0
  if (count < 2 || !(event.target instanceof HTMLElement) || event.target.getAttribute('role') !== 'tab')
    return
  const current = props.activeTab
  let next = -1
  if (event.key === 'ArrowRight')
    next = (current + 1) % count
  else if (event.key === 'ArrowLeft')
    next = (current - 1 + count) % count
  else if (event.key === 'Home')
    next = 0
  else if (event.key === 'End')
    next = count - 1
  if (next < 0 || next === current)
    return
  event.preventDefault()
  slideTo = -1
  emit('selectTab', next, true)
}

function focusActiveTab() {
  tabLabels()[props.activeTab]?.focus({ preventScroll: true })
}

defineExpose({ moveIndicator, focusActiveTab })
</script>

<template>
  <header class="bar" data-tauri-drag-region>
    <!-- 页眉花徽：与文末尾花同一套笔法，纯装饰 -->
    <svg class="imprint" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <circle cx="16.2" cy="12" r="2.6" />
      <circle cx="13.3" cy="8" r="2.6" />
      <circle cx="8.6" cy="9.5" r="2.6" />
      <circle cx="8.6" cy="14.5" r="2.6" />
      <circle cx="13.3" cy="16" r="2.6" />
      <circle cx="12" cy="12" r="1.3" />
    </svg>

    <!-- 多签：签条区不带 drag-region，点签才是切文档；空白处仍可拖窗 -->
    <nav
      v-if="tabs && tabs.length > 1"
      ref="tabzone"
      class="tabzone"
      role="tablist"
      :aria-label="t('titlebar.tab.aria')"
      @keydown="onTablistKey"
    >
      <div
        v-for="(tab, i) in tabs"
        :key="tab.path"
        class="tab"
        :class="{ 'tab--on': i === activeTab }"
        @auxclick.middle.prevent="emit('closeTab', i)"
      >
        <button
          class="tab__label"
          type="button"
          role="tab"
          :aria-selected="i === activeTab"
          :aria-label="tab.dirty ? `${tab.name} ${t('titlebar.dirty')}` : undefined"
          :tabindex="i === activeTab ? 0 : -1"
          :title="tab.dirty ? t('titlebar.tab.dirty.title', { name: tab.name }) : tab.name"
          @click="pickTab(i, $event)"
        >
          <span class="tab__name">{{ tab.name }}</span>
          <span v-if="tab.dirty" class="dot" aria-hidden="true" />
        </button>
        <button
          class="tab__close"
          type="button"
          :aria-label="`${t('titlebar.tab.close')} · ${tab.name}`"
          @click.stop="emit('closeTab', i)"
        >
          <X aria-hidden="true" />
        </button>
      </div>
      <span
        v-if="ind.visible"
        ref="inkline"
        class="ind"
        :style="{ width: `${ind.width}px`, transform: `translateX(${ind.left}px)` }"
        aria-hidden="true"
      />
    </nav>

    <!-- 单签 / 空态：回到一行名 + 朱点。名字先截断，工具不受牵连 -->
    <div v-else class="name" data-tauri-drag-region>
      <span class="file" :title="name">{{ name }}</span>
      <span v-if="dirty" class="dot" aria-hidden="true" />
    </div>

    <span class="sr" aria-live="polite">{{ saveState }}</span>

    <!-- 工具：文件一组，视图一组，窗口按钮一组；分组靠 hairline 与留白，不靠底色 -->
    <div class="actions">
      <div class="group">
        <Button
          variant="ghost"
          class="act"
          :title="openTitle"
          :aria-label="t('titlebar.open.title')"
          :aria-keyshortcuts="ariaCombo('O')"
          @click="emit('openFile')"
        >
          {{ t('titlebar.open') }}
        </Button>
        <Button
          variant="ghost"
          class="act"
          :title="t('titlebar.recent.title')"
          :aria-label="t('titlebar.recent.title')"
          @click="emit('openRecent')"
        >
          {{ t('titlebar.recent') }}
        </Button>
      </div>

      <span class="split" aria-hidden="true" />

      <div class="group">
        <Button
          variant="ghost"
          class="mode"
          :title="modeTitle"
          :aria-label="modeAria"
          :aria-keyshortcuts="ariaCombo('/')"
          @click="emit('cycleViewMode')"
        >
          {{ MODE_GLYPH[viewMode] }}
        </Button>
        <Button
          variant="ghost"
          class="act"
          :aria-pressed="dark"
          :title="t('titlebar.dark.title')"
          @click="toggleTheme"
        >
          {{ dark ? t('titlebar.dark.off') : t('titlebar.dark') }}
        </Button>
      </div>

      <span class="split" aria-hidden="true" />
      <div class="group">
        <Button
          variant="ghost"
          class="act utility"
          :disabled="!hasDocument"
          :title="`${t('cmd.edit.find')} · ${combo('F')}`"
          :aria-label="t('cmd.edit.find')"
          :aria-keyshortcuts="ariaCombo('F')"
          @click="emit('openFind')"
        >
          <Search aria-hidden="true" />
        </Button>
        <Button
          variant="ghost"
          class="act utility"
          :title="`${t('palette.dialog')} · ${combo('K')}`"
          :aria-label="t('palette.dialog')"
          :aria-keyshortcuts="ariaCombo('K')"
          @click="emit('openCommand')"
        >
          <Ellipsis aria-hidden="true" />
          <kbd class="key" aria-hidden="true">{{ MAC ? '⌘K' : 'Ctrl K' }}</kbd>
        </Button>
      </div>

      <template v-if="tauri">
        <span class="split" aria-hidden="true" />
        <div class="group">
          <Button variant="ghost" class="win" :title="t('titlebar.minimize')" :aria-label="t('titlebar.minimize')" @click="minimize">
            <Minus aria-hidden="true" />
          </Button>
          <Button variant="ghost" class="win" :title="t('titlebar.maximize')" :aria-label="t('titlebar.maximize')" @click="toggleMax">
            <Square aria-hidden="true" />
          </Button>
          <Button variant="ghost" class="win win--close" :title="t('titlebar.close')" :aria-label="t('titlebar.close')" @click="close">
            <X aria-hidden="true" />
          </Button>
        </div>
      </template>
    </div>
  </header>
</template>

<style scoped>
/* 窗棂一道：标题栏比纸面浅半档（--chrome），正文仍是唯一表面色。签在这条窗棂上不铺底色，
   活跃只由墨色与底边墨线说明（DESIGN §7.4）。 */
.bar {
  height: var(--titlebar-h);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 0 6px 0 10px;
  background: var(--chrome);
  border-bottom: 1px solid var(--rule);
  user-select: none;
  flex: none;
}

/* 页眉花徽：一个 20px 的墨线小花，只交代「这是尾花」，不承担任何操作 */
.imprint {
  width: 18px;
  height: 18px;
  flex: none;
  fill: none;
  stroke: var(--brand);
  stroke-width: 1.1;
  opacity: 0.85;
}

/* 单签 / 空态：文件名让位给工具，长名字截断而不是把窗口按钮挤出窗外 */
.name {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  font-size: 12px;
  color: var(--ink-soft);
  letter-spacing: 0.01em;
}
.file {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dot {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: var(--mark);
  flex: none;
}

/* 窄窗先截短文件名，空间不够时签条可横向滚动。 */
.tabzone {
  position: relative;
  display: flex;
  align-items: stretch;
  height: 100%;
  min-width: 0;
  overflow-x: auto;
  overflow-y: hidden;
  scrollbar-width: none;
  flex: 1 1 0;
}
.tab {
  position: relative;
  display: flex;
  align-items: center;
  min-width: 62px;
  max-width: 205px;
  flex: 0 1 auto;
  color: var(--ink-soft);
  transition: background var(--dur) var(--ease), color var(--dur) var(--ease);
}
/* 签间细竖线：跟标题栏 hairline 同源，落在前签右缘 */
.tab + .tab::before {
  content: '';
  position: absolute;
  left: 0;
  top: 50%;
  width: 1px;
  height: 15px;
  transform: translateY(-50%);
  background: var(--rule);
}
.tab:hover {
  background: var(--hover);
  color: var(--ink);
}
.tab--on {
  background: var(--paper);
  color: var(--ink);
}
.tab__label {
  display: flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
  height: 100%;
  padding: 0 6px 0 12px;
  flex: 1 1 auto;
  border-radius: 0;
  background: none;
  font-size: 12px;
  font-weight: 400;
  color: inherit;
  letter-spacing: 0.01em;
  text-align: left;
}
.tab__name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.tab__close {
  display: grid;
  place-items: center;
  width: 18px;
  height: 18px;
  margin-right: 6px;
  flex: none;
  border-radius: var(--radius-ctl);
  background: none;
  color: var(--ink-faint);
  opacity: 0;
  transition: opacity var(--dur) var(--ease), background var(--dur) var(--ease), color var(--dur) var(--ease);
}
.tab:hover .tab__close,
.tab:focus-within .tab__close {
  opacity: 0.65;
}
.tab__close:hover {
  opacity: 1;
  background: var(--active);
  color: var(--ink);
}
/* 键盘落点：47px 的条里把环收在签内，不越出标题栏 */
.tab__label:focus-visible,
.tab__close:focus-visible {
  outline: 2px solid var(--focus);
  outline-offset: -2px;
}
/* 底边墨线：压在标题栏 hairline 上，像书签丝带搭在书口；位移由 WAAPI 演，CSS 不接时间 */
.ind {
  position: absolute;
  bottom: 0;
  left: 0;
  height: 2px;
  background: var(--brand);
  pointer-events: none;
}

.actions {
  display: flex;
  align-items: center;
  gap: 6px;
  flex: none;
}
.group {
  display: flex;
  align-items: center;
  gap: 2px;
}
.split {
  width: 1px;
  height: 14px;
  flex: none;
  background: var(--rule);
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

.actions :deep(.utility) {
  width: var(--ctl-h);
  padding: 0;
}
.actions :deep(.utility svg),
.tab__close svg {
  width: 15px;
  height: 15px;
  stroke-width: 1.5;
}

/* 命令面板那枚键帽：宽窗才露出来，窄窗只留图标（title 里仍有快捷键） */
.actions :deep(.act:has(.key)) {
  width: auto;
  gap: 6px;
  padding: 0 7px 0 8px;
}
.actions :deep(.key) {
  height: 16px;
  min-width: 0;
  padding: 0 4px;
  font-size: 9.5px;
  color: var(--ink-faint);
}
@media (width < 900px) {
  .actions :deep(.key) {
    display: none;
  }
  .actions :deep(.act:has(.key)) {
    width: var(--ctl-h);
    padding: 0;
  }
}

/* 窗口三键比工具轻一档：14px、1.4 描边，与系统标题栏的克制感对齐 */
.actions :deep(.win svg) {
  width: 14px;
  height: 14px;
  stroke-width: 1.4;
}

@media (width < 540px) {
  .bar {
    gap: 4px;
    padding-inline: 5px;
  }
  .actions,
  .group {
    gap: 1px;
  }
  .actions :deep(.act) {
    padding-inline: 5px;
  }
  .imprint {
    display: none;
  }
  .actions :deep(.utility),
  .actions :deep(.win) {
    width: 24px;
    padding: 0;
  }
}

.sr {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
}
</style>
