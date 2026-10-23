import type { MessageKey } from '../src/i18n/index.ts'
import assert from 'node:assert/strict'
// 仓库没装 vitest，纯函数测试直接用 node 自带的 test runner 跑
// eslint-disable-next-line test/no-import-node-test
import test from 'node:test'
import en from '../src/i18n/en.ts'
import { detectLang, getLang, onLangChange, setLang, t } from '../src/i18n/index.ts'
import zh from '../src/i18n/zh.ts'
import { buildCommandItems, COMMANDS } from '../src/lib/commands.ts'

/** 取出模板里的 {name} 占位符名字 */
function slotsOf(template: string): string[] {
  return (template.match(/\{\w+\}/g) ?? []).map(slot => slot.slice(1, -1)).sort()
}

test('i18n：中英字典键集合完全一致', () => {
  assert.deepEqual(Object.keys(en).sort(), Object.keys(zh).sort())
})

test('i18n：没有空文案、没有首尾空白', () => {
  for (const [key, value] of Object.entries(zh)) {
    assert.ok(value.length > 0, `${key} 是空文案`)
    assert.equal(value, value.trim(), `${key} 有首尾空白`)
  }
  for (const [key, value] of Object.entries(en)) {
    assert.ok(value.length > 0, `en.${key} 是空文案`)
    assert.equal(value, value.trim(), `en.${key} 有首尾空白`)
  }
})

test('i18n：同一个键在两种语言里占位符相同', () => {
  for (const key of Object.keys(zh)) {
    assert.deepEqual(slotsOf(en[key]), slotsOf(zh[key]), `${key} 的占位符对不上`)
  }
})

test('i18n：切语言后 t 与命令列表都跟着变', () => {
  setLang('zh')
  assert.equal(t('titlebar.open'), '打开')
  assert.equal(buildCommandItems()[0].label, '新建')

  setLang('en')
  assert.equal(t('titlebar.open'), 'Open')
  assert.equal(buildCommandItems()[0].label, 'New')
  assert.equal(getLang(), 'en')

  setLang('zh')
  assert.equal(getLang(), 'zh')
})

test('i18n：插值替换 {name}，缺变量时保留占位符', () => {
  setLang('zh')
  assert.equal(t('titlebar.mode.title', { name: '跟随光标' }), '呈现方式：跟随光标 · 点击切换')
  assert.equal(t('titlebar.mode.title', {}), '呈现方式：{name} · 点击切换')
})

test('i18n：未知键回退成键名本身', () => {
  assert.equal(t('nope.not.a.key' as MessageKey), 'nope.not.a.key')
})

test('i18n：订阅回调收到新语言，退订后不再收到', () => {
  setLang('zh')
  const seen: string[] = []
  const off = onLangChange(next => seen.push(next))
  setLang('en')
  setLang('en')
  off()
  setLang('zh')
  assert.deepEqual(seen, ['en'], '同语言重复设置不通知，退订后不通知')
})

test('i18n：detectLang 只返回受支持的语言', () => {
  assert.ok(['zh', 'en'].includes(detectLang()))
})

test('commands：每个命令在两种语言下都有条目名且 id 唯一', () => {
  const ids = COMMANDS.map(cmd => cmd.id)
  assert.equal(new Set(ids).size, ids.length, '命令 id 有重复')

  for (const lang of ['zh', 'en'] as const) {
    setLang(lang)
    for (const cmd of COMMANDS) {
      const label = t(`cmd.${cmd.id}` as MessageKey)
      assert.ok(label.length > 0, `${lang} 下 ${cmd.id} 缺文案`)
      assert.notEqual(label, `cmd.${cmd.id}`, `${lang} 下 ${cmd.id} 的键没进字典`)
    }
  }
  setLang('zh')
})

test('commands：条目形如 PaletteItem，分组与关键词都在', () => {
  const items = buildCommandItems()
  assert.equal(items.length, COMMANDS.length)
  for (const item of items) {
    assert.equal(item.group, 'command')
    assert.ok(item.keywords && item.keywords.length > 0, `${item.id} 缺关键词`)
    // 关键词中英都留：至少一个拉丁词、至少一个非拉丁词
    assert.ok(item.keywords.some(word => /[a-z]/i.test(word)), `${item.id} 缺英文关键词`)
    assert.ok(item.keywords.some(word => /[^\x20-\x7F]/.test(word)), `${item.id} 缺中文关键词`)
  }
})
