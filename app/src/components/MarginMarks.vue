<script setup lang="ts">
import type { EditorView } from '@codemirror/view'
import type { HeadingInfo } from '../shared/contracts'
import { onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'

/**
 * 右页边结构标记：只标 h1–h6，一道短横划，不是目录。
 *
 * - 垂直位置 = 标题所在行的行顶（lineBlockAt(pos).top - scrollTop），跟着内容滚动
 * - 层级只靠长度 + 墨色：h1 10px / h2 8 / h3 6 / h4–h6 4，右端对齐在同一竖线上
 * - 两道距离 < 10px 合并成一道，取较高级别
 * - 标题集合由 EditorPane 的 headings 传来，组件内不重算文档
 */
const props = defineProps<{
  view: EditorView | null
  headings: HeadingInfo[]
  jump: (pos: number) => void
}>()

interface Tick {
  top: number
  level: number
  pos: number
  label: string
}

const MERGE_GAP = 10
/** 行顶端点到页边竖线的留白，让 tick 落在版心外侧 */
const EDGE_GAP = 26

const root = ref<HTMLElement>()
const ticks = shallowRef<Tick[]>([])
const edgeRight = ref(EDGE_GAP)
const hidden = ref(false)

let frame = 0
let scroller: HTMLElement | null = null
let observer: ResizeObserver | null = null

function schedule() {
  if (frame)
    return
  frame = requestAnimationFrame(() => {
    frame = 0
    layout()
  })
}

function layout() {
  const el = root.value
  const instance = props.view
  if (!el || !instance) {
    ticks.value = []
    return
  }
  // 量父容器：本组件 display:none 时自身宽度是 0，用它就会永远醒不过来
  const width = el.parentElement?.clientWidth ?? el.clientWidth
  if (width < 1100) {
    // 窄窗整列退场，跳转标题那条路留给命令面板
    hidden.value = true
    ticks.value = []
    return
  }
  hidden.value = false

  const box = el.getBoundingClientRect()
  const content = instance.contentDOM.getBoundingClientRect()
  const docLength = instance.state.doc.length
  // 行顶屏幕坐标 = documentTop（已含 content 的 paddingTop）+ 行块 top；
  // 只用 lineBlockAt.top - scrollTop 会丢掉 5vh 的 padding，整体偏上
  const origin = instance.documentTop - box.top

  const raw: Tick[] = props.headings.map((heading) => {
    const pos = Math.max(0, Math.min(heading.pos, docLength))
    return { top: origin + instance.lineBlockAt(pos).top, level: heading.level, pos: heading.pos, label: heading.text }
  })
  raw.sort((a, b) => a.top - b.top)

  const merged: Tick[] = []
  for (const item of raw) {
    const last = merged[merged.length - 1]
    if (last && item.top - last.top < MERGE_GAP) {
      // 太近就叠住：留上面那道，级别取更高的那个
      if (item.level < last.level)
        last.level = item.level
      continue
    }
    merged.push({ ...item })
  }
  ticks.value = merged

  // 竖线位置：版心右缘再往外 EDGE_GAP，宽度变化时跟着走
  edgeRight.value = Math.round(box.right - content.right) - EDGE_GAP
}

function attach() {
  const next = props.view?.scrollDOM ?? null
  if (next === scroller)
    return
  detach()
  scroller = next
  if (!scroller)
    return
  scroller.addEventListener('scroll', schedule, { passive: true })
  observer = new ResizeObserver(schedule)
  observer.observe(scroller)
  if (scroller.firstElementChild)
    observer.observe(scroller.firstElementChild)
  schedule()
}

function detach() {
  if (scroller)
    scroller.removeEventListener('scroll', schedule)
  observer?.disconnect()
  observer = null
  scroller = null
}

watch(() => props.view, attach)
watch(() => props.headings, schedule)

onMounted(attach)

onBeforeUnmount(() => {
  detach()
  if (frame)
    cancelAnimationFrame(frame)
  frame = 0
})

function pick(tick: Tick) {
  props.jump(tick.pos)
}
</script>

<template>
  <div
    ref="root"
    class="marks"
    :class="{ hidden }"
    :style="{ '--edge-right': `${edgeRight}px` }"
  >
    <div
      v-for="tick in ticks"
      :key="`${tick.pos}-${tick.level}`"
      class="tick"
      :class="`tick-h${Math.min(tick.level, 6)}`"
      :style="{ top: `${tick.top}px` }"
      role="button"
      tabindex="0"
      :aria-label="`跳到：${tick.label}`"
      @click="pick(tick)"
      @keydown.enter.prevent="pick(tick)"
      @keydown.space.prevent="pick(tick)"
    />
  </div>
</template>

<style scoped>
.marks {
  position: absolute;
  inset: 0;
  overflow: hidden;
  pointer-events: none;
}

.marks.hidden {
  display: none;
}

.tick {
  position: absolute;
  right: var(--edge-right);
  height: 2px;
  pointer-events: auto;
  cursor: pointer;
  background: var(--ink-faint);
  transition:
    width var(--dur) var(--ease),
    background var(--dur) var(--ease);
}

.tick:focus-visible {
  outline: 1px solid var(--accent);
  outline-offset: 2px;
}

/* 长度只由层级决定；hover 统一 +4px 并压到最深墨色 */
.tick-h1 { width: 10px; background: var(--ink); }
.tick-h2 { width: 8px; background: var(--ink); }
.tick-h3 { width: 6px; background: var(--ink-soft); }
.tick-h4,
.tick-h5,
.tick-h6 { width: 4px; background: var(--ink-faint); }

.tick-h1:hover,
.tick-h2:hover,
.tick-h3:hover,
.tick-h4:hover,
.tick-h5:hover,
.tick-h6:hover {
  background: var(--ink);
}

.tick-h1:hover { width: 14px; }
.tick-h2:hover { width: 12px; }
.tick-h3:hover { width: 10px; }
.tick-h4:hover,
.tick-h5:hover,
.tick-h6:hover { width: 8px; }
</style>
