<script setup lang="ts">
import type { EditorView } from '@codemirror/view'
import type { HeadingInfo } from '../shared/contracts'
import { onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'

/**
 * 右页边结构标记：只标 h1–h6，一道短横划，不是目录。
 *
 * - 垂直位置 = 标题所在**行盒的中线**（lineBlockAt().top + height / 2），跟着内容滚动。
 *   锚中线而不是行顶：标题行在 markdown.css 里带上了自己的上下留白，行顶已经落进留白里，
 *   划在那儿看起来比标题高出小半格
 * - 层级只靠长度 + 墨色：h1 10px / h2 8 / h3 6 / h4–h6 4，四条中线对齐在同一竖线上
 * - **热区 36×30，划只是里面的一根线**。只有划本身可点（10×2）等于没有入口——
 *   页边刻度也是按钮，热区一律用 px 定，别跟着 font-size 缩
 * - 用原生 `<button>`：Tab 到得了，Enter / Space 天然可点，聚焦环走全局那条 2px
 * - 两道距离 < 10px 合并成一道，取较高级别
 * - 标题集合由 EditorPane 的 headings 传来，组件内不重算文档
 */
const props = defineProps<{
  view: EditorView | null
  headings: HeadingInfo[]
  jump: (pos: number) => void
}>()

interface Tick {
  center: number
  level: number
  pos: number
  label: string
}

const MERGE_GAP = 10
/** 划的中线到版心右缘的留白：版心外面这一条空档够放热区，也不会压到文字上 */
const RAIL_GAP = 34
/** 热区宽度。CSS 的 width 也读这个变量，别在两处各写一个数 */
const HIT_W = 36

const root = ref<HTMLElement>()
const ticks = shallowRef<Tick[]>([])
const edgeRight = ref(RAIL_GAP + HIT_W / 2)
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
    const block = instance.lineBlockAt(pos)
    return { center: origin + block.top + block.height / 2, level: heading.level, pos: heading.pos, label: heading.text }
  })
  raw.sort((a, b) => a.center - b.center)

  const merged: Tick[] = []
  for (const item of raw) {
    const last = merged[merged.length - 1]
    if (last && item.center - last.center < MERGE_GAP) {
      // 太近就叠住：留上面那道，级别取更高的那个
      if (item.level < last.level)
        last.level = item.level
      continue
    }
    merged.push({ ...item })
  }
  ticks.value = merged

  // 热区的右缘：版心右缘再往外「留白 + 半个热区」（划在热区正中）。
  // 版心宽度变化（换字号、设行宽、拉窗口）时跟着走
  edgeRight.value = Math.round(box.right - content.right) - RAIL_GAP - HIT_W / 2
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
    :style="{ '--edge-right': `${edgeRight}px`, '--hit-w': `${HIT_W}px` }"
  >
    <button
      v-for="tick in ticks"
      :key="`${tick.pos}-${tick.level}`"
      type="button"
      class="tick"
      :class="`tick-h${Math.min(tick.level, 6)}`"
      :style="{ top: `${tick.center}px` }"
      :title="tick.label"
      :aria-label="`跳到：${tick.label}`"
      @click="pick(tick)"
    >
      <i aria-hidden="true" />
    </button>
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

/* 一枚透明热区，划是它正中那根线：指得到才算入口。
   30px 高是为了把"一行标题"整条都纳入命中范围，上下各摊 15px。 */
.tick {
  position: absolute;
  right: var(--edge-right);
  display: grid;
  place-items: center;
  width: var(--hit-w);
  height: 30px;
  /* top 给的是行盒中线，自己上下各摊一半 */
  transform: translateY(-50%);
  padding: 0;
  border: 0;
  border-radius: var(--radius-ctl);
  background: none;
  pointer-events: auto;
  cursor: pointer;
  transition: background-color var(--dur) var(--ease);
}

.tick:hover {
  background: var(--hover);
}

/* 页边刻度是按钮，聚焦环跟全局那圈一样：2px、向外 2px */
.tick:focus-visible {
  outline: 2px solid var(--focus);
  outline-offset: 2px;
}

.tick i {
  display: block;
  height: 2px;
  background: var(--ink-faint);
  transition:
    width var(--dur) var(--ease),
    background-color var(--dur) var(--ease);
}

/* 长度只由层级决定；hover / 键盘聚焦统一 +4px 并压到最深墨色 */
.tick-h1 i { width: 10px; background: var(--ink); }
.tick-h2 i { width: 8px; background: var(--ink); }
.tick-h3 i { width: 6px; background: var(--ink-soft); }
.tick-h4 i,
.tick-h5 i,
.tick-h6 i { width: 4px; background: var(--ink-faint); }

.tick:hover i,
.tick:focus-visible i {
  background: var(--ink);
}

.tick-h1:hover i,
.tick-h1:focus-visible i { width: 14px; }
.tick-h2:hover i,
.tick-h2:focus-visible i { width: 12px; }
.tick-h3:hover i,
.tick-h3:focus-visible i { width: 10px; }
.tick-h4:hover i,
.tick-h5:hover i,
.tick-h6:hover i,
.tick-h4:focus-visible i,
.tick-h5:focus-visible i,
.tick-h6:focus-visible i { width: 8px; }
</style>
