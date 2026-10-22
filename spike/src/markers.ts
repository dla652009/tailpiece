export interface Marker {
  from: number
  to: number
}

/**
 * 找出某一行里应该被隐藏的 markdown marker 区间（绝对偏移）。
 * 纯函数，不碰 DOM —— 它是最容易被写错、也最值得单测的一段。
 */
export function lineMarkers(text: string, lineStart: number): Marker[] {
  const out: Marker[] = []

  const heading = /^(#{1,6}) /.exec(text)
  if (heading) out.push({ from: lineStart, to: lineStart + heading[0].length })

  for (const m of text.matchAll(/\*\*([^*\n]+?)\*\*/g)) {
    const start = lineStart + (m.index ?? 0)
    const end = start + m[0].length
    out.push({ from: start, to: start + 2 })
    out.push({ from: end - 2, to: end })
  }

  for (const m of text.matchAll(/(?<![*\\])\*(?!\*)([^*\n]+?)(?<!\*)\*(?!\*)/g)) {
    const start = lineStart + (m.index ?? 0)
    const end = start + m[0].length
    out.push({ from: start, to: start + 1 })
    out.push({ from: end - 1, to: end })
  }

  for (const m of text.matchAll(/`([^`\n]+)`/g)) {
    const start = lineStart + (m.index ?? 0)
    const end = start + m[0].length
    out.push({ from: start, to: start + 1 })
    out.push({ from: end - 1, to: end })
  }

  return out
    .filter((r) => r.to > r.from && r.from >= lineStart)
    .sort((a, b) => a.from - b.from || a.to - b.to)
}

/** 重叠的 replace 区间会让 CM6 报错甚至渲染错位，先裁掉。 */
export function pickNonOverlapping(markers: Marker[]): Marker[] {
  const out: Marker[] = []
  let last = -1
  for (const m of markers) {
    if (m.from >= last) {
      out.push(m)
      last = m.to
    }
  }
  return out
}
