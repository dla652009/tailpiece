<script setup lang="ts">
/**
 * 命令面板：命令 / 最近文件 / 跳转标题三合一，全应用唯一浮层。
 * 外壳是 shadcn 的 Dialog，内部是 shadcn 的 Command（reka-ui 的 Listbox）——
 * 筛选、↑↓ 高亮、Enter 选中、Esc 关闭、焦点陷阱都由组件负责；
 * 条目仍由 App.vue 组装，选中后 emit 回去。
 * 命令组允许 App 先用 onCommand 接管（换一屏而不关面板），其余一律 select + close。
 */
import type { MessageKey } from '../i18n/index.ts'
import type { PaletteGroup, PaletteItem } from '../shared/contracts'
import { computed, ref } from 'vue'
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useLang } from '../i18n/vue'
import PaletteBridge from './palette/PaletteBridge.vue'

const props = withDefaults(defineProps<{
  /** 配合 v-model:open 使用；面板自己不持有开关状态 */
  open: boolean
  /** 全集：命令在前、文件在中、标题在后，分组只按 group 字段分 */
  items: PaletteItem[]
  /** 打开时只看某个分组（标题栏「最近」= file）；一旦开始输入就恢复全量搜索 */
  scope?: PaletteGroup | null
  placeholder?: string
  /**
   * 命令组的二级分流，只有 group === 'command' 时才会调用。
   * 返回 true = App 已接管：面板保持打开，不 emit select、焦点留在输入框
   * （用于「跳转标题」这类换一屏的命令）；返回 false / undefined / 抛错则走默认路径。
   */
  onCommand?: (id: string) => boolean | void
}>(), {
  scope: null,
})

const emit = defineEmits<{
  'close': []
  'select': [item: PaletteItem]
  'update:open': [value: boolean]
}>()

const { t } = useLang()

const placeholderText = computed(() => props.placeholder ?? t('palette.placeholder'))

const GROUP_ORDER: PaletteGroup[] = ['command', 'file', 'heading']
const GROUP_KEY: Record<PaletteGroup, MessageKey> = {
  command: 'palette.group.command',
  file: 'palette.group.file',
  heading: 'palette.group.heading',
}

/** 搜索词住在 Command 内部，由 PaletteBridge 抛出来 */
const query = ref('')

const groups = computed<PaletteGroup[]>(() =>
  props.scope && !query.value.trim() ? [props.scope] : GROUP_ORDER,
)

const sections = computed(() =>
  groups.value
    .map(group => ({
      group,
      title: t(GROUP_KEY[group]),
      rows: props.items.filter(item => item.group === group),
    }))
    .filter(section => section.rows.length > 0),
)

interface Segment {
  text: string
  hit: boolean
}

/** 只标标签里第一次命中的那一段；命中在 keywords 里时容器不标位置（和以前一样够用） */
function segmentsFor(item: PaletteItem): Segment[] {
  const q = query.value.trim().toLowerCase()
  if (!q)
    return [{ text: item.label, hit: false }]
  const label = item.label
  const at = label.toLowerCase().indexOf(q)
  if (at < 0)
    return [{ text: label, hit: false }]
  const segments: Segment[] = []
  if (at > 0)
    segments.push({ text: label.slice(0, at), hit: false })
  segments.push({ text: label.slice(at, at + q.length), hit: true })
  if (at + q.length < label.length)
    segments.push({ text: label.slice(at + q.length), hit: false })
  return segments
}

/** 进 textContent 的隐藏文本：让「输入快捷键/拼音别名」也能命中 */
function searchable(item: PaletteItem): string {
  return item.keywords?.join(' ') ?? ''
}

const IS_MAC = typeof navigator !== 'undefined' && /mac/i.test(navigator.platform)
/** 空态提示里那枚重开键：mac 是 ⌘K，其余是 Ctrl+K */
const reopenKey = IS_MAC ? '⌘K' : 'Ctrl+K'

/**
 * hint 有两种：快捷键（⌘S / Ctrl+Shift+S）与目录、「第 12 行」这类说明。
 * 只有前者值得做成键帽——判据是「没有空白、且以修饰键开头」，路径和中文说明都过不了。
 */
function isShortcut(hint: string): boolean {
  return !/\s/.test(hint) && (/^[⌘⇧⌥⌃]/.test(hint) || /^(?:Ctrl|Shift|Alt|Cmd|Meta)\+/.test(hint))
}

/** 键盘走到哪一行，才在那行左缘立一道竖线；指针移入退回纯底纹 */
const kbNav = ref(false)

function onNavKey(event: KeyboardEvent) {
  if (event.key.startsWith('Arrow') || event.key === 'Home' || event.key === 'End')
    kbNav.value = true
}

function onPointerMove() {
  kbNav.value = false
}

function close() {
  emit('update:open', false)
  emit('close')
}

function onOpenChange(value: boolean) {
  if (!value)
    close()
}

/** App 是否接管了这条命令；App 抛出意外错误时退回默认路径，别把面板卡死 */
function tookByApp(id: string): boolean {
  try {
    return props.onCommand?.(id) === true
  }
  catch {
    return false
  }
}

function choose(item: PaletteItem) {
  // 命令组先给 App 一次接管机会（换 scope 之类），其余分组直接走默认路径
  if (item.group === 'command' && props.onCommand && tookByApp(item.id))
    return
  emit('select', item)
  close()
}
</script>

<template>
  <Dialog :open="open" @update:open="onOpenChange">
    <DialogContent
      :show-close-button="false"
      class="palette top-[15vh] max-h-[60vh] w-[min(34rem,calc(100vw-3rem))] max-w-[34rem] sm:max-w-[34rem] translate-y-0 flex-col gap-0 rounded-[var(--radius-ctl)] border-[color:var(--line-strong)] bg-paper p-0 text-ink shadow-none"
    >
      <DialogHeader class="sr-only">
        <DialogTitle>{{ t('palette.dialog') }}</DialogTitle>
        <DialogDescription>{{ placeholderText }}</DialogDescription>
      </DialogHeader>

      <Command class="bg-paper text-ink" @keydown="onNavKey" @pointermove="onPointerMove">
        <PaletteBridge @query="value => (query = value)" />
        <CommandInput :placeholder="placeholderText" class="palette__input" />
        <CommandList class="max-h-[calc(60vh-6rem)] py-1">
          <CommandEmpty class="palette__empty">
            <p class="palette__empty-main">
              {{ t('palette.empty') }}
            </p>
            <p class="palette__empty-hint">
              {{ t('palette.empty.hint', { key: reopenKey }) }}
            </p>
          </CommandEmpty>
          <CommandGroup
            v-for="section in sections"
            :key="section.group"
            :heading="section.title"
            class="palette__group p-0"
          >
            <CommandItem
              v-for="item in section.rows"
              :key="item.id"
              :value="item.id"
              class="palette__row"
              :class="{ 'is-kb': kbNav }"
              @select="choose(item)"
            >
              <span class="palette__label">
                <span
                  v-for="(seg, i) in segmentsFor(item)"
                  :key="i"
                  :class="{ 'is-hit': seg.hit }"
                >{{ seg.text }}</span>
              </span>
              <kbd v-if="item.hint && isShortcut(item.hint)" class="palette__kbd">{{ item.hint }}</kbd>
              <span v-else-if="item.hint" class="palette__hint">{{ item.hint }}</span>
              <span v-if="searchable(item)" class="sr-only">{{ searchable(item) }}</span>
            </CommandItem>
          </CommandGroup>
        </CommandList>
        <p class="palette__foot">
          <span class="palette__keys">
            <kbd>↑</kbd><kbd>↓</kbd>
            <span class="palette__foot-text">{{ t('palette.foot.select') }}</span>
            <span class="palette__dot">·</span>
            <kbd>↵</kbd>
            <span class="palette__foot-text">{{ t('palette.foot.run') }}</span>
          </span>
          <span class="palette__keys">
            <kbd>esc</kbd>
            <span class="palette__foot-text">{{ t('palette.foot.close') }}</span>
          </span>
        </p>
      </Command>
    </DialogContent>
  </Dialog>
</template>

<style scoped>
/* 只做「这套设计需要、但组件默认没有」的覆盖：底色/边框/圆角/阴影走 class，这里管排版 */

/* 输入区：整个面板顶部就是一条输入线，输入框自己不再画边框，也不再单独发光 */
.palette__input {
  height: 100%;
  padding: 0;
  border: 0;
  border-radius: 0;
  outline: none;
  background: transparent;
  box-shadow: none;
  color: var(--ink);
  font: 400 14px/1.4 var(--font-sans);
}

.palette__input::placeholder {
  color: var(--ink-faint);
}

.palette__input:focus-visible {
  outline: none;
}

.palette :deep([data-slot='command-input-wrapper']) {
  height: 44px;
  gap: 8px;
  padding: 0 14px;
  border-bottom: 1px solid var(--rule);
}

/* 放大镜只留个影子：它提示「这里能打字」，不是装饰图标 */
.palette :deep([data-slot='command-input-wrapper'] svg) {
  width: 13px;
  height: 13px;
  margin: 0;
  opacity: 0.32;
}

.palette__empty {
  padding: 28px 0;
  text-align: center;
}

.palette__empty-main {
  margin: 0;
  color: var(--ink-soft);
  font: 400 13px/1.4 var(--font-sans);
}

.palette__empty-hint {
  margin: 6px 0 0;
  color: var(--ink-faint);
  font: 400 11px/1.5 var(--font-sans);
}

/* 分组之间只隔一条线：线是分组的手势，不是装饰 */
.palette__group + .palette__group {
  border-top: 1px solid var(--rule);
}

.palette :deep([data-slot='command-group-heading']) {
  padding: 8px 14px 4px;
  color: var(--ink-faint);
  font: 400 10px/1.4 var(--font-mono);
  letter-spacing: 0.14em;
}

.palette__row {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  height: 32px;
  margin: 0 6px;
  padding: 0 8px;
  border-radius: var(--radius-ctl);
  color: var(--ink);
  font: 400 13px/1.5 var(--font-sans);
  transition: background-color var(--dur) var(--ease), color var(--dur) var(--ease);
}

/* hover 与键盘落点用同一层底纹：都是「这一行现在归你」 */
.palette__row:hover,
.palette__row[data-highlighted] {
  background: var(--hover);
  color: var(--ink);
}

/* 键盘走到这行时，左缘再立一道 2px 的墨线：底纹说「可以点」，竖线说「按 Enter 就是它」 */
.palette__row.is-kb[data-highlighted]::before {
  content: '';
  position: absolute;
  top: 6px;
  bottom: 6px;
  left: 0;
  width: 2px;
  background: var(--brand);
  border-radius: 1px;
}

.palette__label {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.is-hit {
  color: var(--brand);
}

/* 键帽（快捷键）与说明（目录、第 n 行）共用右侧这一格，但只有前者穿制服 */
.palette__kbd {
  flex: 0 0 auto;
  height: 17px;
  min-width: 17px;
  padding: 0 4px;
}

.palette__hint {
  flex: 0 1 auto;
  max-width: 60%;
  overflow: hidden;
  color: var(--ink-faint);
  font: 400 11px/1.5 var(--font-mono);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.palette__row[data-highlighted] .palette__hint {
  color: var(--ink-soft);
}

.palette__foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin: 0;
  padding: 8px 14px;
  border-top: 1px solid var(--rule);
  color: var(--ink-faint);
  font: 400 11px/1.5 var(--font-sans);
}

.palette__keys {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
}

.palette__foot kbd {
  height: 16px;
  min-width: 16px;
  padding: 0 4px;
  font-size: 9px;
}

.palette__dot {
  margin: 0 2px;
}
</style>
