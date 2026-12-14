/* @plugin
{
  "apiVersion": 1,
  "id": "assistant.check",
  "type": "check",
  "name": "报告交付核对",
  "version": "1.0.0",
  "description": "对照任务要求，找出提交稿里可能遗漏的截图、数据、结论和附件。",
  "permissions": [
    "delivery-text"
  ]
}
*/
function check({ requirements, draft }) {
  const checks = [
    [/截图|截屏/, /截图|截屏|图\s*\d/, '截图是否齐全、清晰，并标明了对应步骤？'],
    [/合照|合影/, /合照|合影/, '是否按要求附上了同框合照？'],
    [/数据|记录结果/, /数据|表\s*\d|记录结果/, '是否附上了要求的原始数据或记录表？'],
    [/结论|总结/, /结论|总结/, '报告中是否写明了实验结论？'],
    [/附件|源代码|源码/, /附件|源代码|源码/, '提交包中是否包含要求的附件？'],
    [/命名|文件名/, null, '提交文件名是否符合命名要求？']
  ]
  return checks.filter(([required, present]) => required.test(requirements) && !present?.test(draft))
    .map(([, , question]) => question)
}
