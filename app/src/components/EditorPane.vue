<script setup lang="ts">
import type { Extension } from '@codemirror/state'
import type { EditorApi, HeadingInfo, ViewMode } from '../shared/contracts'
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { setFocusMode } from '../editor/blocks'
import { createDecoratorExtension, setViewModeEffect } from '../editor/decorate'
import { inlineSpanRules } from '../editor/decorate/inline'
import { closeFindCommand, findStatus, openFindCommand, setFindActive, syncFindStatus } from '../editor/find'
import { collectHeadings } from '../editor/headings'
import { blockSpanRules } from '../editor/rules/block'
import { createEditorExtensions } from '../editor/setup'
import { imageWidgetRules } from '../editor/widgets/image'
import { tableWidgetRules } from '../editor/widgets/table'
import { createImagePasteExtension } from '../lib/paste'
import FindBar from './FindBar.vue'
import MarginMarks from './MarginMarks.vue'

const props = defineProps<{ doc: string, focus?: boolean, path?: string | null, viewMode?: ViewMode }>()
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

function buildExtensions(): Extension[] {
  return [
    ...createEditorExtensions(),
    // 装饰器内核：只扫可见行；块级规则（引用/列表/分割线/任务）→ 行内规则 → 部件（图片/表格）
    createDecoratorExtension({
      mode: viewMode.value,
      spans: [...blockSpanRules, ...inlineSpanRules],
      widgets: [...imageWidgetRules, ...tableWidgetRules],
    }),
    // 粘贴图片：落盘到文档同级 assets/ 再插入相对路径；未保存的文档直接放弃
    createImagePasteExtension({ docPath: () => props.path ?? null }),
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
 */
function syncContent(next: string) {
  const instance = view.value
  if (!instance || next === instance.state.doc.toString())
    return
  applying = true
  instance.setState(EditorState.create({
    doc: next,
    extensions,
    selection: { anchor: 0 },
  }))
  applying = false
  instance.scrollDOM.scrollTop = 0
  // state 重建会把两个状态字段打回默认值，按当前界面的开关补回来
  instance.dispatch({
    effects: [
      setFocusMode.of(!!props.focus),
      setFindActive.of(findStatus.active),
      // 换文件后 state 重建，把当前呈现模式补回去，否则会掉回 follow
      setViewModeEffect.of(viewMode.value),
    ],
  })
  if (findStatus.active)
    syncFindStatus(instance.state)
  emitHeadings()
}

onMounted(() => {
  if (!host.value)
    return
  extensions = buildExtensions()
  view.value = new EditorView({
    parent: host.value,
    state: EditorState.create({ doc: props.doc, extensions }),
  })
  view.value.dispatch({
    effects: [
      setFocusMode.of(!!props.focus),
      setViewModeEffect.of(viewMode.value),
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

watch(
  () => props.focus,
  (on) => {
    view.value?.dispatch({ effects: setFocusMode.of(!!on) })
  },
)

/** 切呈现模式：只重算装饰，不动文档、不重建 state */
function applyViewMode(mode: ViewMode) {
  viewMode.value = mode
  view.value?.dispatch({ effects: setViewModeEffect.of(mode) })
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
  setFocusMode: (on) => {
    view.value?.dispatch({ effects: setFocusMode.of(on) })
  },
  setViewMode: applyViewMode,
  gotoPos,
  setContent: (text) => {
    syncContent(text)
  },
  headings: headingsNow,
}

defineExpose(api)
</script>

<template>
  <div class="pane-root">
    <div ref="host" class="pane" />
    <MarginMarks :view="view" :headings="headingsList" :jump="gotoPos" />
    <FindBar v-if="findStatus.active" :get-view="() => view" @close="closeFind" />
  </div>
</template>

<style scoped>
.pane-root {
  position: relative;
  height: 100%;
}
.pane {
  height: 100%;
  animation: rise-in var(--dur) var(--ease) both;
}

/* 专注模式下页边不跟着压暗，否则会显得凭空浮出；行号本就只在当前块出现 */

/* 窄窗下页边让路：行号整列隐去，正文优先 */
@media (width < 640px) {
  .pane :deep(.cm-margin-num) {
    display: none;
  }
}
</style>
