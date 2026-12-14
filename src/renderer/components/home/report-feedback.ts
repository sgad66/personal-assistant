export const REPORT_FEEDBACK_KEY = 'pa-report-feedback-v1'

export interface ReportFeedback {
  readonly id: string
  readonly category: string
  readonly assignmentId: string
  readonly assignmentTitle: string
  readonly quote: string
  readonly check: string
}

export function reportCategory(title: string): string {
  const match = /(实验|实习|调研|课程|项目|开题|结题|读书|实践|研究|设计|毕业)(?:[一二三四五六七八九十\d\s·-]{0,6})报告/.exec(title)
  return match ? match[1] + '报告' : ''
}

export function feedbackCheck(quote: string): string {
  if (/(?:图表|表格|坐标轴|图|表).{0,14}(?:单位|量纲)|(?:单位|量纲).{0,10}(?:没标|缺失|未标|遗漏)/.test(quote)) {
    return '检查图表的坐标轴、表头和数值是否标明单位。'
  }
  return '检查是否已处理老师的反馈「' + quote + '」。'
}

export function readReportFeedback(): ReportFeedback[] {
  try {
    const saved = JSON.parse(localStorage.getItem(REPORT_FEEDBACK_KEY) ?? '[]')
    return Array.isArray(saved) ? saved.filter(row => row && typeof row.id === 'string' &&
      typeof row.category === 'string' && typeof row.assignmentId === 'string' &&
      typeof row.assignmentTitle === 'string' && typeof row.quote === 'string' && typeof row.check === 'string') : []
  } catch {
    return []
  }
}

export function saveReportFeedback(rows: readonly ReportFeedback[]): void {
  localStorage.setItem(REPORT_FEEDBACK_KEY, JSON.stringify(rows))
}
