<script setup lang="ts">
import type { MessageKey } from '../i18n'
import { ref } from 'vue'
import { AlertDialog, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog'
import { useLang } from '../i18n/vue'

/**
 * 三选一确认框：保存 / 丢弃 / 取消。外壳是 shadcn 的 AlertDialog，
 * Esc、遮罩点击、焦点陷阱、三个按钮的 Tab 循环都由组件负责。
 *
 * 只做一件事——在「要离开当前文档」时把选择权交回去。刻意不塞第三个以上的按钮。
 */
defineProps<{
  open: boolean
  titleKey: MessageKey
  messageKey: MessageKey
  name: string
}>()

const emit = defineEmits<{
  save: []
  discard: []
  cancel: []
  restoreFocus: [event: Event]
}>()

const { t } = useLang()

/**
 * 三个选择用原生按钮：`AlertDialogAction` 自带「点完就关」，
 * 它和我们的点击处理器谁先跑不确定——先跑就会把这次点击当成取消，
 * 于是「丢弃」看着点了却没反应。开关一律交给父级的 `open`，
 * 这里只负责把选择报上去；Esc / 点遮罩仍然由 AlertDialog 走 `update:open`。
 */
const saveButton = ref<HTMLButtonElement | null>(null)

function act(kind: 'save' | 'discard') {
  if (kind === 'save')
    emit('save')
  else
    emit('discard')
}

function onOpenChange(value: boolean) {
  if (!value)
    emit('cancel')
}

function focusSave(event: Event) {
  event.preventDefault()
  saveButton.value?.focus()
}
</script>

<template>
  <AlertDialog :open="open" @update:open="onOpenChange">
    <AlertDialogContent
      class="confirm z-[60] w-[min(420px,calc(100vw-2rem))] max-w-[420px] gap-0 bg-paper p-0 sm:max-w-[420px]"
      @open-auto-focus="focusSave"
      @close-auto-focus="emit('restoreFocus', $event)"
    >
      <AlertDialogHeader class="confirm__head">
        <AlertDialogTitle class="confirm__title">
          {{ t(titleKey) }}
        </AlertDialogTitle>
        <AlertDialogDescription class="confirm__message">
          {{ t(messageKey, { name }) }}
        </AlertDialogDescription>
      </AlertDialogHeader>
      <AlertDialogFooter class="confirm__actions">
        <button type="button" class="confirm__ghost" @click="emit('cancel')">
          {{ t('app.unsaved.cancel') }}
        </button>
        <button type="button" class="confirm__ghost confirm__ghost--mark" @click="act('discard')">
          {{ t('app.unsaved.discard') }}
        </button>
        <button ref="saveButton" type="button" class="confirm__primary" @click="act('save')">
          {{ t('app.unsaved.save') }}
        </button>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>
</template>

<style scoped>
/* 未保存确认是「打断」，但不必是「砰一下出现」：一档 150ms 的纯透明度，
   不缩放、不位移，焦点落点与 Esc 都不受影响。减少动效时 --dur 归零。 */
.confirm {
  transition: opacity var(--dur) var(--ease);
}
@starting-style {
  .confirm {
    opacity: 0;
  }
}

/* 三个按钮共用一条细边：取消与丢弃是空心的，保存是实心的、边换品牌色。
   底色与字色写在无层级的 scoped 规则里，才能盖住 shadcn 按钮自带的 dark: 变体
   （那一套是它自己的黑底按钮，和这套纸墨不搭）。 */
.confirm__actions :deep(button) {
  height: var(--ctl-h-sm);
  padding: 0 12px;
  border: 1px solid var(--line-strong);
  border-radius: var(--radius-ctl);
  box-shadow: none;
  font-family: var(--font-sans);
  font-size: 12px;
  font-weight: 400;
  transition:
    background-color var(--dur) var(--ease),
    border-color var(--dur) var(--ease);
}
.confirm__actions :deep(.confirm__ghost) {
  color: var(--ink-soft);
  background: transparent;
}
.confirm__actions :deep(.confirm__ghost:hover) {
  color: var(--ink);
  background: var(--hover);
}
/* 丢弃不是普通取消：字色是朱，hover 也只洇一层很淡的朱 */
.confirm__actions :deep(.confirm__ghost--mark) {
  color: var(--mark);
}
.confirm__actions :deep(.confirm__ghost--mark:hover) {
  color: var(--mark);
  background: color-mix(in srgb, var(--mark) 12%, transparent);
}
.confirm__actions :deep(.confirm__primary) {
  border-color: var(--brand);
  color: var(--paper);
  background: var(--brand);
}
.confirm__actions :deep(.confirm__primary:hover) {
  color: var(--paper);
  background: var(--ink);
}
/* 键盘落点：2px 实色环（--focus），三颗按钮走同一支笔 */
.confirm__actions :deep(button:focus-visible) {
  outline: 2px solid var(--focus);
  outline-offset: 2px;
}

.confirm__head {
  padding: 22px 22px 0;
  text-align: left;
}

.confirm__title {
  margin: 0 0 8px;
  font-family: var(--font-sans);
  font-size: 14px;
  font-weight: 600;
  letter-spacing: 0.01em;
  color: var(--ink);
}

.confirm__message {
  margin: 0;
  font-family: var(--font-sans);
  font-size: 13px;
  line-height: 1.75;
  color: var(--ink-soft);
}

.confirm__actions {
  flex-direction: row;
  justify-content: flex-end;
  gap: 6px;
  padding: 20px 16px 14px;
}
</style>
