import "./style.css"
import { mountS1 } from "./s1"
import { mountS2 } from "./s2"
import { mountS3 } from "./s3"

const TABS = [
  { id: "s1", label: "S1 · 装饰器光标", mount: mountS1 },
  { id: "s2", label: "S2 · 中文 IME", mount: mountS2 },
  { id: "s3", label: "S3 · 大文档性能", mount: mountS3 },
] as const

const app = document.querySelector<HTMLElement>("#app")!

app.innerHTML = `
  <header class="bar">
    <span class="brand">Tailpiece · SPIKE</span>
    <nav class="tabs">
      ${TABS.map((t, i) => `<button class="tab${i === 0 ? " on" : ""}" data-id="${t.id}">${t.label}</button>`).join("")}
    </nav>
    <span class="note">三个都跑完，把每页的「复制结论」贴回来</span>
  </header>
  <main id="stage"></main>
`

const stage = app.querySelector<HTMLElement>("#stage")!

function show(id: string) {
  app.querySelectorAll<HTMLElement>(".tab").forEach((b) => b.classList.toggle("on", b.dataset.id === id))
  const tab = TABS.find((t) => t.id === id)!
  stage.innerHTML = `<section class="panel" id="panel-${id}"></section>`
  const panel = stage.querySelector<HTMLElement>(`#panel-${id}`)!
  // 每个面板独立重建：SPIKE 只求结论，不追求状态保持
  tab.mount(panel)
}

app.querySelectorAll<HTMLElement>(".tab").forEach((b) => {
  b.addEventListener("click", () => show(b.dataset.id!))
})

show("s1")
