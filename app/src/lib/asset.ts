import { isTauri, saveAsset } from './ipc'

/**
 * 粘贴图片落盘。文档旁边建 `assets/`，文件名可预测且不覆盖已有文件。
 * 拿不到文档路径（未保存）或不在 Tauri 里（浏览器预览）时返回 null，调用方退化成不插入。
 */

const EXT = /^[a-z0-9]{1,5}$/

/** 常见图片 mime → 扩展名；认不出来就返回 null，绝不瞎猜后缀 */
export function imageExt(mime: string): string | null {
  const sub = mime.toLowerCase().replace(/^image\//, '').replace(/\+xml$/, '')
  const table: Record<string, string> = {
    'bmp': 'bmp',
    'gif': 'gif',
    'jpeg': 'jpg',
    'jpg': 'jpg',
    'png': 'png',
    'svg': 'svg',
    'webp': 'webp',
    'vnd.microsoft.icon': 'ico',
    'x-icon': 'ico',
  }
  return table[sub] ?? (EXT.test(sub) ? sub : null)
}

function pad(value: number, width = 2): string {
  return String(value).padStart(width, '0')
}

function stamp(now: Date): string {
  return `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`
}

function randomSuffix(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const bytes = new Uint8Array(2)
    crypto.getRandomValues(bytes)
    return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')
  }
  return Math.floor(Math.random() * 0xFFFF).toString(16).padStart(4, '0')
}

/** `paste-20261022-153015-3f9c.png`：时间戳 + 短随机后缀，肉眼可测又不会撞车 */
export function assetFileName(ext: string, now = new Date(), suffix = randomSuffix()): string {
  return `paste-${stamp(now)}-${suffix}.${ext}`
}

/**
 * 图片固定落在「文档同级 assets/」下，所以写进 markdown 的相对路径永远是 `assets/<name>`。
 * 不在前端拼路径：拼错一次（根目录文件算出 `E:`）就会把图写进进程当前目录。
 */
export function assetRelPath(fileName: string): string {
  return `assets/${fileName}`
}

export async function saveImagePasted(
  data: Uint8Array,
  ext: string,
  docPath: string | null,
): Promise<string | null> {
  if (!docPath) {
    console.warn('[asset] 文档尚未保存，图片无处可放')
    return null
  }
  if (!isTauri()) {
    // 浏览器预览写不了磁盘，调用方按「没落盘」处理
    return null
  }
  const suffix = ext.replace(/^\./, '').toLowerCase()
  if (!EXT.test(suffix)) {
    console.warn('[asset] 不认识的图片后缀', ext)
    return null
  }
  const fileName = assetFileName(suffix)
  try {
    // Rust 侧从文档路径推目录，前端只拿「放好了」这个事实
    await saveAsset(docPath, fileName, Array.from(data))
    return assetRelPath(fileName)
  }
  catch (error) {
    console.warn('[asset] 图片落盘失败', error)
    return null
  }
}
