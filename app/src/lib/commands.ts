/**
 * 命令清单：命令面板「命令」分组的唯一数据源，App.vue 按 id 分发动作。
 * 命令集合对齐 Typora 常用项，中英文关键词都给全，方便混搜。
 */
import type { PaletteItem } from '../shared/contracts'

export interface CommandDef {
  /** 稳定 id，App.vue switch 它来执行动作 */
  id: string
  /** 面板与菜单里显示的中文名 */
  label: string
  /** 右侧灰字：快捷键。没有默认快捷键的命令留空 */
  hint?: string
  /** 额外可搜词：英文名、同义词、常见说法 */
  keywords: string[]
}

const MAC = typeof navigator !== 'undefined' && /mac/i.test(navigator.platform)
const MOD = MAC ? '⌘' : 'Ctrl'
const SHIFT = MAC ? '⇧' : 'Shift'

/** mac 拼成 ⌘⇧S，其余拼成 Ctrl+Shift+S */
const key = (...parts: string[]) => (MAC ? parts.join('') : parts.join('+'))

export const COMMANDS: CommandDef[] = [
  // 文件
  { id: 'file.new', label: '新建', hint: key(MOD, 'N'), keywords: ['new', 'create', '新建文档'] },
  { id: 'file.open', label: '打开…', hint: key(MOD, 'O'), keywords: ['open', 'file', '打开文件'] },
  { id: 'file.save', label: '保存', hint: key(MOD, 'S'), keywords: ['save', 'write', '保存文件'] },
  { id: 'file.saveAs', label: '另存为…', hint: key(MOD, SHIFT, 'S'), keywords: ['save as', '另存', '导出'] },

  // 视图
  { id: 'view.focus', label: '专注模式', hint: key(MOD, SHIFT, 'F'), keywords: ['focus', 'zen', '沉浸', '退出专注'] },
  { id: 'view.theme', label: '夜墨主题', keywords: ['theme', 'dark', '深色', '暗色', '纸色', '切换主题'] },

  // 正文呈现方式（顺序与 VIEW_MODES 一致：follow → rendered → source）
  { id: 'view.mode.cycle', label: '切换正文呈现方式', hint: key(MOD, '/'), keywords: ['mode', 'view mode', 'render', 'source', '源码', '渲染', '呈现方式'] },
  { id: 'view.mode.follow', label: '正文：跟随光标（露源码）', keywords: ['follow', 'caret', '光标', '跟随', '露源码', '跟随光标'] },
  { id: 'view.mode.rendered', label: '正文：全部渲染', keywords: ['rendered', 'preview', 'wysiwyg', '渲染', '预览', '所见即所得'] },
  { id: 'view.mode.source', label: '正文：源码视图', keywords: ['source', 'raw', 'markdown', '源码', '纯文本', '源码视图'] },

  // 查找
  { id: 'edit.find', label: '查找', hint: key(MOD, 'F'), keywords: ['find', 'search', 'replace', '查找替换'] },

  // 插入
  { id: 'format.bold', label: '加粗', hint: key(MOD, 'B'), keywords: ['bold', 'strong', '粗体', '插入加粗'] },
  { id: 'format.italic', label: '斜体', hint: key(MOD, 'I'), keywords: ['italic', 'em', '倾斜', '插入斜体'] },
  { id: 'format.link', label: '链接', hint: key(MOD, SHIFT, 'L'), keywords: ['link', 'url', '超链接', '插入链接'] },
  { id: 'format.inlineCode', label: '行内代码', hint: key(MOD, SHIFT, '`'), keywords: ['inline code', '行内代码', '插入代码'] },
  { id: 'format.codeBlock', label: '代码块', hint: key(MOD, SHIFT, 'K'), keywords: ['code block', 'fence', '围栏'] },
  { id: 'format.quote', label: '引用', hint: key(MOD, SHIFT, 'Q'), keywords: ['quote', 'blockquote', '引用块'] },
  { id: 'format.bulletList', label: '无序列表', hint: key(MOD, SHIFT, 'U'), keywords: ['bullet list', 'ul', '项目符号', '列表'] },
  { id: 'format.orderedList', label: '有序列表', hint: key(MOD, SHIFT, 'O'), keywords: ['ordered list', 'ol', '编号列表', '列表'] },
  { id: 'format.table', label: '表格', keywords: ['table', '插入表格'] },
  { id: 'format.hr', label: '分隔线', keywords: ['hr', 'divider', 'rule', '分割线', '水平线'] },

  // 跳转
  { id: 'goto.heading', label: '跳转标题', keywords: ['heading', 'outline', 'toc', '大纲', '目录', '跳转到标题'] },
]

/** 组装成面板条目。App.vue 把结果和文件、标题两份拼起来交给 CommandPalette */
export function buildCommandItems(): PaletteItem[] {
  return COMMANDS.map(cmd => ({
    id: cmd.id,
    label: cmd.label,
    hint: cmd.hint,
    group: 'command' as const,
    keywords: cmd.keywords,
  }))
}
