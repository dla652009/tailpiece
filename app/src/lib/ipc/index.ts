import type { Prefs as PrefsShape } from '../../shared/contracts'
import { invoke } from '@tauri-apps/api/core'

export interface FileEntry {
  name: string
  path: string
  isDir: boolean
}

/** 偏好形状跟 src/shared/contracts.ts 走，这里只做别名，别再另立一份 */
export type Prefs = PrefsShape

/** 写配置用补丁：只发要改的字段，没发的沿用磁盘旧值（Rust 侧 read-modify-write） */
export type PrefsPatch = Partial<Prefs>

export const isTauri = () => '__TAURI_INTERNALS__' in window

/**
 * 九道命令的 TS 面。前端不允许直接碰 fs —— capabilities 里刻意不给 fs 权限，
 * 所有磁盘操作都必须过这里，将来换壳（Electron）只需重写本文件。
 */
export const readTextFile = (path: string) => invoke<string>('read_text_file', { path })

export function writeTextFile(path: string, contents: string) {
  return invoke<void>('write_text_file', { path, contents })
}

export const listWorkspace = (dir: string) => invoke<FileEntry[]>('list_workspace', { dir })

/** 落盘图片。传文档路径而不是目录：目录由 Rust 从文档路径推，前端不拼路径 */
export function saveAsset(docPath: string, fileName: string, bytes: number[]) {
  return invoke<string>('save_asset', { docPath, fileName, bytes })
}

export const watchWorkspace = (dir: string) => invoke<void>('watch_workspace', { dir })

export const exportHtml = (path: string, html: string) => invoke<void>('export_html', { path, html })

export const loadPrefs = () => invoke<Prefs>('load_prefs')

export const savePrefs = (prefs: PrefsPatch) => invoke<void>('save_prefs', { prefs })

export const appInfo = () => invoke<{ version: string, platform: string }>('app_info')

const MD_FILTER = [{ name: 'Markdown', extensions: ['md', 'markdown', 'txt'] }]

/**
 * 打开文件。浏览器里退化成 <input type=file> 只读预览 —— 开发时不用起 Tauri 也能看界面，
 * 但浏览器模式下写不回磁盘，保存会变成下载。
 */
export async function openFile(): Promise<{ path: string, text: string } | null> {
  if (isTauri()) {
    const { open } = await import('@tauri-apps/plugin-dialog')
    const picked = await open({ multiple: false, filters: MD_FILTER })
    if (typeof picked !== 'string')
      return null
    return { path: picked, text: await readTextFile(picked) }
  }
  const file = await new Promise<File | null>((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = '.md,.markdown,.txt'
    input.onchange = () => resolve(input.files?.[0] ?? null)
    input.click()
  })
  if (!file)
    return null
  return { path: `__browser__:${file.name}`, text: await file.text() }
}

/** 保存。path 为空时先弹另存为。返回最终路径（浏览器模式下为 null，表示已下载）。 */
export async function saveFile(path: string | null, text: string): Promise<string | null> {
  if (isTauri()) {
    let target = path
    if (!target) {
      const { save } = await import('@tauri-apps/plugin-dialog')
      const picked = await save({ defaultPath: '未命名.md', filters: MD_FILTER })
      if (!picked)
        return null
      target = picked
    }
    await writeTextFile(target, text)
    return target
  }
  const name = path?.replace('__browser__:', '') ?? '未命名.md'
  const url = URL.createObjectURL(new Blob([text], { type: 'text/markdown;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  URL.revokeObjectURL(url)
  return null
}
