/**
 * 代码块语法高亮：Shiki，按语言懒加载。
 *
 * 三个硬约束：
 * 1. **不进主包**。`shiki/core`、引擎、每种语言的语法各自是一个动态 import，
 *    只有文档里真的出现该语言的代码块，那个 chunk 才会被下载。
 * 2. **主题走 CSS 变量**。`createCssVariablesTheme` 让 token 的颜色输出成
 *    `var(--shiki-token-keyword)` 这类值，亮/暗两套色由 `tokens.css` 的令牌决定，
 *    换主题不需要重新跑一次高亮。
 * 3. **不拼 innerHTML**。token 逐个 `createElement` + `textContent`，
 *    与表格里行内 markdown 的处理方式一致（用户文档里的内容永远当文本）。
 */

interface Token {
  content: string
  /** css-variables 主题下这里是 `var(--shiki-token-keyword)` 这类值 */
  color?: string
  /** 位掩码：1 斜体、2 粗体、4 下划线 */
  fontStyle?: number
  htmlStyle?: Record<string, string | number>
}

/** 只声明用到的两个方法，不把 shiki 的类型拖进主包的类型图。 */
interface Highlighter {
  codeToTokens: (code: string, options: { lang: string, theme: string }) => { tokens: Token[][] }
}

interface ShikiCore {
  createCssVariablesTheme: typeof import('shiki/core').createCssVariablesTheme
  createHighlighterCore: (options: {
    themes: unknown[]
    langs: unknown[]
    engine: unknown
  }) => Promise<Highlighter>
}

interface ShikiEngine {
  createJavaScriptRegexEngine: () => unknown
}

/** 我们支持的语言 → 抓语法文件的加载器。表外的语言一律不高亮（原样等宽显示）。 */
const LOADERS: Record<string, () => Promise<{ default: unknown }>> = {
  bash: () => import('shiki/langs/bash.mjs') as Promise<{ default: unknown }>,
  c: () => import('shiki/langs/c.mjs') as Promise<{ default: unknown }>,
  cpp: () => import('shiki/langs/cpp.mjs') as Promise<{ default: unknown }>,
  csharp: () => import('shiki/langs/csharp.mjs') as Promise<{ default: unknown }>,
  css: () => import('shiki/langs/css.mjs') as Promise<{ default: unknown }>,
  diff: () => import('shiki/langs/diff.mjs') as Promise<{ default: unknown }>,
  dockerfile: () => import('shiki/langs/dockerfile.mjs') as Promise<{ default: unknown }>,
  go: () => import('shiki/langs/go.mjs') as Promise<{ default: unknown }>,
  html: () => import('shiki/langs/html.mjs') as Promise<{ default: unknown }>,
  ini: () => import('shiki/langs/ini.mjs') as Promise<{ default: unknown }>,
  java: () => import('shiki/langs/java.mjs') as Promise<{ default: unknown }>,
  javascript: () => import('shiki/langs/javascript.mjs') as Promise<{ default: unknown }>,
  json: () => import('shiki/langs/json.mjs') as Promise<{ default: unknown }>,
  jsx: () => import('shiki/langs/jsx.mjs') as Promise<{ default: unknown }>,
  kotlin: () => import('shiki/langs/kotlin.mjs') as Promise<{ default: unknown }>,
  lua: () => import('shiki/langs/lua.mjs') as Promise<{ default: unknown }>,
  markdown: () => import('shiki/langs/markdown.mjs') as Promise<{ default: unknown }>,
  nginx: () => import('shiki/langs/nginx.mjs') as Promise<{ default: unknown }>,
  php: () => import('shiki/langs/php.mjs') as Promise<{ default: unknown }>,
  powershell: () => import('shiki/langs/powershell.mjs') as Promise<{ default: unknown }>,
  python: () => import('shiki/langs/python.mjs') as Promise<{ default: unknown }>,
  ruby: () => import('shiki/langs/ruby.mjs') as Promise<{ default: unknown }>,
  rust: () => import('shiki/langs/rust.mjs') as Promise<{ default: unknown }>,
  scss: () => import('shiki/langs/scss.mjs') as Promise<{ default: unknown }>,
  sql: () => import('shiki/langs/sql.mjs') as Promise<{ default: unknown }>,
  swift: () => import('shiki/langs/swift.mjs') as Promise<{ default: unknown }>,
  typescript: () => import('shiki/langs/typescript.mjs') as Promise<{ default: unknown }>,
  vue: () => import('shiki/langs/vue.mjs') as Promise<{ default: unknown }>,
  xml: () => import('shiki/langs/xml.mjs') as Promise<{ default: unknown }>,
  yaml: () => import('shiki/langs/yaml.mjs') as Promise<{ default: unknown }>,
}

const THEME = 'tp-code'

let corePromise: Promise<ShikiCore> | null = null
const engines = new Map<string, Promise<Highlighter>>()

function core(): Promise<ShikiCore> {
  corePromise ??= import('shiki/core') as unknown as Promise<ShikiCore>
  return corePromise
}

function engine(id: string): Promise<Highlighter> {
  const cached = engines.get(id)
  if (cached)
    return cached
  const started = (async () => {
    const [shiki, regex] = await Promise.all([
      core(),
      import('shiki/engine/javascript') as unknown as Promise<ShikiEngine>,
    ])
    const grammar = await LOADERS[id]()
    const theme = shiki.createCssVariablesTheme({
      name: THEME,
      variablePrefix: '--shiki-',
    })
    // 默认主题把数字、布尔、基本类型和常量名都映射到同一色。
    theme.tokenColors?.push(
      { scope: 'constant.numeric', settings: { foreground: 'var(--shiki-token-number)' } },
      { scope: 'constant.language.boolean', settings: { foreground: 'var(--shiki-token-boolean)' } },
      { scope: 'support.type.primitive', settings: { foreground: 'var(--shiki-token-keyword)' } },
    )
    return shiki.createHighlighterCore({
      themes: [theme],
      langs: [grammar.default],
      engine: regex.createJavaScriptRegexEngine(),
    })
  })()
  engines.set(id, started)
  // 失败就别缓存这份坏 Promise，改语言后还能重试
  started.catch(() => engines.delete(id))
  return started
}

/** 这门语言能不能高亮（表里没有就不必白等一次下载）。 */
export function canHighlight(lang: string): boolean {
  return Object.hasOwn(LOADERS, lang)
}

/**
 * 把一段代码切成带颜色的 DOM 片段。语言不支持 / 载入失败都返回 null，
 * 调用方保持"原样等宽文本"即可。
 */
export async function highlightFragment(text: string, lang: string): Promise<DocumentFragment | null> {
  if (!canHighlight(lang))
    return null
  try {
    const highlighter = await engine(lang)
    const result = highlighter.codeToTokens(text, { lang, theme: THEME })
    const frag = document.createDocumentFragment()
    result.tokens.forEach((line, index) => {
      if (index > 0)
        frag.append(document.createTextNode('\n'))
      for (const token of line) {
        const span = document.createElement('span')
        // 颜色走 CSS 变量（亮/暗两套在 tokens.css 里），换主题不用重跑高亮
        const color = token.htmlStyle?.color ?? token.color
        if (color)
          span.style.color = String(color)
        if (token.fontStyle) {
          if (token.fontStyle & 1)
            span.style.fontStyle = 'italic'
          if (token.fontStyle & 2)
            span.style.fontWeight = '600'
          if (token.fontStyle & 4)
            span.style.textDecoration = 'underline'
        }
        span.textContent = token.content
        frag.append(span)
      }
    })
    return frag
  }
  catch (error) {
    console.warn('[tailpiece] 代码高亮失败：', lang, error)
    return null
  }
}
