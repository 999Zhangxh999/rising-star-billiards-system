import { describe, expect, it } from 'vitest'
import { channelLabel, formatMoney, normalizeMoneyInput, percentOf, sumCents, toCents } from './money'

describe('pkg-admin 金额口径', () => {
  it('null 与 "0.00" 严格区分', () => {
    expect(formatMoney(null)).toBe('待确认')
    expect(formatMoney(undefined)).toBe('待确认')
    expect(formatMoney('0.00')).toBe('¥0.00')
    expect(formatMoney('138.50')).toBe('¥138.50')
    expect(toCents(null)).toBe(0)
    expect(toCents('0.00')).toBe(0)
  })

  it('整数分计算无浮点误差', () => {
    expect(sumCents(['0.10', '0.20', '138.50'])).toBe(13880)
    expect(percentOf('1600.00', '2680.00')).toBe('59.7%')
    expect(percentOf('0.00', '0.00')).toBe('0.0%')
  })

  it('输入校验拒绝非法金额', () => {
    expect(normalizeMoneyInput('0')).toBe('0.00')
    expect(normalizeMoneyInput('38.5')).toBe('38.50')
    expect(normalizeMoneyInput('38.507')).toBeNull()
    expect(normalizeMoneyInput('-1')).toBeNull()
    expect(normalizeMoneyInput('abc')).toBeNull()
  })

  it('收入构成五类渠道均显示中文，不暴露英文枚举', () => {
    expect(['REGULAR', 'MEITUAN', 'DOUYIN', 'OTHER_GROUP', 'DEPOSIT'].map(channelLabel))
      .toEqual(['常规消费', '美团', '抖音', '其他团购', '超时押金'])
    expect(channelLabel('KUAISHAN')).toBe('其他团购')
  })
})
