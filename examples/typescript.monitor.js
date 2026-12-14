/* @monitor
{
  "apiVersion": 1,
  "id": "npm.typescript",
  "name": "TypeScript 最新版本",
  "version": "1.0.0",
  "description": "跟踪 npm 上 TypeScript 的 latest 标签。",
  "url": "https://registry.npmjs.org/typescript/latest"
}
*/
function parse({ text }) {
  const { version } = JSON.parse(text)
  if (typeof version !== "string" || !version) throw new Error("缺少 version 字段")
  return [{
    id: version,
    title: "TypeScript " + version,
    link: "https://www.npmjs.com/package/typescript/v/" + encodeURIComponent(version)
  }]
}
