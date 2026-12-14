/* @plugin
{
  "apiVersion": 1,
  "id": "assistant.import",
  "type": "import",
  "name": "课程表文本导入",
  "version": "1.0.0",
  "description": "每行一节课，用北京时间。例如「高数 2026-12-21 08:00 09:35 教三楼」。",
  "permissions": [
    "selected-file"
  ]
}
*/
function importData({ text }) {
  return text.trim().split(/\r?\n/).filter(line => line.trim()).map((line, i) => {
    const [title, date, start, end, location] = line.trim().split(/\s+/)
    const startAt = Date.parse(date + 'T' + start + ':00+08:00')
    const endAt = Date.parse(date + 'T' + end + ':00+08:00')
    if (!title || !Number.isFinite(startAt) || !(endAt > startAt)) {
      throw Error('请检查第 ' + (i + 1) + ' 行。示例：高数 2026-12-21 08:00 09:35 教三楼')
    }
    return { title, startAt, endAt, location }
  })
}
