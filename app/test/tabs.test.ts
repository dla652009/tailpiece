import assert from 'node:assert/strict'
// eslint-disable-next-line test/no-import-node-test
import test from 'node:test'
import { closeTab, cycleTab, emptyTabs, openTab, saveTabView, setTabDirty, tabName, visibleTabs } from '../src/lib/tabs.ts'

function state(paths: string[], active: number) {
  return {
    tabs: paths.map(p => ({ path: p, name: tabName(p), dirty: false, selection: -1, scrollTop: -1 })),
    active,
  }
}

test('tabName：Windows 与 Unix 分隔符都取最后一段', () => {
  const winPath = ['C:', 'docs', '论文.md'].join(String.fromCharCode(92))
  assert.equal(tabName(winPath), '论文.md')
  assert.equal(tabName('/home/reads/笔记.md'), '笔记.md')
  assert.equal(tabName('a.md'), 'a.md')
})

test('openTab：新签追加并激活', () => {
  const s = openTab(emptyTabs(), '/a.md')
  assert.deepEqual(s.tabs.map(t => t.path), ['/a.md'])
  assert.equal(s.active, 0)
})

test('openTab：已开的签只激活不重复追加，光标滚动原样保留', () => {
  let s = openTab(emptyTabs(), '/a.md')
  s = openTab(s, '/b.md')
  s = saveTabView(s, { selection: 42, scrollTop: 300 })
  s = openTab(s, '/a.md')
  assert.deepEqual(s.tabs.map(t => t.path), ['/a.md', '/b.md'])
  assert.equal(s.active, 0)
  assert.equal(s.tabs[1].selection, 42)
})

test('openTab：空路径直接返回原状态', () => {
  const s = state(['/a.md'], 0)
  assert.equal(openTab(s, ''), s)
})

test('saveTabView：只写当前签', () => {
  let s = state(['/a.md', '/b.md'], 1)
  s = saveTabView(s, { selection: 7, scrollTop: 99 })
  assert.equal(s.tabs[1].selection, 7)
  assert.equal(s.tabs[0].selection, -1)
})

test('saveTabView：没有签时安静退出', () => {
  const s = emptyTabs()
  assert.equal(saveTabView(s, { selection: 1, scrollTop: 1 }), s)
})

test('closeTab：关活跃签激活右侧', () => {
  const result = closeTab(state(['/a.md', '/b.md', '/c.md'], 1), 1)
  assert.deepEqual(result.tabs.map(t => t.path), ['/a.md', '/c.md'])
  assert.equal(result.active, 1)
  assert.equal(result.next, 1)
})

test('closeTab：关最后一根签激活左侧', () => {
  const result = closeTab(state(['/a.md', '/b.md'], 1), 1)
  assert.deepEqual(result.tabs.map(t => t.path), ['/a.md'])
  assert.equal(result.active, 0)
  assert.equal(result.next, 0)
})

test('closeTab：关的是更前面的签，活跃索引平移', () => {
  const result = closeTab(state(['/a.md', '/b.md', '/c.md'], 2), 0)
  assert.deepEqual(result.tabs.map(t => t.path), ['/b.md', '/c.md'])
  assert.equal(result.active, 1)
})

test('closeTab：关的是更后面的签，活跃索引不动', () => {
  const result = closeTab(state(['/a.md', '/b.md'], 0), 1)
  assert.equal(result.active, 0)
})

test('closeTab：关到空回空态', () => {
  const result = closeTab(state(['/a.md'], 0), 0)
  assert.deepEqual(result.tabs, [])
  assert.equal(result.active, -1)
  assert.equal(result.next, -1)
})

test('closeTab：越界安静退出', () => {
  const s = state(['/a.md'], 0)
  const result = closeTab(s, 5)
  assert.equal(result.tabs, s.tabs)
  assert.equal(result.active, 0)
})

test('cycleTab：正向绕回与反向绕回', () => {
  assert.equal(cycleTab(state(['/a.md', '/b.md'], 1), 1), 0)
  assert.equal(cycleTab(state(['/a.md', '/b.md'], 0), -1), 1)
})

test('cycleTab：单签或空态不动', () => {
  assert.equal(cycleTab(state(['/a.md'], 0), 1), 0)
  assert.equal(cycleTab(emptyTabs(), 1), -1)
})

test('visibleTabs：截到上限，不做滚动条', () => {
  const s = state(['/a.md', '/b.md', '/c.md', '/d.md'], 0)
  assert.equal(visibleTabs(s).length, 4)
  const many = state(Array.from({ length: 12 }, (_, i) => `/${i}.md`), 0)
  assert.equal(visibleTabs(many).length, 8)
})

test('openTab：新签带 dirty 初值', () => {
  const s = openTab(emptyTabs(), '/a.md', true)
  assert.equal(s.tabs[0].dirty, true)
})

test('setTabDirty：只改目标签，越界安静退出', () => {
  let s = state(['/a.md', '/b.md'], 0)
  s = setTabDirty(s, 1, true)
  assert.equal(s.tabs[1].dirty, true)
  assert.equal(s.tabs[0].dirty, false)
  const same = setTabDirty(s, 9, true)
  assert.equal(same, s)
})
