# 一周忙闲分布 · review

[通用协议](README.md) · [完整示例 review.plugin.js](../../examples/review.plugin.js)

清单使用 `"type": "review", "permissions": ["week-summary"]`。

在日程页对当前选中周调用 `analyze({ days, now })`。days 是按日期升序排列的 7 个每日汇总。返回 1 到 10000 字符的纯文本，支持换行。汇总反映计划，不代表实际完成或专注时间。

每天的汇总对象为 `{ date, count, minutes, conflicts }`。date 是本地日期起点的 Unix 毫秒时间戳，其余为非负整数，依次表示当天日程数、当天各项时长相加的分钟数（重叠分别计入）、有冲突的日程数。
