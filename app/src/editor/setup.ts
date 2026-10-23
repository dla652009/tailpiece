import type { Extension } from '@codemirror/state'
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands'
import { markdown } from '@codemirror/lang-markdown'
import { bracketMatching, syntaxHighlighting } from '@codemirror/language'
import { crosshairCursor, drawSelection, dropCursor, EditorView, highlightSpecialChars, keymap, rectangularSelection } from '@codemirror/view'
import { focusDecorations, focusMode } from './blocks'
import { escapeFind, findExtension, openFindCommand, stepNext, stepPrevious } from './find'
import { headingFolding, toggleFoldAtCursor, unfoldAll } from './fold'
import { marginNumbers } from './gutter'
import { markdownKeymap } from './keymap'
import { markdownHighlight, markdownTheme } from './theme'

/** CM6 装配：basicSetup 的裁剪版，只留纯文本编辑真正需要的那些 */
export function createEditorExtensions(): Extension[] {
  return [
    history(),
    drawSelection(),
    dropCursor(),
    rectangularSelection(),
    crosshairCursor(),
    highlightSpecialChars(),
    bracketMatching(),
    EditorView.lineWrapping,
    markdown(),
    syntaxHighlighting(markdownHighlight),
    markdownTheme,
    headingFolding(),
    focusMode,
    focusDecorations,
    marginNumbers,
    findExtension,
    keymap.of([
      { key: 'Mod-f', run: openFindCommand, preventDefault: true },
      // 自己的查找条接管 F3/Mod-g，免得内置搜索面板被掀开
      { key: 'F3', run: stepNext, preventDefault: true },
      { key: 'Shift-F3', run: stepPrevious, preventDefault: true },
      { key: 'Mod-g', run: stepNext, preventDefault: true },
      { key: 'Shift-Mod-g', run: stepPrevious, preventDefault: true },
      { key: 'Escape', run: escapeFind },
      // 折叠：Shift-Mod-[ 开合当前标题，Shift-Mod-] 全部展开
      { key: 'Shift-Mod-[', run: toggleFoldAtCursor, preventDefault: true },
      { key: 'Shift-Mod-]', run: unfoldAll, preventDefault: true },
      ...defaultKeymap,
      ...markdownKeymap,
      indentWithTab,
      ...historyKeymap,
    ]),
    EditorView.contentAttributes.of({
      'aria-label': '正文',
      'aria-multiline': 'true',
      'spellcheck': 'false',
      'autocorrect': 'off',
      'autocapitalize': 'off',
    }),
  ]
}
