import { describe, expect, it } from 'vitest'
import { channelOptionsOf, toChannelDisplays } from './channels'
import { sumCents } from './money'

describe('经营首页收入构成映射', () => {
  it('五类顺序固定且金额合计等于总实收', () => {
    const rows = [
      { key: 'REGULAR', orderCount: 1, faceAmount: '0.00', actualAmount: '138.50', seconds: 0 },
      { key: 'MEITUAN', orderCount: 1, faceAmount: '88.00', actualAmount: '0.00', seconds: 0 },
      { key: 'DEPOSIT', orderCount: 1, faceAmount: '0.00', actualAmount: '20.00', seconds: 0 },
    ]
    const displays = toChannelDisplays(rows)
    expect(displays.map(d => d.key)).toEqual(['REGULAR', 'MEITUAN', 'DEPOSIT'])
    expect(sumCents(displays.map(d => d.amount))).toBe(15850)
  })

  it('未知团购渠道归入其他团购并按整数分合并', () => {
    const displays = toChannelDisplays([
      { key: 'KUAISHAN', orderCount: 1, faceAmount: '50.00', actualAmount: '40.00', seconds: 0 },
      { key: 'OTHER_GROUP', orderCount: 1, faceAmount: '30.00', actualAmount: '10.00', seconds: 0 },
    ])
    expect(displays).toHaveLength(1)
    expect(displays[0].key).toBe('OTHER_GROUP')
    expect(displays[0].amount).toBe('50.00')
    expect(displays[0].orderCount).toBe(2)
  })

  it('账目页渠道筛选项首项为全部渠道，其余按固定业务顺序排列', () => {
    expect(channelOptionsOf(['DEPOSIT', 'MEITUAN', 'KUAISHAN', 'REGULAR', 'DOUYIN'])).toEqual([
      { key: undefined, label: '全部渠道' },
      { key: 'REGULAR', label: '常规消费' },
      { key: 'MEITUAN', label: '美团' },
      { key: 'DOUYIN', label: '抖音' },
      { key: 'KUAISHAN', label: '其他团购' },
      { key: 'DEPOSIT', label: '超时押金' },
    ])
  })
})
