// 不开浏览器也能量的真实数字：marker 区间计算本身的成本
import { lineMarkers, pickNonOverlapping } from "../src/markers.ts"

const BLOCK = `## 第 %N% 节 一个不太短的标题用来占位

这一段是正文，里面夹着**加粗的六个汉字**和一段 \`inline code\`，用来让装饰器有活干。

- 列表项一，稍微写长一点，好让这一行超过一行的宽度
- 列表项二

> 引用一行，同样写长一点，测试软换行之后的渲染。

`

function makeDoc(targetBytes: number): string {
  const one = BLOCK.replace("%N%", "0")
  const times = Math.ceil(targetBytes / Buffer.byteLength(one))
  const parts: string[] = []
  for (let i = 0; i < times; i++) parts.push(BLOCK.replace("%N%", String(i + 1)))
  return parts.join("")
}

const doc = makeDoc(1_000_000)
const lines = doc.split("\n")

function pass(limit: number): { markers: number; lines: number } {
  let markers = 0
  let count = 0
  let offset = 0
  for (const text of lines) {
    if (count >= limit) break
    for (const m of pickNonOverlapping(lineMarkers(text, offset))) markers++
    offset += text.length + 1
    count++
  }
  return { markers, lines: count }
}

function bench(label: string, limit: number, iterations: number) {
  for (let i = 0; i < 5; i++) pass(limit) // 预热
  const t0 = performance.now()
  let markers = 0
  for (let i = 0; i < iterations; i++) markers = pass(limit).markers
  const ms = (performance.now() - t0) / iterations
  console.log(
    `${label.padEnd(22)} ${ms.toFixed(4).padStart(9)} ms/次   ${(ms * 1000).toFixed(1).padStart(7)} µs   ${markers} 个 marker`,
  )
  return ms
}

console.log(`文档：${(Buffer.byteLength(doc) / 1024 / 1024).toFixed(2)} MB / ${lines.length} 行\n`)
const viewport = bench("视口 48 行（真实路径）", 48, 500)
const full = bench("全文 27k 行（最坏情况）", lines.length, 20)

console.log(
  `\n结论：只算视口时单次 ${(viewport * 1000).toFixed(1)} µs；` +
    `全文重算 ${full.toFixed(2)} ms，是视口的 ${(full / viewport).toFixed(0)} 倍——` +
    `这就是为什么必须只遍历 visibleRanges。`,
)
