<script setup lang="ts">
import type { MessageKey } from '../i18n'
import { nextTick, ref, watch } from 'vue'
import { useLang } from '../i18n/vue'

/**
 * 三选一确认框：保存 / 丢弃 / 取消。
 *
 * 只做一件事——在「要离开当前文档」时把选择权交回去。刻意不塞第三个以上的按钮，
 * 也刻意不做成系统对话框（系统框在 Windows 上是另一套视觉，会打断阅读的连续性）。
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
}>()

const { t } = useLang()
const saveButton = ref<HTMLButtonElement | null>(null)

watch(() => props.open, (open) => {
  if (open)
    nextTick(() => saveButton.value?.focus())
})

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape') {
    event.preventDefault()
    event.stopPropagation()
    emit('cancel')
    return
  }
  // 焦点兜在三个按钮之间，别让 Tab 跑到遮罩后面的编辑器里
  if (event.key !== 'Tab')
    return
  const buttons = [...(event.currentTarget as HTMLElement).querySelectorAll<HTMLButtonElement>('button')]
  if (buttons.length === 0)
    return
  const index = buttons.indexOf(document.activeElement as HTMLButtonElement)
  const next = event.shiftKey ? index - 1 : index + 1
  event.preventDefault()
  buttons[(next + buttons.length) % buttons.length]?.focus()
}
</script>

<template>
  <Transition name="veil">
    <div
      v-if="open"
      class="veil"
      role="dialog"
      aria-modal="true"
      :aria-label="t(titleKey)"
      @keydown="onKeydown"
      @mousedown.self="emit('cancel')"
    >
      <div class="sheet">
        <p class="title">
          {{ t(titleKey) }}
        </p>
        <p class="message">
          {{ t(messageKey, { name }) }}
        </p>
        <div class="actions">
          <button type="button" class="btn" @click="emit('cancel')">
            {{ t('app.unsaved.cancel') }}
          </button>
          <button type="button" class="btn" @click="emit('discard')">
            {{ t('app.unsaved.discard') }}
          </button>
          <button ref="saveButton" type="button" class="btn btn--primary" @click="emit('save')">
            {{ t('app.unsaved.save') }}
          </button>
        </div>
      </div>
    </div>
  </Transition>
</template>

<style scoped>
.veil {
  position: fixed;
  z-index: 60;
  display: grid;
  inset: 0;
  place-items: center;
  background: color-mix(in srgb, var(--paper) 45%, transparent);
}

.sheet {
  min-width: 360px;
  max-width: 420px;
  padding: 20px 22px 16px;
  background: var(--paper);
  border: 1px solid var(--rule);
}

.title {
  margin: 0 0 10px;
  font-family: var(--font-sans);
  font-size: 13px;
  font-weight: 600;
  color: var(--ink);
}

.message {
  margin: 0 0 18px;
  font-family: var(--font-sans);
  font-size: 13px;
  line-height: 1.7;
  color: var(--ink-soft);
}

.actions {
  display: flex;
  justify-content: flex-end;
  gap: 6px;
}

.btn {
  padding: 5px 10px;
  font-family: var(--font-sans);
  font-size: 12px;
  color: var(--ink-soft);
  cursor: pointer;
  background: transparent;
  border: 0;
  transition: color var(--dur) var(--ease), background var(--dur) var(--ease);
}

.btn:hover {
  color: var(--ink);
  background: var(--wash);
}

.btn--primary {
  color: var(--accent);
}

.btn--primary:hover {
  color: var(--accent);
  background: var(--wash);
}

.btn:focus-visible {
  color: var(--ink);
  outline: 1px solid var(--rule);
  outline-offset: -1px;
}

.veil-enter-active,
.veil-leave-active {
  transition: opacity var(--dur) var(--ease);
}

.veil-enter-from,
.veil-leave-to {
  opacity: 0;
}
</style>
