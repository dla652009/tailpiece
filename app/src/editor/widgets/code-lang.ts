/**
 * 围栏代码块支持的语言：先给常用的三十来个，够选择器用。
 * label 只给界面看，value 就是写回 info string 的东西。
 */

export interface CodeLang {
  value: string
  label: string
}

export const CODE_LANGS: readonly CodeLang[] = [
  { value: 'text', label: '纯文本' },
  { value: 'bash', label: 'Bash' },
  { value: 'c', label: 'C' },
  { value: 'cpp', label: 'C++' },
  { value: 'csharp', label: 'C#' },
  { value: 'css', label: 'CSS' },
  { value: 'dart', label: 'Dart' },
  { value: 'diff', label: 'Diff' },
  { value: 'dockerfile', label: 'Dockerfile' },
  { value: 'go', label: 'Go' },
  { value: 'html', label: 'HTML' },
  { value: 'ini', label: 'INI' },
  { value: 'java', label: 'Java' },
  { value: 'javascript', label: 'JavaScript' },
  { value: 'json', label: 'JSON' },
  { value: 'jsx', label: 'JSX' },
  { value: 'kotlin', label: 'Kotlin' },
  { value: 'lua', label: 'Lua' },
  { value: 'markdown', label: 'Markdown' },
  { value: 'nginx', label: 'Nginx' },
  { value: 'php', label: 'PHP' },
  { value: 'plaintext', label: 'Plain Text' },
  { value: 'powershell', label: 'PowerShell' },
  { value: 'python', label: 'Python' },
  { value: 'ruby', label: 'Ruby' },
  { value: 'rust', label: 'Rust' },
  { value: 'scss', label: 'SCSS' },
  { value: 'sql', label: 'SQL' },
  { value: 'swift', label: 'Swift' },
  { value: 'toml', label: 'TOML' },
  { value: 'tsx', label: 'TSX' },
  { value: 'typescript', label: 'TypeScript' },
  { value: 'vue', label: 'Vue' },
  { value: 'xml', label: 'XML' },
  { value: 'yaml', label: 'YAML' },
]

const ALIASES: Record<string, string> = {
  'js': 'javascript',
  'ts': 'typescript',
  'sh': 'bash',
  'shell': 'bash',
  'py': 'python',
  'rb': 'ruby',
  'yml': 'yaml',
  'md': 'markdown',
  'c++': 'cpp',
  'cs': 'csharp',
  'ps1': 'powershell',
  'rs': 'rust',
  'kt': 'kotlin',
  'objc': 'objective-c',
}

/** 从 info string 取语言名：第一段、小写、按别名归一；空 info 当 text。 */
export function normLang(info: string): string {
  const raw = (info.trim().split(/\s+/)[0] ?? '').toLowerCase()
  if (raw === '')
    return 'text'
  return ALIASES[raw] ?? raw
}
