import React from 'react'
import { useNavigationStore } from '../stores/navigation-store'
import Icon from './Icon'

export default function MorePageTitle({ title }: { title: string }): React.ReactElement {
  const navigate = useNavigationStore(state => state.navigate)
  return (
    <div className="more-page-title">
      <button type="button" className="more-back" onClick={() => navigate('more')}>
        <Icon name="chevronLeft" size={16} />
        返回更多
      </button>
      <h1>{title}</h1>
    </div>
  )
}
