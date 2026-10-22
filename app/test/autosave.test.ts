import assert from 'node:assert/strict'
// 仓库没装 vitest，纯函数测试直接用 node 自带的 test runner 跑
// eslint-disable-next-line test/no-import-node-test
import test from 'node:test'
import { createAutosaver } from '../src/lib/autosave.ts'

const tick = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms))

function countingSaver(delay: number) {
  const state = { calls: 0 }
  const saver = createAutosaver({
    delay,
    save: () => {
      state.calls++
    },
  })
  return { state, saver }
}

test('autosave：停笔 delay 之后保存一次', async () => {
  const { state, saver } = countingSaver(20)
  saver.schedule()
  await tick(5)
  assert.equal(state.calls, 0, '还没到点不该写盘')
  await tick(40)
  assert.equal(state.calls, 1)
})

test('autosave：连续 schedule 合并成一次写入', async () => {
  const { state, saver } = countingSaver(10)
  saver.schedule()
  await tick(4)
  saver.schedule()
  await tick(4)
  saver.schedule()
  await tick(40)
  assert.equal(state.calls, 1)
})

test('autosave：flush 立刻写盘，且定时器不再补一次', async () => {
  const { state, saver } = countingSaver(20)
  saver.schedule()
  await saver.flush()
  assert.equal(state.calls, 1, 'flush 要马上写')
  await tick(40)
  assert.equal(state.calls, 1, '写过之后不能再补一次')
})

test('autosave：cancel 丢掉还没落盘的定时保存', async () => {
  const { state, saver } = countingSaver(10)
  saver.schedule()
  saver.cancel()
  await tick(40)
  assert.equal(state.calls, 0)
})

test('autosave：写入进行中再 flush，会在这次结束后补一次', async () => {
  let calls = 0
  const gates: (() => void)[] = []
  const saver = createAutosaver({
    delay: 1000,
    save: () => {
      calls++
      return new Promise<void>(resolve => gates.push(resolve))
    },
  })

  saver.schedule()
  const first = saver.flush()
  await tick(5)
  assert.equal(calls, 1)

  const second = saver.flush()
  gates.shift()?.()
  await tick(5)
  assert.equal(calls, 2, '写入期间的新内容要补一次')

  gates.shift()?.()
  await Promise.all([first, second])
  assert.equal(calls, 2)
})

test('autosave：save 抛错交给 onError，后续还能继续保存', async () => {
  const errors: unknown[] = []
  let calls = 0
  const saver = createAutosaver({
    delay: 5,
    save: () => {
      calls++
      if (calls === 1)
        throw new Error('磁盘满了')
    },
    onError: error => errors.push(error),
  })

  saver.schedule()
  await tick(30)
  assert.equal(calls, 1)
  assert.equal(errors.length, 1)
  assert.match(String(errors[0]), /磁盘满了/)

  saver.schedule()
  await tick(30)
  assert.equal(calls, 2)
  assert.equal(errors.length, 1)
})

test('autosave：flush 在 save 报错时也 resolve（错误已交给 onError）', async () => {
  const errors: unknown[] = []
  const saver = createAutosaver({
    delay: 10,
    save: () => {
      throw new Error('写不进去')
    },
    onError: error => errors.push(error),
  })

  saver.schedule()
  await saver.flush()
  assert.equal(errors.length, 1)
})

test('autosave：cancel 之后 flush 仍然会写', async () => {
  const { state, saver } = countingSaver(1000)
  saver.schedule()
  saver.cancel()
  await saver.flush()
  assert.equal(state.calls, 1)
})
