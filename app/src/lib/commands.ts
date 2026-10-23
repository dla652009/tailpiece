/**
 * 命令清单：命令面板「命令」分组的唯一数据源，App.vue 按 id 分发动作。
 * 命令集合对齐 Typora 常用项。
 *
 * label：getter，每次读都按当前语言取 `cmd.<id>`，所以切语言后旧引用也会跟着变；
 * hint：快捷键串，随平台生成（⌘S / Ctrl+S），中英一致，不进字典；
 * keywords：搜索词表，中英都留——它不随界面语言变，中文界面里也能用 bold 搜到加粗。
 */
import type { MessageKey } from '../i18n/index.ts'
import type { PaletteItem } from '../shared/contracts'
import { t } from '../i18n/index.ts'

export interface CommandDef {
  /** 稳定 id，App.vue switch 它来执行动作；字典键是 `cmd.<id>` */
  id: string
  /** 面板与菜单里显示的名字，按当前语言取 */
  label: string
  /** 右侧灰字：快捷键。没有默认快捷键的命令留空 */
  hint?: string
  /** 额外可搜词：英文名、同义词、常见说法，中英都给 */
  keywords: string[]
}

const MAC = typeof navigator !== 'undefined' && /mac/i.test(navigator.platform)
const MOD = MAC ? '⌘' : 'Ctrl'
const SHIFT = MAC ? '⇧' : 'Shift'

/** mac 拼成 ⌘⇧S，其余拼成 Ctrl+Shift+S */
const key = (...parts: string[]) => (MAC ? parts.join('') : parts.join('+'))

function def(id: string, hint: string | undefined, keywords: string[]): CommandDef {
  return {
    id,
    get label() {
      return t(`cmd.${id}` as MessageKey)
    },
    hint,
    keywords,
  }
}

export const COMMANDS: CommandDef[] = [
  // 文件
  def('file.new', key(MOD, 'N'), ['new', 'create', '新建', '新建文档']),
  def('file.open', key(MOD, 'O'), ['open', 'file', '打开文件']),
  def('file.save', key(MOD, 'S'), ['save', 'write', '保存文件']),
  def('file.saveAs', key(MOD, SHIFT, 'S'), ['save as', '另存', '导出']),
  def('file.export', key(MOD, SHIFT, 'E'), ['export', 'html', '导出', '导出 html', '存网页']),
  def('file.print', key(MOD, SHIFT, 'P'), ['print', 'pdf', '打印', '存为 pdf', '打印预览']),

  // 视图
  def('view.focus', key(MOD, SHIFT, 'F'), ['focus', 'zen', '沉浸', '退出专注']),
  def('view.theme', undefined, ['theme', 'dark', '深色', '暗色', '纸色', '切换主题']),

  // 正文呈现方式（顺序与 VIEW_MODES 一致：follow → rendered → source）
  def('view.mode.cycle', key(MOD, '/'), ['mode', 'view mode', 'render', 'source', '源码', '渲染', '呈现方式']),
  def('view.mode.follow', undefined, ['follow', 'caret', '光标', '跟随', '露源码', '跟随光标']),
  def('view.mode.rendered', undefined, ['rendered', 'preview', 'wysiwyg', '渲染', '预览', '所见即所得']),
  def('view.mode.source', undefined, ['source', 'raw', 'markdown', '源码', '纯文本', '源码视图']),

  // 查找
  def('edit.find', key(MOD, 'F'), ['find', 'search', 'replace', '查找替换']),

  // 插入
  def('format.bold', key(MOD, 'B'), ['bold', 'strong', '粗体', '插入加粗']),
  def('format.italic', key(MOD, 'I'), ['italic', 'em', '倾斜', '插入斜体']),
  def('format.link', key(MOD, SHIFT, 'L'), ['link', 'url', '超链接', '插入链接']),
  def('format.inlineCode', key(MOD, SHIFT, '`'), ['inline code', '行内代码', '插入代码']),
  def('format.codeBlock', key(MOD, SHIFT, 'K'), ['code block', 'fence', '围栏']),
  def('format.quote', key(MOD, SHIFT, 'Q'), ['quote', 'blockquote', '引用块']),
  def('format.bulletList', key(MOD, SHIFT, 'U'), ['bullet list', 'ul', '项目符号', '列表']),
  def('format.orderedList', key(MOD, SHIFT, 'O'), ['ordered list', 'ol', '编号列表', '列表']),
  def('format.table', undefined, ['table', '插入表格']),
  def('format.hr', undefined, ['hr', 'divider', 'rule', '分割线', '水平线']),

  // 跳转
  def('goto.heading', undefined, ['heading', 'outline', 'toc', '大纲', '目录', '跳转到标题']),

  // 应用
  def('app.settings', key(MOD, ','), ['settings', 'preferences', 'options', '设置', '偏好', '偏好设置']),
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
