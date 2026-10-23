import type { Prefs } from '../src/shared/contracts.ts'
import assert from 'node:assert/strict'
// eslint-disable-next-line test/no-import-node-test
import test from 'node:test'
import { applySettings, fromPrefs, toPrefsPatch } from '../src/lib/settings.ts'
import { SETTING_DEFAULTS } from '../src/shared/contracts.ts'

/** 只带需要的字段造一个 Prefs，其余置空 */
function prefs(part: Partial<Prefs>): Prefs {
  return { lastFile: null, dark: false, focus: false, recent: [], ...part }
}

/** 只需要 style.setProperty 与 dataset 的假根元素 */
function fakeRoot() {
  const vars = new Map<string, string>()
  const root = {
    style: {
      setProperty(name: string, value: string) {
        vars.set(name, value)
      },
    },
    dataset: {} as Record<string, string>,
  }
  return { root: root as unknown as HTMLElement, vars, raw: root }
}

test('fromPrefs 缺字段时全部回落到 SETTING_DEFAULTS', () => {
  assert.deepEqual(fromPrefs(prefs({})), {
    fontSize: SETTING_DEFAULTS.fontSize,
    measure: SETTING_DEFAULTS.measure,
    showTail: SETTING_DEFAULTS.showTail,
    autosaveDelay: SETTING_DEFAULTS.autosaveDelay,
  })
})

test('fromPrefs 合法值原样保留', () => {
  const saved = fromPrefs(prefs({ fontSize: 19, measure: 42, showTail: false, autosaveDelay: 1500 }))
  assert.deepEqual(saved, { fontSize: 19, measure: 42, showTail: false, autosaveDelay: 1500 })
})

test('fromPrefs 上限越界夹回区间', () => {
  const saved = fromPrefs(prefs({ fontSize: 40, measure: 120, autosaveDelay: 99999 }))
  assert.equal(saved.fontSize, 22)
  assert.equal(saved.measure, 64)
  assert.equal(saved.autosaveDelay, 5000)
})

test('fromPrefs 下限越界夹回区间', () => {
  const saved = fromPrefs(prefs({ fontSize: 1, measure: 2, autosaveDelay: 10 }))
  assert.equal(saved.fontSize, 13)
  assert.equal(saved.measure, 34)
  assert.equal(saved.autosaveDelay, 200)
})

test('fromPrefs 非数字与 Infinity/NaN 回落默认值', () => {
  const saved = fromPrefs(
    prefs({ fontSize: Number.NaN, measure: Number.POSITIVE_INFINITY, autosaveDelay: Number.NEGATIVE_INFINITY }),
  )
  assert.equal(saved.fontSize, SETTING_DEFAULTS.fontSize)
  assert.equal(saved.measure, SETTING_DEFAULTS.measure)
  assert.equal(saved.autosaveDelay, SETTING_DEFAULTS.autosaveDelay)
})

test('fromPrefs showTail 非布尔回落默认值', () => {
  const saved = fromPrefs(prefs({ showTail: 'yes' as unknown as boolean }))
  assert.equal(saved.showTail, SETTING_DEFAULTS.showTail)
})

test('toPrefsPatch 只输出四个键的补丁', () => {
  const patch = toPrefsPatch({ fontSize: 18, measure: 50, showTail: false, autosaveDelay: 600 })
  assert.deepEqual(patch, { fontSize: 18, measure: 50, showTail: false, autosaveDelay: 600 })
  assert.deepEqual(Object.keys(patch).sort(), ['autosaveDelay', 'fontSize', 'measure', 'showTail'])
})

test('toPrefsPatch 越界值同样夹紧后才落盘', () => {
  const patch = toPrefsPatch({ fontSize: 99, measure: 1, showTail: true, autosaveDelay: 0 })
  assert.deepEqual(patch, { fontSize: 22, measure: 34, showTail: true, autosaveDelay: 200 })
})

test('applySettings 写 CSS 变量与 data-tail', () => {
  const { root, vars, raw } = fakeRoot()
  applySettings({ fontSize: 19, measure: 52, showTail: true, autosaveDelay: 800 }, root)
  assert.equal(vars.get('--text-size'), '19px')
  assert.equal(vars.get('--measure-user'), '52em')
  assert.equal(raw.dataset.tail, 'on')
})

test('applySettings 关掉尾花把 data-tail 置为 off', () => {
  const { root, vars, raw } = fakeRoot()
  applySettings({ fontSize: 17, measure: 48, showTail: false, autosaveDelay: 800 }, root)
  assert.equal(vars.get('--measure-user'), '48em')
  assert.equal(raw.dataset.tail, 'off')
})
