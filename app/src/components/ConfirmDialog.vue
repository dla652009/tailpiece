<script setup lang="ts">
import type { MessageKey } from '../i18n'
import { ref } from 'vue'
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog'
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
}>()

const { t } = useLang()

/**
 * 按下三个按钮里的任一一个，组件内部会顺手把自己关掉；
 * 用这个标记把「用户选了」和「用户按 Esc」区分开，别把选择重复报一遍。
 */
const settled = ref(false)
const saveButton = ref<InstanceType<typeof AlertDialogAction> | null>(null)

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
      class="confirm z-[60] w-[min(420px,calc(100vw-2rem))] max-w-[420px] gap-0 rounded-[2px] border-[var(--line-strong)] bg-paper p-0 shadow-none sm:max-w-[420px]"
      @open-auto-focus="focusSave"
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
        <AlertDialogCancel class="confirm__btn" @click="settled = true; emit('cancel')">
          {{ t('app.unsaved.cancel') }}
        </AlertDialogCancel>
        <AlertDialogAction class="confirm__btn confirm__btn--danger" @click.prevent="act('discard')">
          {{ t('app.unsaved.discard') }}
        </AlertDialogAction>
        <AlertDialogAction ref="saveButton" class="confirm__btn confirm__btn--primary" @click.prevent="act('save')">
          {{ t('app.unsaved.save') }}
        </AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>
</template>

<style scoped>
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

/* 三档层次：取消=安静、丢弃=说得出后果、保存=实底主按钮。
   控件必须看得出主次——它们不是正文，克制不等于没有层级。 */
.confirm :deep(.confirm__btn) {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: var(--ctl-h);
  padding: 0 14px;
  font-family: var(--font-sans);
  font-size: 12px;
  font-weight: 400;
  color: var(--ink-soft);
  background: transparent;
  border: 1px solid transparent;
  border-radius: var(--radius-ctl);
  transition:
    background-color var(--dur) var(--ease),
    color var(--dur) var(--ease),
    border-color var(--dur) var(--ease);
}

.confirm :deep(.confirm__btn:hover) {
  color: var(--ink);
  background: var(--hover);
}

.confirm :deep(.confirm__btn:active) {
  background: var(--active);
}

.confirm :deep(.confirm__btn--danger) {
  color: var(--mark);
}

.confirm :deep(.confirm__btn--danger:hover) {
  color: var(--mark);
  background: color-mix(in srgb, var(--mark) 12%, transparent);
}

.confirm :deep(.confirm__btn--primary) {
  color: var(--paper);
  background: var(--ink);
  border-color: var(--ink);
}

.confirm :deep(.confirm__btn--primary:hover) {
  color: var(--paper);
  background: color-mix(in srgb, var(--ink) 86%, var(--paper));
}

.confirm :deep(.confirm__btn--primary:active) {
  background: color-mix(in srgb, var(--ink) 92%, var(--paper));
}

.confirm :deep(.confirm__btn:focus-visible) {
  outline: 2px solid var(--focus);
  outline-offset: 2px;
}
</style>
