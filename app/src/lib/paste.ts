import type { Extension } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { ownLineSnippet } from '../editor/widgets/image'
import { imageExt, saveImagePasted } from './asset'

export interface ImagePasteOptions {
  /** 当前文档路径；未保存或浏览器预览时为 null */
  docPath: () => string | null
  /** 粘贴没能落地时告诉用户一句人话，别只在控制台里嘀咕 */
  notify?: (message: string) => void
}

function pickImage(data: DataTransfer | null): File | null {
  if (!data)
    return null
  const items = data.items
  for (let i = 0; i < items.length; i++) {
    const item = items[i]
    if (item.kind !== 'file' || !item.type.startsWith('image/'))
      continue
    const file = item.getAsFile()
    if (file)
      return file
  }
  return null
}

async function insertImage(
  view: EditorView,
  file: File,
  at: number,
  docPath: string | null,
  notify?: (message: string) => void,
) {
  try {
    if (!docPath) {
      notify?.('先把文档存到磁盘，图片才有地方放')
      return
    }
    const bytes = new Uint8Array(await file.arrayBuffer())
    const path = await saveImagePasted(bytes, imageExt(file.type) ?? '', docPath)
    if (!path) {
      notify?.('图片没能存到磁盘，看看控制台的报错')
      return
    }
    // 落盘期间文档可能被改过，越界就落脚到当前光标
    const pos = Math.min(at, view.state.doc.length)
    const snippet = ownLineSnippet(view.state.doc.toString(), pos, `![图片](${path})`)
    view.dispatch({
      changes: { from: pos, insert: snippet },
      selection: { anchor: pos + snippet.length },
    })
  }
  catch (error) {
    console.warn('[paste] 图片粘贴失败', error)
    notify?.('图片粘贴失败，看看控制台的报错')
  }
}

/**
 * 剪贴板里有图片就拦下、落盘、插入相对路径；不是图片就一根手指都不碰。
 * 由 setup.ts 接入。
 */
export function createImagePasteExtension(opts: ImagePasteOptions): Extension {
  return EditorView.domEventHandlers({
    paste(event, view) {
      const file = pickImage((event as ClipboardEvent).clipboardData)
      if (!file)
        return false
      event.preventDefault()
      void insertImage(view, file, view.state.selection.main.head, opts.docPath(), opts.notify)
      return true
    },
  })
}
