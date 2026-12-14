# 今天有多忙 · widget

[通用协议](README.md) · [完整示例 widget.plugin.js](../../examples/widget.plugin.js)

清单使用 `"type": "widget", "permissions": ["today-summary"]`。

打开首页时调用 `render({ today, now })`。应用提供当日汇总 today，渲染一个文本组件。返回对象 `{ title, value, detail? }`，三个字段都是非空字符串，长度上限分别为 40、60、120。禁止 HTML、脚本和样式。

每天的汇总对象为 `{ date, count, minutes, conflicts }`。date 是本地日期起点的 Unix 毫秒时间戳，其余为非负整数，依次表示当天日程数、当天各项时长相加的分钟数（重叠分别计入）、有冲突的日程数。
