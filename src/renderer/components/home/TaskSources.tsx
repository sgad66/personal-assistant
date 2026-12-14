import type { TaskSource } from '@shared/task-merge'
import SourceProof from '../SourceProof'

export default function TaskSources({ sources }: { readonly sources: readonly TaskSource[] }) {
  return <>
    {sources.map(source => {
      const index = source.text.indexOf(source.title)
      const start = Math.max(0, index - 180)
      const excerpt = (start ? '…' : '') + source.text.slice(start, start + 2200) +
        (source.text.length > start + 2200 ? '…' : '')
      const label = source.kind + (source.sender ? ' · ' + source.sender : '')
      return <SourceProof key={source.id} evidence={{ label, excerpt, highlight: source.title, region: source.region }}
        mediaId={source.mediaId} />
    })}
  </>
}
