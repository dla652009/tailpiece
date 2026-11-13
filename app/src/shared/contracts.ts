/**
 * 冻结的跨模块契约。只有 Lead 改这个文件，其余模块按下述形状实现自己的部分。
 * 谁需要动契约，先在群里说，不要自己悄悄改。
 */

/** 文档里的一条标题，命令面板用来做"跳转到标题" */
export interface HeadingInfo {
  level: number
  text: string
  /** 文档内绝对位置，交给 EditorApi.gotoPos */
  pos: number
  /** 1 起的真实行号，页边与跳转提示都用它 */
  line: number
}

export type PaletteGroup = 'command' | 'file' | 'heading'

/** 命令面板的一条。App.vue 负责组装，面板只负责显示、筛选、键盘导航 */
export interface PaletteItem {
  id: string
  label: string
  /** 右侧的灰字：快捷键、目录、行号 */
  hint?: string
  group: PaletteGroup
  /** 额外可搜的关键词，比如命令的英文名 */
  keywords?: string[]
}

/**
 * 正文呈现方式。三个模式共用同一份纯文本，切换只是重新算装饰，绝不改动文件内容。
 * - `rendered`：全部渲染，marker 一律藏起来，光标进去也不露
 * - `source`：源码视图，一条装饰都不出（连块级样式和表格/图片部件都关掉）
 * - `follow`：跟随光标，光标所在那一行露出源码（默认，Typora 手感）
 */
export type ViewMode = 'rendered' | 'source' | 'follow'

/** 模式切换顺序，快捷键循环用；改顺序只改这里 */
export const VIEW_MODES: readonly ViewMode[] = ['follow', 'rendered', 'source']

/** EditorPane defineExpose 出去的东西，App.vue 通过模板 ref 调用 */
export interface EditorApi {
  focus: () => void
  /** 打开顶部查找条（由 EditorPane 内部状态管理） */
  openFind: () => void
  closeFind: () => void
  /** 专注模式：非当前块压暗，不隐藏 */
  /** 正文呈现方式，只重算装饰，不改内容、不重置撤销栈 */
  setViewMode: (mode: ViewMode) => void
  /** 把光标移到文档绝对位置并滚到可见 */
  gotoPos: (pos: number) => void
  /** 从外部换一份正文（打开文件/新建）。会重置撤销栈与光标；restore 用于切签恢复光标与滚动 */
  setContent: (text: string, restore?: { selection: number, scrollTop: number }) => void
  /** 请求当前标题列表（文档变化时 EditorPane 也会主动 emit("headings")） */
  headings: () => HeadingInfo[]
  /** 切签快照：当前光标偏移与滚动位置。签条（DESIGN §7.4）切换时保存/恢复 */
  snapView: () => { selection: number, scrollTop: number }
}

/** 最近打开的文件。path 是绝对路径；浏览器预览模式下是 __browser__:name */
export interface RecentFile {
  path: string
  name: string
  /** 毫秒时间戳，越大越新 */
  at: number
}

/** 窗口几何，记住上次的样子 */
export interface WindowState {
  w: number
  h: number
  x: number
  y: number
  maximized: boolean
}

/** 界面语言。键名扁平化，字典在 src/i18n/ */
export type Lang = 'zh' | 'en'

export const LANGS: readonly Lang[] = ['zh', 'en']

/**
 * 导出选项。v0.1 先不给面板，走 DEFAULT_EXPORT；字段留在这里，将来开面板不用再动契约。
 * - `images: 'relative'`：图片按文档同级的相对路径写进 HTML
 * - `images: 'base64'`：图片内联进 HTML（单文件、可分享、体积大）
 * - `images: 'none'`：只导文字
 */
export interface ExportOptions {
  images: 'relative' | 'base64' | 'none'
  /** true = 带上 Tailpiece 的排版样式（自包含 CSS），false = 裸 HTML */
  styled: boolean
}

export const DEFAULT_EXPORT: ExportOptions = { images: 'relative', styled: true }

/**
 * 排版与行为的默认值。设置面板、启动还原、导出都读这里，**别各写一份**。
 * 范围约定：fontSize 13–22、measure 34–64、autosaveDelay 200–5000。
 */
export const SETTING_DEFAULTS = {
  fontSize: 17,
  measure: 48,
  showTail: true,
  autosave: false,
  autosaveDelay: 800,
} as const

/** 持久化偏好。Rust 侧 serde 用 camelCase，字段名必须一一对上 */
export interface Prefs {
  lastFile: string | null
  dark: boolean
  recent: RecentFile[]
  window?: WindowState
  /** 查找条上次是否开了正则 */
  findRegex?: boolean
  /** 上次的正文呈现方式；缺省按 follow */
  viewMode?: ViewMode
  /** 正文字号 px，缺省 SETTING_DEFAULTS.fontSize */
  fontSize?: number
  /** 版心宽度 em，缺省 SETTING_DEFAULTS.measure */
  measure?: number
  /** 文档末尾是否画尾花，缺省 SETTING_DEFAULTS.showTail */
  showTail?: boolean
  /** 是否自动保存，缺省关（关了以后离开文档前必须问一句） */
  autosave?: boolean
  /** 自动保存间隔 ms，缺省 SETTING_DEFAULTS.autosaveDelay */
  autosaveDelay?: number
  /** 界面语言，缺省 zh */
  lang?: Lang
}
