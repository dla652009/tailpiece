import assert from 'node:assert/strict'
// 仓库没装 vitest，纯函数测试直接用 node 自带的 test runner 跑
// eslint-disable-next-line test/no-import-node-test
import { describe, it } from 'node:test'
import { foldEffect, unfoldEffect } from '@codemirror/language'
import { EditorState } from '@codemirror/state'
import { foldableAt, foldedAt, foldedList, headingFolding, sectionOf } from '../src/editor/fold.ts'

function makeState(doc: string): EditorState {
  return EditorState.create({ doc, extensions: [headingFolding()] })
}

/** 把「第 n 行」变成偏移，省得手数字符 */
function at(state: EditorState, lineNo: number): number {
  return state.doc.line(lineNo).from
}

describe('sectionOf：按标题层级切节', () => {
  it('一级标题一路吃到底', () => {
    const state = makeState('# 一\n正文\n## 二\n更细\n')
    const section = sectionOf(state, at(state, 1))
    assert.equal(section?.level, 1)
    assert.equal(section?.to, state.doc.length)
  })

  it('同级标题把它截断', () => {
    const state = makeState('# 一\n甲\n# 二\n乙\n')
    const section = sectionOf(state, at(state, 1))
    assert.equal(section?.from, state.doc.line(1).to)
    assert.equal(section?.to, state.doc.line(2).to)
  })

  it('更高级标题截断，更低级不截断', () => {
    const state = makeState('## 二\n甲\n### 三\n乙\n## 四\n丙\n')
    const section = sectionOf(state, at(state, 1))
    assert.equal(section?.to, state.doc.line(5).from - 1)
  })

  it('围栏里的 # 不算标题', () => {
    const state = makeState('# 一\n```sh\n# 注释\n```\n正文\n')
    const section = sectionOf(state, at(state, 1))
    assert.equal(section?.to, state.doc.length)
  })

  it('下面只有空行的标题不可折', () => {
    const state = makeState('# 一\n\n# 二\n内容\n')
    assert.equal(sectionOf(state, at(state, 1)), null)
  })

  it('文末没有内容的标题不可折', () => {
    const state = makeState('# 只有标题\n')
    assert.equal(sectionOf(state, at(state, 1)), null)
  })

  it('非标题行返回 null；行中偏移也返回 null', () => {
    const state = makeState('# 标题\n正文\n')
    assert.equal(sectionOf(state, at(state, 2)), null)
    assert.equal(sectionOf(state, at(state, 1) + 2), null)
    assert.equal(foldableAt(state, at(state, 2)), false)
  })
})

describe('折叠状态', () => {
  it('发 foldEffect 之后 foldedAt 为 true，foldedList 有一条', () => {
    const state = makeState('# 一\n甲\n乙\n')
    const section = sectionOf(state, at(state, 1))!
    const folded = state.update({ effects: foldEffect.of({ from: section.from, to: section.to }) }).state

    assert.equal(foldedAt(folded, at(folded, 1)), true)
    assert.deepEqual(foldedList(folded), [{ from: section.from, to: section.to }])
  })

  it('发 unfoldEffect 之后回到未折叠', () => {
    const state = makeState('# 一\n甲\n乙\n')
    const section = sectionOf(state, at(state, 1))!
    const folded = state.update({ effects: foldEffect.of({ from: section.from, to: section.to }) }).state
    const opened = folded.update({ effects: unfoldEffect.of({ from: section.from, to: section.to }) }).state

    assert.equal(foldedAt(opened, at(opened, 1)), false)
    assert.equal(foldedList(opened).length, 0)
  })

  it('折叠状态跟着文档变更平移', () => {
    const state = makeState('# 一\n甲\n乙\n')
    const section = sectionOf(state, at(state, 1))!
    const folded = state.update({ effects: foldEffect.of({ from: section.from, to: section.to }) }).state
    // 在标题上方插入一行：整节往后挪，但节内起点仍应被认出是折着的
    const shifted = folded.update({ changes: { from: 0, insert: '前言\n' } }).state

    assert.equal(foldedAt(shifted, at(shifted, 2)), true)
    assert.equal(foldedList(shifted).length, 1)
  })
})
