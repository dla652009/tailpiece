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

function parentDir(path: string): string {
  const at = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'))
  return at > 0 ? path.slice(0, at) : path
}

/** 落盘结果转成能直接写进 markdown 的相对路径；对不上就用 Rust 侧的固定约定 */
function toRelative(dir: string, saved: string, fileName: string): string {
  const base = dir.replace(/\\/g, '/').replace(/\/+$/, '')
  const target = saved.replace(/\\/g, '/')
  if (base && target.startsWith(`${base}/`))
    return target.slice(base.length + 1)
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
  const dir = parentDir(docPath)
  const fileName = assetFileName(suffix)
  try {
    const saved = await saveAsset(dir, fileName, Array.from(data))
    return toRelative(dir, saved, fileName)
  }
  catch (error) {
    console.warn('[asset] 图片落盘失败', error)
    return null
  }
}
