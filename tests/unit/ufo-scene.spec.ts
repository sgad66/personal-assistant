import { describe, expect, it } from 'vitest'
import { computeUfoScene, summarizeUfoReply, wrapPreviewLines } from '@shared/capture/ufo-scene'

describe('桌面底栏 UFO 场景坐标与文本拆行', () => {
  it('在多屏偏移坐标系中将目标点与底栏起点安全收敛在可视区域内', () => {
    const scene = computeUfoScene(
      { x: 1920, y: 0, width: 1920, height: 1080 },
      { x: 1940, y: 20 },
      { kind: 'text', text: '周四晚上7点老地方吃火锅，别忘了带Switch' }
    )

    expect(scene.width).toBe(1920)
    expect(scene.height).toBe(1080)
    expect(scene.targetX).toBeGreaterThanOrEqual(180)
    expect(scene.targetY).toBeGreaterThanOrEqual(190)
    expect(scene.hoverY).toBeLessThan(scene.targetY)
    expect(scene.taskbarY).toBeGreaterThan(scene.height)
    expect(scene.isImage).toBe(false)
    expect(scene.previewLines.length).toBeGreaterThanOrEqual(1)
  })

  it('长文本拆行不超过 3 行且截断保留省略号', () => {
    const lines = wrapPreviewLines('第一段文字非常长用于测试换行效果第二段文字也非常长继续换行第三段文字还是这么长一定要触发省略号截断', 16, 3)
    expect(lines).toHaveLength(3)
    expect(lines[2]!.endsWith('…')).toBe(true)
  })

  it('截图模式返回截图预览标识且回复摘要正确压缩空白', () => {
    const imgScene = computeUfoScene(
      { x: 0, y: 0, width: 1440, height: 900 },
      { x: 700, y: 450 },
      { kind: 'image' }
    )
    expect(imgScene.isImage).toBe(true)
    expect(imgScene.previewLines[0]).toContain('截图')

    expect(summarizeUfoReply('  已为你安排   周四 19:00\n吃火锅  ', 20)).toBe('已为你安排 周四 19:00 吃火锅')
    expect(summarizeUfoReply('A'.repeat(40), 10)).toBe('AAAAAAAAA…')
  })
})
