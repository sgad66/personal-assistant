# 报告交付核对 · check

[通用协议](README.md) · [完整示例 check.plugin.js](../../examples/check.plugin.js)

清单使用 `"type": "check", "permissions": ["delivery-text"]`。

在交付检查中调用 `check({ requirements, draft, now })`。要求原文 requirements 非空，提交稿文字 draft 可为空，两者各最多 100000 字符。只收到提取出的文字，无法识别图片、文件名或实际附件。

返回 0 到 20 个需人工核实的短问题，每项 1 到 300 字符。空数组表示未命中规则。示例按关键词提示可能遗漏的材料，不能断言用户已经提交或缺交。
