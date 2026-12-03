<script setup lang="ts">
import type { EditorView } from '@codemirror/view'
import { replaceAll, replaceNext, setSearchQuery } from '@codemirror/search'
import { ChevronDown, ChevronUp, X } from '@lucide/vue'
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
 *
 * 三种结果状态各有各的样子，不能糊成一个灰字：
 * 命中 =「第几个 / 共几个」，当前那个用正文墨色压一档；无匹配 = 淡墨的「无匹配」；
 * 正则写错 = 朱色、输入框描边转朱，且上/下按钮禁用（没有命中可走）。
 * 这条细条由键盘唤出，所以它出现时不做什么入场动效——按键到看见是同一帧。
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

/** 正则写坏时 findStatus.error 非空（命中数也一并归零）；文案走 i18n 的 find.invalid，这里只读真假 */
const invalid = computed(() => !!findStatus.error)

const state = computed<'idle' | 'hit' | 'empty' | 'invalid'>(() => {
  if (invalid.value)
    return 'invalid'
  if (!findMemory.query)
    return 'idle'
  return findStatus.total === 0 ? 'empty' : 'hit'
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
  // 输入即定位：还没有落在命中上就先跳第一个，跳完再数一遍，计数才不是 0/n
  if (findStatus.total > 0 && findStatus.current === 0) {
    stepNext(view)
    syncFindStatus(view.state)
  }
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
  if (event.isComposing || event.keyCode === 229)
    return
  if (event.key === 'Escape') {
    event.preventDefault()
    emit('close')
  }
  else if (event.key === 'Enter') {
    event.preventDefault()
    // 在替换框里回车 = 替换这一处；在查找框里回车 = 跳到下一处
    if (event.target === elOf(replaceInput.value) && findStatus.total > 0 && !findStatus.error) {
      replaceOne()
      return
    }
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
watch(() => findMemory.query, applyQuery)
</script>

<template>
  <div class="findbar" role="search" :aria-label="t('find.region')" @keydown="onKeydown">
    <div class="findbar__inner">
      <div class="findbar__row">
        <Input
          ref="queryInput"
          v-model="findMemory.query"
          class="findbar__input"
          :class="{ 'is-invalid': invalid }"
          :placeholder="t('find.placeholder')"
          :aria-label="t('find.query.aria')"
          :aria-invalid="invalid || undefined"
          spellcheck="false"
          autocapitalize="off"
          autocomplete="off"
        />
        <output
          class="findbar__count"
          :class="{ 'is-error': state === 'invalid', 'is-empty': state === 'empty' }"
          aria-live="polite"
        >
          <template v-if="state === 'hit'">
            <span class="findbar__cur">{{ findStatus.current }}</span><span class="findbar__total">/{{ findStatus.total }}</span>
          </template>
          <template v-else-if="state === 'empty'">
            {{ t('find.empty') }}
          </template>
          <template v-else-if="state === 'invalid'">
            {{ t('find.invalid') }}
          </template>
        </output>
        <div class="findbar__tools">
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
          <Button
            variant="ghost"
            class="findbar__btn findbar__btn--icon"
            :disabled="state !== 'hit'"
            :title="t('find.prev.title', { keys: 'Shift+Enter' })"
            :aria-label="t('find.prev')"
            @click="prev"
          >
            <ChevronUp />
          </Button>
          <Button
            variant="ghost"
            class="findbar__btn findbar__btn--icon"
            :disabled="state !== 'hit'"
            :title="t('find.next.title', { keys: 'Enter' })"
            :aria-label="t('find.next')"
            @click="next"
          >
            <ChevronDown />
          </Button>
          <span class="findbar__sep" aria-hidden="true" />
          <Button
            variant="ghost"
            class="findbar__btn findbar__btn--word"
            :class="{ 'is-on': replacing }"
            :aria-pressed="replacing"
            :title="t('find.replace')"
            :aria-label="t('find.replace')"
            @click="toggleReplace"
          >
            {{ t('find.replace') }}
          </Button>
          <Button
            variant="ghost"
            class="findbar__btn findbar__btn--icon"
            :title="t('find.close.title', { keys: 'Esc' })"
            :aria-label="t('find.close')"
            @click="emit('close')"
          >
            <X />
          </Button>
        </div>
      </div>

      <div v-if="replacing" class="findbar__row findbar__row--replace">
        <Input
          ref="replaceInput"
          v-model="findMemory.replace"
          class="findbar__input"
          :placeholder="t('find.replace.placeholder')"
          :aria-label="t('find.replace.aria')"
          spellcheck="false"
          autocomplete="off"
        />
        <div class="findbar__tools">
          <Button variant="ghost" class="findbar__btn findbar__btn--word" :disabled="state !== 'hit'" @click="replaceOne">
            {{ t('find.replace') }}
          </Button>
          <Button variant="ghost" class="findbar__btn findbar__btn--word" :disabled="state !== 'hit'" @click="replaceAllNow">
            {{ t('find.replaceAll') }}
          </Button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
/* 悬浮在正文右上角：不占版面，开合都不会把文字顶下去。
   外层只负责定位，不接点击（卡片自己接），压在正文上的那一片仍然能选中文字。 */
.findbar {
  position: absolute;
  top: 8px;
  right: 12px;
  z-index: 12;
  display: flex;
  justify-content: flex-end;
  pointer-events: none;
  /* 唤出时只有一档淡入 + 2px 落位：不缩放、不弹跳，键盘按下去就能开始打字 */
  animation: findbar-in var(--dur) var(--ease-out) both;
}

/* 面板本体：一层窗棂色 + 发丝边，输入框在最左、动作贴右，两行左边界对齐 */
.findbar__inner {
  display: flex;
  flex-direction: column;
  gap: 5px;
  min-width: 0;
  max-width: 100%;
  padding: 6px 8px;
  border: 1px solid var(--line-strong);
  border-radius: var(--radius-ctl);
  background: var(--chrome);
  /* 浮在纸面上：只这枚卡片吃点击 */
  pointer-events: auto;
}

.findbar__row {
  display: flex;
  align-items: center;
  gap: 4px;
}

.findbar__tools {
  display: flex;
  align-items: center;
  gap: 2px;
  margin-left: 2px;
}

/* 导航与「替换」之间一道发丝线：分组不靠底色 */
.findbar__sep {
  width: 1px;
  height: 14px;
  margin: 0 3px;
  background: var(--rule);
}

@keyframes findbar-in {
  from {
    opacity: 0;
    translate: 0 -2px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .findbar {
    animation: none;
  }
}
/* 输入框是这条上唯一有框的东西：一枚贴在纸上的方框，边比条的分隔线实一档。
   两行同宽，替换框才和查找框左右对齐。 */
.findbar :deep(.findbar__input) {
  flex: none;
  width: min(300px, 44vw);
  min-width: 132px;
  height: 26px;
  padding: 0 8px;
  font-family: var(--font-sans);
  font-size: 12px;
  line-height: 1.4;
  color: var(--ink);
  background: var(--paper);
  border: 1px solid var(--line-strong);
  border-radius: var(--radius-ctl);
  transition: border-color var(--dur) var(--ease);
}
.findbar :deep(.findbar__input::placeholder) {
  color: var(--ink-faint);
}
/* 正则写坏不是「没结果」，是「这句话没法读」：框自己转朱，与计数同一支笔 */
.findbar :deep(.findbar__input.is-invalid) {
  border-color: var(--mark);
}
/* 计数是一位数一条：当前命中用正文墨色压一档，总数淡下去 */
.findbar__count {
  flex: none;
  min-width: 5.5ch;
  padding: 0 3px 0 5px;
  color: var(--ink-faint);
  font-family: var(--font-sans);
  font-size: 11px;
  line-height: 1.4;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.findbar__cur {
  color: var(--ink);
  font-weight: 600;
}
.findbar__total {
  color: var(--ink-faint);
}
.findbar__count.is-empty {
  color: var(--ink-faint);
}
.findbar__count.is-error {
  color: var(--mark);
}
.findbar :deep(.findbar__btn) {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  height: 26px;
  min-width: 26px;
  padding: 0 6px;
  font-family: var(--font-mono);
  font-size: 11px;
  font-weight: 400;
  color: var(--ink-faint);
  border-radius: var(--radius-ctl);
  transition:
    color var(--dur) var(--ease),
    background var(--dur) var(--ease);
}
.findbar :deep(.findbar__btn--icon) {
  padding: 0;
}
/* 文字按钮：这不是代码，用界面字，尺寸回到 11.5px，别一格 mono 把整条拉硬 */
.findbar :deep(.findbar__btn--word) {
  padding: 0 8px;
  font-family: var(--font-sans);
  font-size: 11.5px;
  letter-spacing: 0.02em;
}
/* 图标是一套描边，不是字形：1.5 看着才像笔画的 */
.findbar :deep(.findbar__btn svg) {
  width: 14px;
  height: 14px;
  stroke-width: 1.5;
}
.findbar :deep(.findbar__btn:hover) {
  color: var(--ink);
  background: var(--hover);
}
.findbar :deep(.findbar__btn:active) {
  background: var(--active);
}
/* 按下的开关（正则 / 替换）不只是换字色，底纹也压住：这是「开着」的状态，不是 hover */
.findbar :deep(.findbar__btn.is-on) {
  color: var(--brand);
  background: var(--active);
}
.findbar :deep(.findbar__btn:disabled) {
  opacity: 0.4;
}
/* 键盘落点：2px 实色环（--focus），与全站一致 */
.findbar :deep(.findbar__input:focus-visible),
.findbar :deep(.findbar__btn:focus-visible) {
  outline: 2px solid var(--focus);
  outline-offset: 2px;
}
</style>
