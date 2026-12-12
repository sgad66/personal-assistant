import { focusGraphSchema, type FocusGraph } from '@shared/focus-graph'

export const FOCUS_GRAPH_KEY = 'pa-home-focus-graph-v1'
export const FOCUS_POSITIONS_KEY = 'pa-home-focus-positions-v1'
export const EMPTY_GRAPH: FocusGraph = { nodes: [], links: [] }

export function readFocusGraph(): FocusGraph {
  try {
    const result = focusGraphSchema.safeParse(JSON.parse(localStorage.getItem(FOCUS_GRAPH_KEY) ?? 'null'))
    if (result.success) return result.data
  } catch {
    // Keep the home page usable if storage is unavailable.
  }
  return EMPTY_GRAPH
}
