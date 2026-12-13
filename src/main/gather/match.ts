import type { GatherDraft, GatherPlan, GatherVote } from '@shared/gather'

interface Ranking extends GatherPlan {
  longest: number
  total: number
}

/** A veto or a budget cap is a constraint, never a negative preference score. */
export function matchGathering(
  draft: GatherDraft,
  votes: GatherVote[],
  now: number,
  busy: ReadonlyArray<{ startAt: number; endAt: number }>
): { plans: GatherPlan[]; reason: string } {
  const empty = (reason: string) => ({ plans: [], reason })
  const slots = draft.slots.map((_, i) => i).filter(i => draft.slots[i] > now)
  if (!slots.length) return empty('候选时间都已过期，请重新发起。')
  const free = slots.filter(i => !busy.some(event =>
    event.startAt < draft.slots[i] + draft.duration * 60_000 && event.endAt > draft.slots[i]))
  if (!free.length) return empty('候选时间与你的现有日程冲突，请另选时间。')
  if (!votes.length) return empty('收到第一份回复后，会在这里显示大家都能参加的方案。')
  const common = free.filter(slot => votes.every(v => v.slots.includes(slot)))
  if (!common.length) return empty('你的日程与大家勾选的时段没有共同空闲。可以请朋友在原链接调整时间。')
  const budget = Math.min(...votes.map(v => v.budget))
  if (draft.venues.every(v => v.cost > budget)) return empty('所有地点都超出至少一人的预算，请换一批更实惠的地点重新发起。')
  const feasible: Ranking[] = []
  draft.venues.forEach(({ cost }, venue) => {
    if (cost > budget) return
    const likedBy: string[] = []
    const travel: GatherPlan['travel'] = []
    for (const vote of votes) {
      const choice = vote.choices[venue]
      if (!choice || choice.kind === 'avoid') return
      if (choice.kind === 'prefer') likedBy.push(vote.alias)
      travel.push({ alias: vote.alias, minutes: choice.minutes })
    }
    const longest = Math.max(...travel.map(t => t.minutes))
    const total = travel.reduce((sum, t) => sum + t.minutes, 0)
    for (const slot of common) feasible.push({ slot, venue, likedBy, travel, longest, total })
  })
  if (!feasible.length) return empty('符合预算的地点都有同行者勾选了忌口或不去，请换一批备选地点。')
  feasible.sort((a, b) =>
    b.likedBy.length - a.likedBy.length || a.longest - b.longest || a.total - b.total ||
    draft.venues[a.venue].cost - draft.venues[b.venue].cost || draft.slots[a.slot] - draft.slots[b.slot])
  // Give distinct venues a chance before repeating a venue at another time.
  const first = feasible.filter((p, i) => feasible.findIndex(x => x.venue === p.venue) === i)
  const plans = [...first, ...feasible.filter(p => !first.includes(p))].slice(0, 3)
    .map(({ slot, venue, likedBy, travel }) => ({ slot, venue, likedBy, travel }))
  return { plans, reason: '均为共同空闲，符合所有人的预算和忌口。优先展示不同地点，喜欢的人越多越靠前。票数相同时依次优先最长通勤更短、总通勤更短、人均更低和时间更早的方案。' }
}
