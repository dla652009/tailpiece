import { createEditor, metrics } from "./editor"

const SAMPLE = `# S2：中文输入法跟不跟手

请在这里用拼音输入法打三句完整的中文，每句换行。

打的时候做这几个动作：选词、翻页（- =）、删掉候选重选、打一半按 Esc 取消、连续快速输入一整句。

最后一行用来测撤销：打完一句后连按几次 Ctrl+Z。
`

export function mountS2(root: HTMLElement) {
  root.innerHTML = `
    <div class="split">
      <div class="pane">
        <div class="pane-head">编辑器（用拼音输入法打中文，边打边看右边的事件流）</div>
        <div id="s2-host" class="editor-host"></div>
      </div>
      <aside class="pane side">
        <div class="pane-head">composition 事件流</div>
        <pre class="log tall" id="s2-log"></pre>
        <div class="pane-head">自评</div>
        <div class="evidence thin" id="s2-evidence">证据：还没开始打</div>
        <div class="grid2">
          <label class="check"><input type="checkbox" id="s2-a" /><span><b>候选框贴住光标</b><em>没有上下飘、没有跑到窗口角落</em></span></label>
          <label class="check"><input type="checkbox" id="s2-b" /><span><b>不吞字不重复</b><em>打「我们」不会变成「我们们」</em></span></label>
          <label class="check"><input type="checkbox" id="s2-c" /><span><b>取消后干净</b><em>Esc 之后没有残留拼音字母</em></span></label>
          <label class="check"><input type="checkbox" id="s2-d" /><span><b>撤销是一步</b><em>一次 Ctrl+Z 退掉整句，不是退一个字</em></span></label>
        </div>
        <div class="row">
          <button id="s2-copy" class="btn primary">复制结论</button>
          <button id="s2-clear" class="btn">清空</button>
        </div>
      </aside>
    </div>
  `

  const host = root.querySelector<HTMLElement>("#s2-host")!
  const logEl = root.querySelector<HTMLElement>("#s2-log")!
  const lines: string[] = []

  const push = (s: string) => {
    lines.push(s)
    if (lines.length > 40) lines.shift()
    logEl.textContent = lines.join("\n")
  }

  const view = createEditor(host, { doc: SAMPLE, hideMarkers: true })

  const caretRect = () => {
    const sel = window.getSelection()
    if (!sel || sel.rangeCount === 0) return "no-selection"
    const r = sel.getRangeAt(0).getBoundingClientRect()
    return `x=${Math.round(r.left)} y=${Math.round(r.bottom)}`
  }

  const t0 = performance.now()
  const stamp = () => `${(performance.now() - t0).toFixed(0)}ms`.padStart(7)

  view.dom.addEventListener("compositionstart", () => {
    push(`${stamp()} START   caret(${caretRect()})`)
  })
  view.dom.addEventListener("compositionupdate", (e: CompositionEvent) => {
    push(`${stamp()} UPDATE  "${e.data}"  caret(${caretRect()})`)
  })
  view.dom.addEventListener("compositionend", (e: CompositionEvent) => {
    push(`${stamp()} END     "${e.data}"`)
    const head = view.state.selection.main.head
    push(`${stamp()}         head=${head} 长度=${view.state.doc.length}`)
  })

  // 用累计输入字符判定：用户最后会按 Ctrl+Z 测撤销，
  // 净增量（doc.length - SAMPLE.length）会被撤销吃掉，不能作为「有没有真打」的证据。
  const added = () => view.state.doc.length - SAMPLE.length
  const evidenceOk = () => metrics.compositions >= 3 && metrics.typedChars >= 20

  const renderEvidence = () => {
    const el = root.querySelector<HTMLElement>("#s2-evidence")
    if (!el) return
    const ok = evidenceOk()
    el.className = `evidence ${ok ? "ok" : "thin"}`
    el.textContent = ok
      ? `证据：composition ${metrics.compositions} 次 · 累计输入 ${metrics.typedChars} 字 · 可信`
      : `证据：composition ${metrics.compositions} 次 · 累计输入 ${metrics.typedChars} 字 · 还没真正打过中文`
  }
  const timer = setInterval(renderEvidence, 400)
  window.addEventListener("beforeunload", () => clearInterval(timer))

  root.querySelector("#s2-copy")!.addEventListener("click", () => {
    const checked = (id: string) => (root.querySelector(`#${id}`) as HTMLInputElement).checked
    const ok = evidenceOk()
    const report = [
      "### S2 中文 IME 验收",
      `环境：${navigator.userAgent}`,
      `- [${checked("s2-a") ? "x" : " "}] 候选框贴住光标`,
      `- [${checked("s2-b") ? "x" : " "}] 不吞字不重复`,
      `- [${checked("s2-c") ? "x" : " "}] 取消后干净`,
      `- [${checked("s2-d") ? "x" : " "}] 撤销是一步`,
      "",
      `证据：composition ${metrics.compositions} 次 · 累计输入 ${metrics.typedChars} 字 · 净增 ${added()} 字 · 按键 ${metrics.keydowns} 次`,
      `判定：${ok ? "证据充分，勾选可信" : "证据不足（没有真的输入中文），这次勾选不作为结论"}`,
      "",
      "最终正文：",
      view.state.doc.toString().slice(0, 600),
    ].join("\n")
    navigator.clipboard.writeText(report)
    root.querySelector("#s2-copy")!.textContent = "已复制"
    setTimeout(() => (root.querySelector("#s2-copy")!.textContent = "复制结论"), 1200)
  })

  root.querySelector("#s2-clear")!.addEventListener("click", () => {
    lines.length = 0
    logEl.textContent = ""
  })
}
