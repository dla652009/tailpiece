import test from "node:test"
import assert from "node:assert/strict"
import { lineMarkers, pickNonOverlapping } from "../src/markers.ts"

const spans = (text: string) =>
  lineMarkers(text, 0).map((m) => `${m.from}-${m.to}`)

test("标题：隐藏 # 与它后面的空格", () => {
  assert.deepEqual(spans("## 标题"), ["0-3"])
})

test("加粗：只藏两对星号，正文不动", () => {
  //   **粗体**   共 6 个字符
  //   012345
  assert.deepEqual(spans("**粗体**"), ["0-2", "4-6"])
})

test("加粗夹在句中：偏移按绝对位置算", () => {
  const text = "前**粗体**后"
  const r = lineMarkers(text, 0)
  assert.deepEqual(
    r.map((m) => text.slice(m.from, m.to)),
    ["**", "**"],
  )
})

test("斜体不会被加粗的星号误匹配", () => {
  const r = lineMarkers("**粗体**", 0)
  // 只有四个星号区间（加粗的两对），没有多出来的单星号
  assert.equal(r.length, 2)
})

test("行内代码：藏反引号", () => {
  const text = "这是 `code` 结尾"
  const r = lineMarkers(text, 0)
  assert.deepEqual(
    r.map((m) => text.slice(m.from, m.to)),
    ["`", "`"],
  )
})

test("非零行起点：偏移平移到该行", () => {
  const r = lineMarkers("**x**", 100)
  assert.deepEqual(
    r.map((m) => `${m.from}-${m.to}`),
    ["100-102", "103-105"],
  )
})

test("重叠区间被裁掉，且结果有序", () => {
  const raw = [
    { from: 0, to: 2 },
    { from: 1, to: 3 },
    { from: 5, to: 6 },
  ]
  assert.deepEqual(pickNonOverlapping(raw), [
    { from: 0, to: 2 },
    { from: 5, to: 6 },
  ])
})

test("空行与纯文本不产生任何区间", () => {
  assert.deepEqual(spans(""), [])
  assert.deepEqual(spans("普通一行字"), [])
})
