import library from '../assets/focus/library.webp'
import code from '../assets/focus/code.webp'
import study from '../assets/focus/study.webp'
import trail from '../assets/focus/trail.webp'
import cafe from '../assets/focus/cafe.webp'
import studio from '../assets/focus/studio.webp'

export const scenes = {
  library: { title: '日光图书馆', image: library },
  code: { title: '雨夜工作台', image: code },
  study: { title: '晨光自习室', image: study },
  trail: { title: '日出山径', image: trail },
  cafe: { title: '雨夜咖啡馆', image: cafe },
  studio: { title: '午后画室', image: studio }
}

export type FocusScene = keyof typeof scenes
export type SceneChoice = FocusScene | 'auto' | 'plain'

// Specific activities take precedence over broad subjects like “学习” or “英语”.
const activities: readonly [FocusScene, RegExp][] = [
  ['code', /代码|编程|编写程序|开发|调试|重构|写程序|修复\s*bug|\b(code|coding|programming|debug\w*|python|typescript|javascript|react|rust|java|sql|git|bug|c\+\+)(?!\w)/i],
  ['studio', /画画|画一幅|画图|绘画|绘图|插画|画稿|素描|速写|水彩|油画|美术|临摹|板绘|手绘|涂鸦|设计稿|\b(draw\w*|sketch\w*|paint\w*|illustration)\b/i],
  ['trail', /健身|跑步|晨跑|夜跑|慢跑|运动|锻炼|训练|瑜伽|跳绳|拉伸|骑行|爬山|徒步|散步|游泳|打球|力量练习|\b(gym|work ?out|yoga|fitness|run|running|jogging|hiking|cycling)\b/i],
  ['cafe', /写作|写(?:一篇|一部)?(?:小说|文章|论文|故事|日记|诗|稿|报告|文案|剧本|随笔)|创作|码字|续写|撰写|写书|\b(writing|write|journal\w*)\b/i],
  ['library', /单词|词汇|背诵|读书|看书|阅读|读小说|看小说|精读|朗读|背书|词库|词根|英文原著|\b(read\w*|books?|vocabulary|flashcards?)\b/i],
  ['study', /考研|备考|考试|考证|复习|学习|高数|数学|物理|化学|刷题|做题|习题|作业|自习|笔记|网课|上课|练习|\b(study\w*|exam\w*|math\w*|homework|revision)\b/i]
]

export function matchScene(task: string): FocusScene {
  const input = task.normalize('NFKC')
  return activities.find(([, pattern]) => pattern.test(input))?.[0] ?? 'library'
}
