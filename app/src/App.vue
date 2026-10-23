<script setup lang="ts">
import type { Autosaver } from './lib/autosave'
import type { HeadingInfo, PaletteGroup, PaletteItem, RecentFile, ViewMode } from './shared/contracts'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import CommandPalette from './components/CommandPalette.vue'
import EditorPane from './components/EditorPane.vue'
import TitleBar from './components/TitleBar.vue'
import { createAutosaver } from './lib/autosave'
import { buildCommandItems } from './lib/commands'
import { isTauri, loadPrefs, openFile, readTextFile, saveFile, savePrefs } from './lib/ipc'
import { pushRecent } from './lib/recent'
import { VIEW_MODES } from './shared/contracts'

const doc = ref('')
const path = ref<string | null>(null)
const saved = ref('')
const opened = ref(false)
const focus = ref(false)
const dark = ref(false)
/** 正文呈现方式：跟随光标 / 全部渲染 / 源码视图 */
const viewMode = ref<ViewMode>('follow')
const error = ref('')
const headings = ref<HeadingInfo[]>([])
const recent = ref<RecentFile[]>([])

const paletteOpen = ref(false)
const paletteScope = ref<PaletteGroup | null>(null)
/** 拖着文件悬在窗口上时，盖一层「松手打开」的提示 */
const dragging = ref(false)

const editor = ref<InstanceType<typeof EditorPane> | null>(null)

const name = computed(() => {
  if (!path.value)
    return opened.value ? '未命名.md' : 'Tailpiece'
  if (path.value.startsWith('__browser__:'))
    return path.value.slice('__browser__:'.length)
  const parts = path.value.split(/[\\/]/)
  return parts[parts.length - 1] || '未命名.md'
})
const dirty = computed(() => doc.value !== saved.value)

/** 面板右侧灰字用：只留最后两级目录 */
function dirOf(p: string): string {
  const parts = p.split(/[\\/]/).filter(Boolean)
  return parts.slice(-3, -1).join('/')
}

const commandItems = buildCommandItems()
const fileItems = computed<PaletteItem[]>(() =>
  recent.value.map(item => ({
    id: `file:${item.path}`,
    label: item.name,
    hint: dirOf(item.path),
    group: 'file' as const,
  })),
)
const headingItems = computed<PaletteItem[]>(() =>
  headings.value.map(item => ({
    id: `heading:${item.pos}`,
    label: item.text,
    hint: `第 ${item.line} 行`,
    group: 'heading' as const,
  })),
)
const paletteItems = computed(() => [...commandItems, ...fileItems.value, ...headingItems.value])

// —— 写盘 ——

/** 有路径才自动保存；未命名的文档不擅自落盘，也不弹窗 */
async function saveQuiet(): Promise<void> {
  if (!path.value || !dirty.value)
    return
  const text = doc.value
  const target = await saveFile(path.value, text)
  if (target)
    path.value = target
  if (doc.value === text)
    saved.value = text
}

let autosaver: Autosaver | null = null

watch(doc, () => {
  if (opened.value && path.value)
    autosaver?.schedule()
})

// —— 文件动作 ——

function remember(target: string, text: string) {
  path.value = target
  doc.value = text
  saved.value = text
  opened.value = true
  error.value = ''
  recent.value = pushRecent(recent.value, { path: target, name: name.value, at: Date.now() })
  editor.value?.setContent(text)
  editor.value?.focus()
}

async function open() {
  error.value = ''
  try {
    const picked = await openFile()
    if (!picked)
      return
    // 换文件前先把当前文档的最后一笔落盘，别把没保存的改动丢在切换里
    await autosaver?.flush()
    remember(picked.path, picked.text)
  }
  catch (e) {
    error.value = `打不开这个文件：${String(e)}`
  }
}

async function openPath(target: string) {
  if (target === path.value) {
    editor.value?.focus()
    return
  }
  error.value = ''
  try {
    if (target.startsWith('__browser__:')) {
      error.value = '浏览器预览下不能重新打开本地文件，请用「打开…」'
      return
    }
    const text = await readTextFile(target)
    await autosaver?.flush()
    remember(target, text)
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
    if (path.value)
      recent.value = pushRecent(recent.value, { path: path.value, name: name.value, at: Date.now() })
  }
  catch (e) {
    error.value = `保存失败：${String(e)}`
  }
}

function newDoc() {
  path.value = null
  saved.value = ''
  doc.value = ''
  opened.value = true
  headings.value = []
  error.value = ''
  editor.value?.setContent('')
  nextTick(() => editor.value?.focus())
}

// —— 视图 ——

/**
 * 主题切换：新主题以水波形式从点击处漫开。
 * 用 View Transitions 拍一张旧画面盖在上面，再用 clip-path 圆形裁出新主题；
 * 不支持（或用户要求减少动效）时直接换，不硬造动画。
 * 注意：快照在 top layer，任何 z-index 的 DOM 装饰都会被压在下面，所以不加额外的涟漪边。
 */
let switchingTheme = false

function toggleDark(point?: { x: number, y: number }) {
  const next = !dark.value
  const apply = () => {
    dark.value = next
    document.body.classList.toggle('dark', next)
  }

  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  const start = (document as Document & {
    startViewTransition?: (update: () => void) => { ready: Promise<void> }
  }).startViewTransition

  if (reduced || !start || switchingTheme) {
    apply()
    return
  }

  const x = point?.x ?? window.innerWidth - 56
  const y = point?.y ?? 16
  // 半径取到最远的角，保证波浪能盖满整屏
  const radius = Math.hypot(
    Math.max(x, window.innerWidth - x),
    Math.max(y, window.innerHeight - y),
  )

  switchingTheme = true
  const view = start.call(document, apply)
  view.ready
    .then(async () => {
      const wave = document.documentElement.animate(
        [
          { clipPath: `circle(0px at ${x}px ${y}px)` },
          { clipPath: `circle(${radius}px at ${x}px ${y}px)` },
        ],
        {
          duration: 620,
          easing: 'cubic-bezier(.16, .68, .2, 1)',
          pseudoElement: '::view-transition-new(root)',
        },
      )
      await wave.finished
    })
    .catch(() => {})
    .finally(() => {
      switchingTheme = false
    })
}

function toggleFocus() {
  focus.value = !focus.value
  editor.value?.setFocusMode(focus.value)
}

function setViewMode(mode: ViewMode) {
  viewMode.value = mode
}

/** 跟随光标 → 全部渲染 → 源码视图 → 轮回。顺序由 contracts 的 VIEW_MODES 定 */
function cycleViewMode() {
  const next = VIEW_MODES[(VIEW_MODES.indexOf(viewMode.value) + 1) % VIEW_MODES.length]
  setViewMode(next)
}

// —— 命令面板 ——

function openPalette(scope: PaletteGroup | null = null) {
  paletteScope.value = scope
  paletteOpen.value = true
}

function onCommand(id: string): boolean {
  if (id === 'goto.heading') {
    paletteScope.value = 'heading'
    return true
  }
  return false
}

function runCommand(id: string) {
  switch (id) {
    case 'file.new': return newDoc()
    case 'file.open': return void open()
    case 'file.save': return void save()
    case 'file.saveAs': return void saveAs()
    case 'view.focus': return toggleFocus()
    case 'view.theme': return toggleDark()
    case 'view.mode.cycle': return cycleViewMode()
    case 'view.mode.follow': return setViewMode('follow')
    case 'view.mode.rendered': return setViewMode('rendered')
    case 'view.mode.source': return setViewMode('source')
    case 'edit.find': return editor.value?.openFind()
    case 'goto.heading': return openPalette('heading')
  }
}

async function saveAs() {
  const keep = path.value
  path.value = null
  await save()
  if (!path.value)
    path.value = keep
}

function onSelect(item: PaletteItem) {
  if (item.group === 'command') {
    runCommand(item.id)
    return
  }
  if (item.group === 'file')
    void openPath(item.id.slice('file:'.length))
  else if (item.group === 'heading')
    editor.value?.gotoPos(Number(item.id.slice('heading:'.length)))
}

// —— 快捷键 ——

function onKey(e: KeyboardEvent) {
  const mod = e.ctrlKey || e.metaKey
  if (!mod)
    return
  const key = e.key.toLowerCase()
  if (key === 'k' || (key === 'p' && !e.shiftKey)) {
    e.preventDefault()
    openPalette()
  }
  else if (key === 'f') {
    e.preventDefault()
    editor.value?.openFind()
  }
  else if (key === '/') {
    e.preventDefault()
    cycleViewMode()
  }
  else if (key === 'o') {
    e.preventDefault()
    open()
  }
  else if (key === 's') {
    e.preventDefault()
    if (e.shiftKey)
      saveAs()
    else
      save()
  }
  else if (key === 'n') {
    e.preventDefault()
    newDoc()
  }
}

// —— 持久化 ——

function persist() {
  if (!isTauri())
    return
  savePrefs({
    lastFile: path.value,
    dark: dark.value,
    focus: focus.value,
    recent: recent.value,
    viewMode: viewMode.value,
  }).catch(() => {})
}

function onBlur() {
  void autosaver?.flush()
}

const MD_FILE = /\.(?:md|markdown|txt)$/i

/** 拖进来一个不认识的文件时，给一句人话，别默默不动 */
function dropRejected() {
  error.value = '只认 Markdown 文件（.md / .markdown / .txt）'
}

/* 浏览器预览兜底：Tauri 里 HTML5 拖放会被 WebView 吞掉，真机走下面的 onDragDropEvent */
function onDragOver(event: DragEvent) {
  event.preventDefault()
  dragging.value = true
}

function onDragLeave() {
  dragging.value = false
}

async function onDrop(event: DragEvent) {
  event.preventDefault()
  dragging.value = false
  const file = event.dataTransfer?.files?.[0]
  if (!file)
    return
  if (!MD_FILE.test(file.name)) {
    dropRejected()
    return
  }
  await autosaver?.flush()
  remember(`__browser__:${file.name}`, await file.text())
}

onMounted(async () => {
  window.addEventListener('keydown', onKey)
  window.addEventListener('blur', onBlur)
  autosaver = createAutosaver({
    save: saveQuiet,
    onError: (e) => {
      error.value = `自动保存失败：${String(e)}`
    },
  })

  if (!isTauri()) {
    window.addEventListener('dragover', onDragOver)
    window.addEventListener('dragleave', onDragLeave)
    window.addEventListener('drop', onDrop)
    return
  }

  // 关窗前把最后 800ms 的改动落盘，再真正关
  try {
    const { getCurrentWindow } = await import('@tauri-apps/api/window')
    const win = getCurrentWindow()
    // 关窗前把最后 800ms 的改动落盘。**不 preventDefault**：
    // SDK 在 handler 结束后自己调 destroy()，所以 capabilities 必须给 core:window:allow-destroy，
    // 否则 destroy 被权限拒掉，窗口就关不掉了。
    await win.onCloseRequested(async () => {
      try {
        await autosaver?.flush()
      }
      catch {
        // 落盘失败也不能拦着用户关窗
      }
    })
  }
  catch {
    /* 非 Tauri 环境或权限不足：跳过，主进程仍会存窗口状态 */
  }

  // 把 .md 拖进窗口就能打开。Tauri 用 Native 拖放事件，拿到的直接是磁盘路径
  try {
    const { getCurrentWebview } = await import('@tauri-apps/api/webview')
    await getCurrentWebview().onDragDropEvent((event) => {
      const payload = event.payload
      if (payload.type === 'enter' || payload.type === 'over') {
        dragging.value = true
        return
      }
      if (payload.type === 'leave') {
        dragging.value = false
        return
      }
      dragging.value = false
      const file = payload.paths.find(p => MD_FILE.test(p))
      if (!file) {
        dropRejected()
        return
      }
      void openPath(file)
    })
  }
  catch {
    /* 拿不到拖放事件就只是少了这个入口，不影响别处 */
  }

  try {
    const prefs = await loadPrefs()
    dark.value = prefs.dark ?? false
    focus.value = prefs.focus ?? false
    viewMode.value = prefs.viewMode ?? 'follow'
    recent.value = prefs.recent ?? []
    document.body.classList.toggle('dark', dark.value)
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
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKey)
  window.removeEventListener('blur', onBlur)
  window.removeEventListener('dragover', onDragOver)
  window.removeEventListener('dragleave', onDragLeave)
  window.removeEventListener('drop', onDrop)
  void autosaver?.flush()
})

watch([path, dark, focus, recent, viewMode], persist, { deep: true })
</script>

<template>
  <div class="root">
    <TitleBar
      :name="name"
      :dirty="dirty"
      :focus="focus"
      :dark="dark"
      :view-mode="viewMode"
      @toggle-focus="toggleFocus"
      @toggle-dark="toggleDark"
      @cycle-view-mode="cycleViewMode"
      @open-file="open"
      @open-recent="openPalette('file')"
    />

    <p v-if="error" class="error" role="alert">
      {{ error }}
      <button class="error__close" @click="error = ''">
        关闭
      </button>
    </p>

    <main class="stage">
      <EditorPane
        v-if="opened"
        ref="editor"
        :doc="doc"
        :focus="focus"
        :path="path"
        :view-mode="viewMode"
        :notify="(msg) => (error = msg)"
        @change="(v) => (doc = v)"
        @headings="(list) => (headings = list)"
      />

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
          Ctrl / ⌘ + O 打开 · Ctrl / ⌘ + N 新建 · Ctrl / ⌘ + S 保存 · Ctrl / ⌘ + K 命令
        </p>
      </div>
    </main>

    <CommandPalette
      v-model:open="paletteOpen"
      :items="paletteItems"
      :scope="paletteScope"
      :on-command="onCommand"
      @select="onSelect"
      @close="paletteScope = null"
    />

    <Transition name="veil">
      <div v-if="dragging" class="drop" aria-hidden="true">
        <span class="drop__word">松手打开</span>
      </div>
    </Transition>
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

/* 拖着文件悬在窗口上时：压一层纸色，四周一道细虚线，中间两个词 */
.drop {
  position: fixed;
  inset: 12px;
  z-index: 40;
  display: grid;
  place-items: center;
  border: 1px dashed var(--rule);
  background: color-mix(in srgb, var(--paper) 92%, transparent);
  pointer-events: none;
}
.drop__word {
  font-size: 12px;
  letter-spacing: 0.24em;
  color: var(--ink-soft);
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
