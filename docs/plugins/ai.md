# 笔记变复习提纲 · ai

[通用协议](README.md) · [完整示例 ai.plugin.js](../../examples/ai.plugin.js)

清单使用 `"type": "ai", "permissions": ["input-text"]`。

手动调用 `run({ text, now })`，只收到你本次输入的 1 到 20000 字符。返回 1 到 10000 字符的纯文本。用户可把结果带入对话输入框，仍需手动发送。插件无法访问模型、密钥、聊天历史或自动发送消息。
