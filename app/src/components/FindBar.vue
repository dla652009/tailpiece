<script setup lang="ts">
import type { EditorView } from '@codemirror/view'
import { replaceAll, replaceNext, setSearchQuery } from '@codemirror/search'
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { findMemory, findStatus, queryFromMemory, stepNext, stepPrevious, syncFindStatus } from '../editor/find'
import { useLang } from '../i18n/vue'

const props = defineProps<{ getView: () => EditorView | null }>()
const emit = defineEmits<{ close: [] }>()

/**
 * 顶部细条，不是 Dialog——弹窗会遮住匹配结果。
 * 搜索状态与计数都在 editor/find.ts；输入框与按钮用 shadcn 的 Input / Button，只覆盖尺寸与配色。
 */
const { t } = useLang()

type InputRef = InstanceType<typeof Input> | null

const queryInput = ref<InputRef>(null)
const replaceInput = ref<InputRef>(null)
const replacing = ref(false)

function elOf(input: InputRef): HTMLInputElement | undefined {
  const node = input?.$el
  return node instanceof HTMLInputElement ? node : undefined
}

const count = computed(() => {
  if (findStatus.error)
    return findStatus.error
  if (!findMemory.query)
    return ''
  if (findStatus.total === 0)
    return t('find.empty')
  return `${findStatus.current}/${findStatus.total}`
})

function focusQuery() {
  nextTick(() => {
    const el = elOf(queryInput.value)
    el?.focus()
    el?.select()
  })
}

function applyQuery() {
  const view = props.getView()
  if (!view)
    return
  view.dispatch({ effects: setSearchQuery.of(queryFromMemory()) })
  syncFindStatus(view.state)
  // 输入即定位：还没有落在命中上就先跳第一个
  if (findStatus.total > 0 && findStatus.current === 0)
    stepNext(view)
}

function next() {
  const view = props.getView()
  if (!view)
    return
  view.dispatch({ effects: setSearchQuery.of(queryFromMemory()) })
  stepNext(view)
  syncFindStatus(view.state)
}

function prev() {
  const view = props.getView()
  if (!view)
    return
  view.dispatch({ effects: setSearchQuery.of(queryFromMemory()) })
  stepPrevious(view)
  syncFindStatus(view.state)
}

function toggleRegex() {
  findMemory.regex = !findMemory.regex
  applyQuery()
}

function toggleReplace() {
  replacing.value = !replacing.value
  if (replacing.value)
    nextTick(() => elOf(replaceInput.value)?.focus())
}

function replaceOne() {
  const view = props.getView()
  if (!view || findStatus.error || findStatus.total === 0)
    return
  view.dispatch({ effects: setSearchQuery.of(queryFromMemory()) })
  replaceNext(view)
  syncFindStatus(view.state)
}

function replaceAllNow() {
  const view = props.getView()
  if (!view || findStatus.error || findStatus.total === 0)
    return
  view.dispatch({ effects: setSearchQuery.of(queryFromMemory()) })
  replaceAll(view)
  syncFindStatus(view.state)
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape') {
    event.preventDefault()
    emit('close')
  }
  else if (event.key === 'Enter') {
    event.preventDefault()
    if (event.shiftKey)
      prev()
    else
      next()
  }
  else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f') {
    event.preventDefault()
    focusQuery()
  }
}

onMounted(focusQuery)
watch(() => findStatus.openCount, focusQuery)
</script>

<template>
  <div class="findbar" role="search" :aria-label="t('find.region')" @keydown="onKeydown">
    <div class="findbar__row">
      <Input
        ref="queryInput"
        v-model="findMemory.query"
        class="findbar__input"
        :placeholder="t('find.placeholder')"
        :aria-label="t('find.query.aria')"
        spellcheck="false"
        autocapitalize="off"
        autocomplete="off"
        @input="applyQuery"
      />
      <span class="findbar__count" :class="{ 'is-error': !!findStatus.error || (findStatus.total === 0 && findMemory.query !== '') }" aria-live="polite">{{ count }}</span>
      <Button
        variant="ghost"
        class="findbar__btn"
        :class="{ 'is-on': findMemory.regex }"
        :aria-pressed="findMemory.regex"
        :title="t('find.regex')"
        :aria-label="t('find.regex')"
        @click="toggleRegex"
      >
        .*
      </Button>
      <Button variant="ghost" class="findbar__btn" :title="t('find.prev.title', { keys: 'Shift+Enter' })" :aria-label="t('find.prev')" @click="prev">
        ↑
      </Button>
      <Button variant="ghost" class="findbar__btn" :title="t('find.next.title', { keys: 'Enter' })" :aria-label="t('find.next')" @click="next">
        ↓
      </Button>
      <Button
        variant="ghost"
        class="findbar__btn"
        :class="{ 'is-on': replacing }"
        :aria-pressed="replacing"
        :title="t('find.replace')"
        :aria-label="t('find.replace')"
        @click="toggleReplace"
      >
        {{ t('find.replace') }}
      </Button>
      <Button variant="ghost" class="findbar__btn" :title="t('find.close.title', { keys: 'Esc' })" :aria-label="t('find.close')" @click="emit('close')">
        ✕
      </Button>
    </div>

    <div v-if="replacing" class="findbar__row">
      <Input
        ref="replaceInput"
        v-model="findMemory.replace"
        class="findbar__input"
        :placeholder="t('find.replace.placeholder')"
        :aria-label="t('find.replace.aria')"
        spellcheck="false"
        autocomplete="off"
      />
      <Button variant="ghost" class="findbar__btn" @click="replaceOne">
        {{ t('find.replace') }}
      </Button>
      <Button variant="ghost" class="findbar__btn" @click="replaceAllNow">
        {{ t('find.replaceAll') }}
      </Button>
    </div>
  </div>
</template>

<style scoped>
.findbar {
  position: absolute;
  inset: 0 0 auto;
  z-index: 10;
  background: var(--paper);
  border-bottom: 1px solid var(--rule);
  animation: findbar-in 120ms var(--ease) both;
}
.findbar__row {
  display: flex;
  align-items: center;
  gap: 8px;
  height: 30px;
  padding: 0 14px;
}
.findbar__row + .findbar__row {
  border-top: 1px solid var(--rule);
}
/* 细条里的输入框没有框：只有一条会发光的底线都没有，就是一行字 */
.findbar :deep(.findbar__input) {
  flex: 1;
  min-width: 0;
  height: auto;
  padding: 2px 0;
  font-family: var(--font-sans);
  font-size: 12px;
  color: var(--ink);
  background: transparent;
  border: 0;
  border-radius: 0;
}
.findbar :deep(.findbar__input::placeholder) {
  color: var(--ink-faint);
}
.findbar__count {
  min-width: 4.5em;
  font-family: var(--font-mono);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  color: var(--ink-faint);
  text-align: right;
  white-space: nowrap;
}
.findbar__count.is-error {
  color: var(--mark);
}
.findbar :deep(.findbar__btn) {
  height: auto;
  padding: 2px 6px;
  font-family: var(--font-mono);
  font-size: 11px;
  font-weight: 400;
  color: var(--ink-faint);
  border-radius: var(--radius-ctl);
  transition:
    color var(--dur) var(--ease),
    background var(--dur) var(--ease);
}
.findbar :deep(.findbar__btn:hover) {
  color: var(--ink);
  background: var(--hover);
}
.findbar :deep(.findbar__btn:active) {
  background: var(--active);
}
.findbar :deep(.findbar__btn.is-on) {
  color: var(--accent);
}
.findbar :deep(.findbar__btn:focus-visible),
.findbar :deep(.findbar__input:focus-visible) {
  outline: 2px solid var(--focus);
  outline-offset: 2px;
}
@keyframes findbar-in {
  from {
    opacity: 0;
    transform: translateY(-4px);
  }
}
</style>
