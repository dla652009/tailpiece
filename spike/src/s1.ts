import { createEditor, metrics } from "./editor"

const SAMPLE = `# S1：隐藏 marker 之后，光标还讲不讲道理

这一段有**加粗的六个汉字**夹在中间，还有一句带 \`inline code\` 的话，以及*斜体两字*收尾。

## 五条要逐条走一遍

下面五件事，每做完一件就在右边勾一下，勾完点「复制结论」把结果贴回来。

## 结尾

这一节用来测跨段选择：从上一段开头按住 Shift 连按五次方向键下，再按一次 Backspace。
`

interface Check {
  id: string
  title: string
  expect: string
}

const CHECKS: Check[] = [
  {
    id: "s1a",
    title: "逐字向右穿过加粗的开头 marker",
    expect: "光标从「有」的右边一格直接到「加」的左边，中间不出现「卡住一次」或「跳两格」",
  },
  {
    id: "s1b",
    title: "在加粗文字中间连按三次 Backspace",
    expect: "三次各删一个汉字；不会突然把整对 ** 一起吃掉，也不会一次删掉两个汉字",
  },
  {
    id: "s1c",
    title: "从加粗文字末尾按 ← 一路向左",
    expect: "每按一次退一个字符，整段退出加粗区时不出现位置突变",
  },
  {
    id: "s1d",
    title: "在段落里按 Home / End",
    expect: "光标到行首/行尾，且行首那格的视觉位置就是文字开始的地方（不是 marker 的位置）",
  },
  {
    id: "s1e",
    title: "Shift + ↓ 跨段选中后 Backspace",
    expect: "选中内容高亮连续不中断；删除后剩下的文字与预期一致，没有残留孤立的 **",
  },
]

const STORE = "tp-spike-s1"

export function mountS1(root: HTMLElement) {
  root.innerHTML = `
    <div class="split">
      <div class="pane">
        <div class="pane-head">编辑器（装饰器已开启，光标所在行显示源码）</div>
        <div id="s1-host" class="editor-host"></div>
      </div>
      <aside class="pane side">
        <div class="pane-head">验收清单</div>
        <div class="evidence" id="s1-evidence">证据：还没开始</div>
        <ol class="checks" id="s1-checks"></ol>
        <div class="pane-head">光标足迹</div>
        <pre class="log" id="s1-log"></pre>
        <div class="row">
          <button id="s1-copy" class="btn primary">复制结论</button>
          <button id="s1-reset" class="btn">清空</button>
        </div>
      </aside>
    </div>
  `

  const host = root.querySelector<HTMLElement>("#s1-host")!
  const logEl = root.querySelector<HTMLElement>("#s1-log")!
  const checkList = root.querySelector<HTMLElement>("#s1-checks")!

  const saved: Record<string, boolean> = JSON.parse(localStorage.getItem(STORE) ?? "{}")
  const lines: string[] = []

  checkList.innerHTML = CHECKS.map(
    (c) => `
      <li>
        <label class="check">
          <input type="checkbox" data-id="${c.id}" ${saved[c.id] ? "checked" : ""} />
          <span>
            <b>${c.title}</b>
            <em>${c.expect}</em>
          </span>
        </label>
      </li>`,
  ).join("")

  checkList.addEventListener("change", () => {
    const state: Record<string, boolean> = {}
    checkList.querySelectorAll<HTMLInputElement>("input[type=checkbox]").forEach((i) => {
      state[i.dataset.id!] = i.checked
    })
    localStorage.setItem(STORE, JSON.stringify(state))
  })

  const editor = createEditor(host, {
    doc: SAMPLE,
    hideMarkers: true,
    onSelectionLog: (text) => {
      lines.push(text)
      if (lines.length > 14) lines.shift()
      logEl.textContent = lines.join("\n")
    },
  })

  const viewEvidence = () => (metrics.keydowns >= 20 && lines.length >= 8 ? "ok" : "thin")

  const renderEvidence = () => {
    const el = root.querySelector<HTMLElement>("#s1-evidence")
    if (!el) return
    const ok = viewEvidence() === "ok"
    el.className = `evidence ${ok ? "ok" : "thin"}`
    el.textContent = `证据：按键 ${metrics.keydowns} 次 · 足迹 ${lines.length} 行 · ${ok ? "够用了" : "还没真正走一遍"}`
  }
  const timer = setInterval(renderEvidence, 400)
  window.addEventListener("beforeunload", () => clearInterval(timer))

  root.querySelector("#s1-copy")!.addEventListener("click", () => {
    const state: Record<string, boolean> = {}
    checkList.querySelectorAll<HTMLInputElement>("input[type=checkbox]").forEach((i) => {
      state[i.dataset.id!] = i.checked
    })
    const checkedCount = CHECKS.filter((c) => state[c.id]).length
    const ok = viewEvidence() === "ok"
    const report = [
      "### S1 装饰器光标验收",
      `环境：${navigator.userAgent}`,
      "",
      ...CHECKS.map((c) => `- [${state[c.id] ? "x" : " "}] ${c.title}`),
      "",
      `证据：按键 ${metrics.keydowns} 次 · 足迹 ${lines.length} 行 · 勾选 ${checkedCount}/5`,
      `判定：${ok ? "证据充分，勾选可信" : "证据不足（按键或足迹太少），这次勾选不作为结论"}`,
      "",
      "光标足迹（最后几步）：",
      ...lines,
      "",
      "自由记录：",
    ].join("\n")
    navigator.clipboard.writeText(report)
    root.querySelector("#s1-copy")!.textContent = "已复制"
    setTimeout(() => (root.querySelector("#s1-copy")!.textContent = "复制结论"), 1200)
  })

  root.querySelector("#s1-reset")!.addEventListener("click", () => {
    lines.length = 0
    logEl.textContent = ""
    editor.dispatch({ selection: { anchor: 0 } })
  })
}
