/* @plugin
{
  "apiVersion": 1,
  "id": "assistant.workflow",
  "type": "workflow",
  "name": "动态转待办",
  "version": "1.0.0",
  "description": "监控插件出现新动态时，生成 15 分钟的阅读日程，等你确认。",
  "permissions": [
    "monitor-changes"
  ]
}
*/
function execute({ items, now }) {
  const first = Math.ceil((now + 60000) / 900000) * 900000
  return items.map(({ source, title, link }, i) => {
    const startAt = first + i * 900000
    return {
      title: ('阅读 · ' + title).slice(0, 50),
      startAt, endAt: startAt + 900000,
      note: (source + (link ? '\n' + link : '')).slice(0, 1000)
    }
  })
}
