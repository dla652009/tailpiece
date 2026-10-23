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
    autosave: SETTING_DEFAULTS.autosave,
    autosaveDelay: SETTING_DEFAULTS.autosaveDelay,
  })
})

test('自动保存默认是关的', () => {
  assert.equal(SETTING_DEFAULTS.autosave, false)
  assert.equal(fromPrefs(prefs({})).autosave, false)
})

test('fromPrefs 合法值原样保留', () => {
  const saved = fromPrefs(
    prefs({ fontSize: 19, measure: 42, showTail: false, autosave: true, autosaveDelay: 1500 }),
  )
  assert.deepEqual(saved, {
    fontSize: 19,
    measure: 42,
    showTail: false,
    autosave: true,
    autosaveDelay: 1500,
  })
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

test('fromPrefs 布尔位非布尔回落默认值', () => {
  const saved = fromPrefs(
    prefs({ showTail: 'yes' as unknown as boolean, autosave: 1 as unknown as boolean }),
  )
  assert.equal(saved.showTail, SETTING_DEFAULTS.showTail)
  assert.equal(saved.autosave, SETTING_DEFAULTS.autosave)
})

test('toPrefsPatch 只输出这几个键的补丁', () => {
  const patch = toPrefsPatch({
    fontSize: 18,
    measure: 50,
    showTail: false,
    autosave: true,
    autosaveDelay: 600,
  })
  assert.deepEqual(patch, {
    fontSize: 18,
    measure: 50,
    showTail: false,
    autosave: true,
    autosaveDelay: 600,
  })
  assert.deepEqual(
    Object.keys(patch).sort(),
    ['autosave', 'autosaveDelay', 'fontSize', 'measure', 'showTail'],
  )
})

test('toPrefsPatch 越界值同样夹紧后才落盘', () => {
  const patch = toPrefsPatch({
    fontSize: 99,
    measure: 1,
    showTail: true,
    autosave: false,
    autosaveDelay: 0,
  })
  assert.deepEqual(patch, {
    fontSize: 22,
    measure: 34,
    showTail: true,
    autosave: false,
    autosaveDelay: 200,
  })
})

test('toPrefsPatch → fromPrefs 往返一致', () => {
  const before = { fontSize: 15, measure: 60, showTail: true, autosave: true, autosaveDelay: 2600 }
  assert.deepEqual(fromPrefs(prefs(toPrefsPatch(before))), before)
})

test('applySettings 写 CSS 变量与 data-tail / data-autosave', () => {
  const { root, vars, raw } = fakeRoot()
  applySettings({ fontSize: 19, measure: 52, showTail: true, autosave: true, autosaveDelay: 800 }, root)
  assert.equal(vars.get('--text-size'), '19px')
  assert.equal(vars.get('--measure-user'), '52em')
  assert.equal(raw.dataset.tail, 'on')
  assert.equal(raw.dataset.autosave, 'on')
})

test('applySettings 关掉尾花与自动保存都置为 off', () => {
  const { root, vars, raw } = fakeRoot()
  applySettings({ fontSize: 17, measure: 48, showTail: false, autosave: false, autosaveDelay: 800 }, root)
  assert.equal(vars.get('--measure-user'), '48em')
  assert.equal(raw.dataset.tail, 'off')
  assert.equal(raw.dataset.autosave, 'off')
})
