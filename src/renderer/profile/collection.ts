import { useEffect, useState } from 'react'
import type { Completion, OpenGoal } from '@shared/ipc-contracts'
import { readAssignments } from '../components/home/AssignmentTodos'
import { readProgress } from '../focus-progress'
import { useNebulaStore } from '../nebula/nebula-store'
import { collectCompletions } from './achievements'

export interface Collection {
  rows: Completion[]
  openGoals: OpenGoal[]
}

export function useCollection() {
  const [data, setData] = useState<Collection>()
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let request = 0
    async function load() {
      const ticket = ++request
      try {
        const remote = await window.pa.app.completions()
        if (ticket !== request) return
        const { satellites, asteroids } = useNebulaStore.getState()
        const rows = collectCompletions(remote.rows, readAssignments(), satellites, asteroids, readProgress(),
          localStorage.getItem('pa-habits'))
        setData(previous => previous && JSON.stringify(previous.rows) === JSON.stringify(rows) &&
          JSON.stringify(previous.openGoals) === JSON.stringify(remote.openGoals)
          ? previous : { rows, openGoals: remote.openGoals })
        setFailed(false)
      } catch { if (ticket === request) setFailed(true) }
    }
    void load()
    const off = [window.pa.goal.onChanged(load), window.pa.schedule.onChanged(load),
      window.pa.agent.onChanged(load), useNebulaStore.subscribe(load)]
    window.addEventListener('storage', load)
    window.addEventListener('pa:assignments', load)
    return () => {
      request++
      off.forEach(unsubscribe => unsubscribe())
      window.removeEventListener('storage', load)
      window.removeEventListener('pa:assignments', load)
    }
  }, [attempt])
  return { data, failed, retry: () => setAttempt(n => n + 1) }
}

// All exhibits share the same fictional year, including the goal still in progress.
export function previewCollection(): Collection {
  const entries = [
    '晨跑三公里', '复习单词', '整理书架', '读完第一本原著', '实验报告', '给家人打电话',
    '取快递', '画一组速写', '项目会议', '完成课程设计', '骑行', '整理相册',
    '写作练习', '提交作业', '拍摄日落', '活动策划', '练习钢琴', '完成半程马拉松',
    '读书笔记', '研究新课题', '修剪绿植', '散步', '整理设计素材', '写周报',
    '瑜伽', '预习课程', '复盘项目', '交付第一版', '搭建展台', '锻炼',
    '论文修改', '整理资料', '画封面', '写明信片', '提交申请', '举办个人作品展'
  ]
  return {
    rows: entries.map((title, i) => ({
      id: 'preview:' + i, title, at: new Date(2026, 0, 1 + Math.floor(i * 9.8), 8 + i % 12, 0).getTime(),
      source: [9, 17, 35].includes(i) ? '目标' : '待办',
      steps: i === 35 ? 6 : undefined,
      minutes: [3, 4, 7, 8, 13, 15, 19, 23, 26, 27, 30].includes(i) ? (i % 2 ? 150 : 70) : 12
    })),
    openGoals: [{ id: 'preview', title: '完成摄影集', progress: 45 }]
  }
}
