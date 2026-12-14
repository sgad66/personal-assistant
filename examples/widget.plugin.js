/* @plugin
{
  "apiVersion": 1,
  "id": "assistant.widget",
  "type": "widget",
  "name": "今天有多忙",
  "version": "1.0.0",
  "description": "在首页展示今天已安排的总时长、日程数量和时间冲突。",
  "permissions": [
    "today-summary"
  ]
}
*/
function render({ today }) {
  return {
    title: '今日安排',
    value: Math.floor(today.minutes / 60) + ' 小时 ' + today.minutes % 60 + ' 分',
    detail: today.count + ' 项日程 · ' + (today.conflicts ? today.conflicts + ' 项有冲突' : '暂无冲突')
  }
}
