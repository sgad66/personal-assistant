/* @monitor
{
  "apiVersion": 1,
  "id": "bilibili.video.546195",
  "name": "老番茄 · B站最新视频",
  "version": "1.0.0",
  "description": "从 B 站公开投稿列表中选取老番茄本人（UID 546195）发布的最新 5 条视频，按发布时间倒序排列。",
  "url": "https://api.bilibili.com/x/space/arc/list?mid=546195"
}
*/
function parse({ text }) {
  let result
  try {
    result = JSON.parse(text)
  } catch {
    throw new Error("B 站未返回有效 JSON，请稍后重试")
  }
  if (typeof result?.code !== "number") throw new Error("缺少 B 站响应状态码")
  if (result.code !== 0) throw new Error("B 站投稿查询失败，错误码 " + result.code)
  const videos = result.data?.archives
  if (!Array.isArray(videos)) throw new Error("未找到 B 站投稿列表")

  const items = new Map()
  for (const video of videos) {
    if (!Number.isSafeInteger(video?.author?.mid)) throw new Error("缺少视频作者 UID")
    if (video.author.mid !== 546195) continue
    const { bvid, title, pubdate } = video
    if (typeof bvid !== "string" || !/^BV[a-zA-Z0-9]{10}$/.test(bvid)) throw new Error("视频 BV 号无效")
    if (typeof title !== "string" || !title.trim()) throw new Error("缺少视频标题")
    if (!Number.isInteger(pubdate) || pubdate < 100000000 || pubdate > 9999999999) {
      throw new Error("视频发布时间无效")
    }
    items.set(bvid, {
      id: bvid,
      title: title.trim().replace(/[\r\n\t\u2028\u2029]+/g, " "),
      link: "https://www.bilibili.com/video/" + bvid + "/",
      time: pubdate * 1000
    })
  }
  return [...items.values()].sort((a, b) => b.time - a.time).slice(0, 5)
}
