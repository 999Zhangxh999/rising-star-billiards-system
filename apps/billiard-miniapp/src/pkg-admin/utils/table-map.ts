import type { Table } from '../types'

export interface MapStatusAppearance {
  label: string
  shortLabel: string
  className: string
}

/** 平面地图四类业务状态与停用态的展示映射。 */
export function tableMapAppearance(status: Table['status']): MapStatusAppearance {
  switch (status) {
    case 'FREE':
      return { label: '空闲', shortLabel: '空闲', className: 'adm-map-dot--free' }
    case 'RESERVED':
      return { label: '已预约', shortLabel: '已预约', className: 'adm-map-dot--reserved' }
    case 'IN_USE_REGULAR':
      return { label: '常规消费中', shortLabel: '常规中', className: 'adm-map-dot--regular' }
    case 'IN_USE_GROUP':
      return { label: '团购消费中', shortLabel: '团购中', className: 'adm-map-dot--group' }
    case 'DISABLED':
      return { label: '已停用', shortLabel: '已停用', className: 'adm-map-dot--disabled' }
    default:
      return { label: status, shortLabel: status, className: 'adm-map-dot--disabled' }
  }
}

export const MAP_LEGEND: Array<{ status: Table['status']; label: string; className: string }> = [
  { status: 'FREE', label: '空闲', className: 'adm-map-dot--free' },
  { status: 'RESERVED', label: '已预约', className: 'adm-map-dot--reserved' },
  { status: 'IN_USE_REGULAR', label: '常规消费中', className: 'adm-map-dot--regular' },
  { status: 'IN_USE_GROUP', label: '团购消费中', className: 'adm-map-dot--group' },
  { status: 'DISABLED', label: '已停用', className: 'adm-map-dot--disabled' },
]
