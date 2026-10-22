<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import EditorPane from './components/EditorPane.vue'
import TitleBar from './components/TitleBar.vue'
import { isTauri, loadPrefs, openFile, readTextFile, saveFile, savePrefs } from './lib/ipc'

const doc = ref('')
const path = ref<string | null>(null)
const saved = ref('')
const opened = ref(false)
const focus = ref(false)
const dark = ref(false)
const error = ref('')

const name = computed(() => {
  if (!path.value)
    return opened.value ? '未命名.md' : 'Tailpiece'
  if (path.value.startsWith('__browser__:'))
    return path.value.slice('__browser__:'.length)
  const parts = path.value.split(/[\\/]/)
  return parts[parts.length - 1] || '未命名.md'
})
const dirty = computed(() => doc.value !== saved.value)

async function open() {
  error.value = ''
  try {
    const picked = await openFile()
    if (!picked)
      return
    doc.value = picked.text
    saved.value = picked.text
    path.value = picked.path
    opened.value = true
  }
  catch (e) {
    error.value = `打不开这个文件：${String(e)}`
  }
}

async function save() {
  error.value = ''
  try {
    const wasUntitled = !path.value
    const target = await saveFile(path.value, doc.value)
    // Tauri 下点了取消：什么都没发生，也不该把状态改成已保存
    if (wasUntitled && target === null && isTauri())
      return
    path.value = target ?? path.value ?? '__browser__:未命名.md'
    saved.value = doc.value
  }
  catch (e) {
    error.value = `保存失败：${String(e)}`
  }
}

function newDoc() {
  doc.value = ''
  saved.value = ''
  path.value = null
  opened.value = true
  error.value = ''
}

function onKey(e: KeyboardEvent) {
  if (!(e.ctrlKey || e.metaKey))
    return
  const key = e.key.toLowerCase()
  if (key === 'o') {
    e.preventDefault()
    open()
  }
  else if (key === 's') {
    e.preventDefault()
    save()
  }
  else if (key === 'n') {
    e.preventDefault()
    newDoc()
  }
}

onMounted(async () => {
  window.addEventListener('keydown', onKey)
  if (isTauri()) {
    try {
      const prefs = await loadPrefs()
      dark.value = prefs.dark ?? false
      focus.value = prefs.focus ?? false
      if (prefs.lastFile) {
        const text = await readTextFile(prefs.lastFile)
        doc.value = text
        saved.value = text
        path.value = prefs.lastFile
        opened.value = true
      }
    }
    catch {
      /* 首次启动没有配置文件，属正常 */
    }
  }
  document.body.classList.toggle('dark', dark.value)
})

onBeforeUnmount(() => window.removeEventListener('keydown', onKey))

function persist() {
  if (!isTauri())
    return
  savePrefs({ lastFile: path.value, dark: dark.value, focus: focus.value }).catch(() => {})
}

function toggleDark() {
  dark.value = !dark.value
  document.body.classList.toggle('dark', dark.value)
  persist()
}

function toggleFocus() {
  focus.value = !focus.value
  persist()
}
</script>

<template>
  <div class="root">
    <TitleBar
      :name="name"
      :dirty="dirty"
      :focus="focus"
      :dark="dark"
      @toggle-focus="toggleFocus"
      @toggle-dark="toggleDark"
    />

    <p v-if="error" class="error" role="alert">
      {{ error }}
      <button class="error__close" @click="error = ''">
        关闭
      </button>
    </p>

    <main class="stage">
      <EditorPane v-if="opened" :doc="doc" :focus="focus" @change="(v) => (doc = v)" />

      <div v-else class="empty">
        <p class="empty__lead">
          尾 花
        </p>
        <p class="empty__hint">
          一个只在意你写了什么的 Markdown 编辑器
        </p>
        <div class="empty__actions">
          <button class="ghost" @click="newDoc">
            新建文档
          </button>
          <button class="solid" @click="open">
            打开文件
          </button>
        </div>
        <p class="empty__keys">
          Ctrl / ⌘ + O 打开 · Ctrl / ⌘ + N 新建 · Ctrl / ⌘ + S 保存
        </p>
      </div>
    </main>
  </div>
</template>

<style scoped>
.root {
  height: 100%;
  display: flex;
  flex-direction: column;
  background: var(--paper);
}
.stage {
  flex: 1;
  min-height: 0;
}
.error {
  margin: 0;
  padding: 8px 16px;
  font-size: 12px;
  color: var(--mark);
  border-bottom: 1px solid var(--rule);
  display: flex;
  justify-content: space-between;
  gap: 12px;
}
.error__close {
  color: var(--ink-faint);
  font-size: 11px;
}
.empty {
  height: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  animation: rise-in 160ms var(--ease) both;
}
.empty__lead {
  margin: 0;
  font-family: var(--font-serif);
  font-size: 30px;
  letter-spacing: 0.24em;
  color: var(--ink);
}
.empty__hint {
  margin: 0;
  font-size: 12px;
  color: var(--ink-faint);
  letter-spacing: 0.04em;
}
.empty__actions {
  display: flex;
  gap: 10px;
  margin-top: 18px;
}
.ghost,
.solid {
  font-size: 12px;
  padding: 7px 16px;
  border-radius: 3px;
  transition:
    color var(--dur) var(--ease),
    background var(--dur) var(--ease),
    border-color var(--dur) var(--ease);
}
.ghost {
  border: 1px solid var(--rule);
  color: var(--ink-soft);
}
.ghost:hover {
  color: var(--ink);
  border-color: var(--ink-faint);
}
.solid {
  background: var(--ink);
  color: var(--paper);
}
.solid:hover {
  background: var(--accent);
}
.empty__keys {
  margin: 22px 0 0;
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--ink-faint);
  letter-spacing: 0.02em;
}
</style>
