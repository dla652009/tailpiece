<script setup lang="ts">
import type { MessageKey } from '../i18n/index.ts'
/**
 * 命令面板：命令 / 最近文件 / 跳转标题三合一，全项目唯一浮层。
 * 只负责显示、筛选、键盘导航；条目由 App.vue 组装，选中后 emit 回去。
 * 命令组允许 App 先用 onCommand 接管（换一屏而不关面板），其余一律 select + close。
 */
import type { PaletteGroup, PaletteItem } from '../shared/contracts'
import { computed, nextTick, ref, watch } from 'vue'
import { useLang } from '../i18n/vue'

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
   * 返回 true = App 已接管：面板保持打开，不 emit select、不清输入、焦点留在输入框
   * （用于「跳转标题」这类换一屏的命令）；返回 false / undefined / 抛错则走默认路径（emit select + 关闭）。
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

/** 没传 placeholder 就按当前语言给默认值；外面传了就以外面为准 */
const placeholderText = computed(() => props.placeholder ?? t('palette.placeholder'))

const GROUP_ORDER: PaletteGroup[] = ['command', 'file', 'heading']
const GROUP_KEY: Record<PaletteGroup, MessageKey> = {
  command: 'palette.group.command',
  file: 'palette.group.file',
  heading: 'palette.group.heading',
}

const query = ref('')
const active = ref(0)
const inputEl = ref<HTMLInputElement>()
const listEl = ref<HTMLElement>()

interface Segment {
  text: string
  hit: boolean
}

interface Row {
  item: PaletteItem
  segments: Segment[]
  /** 摊平后的序号，键盘上下键与 aria-activedescendant 都用它 */
  index: number
}

interface Section {
  group: PaletteGroup
  title: string
  rows: Row[]
}

/**
 * 按字符顺序的子串命中：query 的每个字符都要在 text 里依次出现（空格忽略）。
 * 返回命中位置（UTF-16 偏移），没命中返回 null；q 须已是小写。中英文混排直接按字符比。
 */
function findHits(text: string, q: string): number[] | null {
  if (!q)
    return []
  const lower = text.toLowerCase()
  const hits: number[] = []
  let from = 0
  for (const ch of q) {
    if (ch === ' ')
      continue
    const at = lower.indexOf(ch, from)
    if (at < 0)
      return null
    hits.push(at)
    from = at + ch.length
  }
  // 极少数语言 toLowerCase 会改变长度，此时位置不可靠：只报命中，不标位置
  return lower.length === text.length ? hits : []
}

function toSegments(text: string, hits: number[]): Segment[] {
  if (!hits.length)
    return [{ text, hit: false }]
  const segments: Segment[] = []
  let last = 0
  for (const at of hits) {
    if (at > last)
      segments.push({ text: text.slice(last, at), hit: false })
    const width = (text.codePointAt(at) ?? 0) > 0xFFFF ? 2 : 1
    segments.push({ text: text.slice(at, at + width), hit: true })
    last = at + width
  }
  if (last < text.length)
    segments.push({ text: text.slice(last), hit: false })
  return segments
}

/** 标签优先；标签没中再看 hint 与 keywords，命中即可但不高亮 */
function matchItem(item: PaletteItem, q: string): Segment[] | null {
  if (!q)
    return [{ text: item.label, hit: false }]
  const labelHits = findHits(item.label, q)
  if (labelHits)
    return toSegments(item.label, labelHits)
  const extras = [item.hint ?? '', ...(item.keywords ?? [])]
  for (const extra of extras) {
    if (findHits(extra, q))
      return [{ text: item.label, hit: false }]
  }
  return null
}

const groups = computed<PaletteGroup[]>(() =>
  props.scope && !query.value.trim() ? [props.scope] : GROUP_ORDER,
)

const sections = computed<Section[]>(() => {
  const q = query.value.trim().toLowerCase()
  const result: Section[] = []
  let index = 0
  for (const group of groups.value) {
    const rows: Row[] = []
    for (const item of props.items) {
      if (item.group !== group)
        continue
      const segments = matchItem(item, q)
      if (!segments)
        continue
      rows.push({ item, segments, index: index++ })
    }
    if (rows.length)
      result.push({ group, title: t(GROUP_KEY[group]), rows })
  }
  return result
})

const rows = computed(() => sections.value.flatMap(section => section.rows))

function activeId(index: number) {
  return `tp-palette-${index}`
}

function close() {
  emit('update:open', false)
  emit('close')
}

/** App 是否接管了这条命令；App 回抛出意外错误时退回默认路径，别把面板卡死 */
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
  chooseItem(item)
}

/** 默认路径：把选中项上报并关闭面板 */
function chooseItem(item: PaletteItem) {
  emit('select', item)
  close()
}

function move(step: number) {
  const total = rows.value.length
  if (!total)
    return
  active.value = Math.min(Math.max(active.value + step, 0), total - 1)
}

function onKeydown(e: KeyboardEvent) {
  switch (e.key) {
    case 'ArrowDown':
      e.preventDefault()
      e.stopPropagation()
      move(1)
      break
    case 'ArrowUp':
      e.preventDefault()
      e.stopPropagation()
      move(-1)
      break
    case 'Enter': {
      e.preventDefault()
      e.stopPropagation()
      const row = rows.value[active.value]
      if (row)
        choose(row.item)
      break
    }
    case 'Escape':
      e.preventDefault()
      e.stopPropagation()
      close()
      break
    case 'Tab':
      // 浮层里只有输入框一个落点，别把 Tab 漏到编辑器
      e.preventDefault()
      e.stopPropagation()
      break
    default:
      break
  }
}

function scrollActiveIntoView() {
  listEl.value?.querySelector(`[data-index="${active.value}"]`)?.scrollIntoView({ block: 'nearest' })
}

watch(query, () => {
  active.value = 0
})

watch(() => rows.value.length, (total) => {
  if (active.value > total - 1)
    active.value = Math.max(0, total - 1)
})

// 换分组 = 换一屏：清掉上一屏的输入，否则非空 query 会把 scope 盖掉（选中 command 后由 App 改 scope 走到这里）
watch(() => props.scope, () => {
  active.value = 0
  if (props.open && query.value)
    query.value = ''
})

watch(active, () => {
  scrollActiveIntoView()
})

// 每次打开都回到干净状态，并把焦点交给输入框
watch(() => props.open, (open) => {
  if (!open)
    return
  query.value = ''
  active.value = 0
  nextTick(() => {
    inputEl.value?.focus()
    listEl.value?.scrollTo({ top: 0 })
  })
}, { immediate: true })
</script>

<template>
  <Teleport to="body">
    <Transition name="palette">
      <div v-if="open" class="veil" @click.self="close">
        <div class="panel" role="dialog" aria-modal="true" :aria-label="t('palette.dialog')">
          <input
            ref="inputEl"
            v-model="query"
            class="field"
            type="text"
            role="combobox"
            aria-controls="tp-palette-list"
            :aria-expanded="true"
            :aria-activedescendant="rows.length ? activeId(active) : undefined"
            aria-autocomplete="list"
            :placeholder="placeholderText"
            autocomplete="off"
            spellcheck="false"
            @keydown="onKeydown"
          >

          <div id="tp-palette-list" ref="listEl" class="list" role="listbox" :aria-label="t('palette.list')">
            <p v-if="!rows.length" class="empty" role="presentation">
              {{ t('palette.empty') }}
            </p>

            <div
              v-for="section in sections"
              :key="section.group"
              class="group"
              role="group"
              :aria-label="section.title"
            >
              <p class="group__title" aria-hidden="true">
                {{ section.title }}
              </p>
              <div
                v-for="row in section.rows"
                :id="activeId(row.index)"
                :key="row.item.id"
                :data-index="row.index"
                class="row"
                :class="{ 'row--on': row.index === active }"
                role="option"
                :aria-selected="row.index === active"
                @mousemove="active = row.index"
                @click="choose(row.item)"
              >
                <span class="row__label">
                  <span
                    v-for="(seg, i) in row.segments"
                    :key="i"
                    :class="{ 'is-hit': seg.hit }"
                  >{{ seg.text }}</span>
                </span>
                <span v-if="row.item.hint" class="row__hint">{{ row.item.hint }}</span>
              </div>
            </div>
          </div>

          <p class="foot">
            {{ t('palette.foot') }}
          </p>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.veil {
  position: fixed;
  inset: 0;
  z-index: 50;
  display: flex;
  justify-content: center;
  align-items: flex-start;
  padding: 15vh 0 0;
  /* 用纸色把正文褪下去：亮色变淡、夜墨变深，比黑纱更贴合排版气质 */
  background: color-mix(in srgb, var(--paper) 45%, transparent);
}

.panel {
  display: flex;
  flex-direction: column;
  width: min(30rem, calc(100vw - 3rem));
  max-height: 60vh;
  background: var(--paper);
  border: 1px solid var(--rule);
  transition: transform var(--dur) var(--ease);
}

.field {
  flex: none;
  width: 100%;
  padding: 12px 16px;
  border: 0;
  border-bottom: 1px solid var(--rule);
  background: none;
  color: var(--ink);
  font: 400 14px/1.4 var(--font-sans);
  outline: none;
}

.field::placeholder {
  color: var(--ink-faint);
}

.list {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 4px 0;
  scrollbar-width: thin;
}

.empty {
  margin: 0;
  padding: 22px 16px;
  color: var(--ink-faint);
  font: 400 12px/1.4 var(--font-sans);
  text-align: center;
}

.group + .group {
  border-top: 1px solid var(--rule);
}

.group__title {
  margin: 0;
  padding: 8px 16px 3px;
  color: var(--ink-faint);
  font: 400 10px/1.4 var(--font-mono);
  letter-spacing: 0.14em;
}

.row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 16px;
  padding: 6px 16px;
  color: var(--ink-soft);
  font: 400 13px/1.5 var(--font-sans);
  cursor: pointer;
  transition: background var(--dur) var(--ease), color var(--dur) var(--ease);
}

.row--on {
  background: var(--wash);
  color: var(--ink);
}

.row__label {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.is-hit {
  color: var(--accent);
}

.row__hint {
  flex: 0 1 auto;
  max-width: 60%;
  overflow: hidden;
  color: var(--ink-faint);
  font: 400 11px/1.5 var(--font-mono);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.row--on .row__hint {
  color: var(--ink-soft);
}

.foot {
  flex: none;
  margin: 0;
  padding: 6px 16px;
  border-top: 1px solid var(--rule);
  color: var(--ink-faint);
  font: 400 10px/1.5 var(--font-mono);
  letter-spacing: 0.04em;
}

.palette-enter-active,
.palette-leave-active {
  transition: opacity var(--dur) var(--ease);
}

.palette-enter-from,
.palette-leave-to {
  opacity: 0;
}

.palette-enter-from .panel,
.palette-leave-to .panel {
  transform: translateY(-4px);
}
</style>
