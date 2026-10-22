import type { EditorView } from "@codemirror/view"
import { createEditor, metrics, resetMetrics } from "./editor"
import { lineMarkers, pickNonOverlapping } from "./markers"

const BLOCK = `## 第 %N% 节 一个不太短的标题用来占位

这一段是正文，里面夹着**加粗的六个汉字**和一段 \`inline code\`，用来让装饰器有活干。

- 列表项一，稍微写长一点，好让这一行超过一行的宽度
- 列表项二

> 引用一行，同样写长一点，测试软换行之后的渲染。

`

function makeDoc(targetBytes: number): string {
  const one = BLOCK.replace("%N%", "0")
  const times = Math.ceil(targetBytes / new TextEncoder().encode(one).length)
  const parts: string[] = []
  for (let i = 0; i < times; i++) parts.push(BLOCK.replace("%N%", String(i + 1)))
  return parts.join("")
}

function pct(values: number[], p: number): number {
  if (!values.length) return 0
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.min(sorted.length - 1, Math.floor((sorted.length * p) / 100))]
}

function autoTest(view: EditorView, n = 30): number {
  let head = view.state.selection.main.head
  const t0 = performance.now()
  for (let i = 0; i < n; i++) {
    view.dispatch({
      changes: { from: head, insert: "字" },
      selection: { anchor: head + 1 },
    })
    head++
  }
  return (performance.now() - t0) / n
}

/**
 * 归因：同一个 1MB 文档，四种配置各打 40 个字，看钱花在谁身上。
 * A-B = 装饰器开销，A-C = markdown 解析开销。
 */
function profile(doc: string, n = 40) {
  const variants: Array<{ label: string; flags: { markdown?: boolean; decorators?: boolean } }> = [
    { label: "全量 markdown + 装饰器", flags: {} },
    { label: "只 markdown", flags: { decorators: false } },
    { label: "只装饰器", flags: { markdown: false } },
    { label: "裸 CM6", flags: { markdown: false, decorators: false } },
  ]

  return variants.map(({ label, flags }) => {
    const hostEl = document.createElement("div")
    hostEl.style.cssText = "position:absolute;left:-99999px;top:0;width:800px;height:600px;overflow:hidden"
    document.body.appendChild(hostEl)

    const v = createEditor(hostEl, { doc, hideMarkers: false, silent: true, ...flags })
    let pos = v.state.doc.line(Math.min(4, v.state.doc.lines)).from
    const type = () => {
      v.dispatch({ changes: { from: pos, insert: "字" }, selection: { anchor: pos + 1 } })
      pos++
    }
    for (let i = 0; i < 5; i++) type()

    const t0 = performance.now()
    for (let i = 0; i < n; i++) type()
    const ms = (performance.now() - t0) / n

    v.destroy()
    hostEl.remove()
    return { label, ms }
  })
}
function microBench(view: EditorView, iterations = 200) {
  const collect = () => {
    const { state } = view
    let markers = 0
    let lines = 0
    for (const range of view.visibleRanges) {
      let pos = range.from
      while (pos <= range.to) {
        const line = state.doc.lineAt(pos)
        markers += pickNonOverlapping(lineMarkers(line.text, line.from)).length
        lines++
        pos = line.to + 1
      }
    }
    return { markers, lines }
  }

  for (let i = 0; i < 5; i++) collect()
  const t0 = performance.now()
  let last = collect()
  for (let i = 1; i < iterations; i++) last = collect()
  const us = ((performance.now() - t0) / iterations) * 1000
  return { us, ...last }
}

export function mountS3(root: HTMLElement) {
  root.innerHTML = `
    <div class="split">
      <div class="pane">
        <div class="pane-head">编辑器（1MB 文档）</div>
        <div id="s3-host" class="editor-host"></div>
      </div>
      <aside class="pane side">
        <div class="pane-head">指标</div>
        <div class="evidence thin" id="s3-evidence">证据：还没有真实输入</div>
        <table class="metrics" id="s3-metrics"></table>
        <div class="pane-head">归因：谁在吃时间</div>
        <table class="metrics" id="s3-attrib"><tr><th>未测</th><td>点下面的按钮</td></tr></table>
        <div class="row">
          <button id="s3-load" class="btn primary">载入 1MB</button>
          <button id="s3-bench" class="btn">微基准 200 次</button>
          <button id="s3-profile" class="btn">跑归因（40×4）</button>
        </div>
        <div class="row">
          <button id="s3-auto" class="btn">自动测 30 次</button>
          <button id="s3-copy" class="btn">复制报告</button>
          <button id="s3-reset" class="btn">重置统计</button>
        </div>
        <p class="hint">
          输入延迟量的是 <b>beforeinput → input</b> 之间的同步耗时，不含等待下一帧。<br />
          真实数字请用手打：连续敲 30 个汉字。「跑归因」会开四个隐藏编辑器做对照，<br />
          分别关掉 markdown 语言包和装饰器，用来判断时间花在谁身上。
        </p>
      </aside>
    </div>
  `

  const host = root.querySelector<HTMLElement>("#s3-host")!
  const tableEl = root.querySelector<HTMLElement>("#s3-metrics")!
  const attribEl = root.querySelector<HTMLElement>("#s3-attrib")!
  const view = createEditor(host, { doc: makeDoc(1_000_000), hideMarkers: true })
  let autoAvg = 0
  let bench: { us: number; lines: number; markers: number } | null = null
  let attrib: Array<{ label: string; ms: number }> = []
  // 只在载入/重置时算一次：1MB 的 toString + encode 本身就有几毫秒，不能放进 500ms 轮询里
  let docBytes = 0

  const refreshSize = () => {
    docBytes = new TextEncoder().encode(view.state.doc.toString()).length
  }
  refreshSize()

  const row = (k: string, v: string) => `<tr><th>${k}</th><td>${v}</td></tr>`

  const render = () => {
    const lat = metrics.latencies
    const avgBuild = metrics.builds ? metrics.totalBuildMs / metrics.builds : 0
    tableEl.innerHTML = [
      row("文档大小", `${(docBytes / 1024 / 1024).toFixed(2)} MB / ${view.state.doc.lines} 行`),
      row("装饰器构建次数", String(metrics.builds)),
      row("最近 / 平均构建", `${metrics.lastBuildMs.toFixed(1)} / ${avgBuild.toFixed(1)} ms`),
      row("上次可见行 / 标记数", `${metrics.visibleLines} / ${metrics.markers}`),
      row("微基准（视口 marker）", bench ? `${bench.us.toFixed(1)} µs/次 · ${bench.lines} 行 · ${bench.markers} 个` : "未测"),
      row("自动测 dispatch", autoAvg ? `${autoAvg.toFixed(2)} ms/次` : "—"),
      row("真实按键 / 累计输入", `${metrics.keydowns} 次 / ${metrics.typedChars} 字`),
      row("输入延迟采样", lat.length ? `${lat.length} 次` : "还没记录"),
      row("输入延迟 p50 / p95", lat.length ? `${pct(lat, 50).toFixed(1)} / ${pct(lat, 95).toFixed(1)} ms` : "—"),
      row("输入延迟 max", lat.length ? `${Math.max(...lat).toFixed(1)} ms` : "—"),
    ].join("")

    const el = root.querySelector<HTMLElement>("#s3-evidence")
    if (!el) return
    const ok = lat.length >= 10
    el.className = `evidence ${ok ? "ok" : "thin"}`
    el.textContent = ok
      ? `证据：${lat.length} 次输入延迟采样 · 可信`
      : `证据：输入延迟采样 ${lat.length} 次 · 请手动打 30 个汉字，光点按钮不算`
  }

  render()
  setInterval(render, 500)

  root.querySelector("#s3-bench")!.addEventListener("click", () => {
    bench = microBench(view)
    render()
  })

  root.querySelector("#s3-profile")!.addEventListener("click", () => {
    attribEl.innerHTML = row("归因中", "请稍等…")
    attrib = profile(view.state.doc.toString())
    attribEl.innerHTML = attrib.map((a) => row(a.label, `${a.ms.toFixed(2)} ms/字`)).join("")
  })

  root.querySelector("#s3-load")!.addEventListener("click", () => {
    resetMetrics()
    autoAvg = 0
    view.dispatch({
      changes: { from: 0, to: view.state.doc.length, insert: makeDoc(1_000_000) },
      selection: { anchor: 0 },
    })
    refreshSize()
    render()
  })

  root.querySelector("#s3-auto")!.addEventListener("click", () => {
    autoAvg = autoTest(view)
    render()
  })

  root.querySelector("#s3-reset")!.addEventListener("click", () => {
    resetMetrics()
    autoAvg = 0
    render()
  })

  root.querySelector("#s3-copy")!.addEventListener("click", () => {
    const bytes = docBytes
    const lat = metrics.latencies
    const report = [
      "### S3 大文档性能",
      `环境：${navigator.userAgent}`,
      `- 文档：${(bytes / 1024 / 1024).toFixed(2)} MB / ${view.state.doc.lines} 行`,
      `- 装饰器构建：平均 ${(metrics.totalBuildMs / Math.max(1, metrics.builds)).toFixed(1)} ms，最近 ${metrics.lastBuildMs.toFixed(1)} ms`,
      `- 可见行 / 标记数：${metrics.visibleLines} / ${metrics.markers}`,
      `- 微基准（视口 marker）：${bench ? `${bench.us.toFixed(1)} µs/次` : "未测"}`,
      `- 自动测 dispatch：${autoAvg.toFixed(2)} ms/次`,
      `- 真实按键 / 累计输入：${metrics.keydowns} 次 / ${metrics.typedChars} 字`,
      `- 输入延迟 p50/p95/max：${lat.length ? `${pct(lat, 50).toFixed(1)} / ${pct(lat, 95).toFixed(1)} / ${Math.max(...lat).toFixed(1)} ms（${lat.length} 次采样）` : "无采样"}`,
      `- 证据判定：${lat.length >= 10 ? "采样充足，可信" : "采样不足（需手动输入 30 字）"}`,
      "",
      "归因（同一 1MB 文档，各打 40 字）：",
      ...(attrib.length ? attrib.map((a) => `  ${a.label}：${a.ms.toFixed(2)} ms/字`) : ["  未跑归因"]),
    ].join("\n")
    navigator.clipboard.writeText(report)
    root.querySelector("#s3-copy")!.textContent = "已复制"
    setTimeout(() => (root.querySelector("#s3-copy")!.textContent = "复制报告"), 1200)
  })
}
