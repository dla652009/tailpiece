import { EditorState } from "@codemirror/state"
import { EditorView, Decoration, DecorationSet, ViewPlugin, ViewUpdate, keymap, drawSelection, highlightActiveLine, highlightActiveLineGutter, lineNumbers } from "@codemirror/view"
import type { Extension } from "@codemirror/state"
import { defaultKeymap, history, historyKeymap } from "@codemirror/commands"
import { markdown } from "@codemirror/lang-markdown"
import { syntaxHighlighting, defaultHighlightStyle } from "@codemirror/language"
import { lineMarkers, pickNonOverlapping } from "./markers"

const hideMark = Decoration.replace({})

/** 采集性能数据与「到底动过没动过」的证据计数，供各面板读取。 */
export const metrics = {
  builds: 0,
  lastBuildMs: 0,
  totalBuildMs: 0,
  markers: 0,
  visibleLines: 0,
  latencies: [] as number[],
  keydowns: 0,
  compositions: 0,
  typedChars: 0,
}

export function resetMetrics() {
  metrics.builds = 0
  metrics.lastBuildMs = 0
  metrics.totalBuildMs = 0
  metrics.markers = 0
  metrics.visibleLines = 0
  metrics.latencies = []
  metrics.keydowns = 0
  metrics.compositions = 0
  metrics.typedChars = 0
}

function activeLines(state: EditorState): Set<number> {
  const set = new Set<number>()
  for (const r of state.selection.ranges) {
    set.add(state.doc.lineAt(r.from).number)
    set.add(state.doc.lineAt(r.to).number)
  }
  return set
}

function build(view: EditorView): DecorationSet {
  const t0 = performance.now()
  const { state } = view
  const active = activeLines(state)
  const markers = []
  let lineCount = 0

  for (const range of view.visibleRanges) {
    let pos = range.from
    while (pos <= range.to) {
      const line = state.doc.lineAt(pos)
      lineCount++
      if (!active.has(line.number) && line.length) {
        for (const m of pickNonOverlapping(lineMarkers(line.text, line.from))) {
          markers.push(hideMark.range(m.from, m.to))
        }
      }
      pos = line.to + 1
    }
  }

  const ms = performance.now() - t0
  metrics.builds++
  metrics.lastBuildMs = ms
  metrics.totalBuildMs += ms
  metrics.markers = markers.length
  metrics.visibleLines = lineCount

  return Decoration.set(markers, true)
}

/**
 * 把一个范围内的 marker 换成零宽度（看不见），并声明这些区间为 atomic，
 * 光标不能停在里面 —— 这正是 S1 要验的行为。
 */
export const markerHider: Extension = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet
    constructor(view: EditorView) {
      this.decorations = build(view)
    }
    update(u: ViewUpdate) {
      if (u.docChanged || u.selectionSet || u.viewportChanged || u.geometryChanged) {
        this.decorations = build(u.view)
      }
    }
  },
  {
    decorations: (plugin) => plugin.decorations,
    provide: (plugin) =>
      EditorView.atomicRanges.of((view) => view.plugin(plugin)?.decorations ?? Decoration.none),
  },
)

export interface SpikeOptions {
  doc: string
  hideMarkers: boolean
  /** 关掉 markdown 语言包，用来归因解析开销 */
  markdown?: boolean
  /** 关掉装饰器插件，用来归因我们自己的开销 */
  decorators?: boolean
  /** 归因用的临时编辑器：不写全局 metrics */
  silent?: boolean
  onSelectionLog?: (line: string) => void
}

export function createEditor(parent: HTMLElement, opts: SpikeOptions): EditorView {
  const silent = opts.silent === true
  const withMarkdown = opts.markdown !== false
  const withDecorators = opts.decorators ?? opts.hideMarkers

  const extensions: Extension[] = [
    lineNumbers(),
    history(),
    drawSelection(),
    highlightActiveLine(),
    highlightActiveLineGutter(),
    keymap.of([...defaultKeymap, ...historyKeymap]),
    EditorState.tabSize.of(2),
    EditorView.lineWrapping,
  ]
  if (withMarkdown) {
    extensions.push(markdown(), syntaxHighlighting(defaultHighlightStyle, { fallback: true }))
  }
  if (!silent) {
    extensions.push(
      EditorView.updateListener.of((u) => {
        if (u.docChanged) {
          u.changes.iterChanges((_fa, _ta, _fb, _tb, inserted) => {
            metrics.typedChars += inserted.length
          })
        }
      }),
    )
  }
  if (withDecorators) extensions.push(markerHider)

  const view = new EditorView({
    parent,
    state: EditorState.create({ doc: opts.doc, extensions }),
  })

  /*
   * 延迟只能从 beforeinput 量到 input 冒泡结束。
   * 之前用 keydown + requestAnimationFrame 是错的：rAF 必然等到下一个 vsync，
   * 在任何机器上都会渲染出 ~16.7ms 的假延迟。中文输入走 composition，
   * keydown 根本不对应一次文本插入，所以更不该用它当起点。
   */
  if (!silent) {
    let beforeInputAt = 0
    view.contentDOM.addEventListener("beforeinput", () => (beforeInputAt = performance.now()), true)
    view.contentDOM.addEventListener("input", () => {
      if (!beforeInputAt) return
      metrics.latencies.push(performance.now() - beforeInputAt)
      beforeInputAt = 0
    })

    view.dom.addEventListener("keydown", () => metrics.keydowns++, true)
    view.dom.addEventListener("compositionstart", () => metrics.compositions++, true)
  }

  if (opts.onSelectionLog) {
    const log = opts.onSelectionLog
    let lastKey = ""
    view.dom.addEventListener("keydown", (e) => (lastKey = e.key), true)
    view.dom.addEventListener("keyup", () => {
      const head = view.state.selection.main.head
      const line = view.state.doc.lineAt(head)
      log(`${lastKey.padEnd(10)} → 行 ${line.number} 列 ${head - line.from + 1}`)
    })
    view.dom.addEventListener("click", () => {
      const head = view.state.selection.main.head
      const line = view.state.doc.lineAt(head)
      log(`click      → 行 ${line.number} 列 ${head - line.from + 1}`)
    })
  }

  return view
}
