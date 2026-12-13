import type { UiStyle } from '../stores/preferences-store'
import library from '../assets/focus/library.webp'
import code from '../assets/focus/classic/code.webp'
import study from '../assets/focus/classic/study.webp'
import trail from '../assets/focus/trail.webp'
import cafe from '../assets/focus/classic/cafe.webp'
import studio from '../assets/focus/studio.webp'
import treehouse from '../assets/focus/pixel/library.webp'
import loft from '../assets/focus/pixel/code.webp'
import blossom from '../assets/focus/pixel/study.webp'
import ridge from '../assets/focus/pixel/trail.webp'
import harbour from '../assets/focus/pixel/cafe.webp'
import seaside from '../assets/focus/pixel/studio.webp'
import station from '../assets/focus/nebula/library.webp'
import pulsar from '../assets/focus/nebula/code.webp'
import observatory from '../assets/focus/nebula/study.webp'
import moon from '../assets/focus/nebula/aurora-tree.webp'
import supernova from '../assets/focus/nebula/cafe.webp'
import dust from '../assets/focus/nebula/studio.webp'

export const scenes = {
  library: { title: '日光图书馆', image: library },
  code: { title: '雨夜工作台', image: code },
  study: { title: '晨光自习室', image: study },
  trail: { title: '松下日出', image: trail },
  cafe: { title: '雨夜咖啡馆', image: cafe },
  studio: { title: '午后画室', image: studio }
}

export type FocusScene = keyof typeof scenes
export type SceneChoice = FocusScene | 'auto' | 'plain'

export const catalog = {
  classic: scenes,
  pixel16: {
    library: { title: '树屋书阁', image: treehouse },
    code: { title: '霓虹阁楼', image: loft },
    study: { title: '樱花教室', image: blossom },
    trail: { title: '霞光树荫', image: ridge },
    cafe: { title: '港湾咖啡馆', image: harbour },
    studio: { title: '海风画室', image: seaside }
  },
  nebula: {
    library: { title: '轨道书舱', image: station },
    code: { title: '脉冲星控制室', image: pulsar },
    study: { title: '星环观测台', image: observatory },
    trail: { title: '极光树下', image: moon },
    cafe: { title: '超新星咖啡馆', image: supernova },
    studio: { title: '星云画室', image: dust }
  }
} satisfies Record<UiStyle, typeof scenes>

// Specific activities take precedence over broad subjects like “学习” or “英语”.
const activities: readonly [FocusScene, RegExp][] = [
  ['cafe', /喝茶|品茶|茶歇|泡茶|喝杯茶|喝咖啡|喝杯咖啡|\btea(?:\s*break)?\b/i],
  ['code', /打字|敲键盘|\btyping\b/i],
  ['study', /写字|练字|抄写|书法|\bhandwriting\b/i],
  ['library', /翻书|翻页|\bturn(?:ing)? (?:the )?pages?\b/i],
  ['trail', /休息|歇一会|\b(?:rest|relax|take a break)\b/i],
  ['code', /代码|编程|编写程序|开发|调试|重构|写程序|修复\s*bug|\b(code|coding|programming|debug\w*|python|typescript|javascript|react|rust|java|sql|git|bug|c\+\+)(?!\w)/i],
  ['studio', /画画|画一幅|画图|绘画|绘图|插画|画稿|素描|速写|水彩|油画|美术|临摹|板绘|手绘|涂鸦|设计稿|\b(draw\w*|sketch\w*|paint\w*|illustration)\b/i],
  ['trail', /树下休息|小憩|健身|跑步|晨跑|夜跑|慢跑|运动|锻炼|训练|瑜伽|跳绳|拉伸|骑行|爬山|徒步|散步|游泳|打球|力量练习|\b(gym|work ?out|yoga|fitness|run|running|jogging|hiking|cycling)\b/i],
  ['cafe', /写作|写(?:一篇|一部)?(?:小说|文章|论文|故事|日记|诗|稿|报告|文案|剧本|随笔)|创作|码字|续写|撰写|写书|\b(writing|write|journal\w*)\b/i],
  ['library', /单词|词汇|背诵|读书|看书|阅读|读小说|看小说|精读|朗读|背书|词库|词根|英文原著|\b(read\w*|books?|vocabulary|flashcards?)\b/i],
  ['study', /考研|备考|考试|考证|复习|学习|高数|数学|物理|化学|刷题|做题|习题|作业|自习|笔记|网课|上课|练习|\b(study\w*|exam\w*|math\w*|homework|revision)\b/i]
]

export function matchScene(task: string, fallback: FocusScene = 'library'): FocusScene {
  const input = task.normalize('NFKC')
  return activities.find(([, pattern]) => pattern.test(input))?.[0] ?? fallback
}
