<script setup lang="ts">
import type { Extension } from '@codemirror/state'
import type { EditorApi, HeadingInfo, ViewMode } from '../shared/contracts'
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { convertFileSrc } from '@tauri-apps/api/core'
import { onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { createDecoratorExtension, refreshDecorationsEffect, setViewModeEffect } from '../editor/decorate'
import { createBlockLayer, setBlockModeEffect } from '../editor/decorate/blocks'
import { inlineSpanRules } from '../editor/decorate/inline'
import { closeFindCommand, findStatus, openFindCommand, setFindActive, syncFindStatus } from '../editor/find'
import { collectHeadings } from '../editor/headings'
import { blockSpanRules } from '../editor/rules/block'
import { tailSpanRules } from '../editor/rules/tail'
import { createEditorExtensions } from '../editor/setup'
import { codeWidgetRules } from '../editor/widgets/code'
import { imageWidgetRules, setImageSrcResolver } from '../editor/widgets/image'
import { tableWidgetRules } from '../editor/widgets/table'
import { taskWidgetRules } from '../editor/widgets/task'
import { isTauri } from '../lib/ipc'
import { createImagePasteExtension } from '../lib/paste'
import FindBar from './FindBar.vue'
import MarginMarks from './MarginMarks.vue'

const props = defineProps<{
  doc: string
  path?: string | null
  viewMode?: ViewMode
  notify?: (message: string) => void
}>()
const emit = defineEmits<{
  change: [value: string]
  ready: []
  headings: [items: HeadingInfo[]]
}>()

const host = ref<HTMLElement>()
// EditorView 不能被 Vue 代理，否则 CodeMirror 内部状态会错乱
const view = shallowRef<EditorView | null>(null)
// headings 同一份数据既向上抛（App 做跳转提示），又给右页边标记，避免两处各扫一遍文档
const headingsList = shallowRef<HeadingInfo[]>([])
// 呈现模式：prop 与 setViewMode 都落到这里，再 dispatch 给内核
const viewMode = shallowRef<ViewMode>(props.viewMode ?? 'follow')
let extensions: Extension[] = []
let headingTimer = 0
let applying = false

function headingsNow(): HeadingInfo[] {
  return view.value ? collectHeadings(view.value.state) : []
}

function emitHeadings() {
  window.clearTimeout(headingTimer)
  headingTimer = window.setTimeout(() => {
    headingsList.value = headingsNow()
    emit('headings', headingsList.value)
  }, 120)
}

/**
 * markdown 里存的是 `assets/xxx.png` 这样的相对路径，WebView 会按页面 origin 去取，
 * 必然 404。真机上换成 tpimg:// 协议读本地文件；浏览器预览保持原样（本来就取不到）。
 */
function resolveImageSrc(url: string): string {
  if (!isTauri() || !props.path)
    return url
  // 带 scheme、协议相对、或已经是绝对路径的，一律不碰
  if (/^[a-z][a-z0-9+.-]*:/i.test(url) || url.startsWith('//') || url.startsWith('/'))
    return url
  const base = props.path.replace(/\\/g, '/').replace(/\/[^/]*$/, '')
  const rel = decodeURIComponent(url.split(/[?#]/)[0])
  return convertFileSrc(`${base}/${rel}`, 'tpimg')
}

// 块级层：整个编辑器实例共用一份 field，换文档时 state 重建但 field 复用
const blockLayer = createBlockLayer({ rules: [...tableWidgetRules, ...codeWidgetRules] })

function buildExtensions(): Extension[] {
  return [
    ...createEditorExtensions(),
    // 块级部件（表格）必须走 StateField + 直值装饰，ViewPlugin 拿到跨行区间会抛 RangeError
    blockLayer.extension,
    // 装饰器内核：只扫可见行；块级规则（引用/列表/分割线/任务）→ 行内规则 → 单行部件（图片）
    createDecoratorExtension({
      mode: viewMode.value,
      spans: [...blockSpanRules, ...inlineSpanRules, ...tailSpanRules],
      widgets: [...imageWidgetRules, ...taskWidgetRules],
      blockRanges: blockLayer.ranges,
    }),
    // 粘贴图片：落盘到文档同级 assets/ 再插入相对路径；未保存的文档直接放弃
    createImagePasteExtension({ docPath: () => props.path ?? null, notify: props.notify }),
    EditorView.updateListener.of((update) => {
      if (applying)
        return
      if (update.docChanged) {
        emit('change', update.state.doc.toString())
        emitHeadings()
      }
      if (findStatus.active && (update.docChanged || update.selectionSet))
        syncFindStatus(update.state)
    }),
  ]
}

/**
 * 外部换正文（打开文件 / 新建 / setContent）：整份 state 重建，
 * 撤销栈与光标一起重置——不同文件之间不该能互相 undo。
 * restore 传快照时（切签回来），光标与滚动恢复到离开时的位置。
 */
function syncContent(next: string, restore?: { selection: number, scrollTop: number }) {
  const instance = view.value
  if (!instance || next === instance.state.doc.toString())
    return
  applying = true
  const anchor = restore && restore.selection >= 0
    ? Math.max(0, Math.min(restore.selection, next.length))
    : 0
  instance.setState(EditorState.create({
    doc: next,
    extensions,
    selection: { anchor },
  }))
  applying = false
  instance.scrollDOM.scrollTop = restore && restore.scrollTop >= 0 ? restore.scrollTop : 0
  // state 重建会把两个状态字段打回默认值，按当前界面的开关补回来
  instance.dispatch({
    effects: [
      setFindActive.of(findStatus.active),
      // 换文件后 state 重建，把当前呈现模式补回去，否则会掉回 follow
      setViewModeEffect.of(viewMode.value),
      setBlockModeEffect.of(viewMode.value),
    ],
  })
  if (findStatus.active)
    syncFindStatus(instance.state)
  emitHeadings()
  swapIn(instance.dom)
}

/**
 * 换文档时的 170ms 淡入：只是"这一页换掉了"的一声确认。
 * 打字、滚动、光标移动一律不经过这里，所以不会出现输入被拖慢的观感。
 */
function swapIn(dom: HTMLElement) {
  dom.classList.remove('pane-swap')
  // 强制回流，同一个文件连着换两次也能重新触发
  void dom.offsetWidth
  dom.classList.add('pane-swap')
  dom.addEventListener('animationend', () => dom.classList.remove('pane-swap'), { once: true })
}

onMounted(() => {
  if (!host.value)
    return
  // 图片地址要在第一次渲染前就装好，否则首屏几张图会按相对路径去取
  setImageSrcResolver(resolveImageSrc)
  extensions = buildExtensions()
  view.value = new EditorView({
    parent: host.value,
    state: EditorState.create({ doc: props.doc, extensions }),
  })
  view.value.dispatch({
    effects: [
      setViewModeEffect.of(viewMode.value),
      setBlockModeEffect.of(viewMode.value),
    ],
  })
  view.value.focus()
  emit('ready')
  headingsList.value = headingsNow()
  emit('headings', headingsList.value)
})

watch(
  () => props.doc,
  next => syncContent(next),
)

// 换文件（含另存为）后图片基址变了，内容可能没变，也要按新基址重画一次
watch(
  () => props.path,
  () => view.value?.dispatch({ effects: refreshDecorationsEffect.of(null) }),
)

/** 切呈现模式：只重算装饰，不动文档、不重建 state */
function applyViewMode(mode: ViewMode) {
  viewMode.value = mode
  view.value?.dispatch({ effects: [setViewModeEffect.of(mode), setBlockModeEffect.of(mode)] })
}

watch(
  () => props.viewMode,
  (mode) => {
    if (mode && mode !== viewMode.value)
      applyViewMode(mode)
  },
)

onBeforeUnmount(() => {
  window.clearTimeout(headingTimer)
  setImageSrcResolver(null)
  view.value?.destroy()
  view.value = null
})

function openFind() {
  const instance = view.value
  if (!instance)
    return
  instance.focus()
  openFindCommand(instance)
}

function closeFind() {
  const instance = view.value
  if (!instance) {
    findStatus.active = false
    return
  }
  closeFindCommand(instance)
}

function gotoPos(pos: number) {
  const instance = view.value
  if (!instance)
    return
  const target = Math.max(0, Math.min(pos, instance.state.doc.length))
  instance.dispatch({ selection: { anchor: target }, scrollIntoView: true })
  instance.focus()
}

const api: EditorApi = {
  focus: () => view.value?.focus(),
  openFind,
  closeFind,
  setViewMode: applyViewMode,
  gotoPos,
  setContent: (text, restore) => {
    syncContent(text, restore)
  },
  headings: headingsNow,
  /** 切签快照：光标在文档绝对偏移 + 滚动条位置，签条切换时保存/恢复 */
  snapView: () => {
    const instance = view.value
    if (!instance)
      return { selection: -1, scrollTop: -1 }
    return {
      selection: instance.state.selection.main.head,
      scrollTop: instance.scrollDOM.scrollTop,
    }
  },
}

defineExpose(api)
</script>

<template>
  <div class="pane-root">
    <div class="pane-body">
      <div ref="host" class="pane" />
      <MarginMarks :view="view" :headings="headingsList" :jump="gotoPos" />
      <!-- 浮在正文右上角；锚在这层，才不会跑到标题栏上去 -->
      <FindBar v-if="findStatus.active" :get-view="() => view" @close="closeFind" />
    </div>
  </div>
</template>

<style scoped>
.pane-root {
  position: relative;
  display: flex;
  flex-direction: column;
  height: 100%;
}
.pane-body {
  position: relative;
  flex: 1;
  min-height: 0;
}
.pane {
  height: 100%;
}

/* 换文档：淡入 + 一像素上浮，像翻过一页。只由 setContent 触发（见 swapIn） */
.pane.pane-swap {
  animation: pane-swap var(--dur-swap) var(--ease-out) both;
}

@keyframes pane-swap {
  from {
    opacity: 0.55;
    translate: 0 3px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .pane.pane-swap {
    animation: none;
  }
}

/* 专注模式下页边不跟着压暗，否则会显得凭空浮出；行号本就只在当前块出现 */

/* 窄窗下页边让路：行号整列隐去，正文优先 */
@media (width < 640px) {
  .pane :deep(.cm-margin-num) {
    display: none;
  }
}
</style>
