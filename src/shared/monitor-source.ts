export const events = { commits: '提交', releases: '版本发布', issues: 'Issue', pulls: 'PR' } as const
export type RepoEvent = keyof typeof events

export function repositoryFeed(input: string, event: RepoEvent) {
  const path = input.trim().replace(/^https?:\/\/github\.com\//i, '').replace(/\/$/, '').replace(/\.git$/i, '')
  if (!/^[\w-]+\/[\w.-]+$/.test(path) || /\/\.{1,2}$/.test(path)) {
    throw new Error('请输入公开仓库链接或 owner/repo')
  }
  const query = event === 'issues' || event === 'pulls' ? '?state=all' : ''
  return { name: path + ' · ' + events[event], url: 'https://api.github.com/repos/' + path + '/' + event + query }
}

export function isGithubSource(address: string): boolean {
  try {
    return /^(?:api\.|www\.)?github\.com\.?$/i.test(new URL(address).hostname)
  } catch {
    return false
  }
}

export function repoEvent(url: string): RepoEvent | undefined {
  return /^https:\/\/api\.github\.com\/repos\/[\w-]+\/[\w.-]+\/(commits|releases|issues|pulls)(?:\?state=all)?$/.exec(url)?.[1] as RepoEvent | undefined
}
