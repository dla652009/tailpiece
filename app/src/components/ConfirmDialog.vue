<script setup lang="ts">
import type { MessageKey } from '../i18n'
import { ref, watch } from 'vue'
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog'
import { useLang } from '../i18n/vue'

/**
 * 三选一确认框：保存 / 丢弃 / 取消。外壳是 shadcn 的 AlertDialog，
 * Esc、遮罩点击、焦点陷阱、三个按钮的 Tab 循环都由组件负责。
 *
 * 只做一件事——在「要离开当前文档」时把选择权交回去。刻意不塞第三个以上的按钮。
 */
const props = defineProps<{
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
 * 按下三个按钮里的任一一个，组件内部会顺手把自己关掉；
 * 用这个标记把「用户选了」和「用户按 Esc」区分开，别把选择重复报一遍。
 */
const settled = ref(false)
const saveButton = ref<InstanceType<typeof AlertDialogAction> | null>(null)

watch(() => props.open, (open) => {
  if (open)
    settled.value = false
})

function act(kind: 'save' | 'discard') {
  settled.value = true
  if (kind === 'save')
    emit('save')
  else
    emit('discard')
}

function onOpenChange(value: boolean) {
  if (value)
    return
  if (!settled.value)
    emit('cancel')
  settled.value = false
}

function focusSave(event: Event) {
  event.preventDefault()
  const el = saveButton.value?.$el as HTMLElement | undefined
  el?.focus()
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
        <AlertDialogCancel class="confirm__ghost h-7 px-3 text-xs font-normal focus-visible:ring-0" @click="settled = true; emit('cancel')">
          {{ t('app.unsaved.cancel') }}
        </AlertDialogCancel>
        <AlertDialogAction class="confirm__ghost confirm__ghost--mark h-7 px-3 text-xs font-normal focus-visible:ring-0" @click.prevent="act('discard')">
          {{ t('app.unsaved.discard') }}
        </AlertDialogAction>
        <AlertDialogAction ref="saveButton" class="confirm__primary h-7 px-3 text-xs font-normal focus-visible:ring-0" @click.prevent="act('save')">
          {{ t('app.unsaved.save') }}
        </AlertDialogAction>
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
  border: 1px solid var(--line-strong);
  box-shadow: none;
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
