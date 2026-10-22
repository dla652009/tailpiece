import assert from 'node:assert/strict'
// 仓库没装 vitest，纯函数测试直接用 node 自带的 test runner 跑
// eslint-disable-next-line test/no-import-node-test
import test from 'node:test'
import { pushRecent, RECENT_MAX } from '../src/lib/recent.ts'

const file = (path: string, at = 0) => ({ path, name: path.split('/').pop() ?? path, at })

test('pushRecent：新的排在最前', () => {
  const before = [file('/a.md', 1)]
  const result = pushRecent(before, file('/b.md', 2))
  assert.deepEqual(result.map(item => item.path), ['/b.md', '/a.md'])
})

test('pushRecent：同 path 去重并挪到最前', () => {
  const before = [file('/b.md', 3), file('/a.md', 1)]
  const result = pushRecent(before, file('/a.md', 9))
  assert.deepEqual(result.map(item => item.path), ['/a.md', '/b.md'])
  assert.equal(result[0].at, 9)
})

test('pushRecent：默认最多 12 条，超出的从尾部丢掉', () => {
  let list: ReturnType<typeof file>[] = []
  for (let i = 0; i < RECENT_MAX + 5; i++) {
    list = pushRecent(list, file(`/${i}.md`, i))
  }
  assert.equal(list.length, RECENT_MAX)
  assert.equal(list[0].path, `/${RECENT_MAX + 4}.md`)
  assert.equal(list[RECENT_MAX - 1].path, '/5.md')
})

test('pushRecent：自定义上限', () => {
  const list = [file('/a.md'), file('/b.md')]
  assert.deepEqual(pushRecent(list, file('/c.md'), 2).map(item => item.path), ['/c.md', '/a.md'])
  assert.deepEqual(pushRecent(list, file('/c.md'), 0), [])
})

test('pushRecent：不修改入参', () => {
  const before = [file('/a.md')]
  const snapshot = JSON.parse(JSON.stringify(before))
  pushRecent(before, file('/b.md'))
  assert.deepEqual(before, snapshot)
})

test('pushRecent：空 path 不收录，也不留历史里的空记录', () => {
  const list = [file(''), file('/a.md')]
  assert.deepEqual(pushRecent(list, file('')).map(item => item.path), ['/a.md'])
})
