<script setup lang="ts">
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands'
import { markdown } from '@codemirror/lang-markdown'
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language'
import { EditorState } from '@codemirror/state'
import {
  drawSelection,
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
} from '@codemirror/view'
import { tags } from '@lezer/highlight'
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'

const props = defineProps<{ doc: string, focus: boolean }>()
const emit = defineEmits<{ change: [value: string], ready: [] }>()

const host = ref<HTMLElement>()
let view: EditorView | null = null
let syncing = false

const highlight = HighlightStyle.define([
  { tag: tags.heading1, fontSize: '1.55em', fontWeight: '600' },
  { tag: tags.heading2, fontSize: '1.28em', fontWeight: '600' },
  { tag: tags.heading3, fontSize: '1.12em', fontWeight: '600' },
  { tag: tags.strong, fontWeight: '600' },
  { tag: tags.emphasis, fontStyle: 'italic' },
  { tag: tags.link, color: 'var(--accent)' },
  { tag: tags.monospace, fontFamily: 'var(--font-mono)', fontSize: '0.86em', background: 'var(--wash)' },
  { tag: tags.quote, color: 'var(--ink-soft)' },
  { tag: tags.processingInstruction, color: 'var(--ink-faint)' },
  { tag: tags.contentSeparator, color: 'var(--ink-faint)' },
])

const theme = EditorView.theme({
  '&': { height: '100%', fontSize: '17px', color: 'var(--ink)', backgroundColor: 'transparent' },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': { fontFamily: 'var(--font-serif)', lineHeight: '1.75', scrollbarWidth: 'thin' },
  /* 版心：34em 居中，页边自然长在两侧 */
  '.cm-content': { maxWidth: 'var(--measure-zh)', margin: '0 auto', padding: '6vh 0 38vh', caretColor: 'var(--accent)' },
  '.cm-line': { padding: '0' },
  '.cm-cursor': { borderLeftColor: 'var(--accent)', borderLeftWidth: '1.5px' },
  '.cm-gutters': {
    backgroundColor: 'transparent',
    border: 'none',
    color: 'var(--ink-faint)',
    fontFamily: 'var(--font-mono)',
    fontSize: '11px',
    userSelect: 'none',
  },
  '.cm-lineNumbers .cm-gutterElement': { padding: '0 2.4em 0 2em', minWidth: '2ch' },
  '.cm-activeLine': { backgroundColor: 'transparent' },
  '.cm-activeLineGutter': { color: 'var(--ink-soft)', backgroundColor: 'transparent' },
  '.cm-selectionBackground, &.cm-focused .cm-selectionBackground': { backgroundColor: 'var(--wash)' },
  '.cm-panels': { backgroundColor: 'var(--paper)', borderColor: 'var(--rule)' },
})

onMounted(() => {
  if (!host.value)
    return
  view = new EditorView({
    parent: host.value,
    state: EditorState.create({
      doc: props.doc,
      extensions: [
        lineNumbers(),
        history(),
        drawSelection(),
        highlightActiveLine(),
        highlightActiveLineGutter(),
        markdown(),
        syntaxHighlighting(highlight),
        EditorView.lineWrapping,
        theme,
        keymap.of([...defaultKeymap, ...historyKeymap]),
        EditorView.updateListener.of((u) => {
          if (u.docChanged && !syncing)
            emit('change', u.state.doc.toString())
        }),
      ],
    }),
  })
  view.focus()
  emit('ready')
})

watch(
  () => props.doc,
  (next) => {
    if (!view || next === view.state.doc.toString())
      return
    syncing = true
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: next }, selection: { anchor: 0 } })
    syncing = false
  },
)

onBeforeUnmount(() => {
  view?.destroy()
  view = null
})

defineExpose({ focus: () => view?.focus() })
</script>

<template>
  <div ref="host" class="pane" :class="{ 'pane--focus': focus }" />
</template>

<style scoped>
.pane {
  height: 100%;
  animation: rise-in 160ms var(--ease) both;
}
.pane--focus :deep(.cm-gutters) {
  opacity: 0;
  transition: opacity var(--dur) var(--ease);
}

/* 窄窗下页边让路：行号整列隐去，正文优先 */
@media (width < 640px) {
  .pane :deep(.cm-gutters) {
    display: none;
  }
}
</style>
