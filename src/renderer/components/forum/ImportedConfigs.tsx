import { useForumStore } from '../../stores/forum-store'
import { configKey } from '../../services/forumService'
import { ConfigAttachment } from './ConfigAttachment'
import { ForumDialog } from './ForumDialog'

export function ImportedConfigs({ close }: { close: () => void }) {
  const imports = useForumStore(s => s.imports)
  return <ForumDialog title="已导入配置" close={close} help="imports">
    <div className="fw-scroll fw-imports">
      {imports.map(item => <ConfigAttachment key={configKey(item.payload)} payload={item.payload} detail/>)}
      {!imports.length && <p className="fw-empty">还没有导入配置</p>}
    </div>
  </ForumDialog>
}
