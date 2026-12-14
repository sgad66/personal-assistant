# 暮色鸢尾 · theme

[通用协议](README.md) · [完整示例 theme.plugin.json](../../examples/theme.plugin.json)

使用纯 JSON 文件 `.plugin.json`，根对象包含公共字段、`type: "theme"`、`permissions: []` 和 `colors`。三个必填颜色都是六位十六进制值（含开头的 #）。accent 用于主色，accentSoft 用于浅色底，accentText 用于主按钮上的文字。确保文字对比度足够。

没有函数或代码段。不能传入 CSS、HTML、字体文件或网址。一次启用一种插件配色。暂停或卸载后恢复应用的基础配色，独立定制样式的局部控件可能不随强调色变化。
