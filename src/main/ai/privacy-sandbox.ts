import type { ITextUnderstandingProvider } from '../providers/types'
import { redactSensitiveText } from '@shared/privacy'

// The inputs are data-only DTOs. Transform them before prompt assembly, without
// touching local records, generation callbacks, keys or numeric timestamps.
function scrub<T>(value: T): T {
  if (typeof value === 'string') return redactSensitiveText(value) as T
  if (Array.isArray(value)) return value.map(scrub) as T
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, scrub(item)])) as T
  }
  return value
}

/** Expose only explicitly protected methods, including background AI jobs. */
export function protectedCloudText(provider: ITextUnderstandingProvider): ITextUnderstandingProvider {
  return {
    parse: (request, options) => provider.parse(scrub(request), options),
    reviewDesktop: provider.reviewDesktop && (items => provider.reviewDesktop!(scrub(items))),
    matchWebsite: provider.matchWebsite && ((keywords, titles) => provider.matchWebsite!(scrub(keywords), scrub(titles))),
    summarizeWebsite: provider.summarizeWebsite && (text => provider.summarizeWebsite!(scrub(text))),
    summarizeEmail: provider.summarizeEmail && (text => provider.summarizeEmail!(scrub(text))),
    generateFocusGraph: provider.generateFocusGraph && (input => provider.generateFocusGraph!(scrub(input))),
    generateReview: provider.generateReview && ((system, input) => provider.generateReview!(system, scrub(input))),
    recommend: provider.recommend && (request => provider.recommend!(scrub(request))),
    planGoal: provider.planGoal && (request => provider.planGoal!(scrub(request))),
    checkGoal: provider.checkGoal && (request => provider.checkGoal!(scrub(request))),
    summarizeConversation: provider.summarizeConversation && (request => provider.summarizeConversation!(scrub(request))),
    extractMemories: provider.extractMemories && (request => provider.extractMemories!(scrub(request))),
    generateCare: provider.generateCare && (request => provider.generateCare!(scrub(request))),
    stitchSerendipity: provider.stitchSerendipity && (input => provider.stitchSerendipity!(scrub(input))),
    synthesizeCrystal: provider.synthesizeCrystal && (input => provider.synthesizeCrystal!(scrub(input))),
    buildKickoffPack: provider.buildKickoffPack && (input => provider.buildKickoffPack!(scrub(input)))
  }
}
