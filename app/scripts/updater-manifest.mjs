/**
 * 由打包产物里的 .sig 生成 latest.json（Tauri 更新协议）。
 *
 * 用法：node scripts/updater-manifest.mjs > latest.json
 * 依赖环境：GITHUB_REPOSITORY（owner/repo）、GITHUB_REF_NAME（v0.1.0），本地跑可省略，
 * 省略时 url 用相对占位，仅用于自检格式。
 *
 * 只认 Tauri 自己产出的「更新包 .sig」——`.exe` 本体不参与自动更新。
 */

import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import process from 'node:process'

const ROOT = new URL('..', import.meta.url).pathname.replace(/^\/([a-z]:)/i, '$1')
const BUNDLE = join(ROOT, 'src-tauri/target/release/bundle')
const config = JSON.parse(readFileSync(join(ROOT, 'src-tauri/tauri.conf.json'), 'utf8'))
const version = config.version
const repo = process.env.GITHUB_REPOSITORY ?? ''
const tag = process.env.GITHUB_REF_NAME ?? `v${version}`

/** 目录 + 文件名 → 更新平台的键，认不出就跳过 */
function platformOf(path) {
  const file = path.toLowerCase()
  if (file.includes('/nsis/') || file.endsWith('.nsis.zip.sig'))
    return 'windows-x86_64'
  if (file.includes('/dmg/') || file.includes('/macos/'))
    return /aarch64|arm64/.test(file) ? 'darwin-aarch64' : 'darwin-x86_64'
  if (file.includes('/appimage/'))
    return /aarch64|arm64/.test(file) ? 'linux-aarch64' : 'linux-x86_64'
  return null
}

function walk(dir) {
  let entries = []
  try {
    entries = readdirSync(dir)
  }
  catch {
    return []
  }
  return entries.flatMap((name) => {
    const full = join(dir, name)
    return statSync(full).isDirectory() ? walk(full) : [full]
  })
}

const platforms = {}
for (const sig of walk(BUNDLE).filter(file => file.endsWith('.sig'))) {
  const key = platformOf(sig.replace(/\\/g, '/'))
  if (!key)
    continue
  const artifact = relative(BUNDLE, sig).split(/[\\/]/).pop()?.replace(/\.sig$/, '')
  if (!artifact)
    continue
  platforms[key] = {
    signature: readFileSync(sig, 'utf8').trim(),
    // 发布时安装包与 latest.json 都挂在同一个 tag 的 Release 下
    url: repo
      ? `https://github.com/${repo}/releases/download/${tag}/${artifact}`
      : `${tag}/${artifact}`,
  }
}

if (Object.keys(platforms).length === 0) {
  console.error('没有找到任何 .sig：确认 bundle.createUpdaterArtifacts 为 true 且构建成功')
  process.exit(1)
}

const manifest = {
  version,
  notes: process.env.UPDATE_NOTES ?? '',
  pub_date: new Date().toISOString(),
  platforms,
}
process.stdout.write(`${JSON.stringify(manifest, null, 2)}\n`)
