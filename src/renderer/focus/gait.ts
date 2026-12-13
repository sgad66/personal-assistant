import { ease, type Gesture } from './gesture'

const turn = 2 * Math.PI
const stance = .36

// One cycle per foot. The other side trails by half a cycle, leaving a
// brief flight after toe-off. Units are fractions so sprites and paintings
// share footfalls even though their proportions and frame rates differ.
export function gait(g: Gesture) {
  const running = 1 - g.settle
  const foot = (side: -1 | 1) => {
    const phase = (g.stride / turn + (side > 0 ? .5 : 0)) % 1
    const swing = Math.max(0, (phase - stance) / (1 - stance))
    const heel = ease(stance, .58, phase) * (1 - ease(.58, .95, phase)) * running
    const knee = ease(.53, .8, phase) * (1 - ease(.8, 1, phase)) * running
    const lift = .74 * heel + .26 * Math.sin(Math.PI * swing) * running
    // An advancing thigh goes with the opposite arm. A rear view compresses
    // that swing into a changing elbow height and a turn of the shoulders.
    const arm = -Math.cos((phase + .09) * turn) * running
    return { side, phase, heel, knee, lift, arm }
  }
  const left = foot(-1)
  const right = foot(1)
  return {
    left, right,
    sway: -Math.cos((left.phase - .18) * turn) * running,
    // Lowest under load, highest between toe-off and the next landing.
    rise: (.5 - .5 * Math.cos((left.phase - .18) * turn * 2)) * running
  }
}

export type Step = ReturnType<typeof gait>['left']
