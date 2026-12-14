/* @plugin
{
  "apiVersion": 1,
  "id": "assistant.review",
  "type": "review",
  "name": "一周忙闲分布",
  "version": "1.0.0",
  "description": "对比本周每天的安排，找出日程最满的一天和空闲日。",
  "permissions": [
    "week-summary"
  ]
}
*/
function analyze({ days }) {
  const total = days.reduce((sum, day) => sum + day.minutes, 0)
  if (!total) return '这一周还没有安排时长。'
  const peak = days.reduce((a, b) => a.minutes >= b.minutes ? a : b)
  const quiet = days.filter(day => !day.count).length
  return '本周共安排 ' + total + ' 分钟。第 ' + (days.indexOf(peak) + 1) + ' 天最忙，安排了 ' + peak.minutes + ' 分钟。' +
    '另有 ' + quiet + ' 天没有日程。'
}
