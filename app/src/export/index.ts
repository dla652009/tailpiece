import type { ExportOptions } from '../shared/contracts'
import { convertFileSrc } from '@tauri-apps/api/core'
import { exportHtml, isTauri } from '../lib/ipc'
import { DEFAULT_EXPORT } from '../shared/contracts'

/**
 * 导出对外的两个语义动作：导出 HTML、打印。
 * 路径拼接、对话框、下载兜底全收在这一层，调用方只说「导出这篇」。
 */

export interface ExportDoc {
  text: string
  /** 磁盘绝对路径；未保存或浏览器预览时为 null / `__browser__:` 开头 */
  path: string | null
  /** 显示用文件名，含扩展名 */
  name: string
}

const HTML_FILTER = [{ name: 'HTML', extensions: ['html'] }]

function baseName(name: string): string {
  const trimmed = name.trim()
  return trimmed.replace(/\.(?:md|markdown|txt)$/i, '') || '未命名'
}

/**
 * 图片 → data: URL。
 * 真机上 `tpimg://` 是跨源自定义协议，fetch 可能被 CORS 挡；拿不到就返回 null，
 * renderHtml 会退回原相对路径（导出文件与 assets/ 同级时照样能看）。
 */
function createImageResolver(docPath: string | null): (url: string) => Promise<string | null> {
  return async (url) => {
    const target = resolveImageUrl(url, docPath)
    if (!target)
      return null
    try {
      const response = await fetch(target)
      if (!response.ok)
        return null
      return await blobToDataUrl(await response.blob())
    }
    catch {
      return null
    }
  }
}

function resolveImageUrl(url: string, docPath: string | null): string | null {
  if (!url || url.startsWith('__browser__:'))
    return null
  // 带 scheme 的（http/data/blob…）原样交给 fetch；浏览器预览按页面 origin 取相对路径
  if (/^[a-z][a-z0-9+.-]*:/i.test(url) || url.startsWith('//') || !isTauri() || !docPath)
    return url
  try {
    const base = docPath.replace(/\\/g, '/').replace(/\/[^/]*$/, '')
    const rel = decodeURIComponent(url.split(/[?#]/)[0])
    return convertFileSrc(`${base}/${rel}`, 'tpimg')
  }
  catch {
    return null
  }
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error ?? new Error('读取图片失败'))
    reader.readAsDataURL(blob)
  })
}

/** 浏览器预览没有磁盘：退回 Blob 下载（与 ipc.saveFile 的退化方式一致） */
function downloadHtml(fileName: string, html: string): void {
  const url = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }))
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = fileName
  document.body.append(anchor)
  anchor.click()
  anchor.remove()
  // 立刻 revoke 会让部分浏览器取消下载，留一拍再回收
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

async function pickHtmlPath(name: string): Promise<string | null> {
  const { save } = await import('@tauri-apps/plugin-dialog')
  const picked = await save({
    // 只给文件名：目录交给对话框记住，前端不拼路径（见 docs/笔记.md 2026-10-23 那条）
    defaultPath: `${baseName(name)}.html`,
    filters: HTML_FILTER,
  })
  return typeof picked === 'string' && picked ? picked : null
}

/**
 * 导出为 HTML 文件。返回最终路径；用户取消返回 null。
 * 浏览器预览下走下载，也返回 null（调用方按 isTauri() 区分「取消」与「已下载」）。
 */
export async function exportDocument(doc: ExportDoc, opts: ExportOptions = DEFAULT_EXPORT): Promise<string | null> {
  // 渲染器也动态取：EXPORT_CSS 和 remark 管线都不必进首包
  const { renderHtml } = await import('./html')
  const html = await renderHtml(doc.text, opts, {
    title: baseName(doc.name),
    resolveImage: createImageResolver(doc.path),
  })

  if (!isTauri()) {
    downloadHtml(`${baseName(doc.name)}.html`, html)
    return null
  }

  const target = await pickHtmlPath(doc.name)
  if (!target)
    return null
  await exportHtml(target, html)
  return target
}

/**
 * 打印当前文档：走导出文档 + 隐藏 iframe，应用界面本身不上纸。
 * 图片默认内联，否则相对路径在 srcdoc 里会按 app 的 origin 解析，图会丢。
 */
export async function printDocument(doc: ExportDoc, opts: ExportOptions = { ...DEFAULT_EXPORT, images: 'base64' }): Promise<void> {
  const [{ renderHtml }, { printHtml }] = await Promise.all([import('./html'), import('./print')])
  const html = await renderHtml(doc.text, opts, {
    title: baseName(doc.name),
    resolveImage: createImageResolver(doc.path),
  })
  printHtml(html)
}
