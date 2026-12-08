import React from 'react'
import type { KickoffPack } from '@shared/ipc-contracts'
import Icon from '../Icon'

interface KickoffCardProps {
  readonly pack: KickoffPack
  readonly compact?: boolean
  readonly onStartStep: (stepPrompt: string) => void
  readonly onAcknowledge: (packId: string) => void
  readonly onRegenerate?: () => void
  readonly busy?: boolean
}

export default function KickoffCard({
  pack,
  compact = false,
  onStartStep,
  onAcknowledge,
  onRegenerate,
  busy = false
}: KickoffCardProps): React.ReactElement {
  return (
    <section
      className={`kickoff-card ${compact ? 'is-compact' : ''}`}
      aria-label="明日启动包"
    >
      <div className="kickoff-head">
        <div className="kickoff-badge">
          <Icon name="spark" size={14} />
          <span>启动包 · {pack.targetDateLabel}</span>
        </div>
        <div className="kickoff-head-actions">
          {onRegenerate && (
            <button
              type="button"
              className="btn btn-quiet btn-sm"
              onClick={onRegenerate}
              disabled={busy}
            >
              {busy ? '生成中…' : '重新整理'}
            </button>
          )}
          <button
            type="button"
            className="kickoff-close"
            aria-label="收起启动包"
            title="收起"
            onClick={() => onAcknowledge(pack.packId)}
          >
            <Icon name="close" size={14} />
          </button>
        </div>
      </div>

      <div className="kickoff-columns">
        <div className="kickoff-col">
          <span className="kickoff-label is-solved">今天解决了</span>
          <ul>
            {pack.solved.map((item, idx) => (
              <li key={idx}>{item}</li>
            ))}
          </ul>
        </div>
        <div className="kickoff-col">
          <span className="kickoff-label is-stuck">停在节点</span>
          <ul>
            {pack.stuckAt.map((item, idx) => (
              <li key={idx}>{item}</li>
            ))}
          </ul>
        </div>
      </div>

      <div className="kickoff-step-box">
        <div className="kickoff-step-copy">
          <span className="kickoff-step-eyebrow">坐到电脑前第一步</span>
          <strong>{pack.firstStep}</strong>
        </div>
        <button
          type="button"
          className="btn btn-primary btn-sm"
          onClick={() => onStartStep(`我准备开始今天的第一步：${pack.firstStep}`)}
        >
          开始第一步
        </button>
      </div>
    </section>
  )
}
