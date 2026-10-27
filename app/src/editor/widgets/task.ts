import type { WidgetContext, WidgetRule, WidgetSpan } from '../decorate/types'
import { matchTask } from '../rules/block'

/**
 * 任务勾选框：渲染态下是一枚真按钮，点一下就把源码里的 `[ ]` 改成 `[x]`（反之亦然）。
 *
 * 早先的方框是整行 mark 上的 ::before——伪元素点不到，用户想勾掉一条待办
 * 只能回到源码里手改方括号。而"勾掉"恰恰是待办清单最常做的动作，
 * 所以这里换成一个可点的行内部件。`- ` 仍由规则藏掉，方框顶替它站在行首。
 */

const CHECK = '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2.7 6.4 4.9 8.6 9.4 3.5" /></svg>'

export function createTaskBox(done: boolean, ctx: WidgetContext): HTMLElement {
  const box = document.createElement('span')
  box.className = done ? 'tp-task-box tp-task-box-done' : 'tp-task-box'
  box.setAttribute('role', 'checkbox')
  box.setAttribute('aria-checked', done ? 'true' : 'false')
  box.innerHTML = CHECK

  box.addEventListener('mousedown', (event) => {
    // 拦下来：否则 CM 会按坐标把光标设进这一行，方框立刻退回源码，看着像"点了没反应"
    event.preventDefault()
    event.stopPropagation()
    ctx.edit?.(ctx.from, ctx.to, done ? '[ ]' : '[x]')
  })

  return box
}

export const taskWidgetRules: WidgetRule[] = [
  {
    id: 'task-box',
    scan(ctx) {
      const out: WidgetSpan[] = []
      for (const row of ctx.rows) {
        const task = matchTask(row.text)
        if (!task)
          continue
        out.push({
          from: row.from + task.boxFrom,
          to: row.from + task.boxTo,
          // 勾选状态进签名：否则 `[ ]`→`[x]` 长度相同、区间不变，内核会判定"没变化"而复用旧 DOM
          signature: task.done ? 'done' : 'todo',
          create: widgetCtx => createTaskBox(task.done, widgetCtx),
        })
      }
      return out
    },
  },
]
