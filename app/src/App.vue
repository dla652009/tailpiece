<script setup lang="ts">
import type { Autosaver } from './lib/autosave'
import type { Settings } from './lib/settings'
import type { HeadingInfo, Lang, PaletteGroup, PaletteItem, RecentFile, ViewMode } from './shared/contracts'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import CommandPalette from './components/CommandPalette.vue'
import ConfirmDialog from './components/ConfirmDialog.vue'
import EditorPane from './components/EditorPane.vue'
import SettingsPanel from './components/SettingsPanel.vue'
import TitleBar from './components/TitleBar.vue'
import { exportDocument, printDocument } from './export'
import { detectLang, setLang } from './i18n'
import { useLang } from './i18n/vue'
import { createAutosaver } from './lib/autosave'
import { buildCommandItems } from './lib/commands'
import { isTauri, loadPrefs, openFile, readTextFile, saveFile, savePrefs } from './lib/ipc'
import { pushRecent } from './lib/recent'
import { applySettings, DEFAULT_SETTINGS, fromPrefs, toPrefsPatch } from './lib/settings'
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
/** 设置面板：⌘, 打开。它只改 CSS 变量与 prefs，不重建编辑器 */
const settingsOpen = ref(false)
const settings = ref<Settings>({ ...DEFAULT_SETTINGS })
const { lang, t } = useLang()

const paletteOpen = ref(false)
const paletteScope = ref<PaletteGroup | null>(null)
/** 拖着文件悬在窗口上时，盖一层「松手打开」的提示 */
const dragging = ref(false)

const editor = ref<InstanceType<typeof EditorPane> | null>(null)

const name = computed(() => {
  if (!path.value)
    return opened.value ? t('app.untitled') : 'Tailpiece'
  if (path.value.startsWith('__browser__:'))
    return path.value.slice('__browser__:'.length)
  const parts = path.value.split(/[\\/]/)
  return parts[parts.length - 1] || t('app.untitled')
})
const dirty = computed(() => doc.value !== saved.value)

// —— 离开前的守卫 ——

/** 三选一的答案：保存 / 丢弃 / 取消 */
type UnsavedChoice = 'save' | 'discard' | 'cancel'

const unsavedOpen = ref(false)
let unsavedAnswer: ((choice: UnsavedChoice) => void) | null = null

function askUnsaved(): Promise<UnsavedChoice> {
  unsavedOpen.value = true
  return new Promise((resolve) => {
    unsavedAnswer = resolve
  })
}

function answerUnsaved(choice: UnsavedChoice) {
  unsavedOpen.value = false
  const resolve = unsavedAnswer
  unsavedAnswer = null
  resolve?.(choice)
}

/**
 * 离开当前文档前问一句：true = 可以离开。
 * 自动保存开着就静默落盘（用户已经授权"随时写"）；关着必须问，不问就会丢东西。
 */
async function confirmLeave(): Promise<boolean> {
  // 已经在问了就别叠一层：前一个 promise 会永远没人 resolve
  if (unsavedOpen.value)
    return false
  if (!dirty.value)
    return true
  if (settings.value.autosave) {
    try {
      await saveQuiet()
    }
    catch {
      // 落盘失败也别把人扣在文档里，交给后面的判断
    }
    return !dirty.value
  }
  const choice = await askUnsaved()
  if (choice === 'save') {
    await save()
    return !dirty.value
  }
  return choice === 'discard'
}

/** 面板右侧灰字用：只留最后两级目录 */
function dirOf(p: string): string {
  const parts = p.split(/[\\/]/).filter(Boolean)
  return parts.slice(-3, -1).join('/')
}

// 命令名走 t()，label 是 getter；这里读一下 lang 把语言登记成依赖，切语言才会重算
const commandItems = computed<PaletteItem[]>(() => {
  void lang.value
  return buildCommandItems()
})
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
    hint: t('app.heading.line', { line: item.line }),
    group: 'heading' as const,
  })),
)
const paletteItems = computed(() => [...commandItems.value, ...fileItems.value, ...headingItems.value])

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
  // 自动保存默认关：关着就只标脏（朱点），落盘交给 ⌘S 或离开前的确认框
  if (opened.value && path.value && settings.value.autosave)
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
    // 换文件前先处理当前文档：没保存就要问一句（自动保存开着则静默落盘）
    if (!(await confirmLeave()))
      return
    remember(picked.path, picked.text)
  }
  catch (e) {
    error.value = t('app.error.open', { err: String(e) })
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
      error.value = t('app.error.browser')
      return
    }
    if (!(await confirmLeave()))
      return
    const text = await readTextFile(target)
    remember(target, text)
  }
  catch (e) {
    error.value = t('app.error.open', { err: String(e) })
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
    path.value = target ?? path.value ?? `__browser__:${t('app.untitled')}`
    saved.value = doc.value
    if (path.value)
      recent.value = pushRecent(recent.value, { path: path.value, name: name.value, at: Date.now() })
  }
  catch (e) {
    error.value = t('app.error.save', { err: String(e) })
  }
}

async function newDoc() {
  if (!(await confirmLeave()))
    return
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
    case 'file.new': return void newDoc()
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
    case 'file.export': return void doExport()
    case 'file.print': return void doPrint()
    case 'app.settings': return void (settingsOpen.value = true)
    case 'goto.heading': return openPalette('heading')
  }
}

/** 导出 HTML：用户在保存对话框里取消不算错，别的错摆到错误条上 */
async function doExport() {
  try {
    await exportDocument({ text: doc.value, path: path.value, name: name.value })
  }
  catch (e) {
    error.value = t('app.error.export', { err: String(e) })
  }
}

async function doPrint() {
  try {
    await printDocument({ text: doc.value, path: path.value, name: name.value })
  }
  catch (e) {
    error.value = t('app.error.print', { err: String(e) })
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
  // 确认框开着的时候别再让快捷键穿透进来（⌘N / ⌘O 会再问一遍，把答案弄丢）
  if (unsavedOpen.value)
    return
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
  else if (key === ',') {
    e.preventDefault()
    settingsOpen.value = !settingsOpen.value
  }
  else if (key === 'e' && e.shiftKey) {
    e.preventDefault()
    void doExport()
  }
  else if (key === 'p' && e.shiftKey) {
    e.preventDefault()
    void doPrint()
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
    void newDoc()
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
    lang: lang.value,
    ...toPrefsPatch(settings.value),
  }).catch(() => {})
}

/** 语言由设置面板切：i18n 立刻生效，prefs 顺手落盘 */
function onLang(next: Lang) {
  setLang(next)
  persist()
}

function onBlur() {
  void autosaver?.flush()
}

/** 停笔间隔来自设置，所以设置一变就重建一个（先把待落盘的写完再换） */
function buildAutosaver(): Autosaver {
  return createAutosaver({
    delay: settings.value.autosaveDelay,
    save: saveQuiet,
    onError: (e) => {
      error.value = t('app.error.autosave', { err: String(e) })
    },
  })
}

const MD_FILE = /\.(?:md|markdown|txt)$/i

/** 拖进来一个不认识的文件时，给一句人话，别默默不动 */
function dropRejected() {
  error.value = t('app.error.notMarkdown')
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
  autosaver = buildAutosaver()

  if (!isTauri()) {
    window.addEventListener('dragover', onDragOver)
    window.addEventListener('dragleave', onDragLeave)
    window.addEventListener('drop', onDrop)
    return
  }

  // 关窗前处理还没保存的改动，然后让 SDK 自己 destroy
  try {
    const { getCurrentWindow } = await import('@tauri-apps/api/window')
    const win = getCurrentWindow()
    // **能走就别 preventDefault**：SDK 在 handler 结束后自己调 destroy()，
    // capabilities 必须给 core:window:allow-destroy，否则 destroy 被权限拒掉、窗口关不掉。
    // 只有用户在确认框里选了「取消」才拦这一次（拦下后窗口留着，改动也还在）。
    await win.onCloseRequested(async (event) => {
      if (await confirmLeave())
        return
      event.preventDefault()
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
    setLang(prefs.lang ?? detectLang())
    settings.value = fromPrefs(prefs)
    applySettings(settings.value)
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

// 设置一变：CSS 变量立刻生效，待落盘的写完再换节流器，最后存 prefs
watch(settings, async (value) => {
  applySettings(value)
  await autosaver?.flush()
  autosaver = buildAutosaver()
  persist()
}, { deep: true })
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
        {{ t('app.error.close') }}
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
          {{ t('app.empty.lead') }}
        </p>
        <p class="empty__hint">
          {{ t('app.empty.hint') }}
        </p>
        <div class="empty__actions">
          <button class="ghost" @click="newDoc">
            {{ t('app.empty.new') }}
          </button>
          <button class="solid" @click="open">
            {{ t('app.empty.open') }}
          </button>
        </div>
        <p class="empty__keys">
          {{ t('app.empty.keys') }}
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

    <SettingsPanel
      :open="settingsOpen"
      :settings="settings"
      :lang="lang"
      @update:settings="settings = $event"
      @update:lang="onLang"
      @close="settingsOpen = false"
    />

    <ConfirmDialog
      :open="unsavedOpen"
      :name="name"
      title-key="app.unsaved.title"
      message-key="app.unsaved.message"
      @save="answerUnsaved('save')"
      @discard="answerUnsaved('discard')"
      @cancel="answerUnsaved('cancel')"
    />

    <Transition name="veil">
      <div v-if="dragging" class="drop" aria-hidden="true">
        <span class="drop__word">{{ t('app.drop') }}</span>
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
