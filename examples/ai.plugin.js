/* @plugin
{
  "apiVersion": 1,
  "id": "assistant.ai",
  "type": "ai",
  "name": "笔记变复习提纲",
  "version": "1.0.0",
  "description": "将粘贴的笔记整理成复习提示词，一键带到 AI 对话。",
  "permissions": [
    "input-text"
  ]
}
*/
function run({ text }) {
  if (text.length > 9800) throw Error('笔记较长，请分段输入，每次最多 9800 字。')
  return '请根据以下笔记整理复习提纲，列出三个易错点，最后出五道自测题并把答案放在末尾。只引用笔记中的事实。\n\n' + text
}
