import Taro from '@tarojs/taro'
import { Text, View } from '@tarojs/components'
import './AdminTabs.css'

export type AdminTabKey = 'home' | 'tables' | 'manage'

const TABS: Array<{ key: AdminTabKey; label: string; url: string }> = [
  { key: 'home', label: '经营', url: '/pkg-admin/pages/home/index' },
  { key: 'tables', label: '球台', url: '/pkg-admin/pages/tables/index' },
  { key: 'manage', label: '管理', url: '/pkg-admin/pages/table-manage/index' },
]

/** 原生 tabBar 只能指向主包页面，故使用分包内自定义三 Tab。 */
export default function AdminTabs({ active, businessDayId }: { active: AdminTabKey; businessDayId?: string }) {
  function go(url: string) {
    const suffix = businessDayId ? `?businessDayId=${encodeURIComponent(businessDayId)}` : ''
    void Taro.redirectTo({ url: url + suffix })
  }
  return <View className='adm-tabs'>
    {TABS.map(tab => (
      <View
        key={tab.key}
        className={`adm-tab ${active === tab.key ? 'adm-tab-active' : ''}`}
        hoverClass='adm-tab-hover'
        onClick={() => { if (active !== tab.key) go(tab.url) }}
      >
        <Text>{tab.label}</Text>
      </View>
    ))}
  </View>
}
