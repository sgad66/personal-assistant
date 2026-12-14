import type { Mode } from './appearance'

export default function ModeIcon({ name }: { name: Mode | '材质' | '记录' | '展开' }) {
  return <svg viewBox="0 0 32 32" stroke="currentColor" strokeWidth="1.15" fill="none"
    strokeLinejoin="round" strokeLinecap="round" aria-hidden="true" data-icon={name}>
    {name === '实体' && <><circle cx="16" cy="16" r="14"/><ellipse cx="16" cy="16" rx="7" ry="14"/>
      <path d="M2 16h28M16 2v28M4 9q12-4 24 0M4 23q12 4 24 0"/></>}
    {(name === '解剖' || name === '剖切') &&
      <path d="m1 10 15-8 15 8-15 8zM2 16l14 8 14-8M2 22l14 8 14-8"/>}
    {name === '时间' && <><circle cx="16" cy="16" r="13" /><path d="M16 7v10h7"/></>}
    {name === '地貌' && <path d="M1 26 10 11l3 5 6-12 6 11 2-3 4 14Z"/>}
    {name === '俯视' && <><circle cx="16" cy="16" r="13" /><path d="M16 3v10m0 6v10M3 16h10m6 0h10"/></>}
    {name === '材质' && <><path d="M2 8h6m6 0h16M2 17h14m6 0h8M2 25h8m6 0h14"/>
      <circle cx="11" cy="8" r="3"/><circle cx="19" cy="17" r="3"/><circle cx="13" cy="25" r="3"/></>}
    {name === '记录' && <path strokeWidth={2} d="M3 7h2m5 0h19M3 16h2m5 0h19M3 25h2m5 0h19"/>}
    {name === '展开' && <path strokeWidth={2} d="m4 10 12 12 12-12"/>}
  </svg>
}
