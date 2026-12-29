import { describe, expect, it } from 'vitest'
import type { Table } from '../types'
import { MAP_LEGEND, tableMapAppearance } from './table-map'

describe('实时台态平面地图状态映射', () => {
  it('PRD 四类业务状态与停用态均有独立样式与文案', () => {
    expect(tableMapAppearance('FREE').shortLabel).toBe('空闲')
    expect(tableMapAppearance('RESERVED').shortLabel).toBe('已预约')
    expect(tableMapAppearance('IN_USE_REGULAR').shortLabel).toBe('常规中')
    expect(tableMapAppearance('IN_USE_GROUP').shortLabel).toBe('团购中')
    expect(tableMapAppearance('DISABLED').shortLabel).toBe('已停用')
    const classes = (['FREE', 'RESERVED', 'IN_USE_REGULAR', 'IN_USE_GROUP', 'DISABLED'] as Table['status'][])
      .map(s => tableMapAppearance(s).className)
    expect(new Set(classes).size).toBe(5)
  })

  it('图例覆盖四类业务状态与停用态', () => {
    expect(MAP_LEGEND.map(l => l.status)).toEqual([
      'FREE', 'RESERVED', 'IN_USE_REGULAR', 'IN_USE_GROUP', 'DISABLED',
    ])
  })
})
