import { describe, expect, it } from 'vitest'
import {
  drawFloorPlan,
  hitTestFloorPlan,
  STATUS_COLOR,
  type Canvas2DContext,
} from './floor-plan-renderer'
import { FLOOR_PLAN_SHAPES, FLOOR_PLAN_TABLE_FRAMES, FLOOR_PLAN_VIEWBOX } from './floor-plan-scene'
import { FLOOR_PLAN_SLOTS } from './table-map'

function createMockContext() {
  const calls = {
    fillText: [] as string[],
    strokeStyle: [] as string[],
    fillStyle: [] as string[],
    arc: [] as Array<Array<number | boolean | undefined>>,
    lineTo: 0,
    clearRect: 0,
  }
  const ctx: Canvas2DContext = {
    clearRect: () => { calls.clearRect++ },
    fillRect: () => {},
    setTransform: () => {},
    save: () => {},
    restore: () => {},
    scale: () => {},
    translate: () => {},
    beginPath: () => {},
    closePath: () => {},
    moveTo: () => {},
    lineTo: () => { calls.lineTo++ },
    quadraticCurveTo: () => {},
    bezierCurveTo: () => {},
    arc: (...args) => { calls.arc.push(args) },
    rect: () => {},
    fill: () => { calls.fillStyle.push(ctx.fillStyle) },
    stroke: () => { calls.strokeStyle.push(ctx.strokeStyle) },
    setLineDash: () => {},
    measureText: text => ({ width: text.length * 15 }),
    fillText: text => { calls.fillText.push(text) },
    strokeText: () => {},
    fillStyle: '#000000',
    strokeStyle: '#000000',
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    font: '12px sans-serif',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    globalAlpha: 1,
  }
  return { ctx, calls }
}

describe('球房平面布置图矢量场景', () => {
  it('完整保留经理原稿的矢量元素与 11 张球台外框', () => {
    expect(FLOOR_PLAN_VIEWBOX).toEqual({ width: 1640, height: 1640 })
    expect(FLOOR_PLAN_SHAPES.length).toBe(224)
    expect(Object.keys(FLOOR_PLAN_TABLE_FRAMES).sort())
      .toEqual(['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11'])
    expect(FLOOR_PLAN_SHAPES.filter(s => s.role === 'frame')).toHaveLength(11)
    expect(FLOOR_PLAN_SHAPES.filter(s => s.role === 'felt')).toHaveLength(11)
  })

  it('球台外框尺寸与视图百分比槽位一致', () => {
    for (const [code, frame] of Object.entries(FLOOR_PLAN_TABLE_FRAMES)) {
      const slot = FLOOR_PLAN_SLOTS[code]
      expect(frame.width / 1640 * 100).toBeCloseTo(slot.width, 1)
      expect(frame.height / 1640 * 100).toBeCloseTo(slot.height, 1)
    }
  })

  it('按 viewBox 坐标命中球台外框', () => {
    const size = 320
    const frame = FLOOR_PLAN_TABLE_FRAMES['01']
    const cx = frame.x + frame.width / 2
    const cy = frame.y + frame.height / 2
    const x = cx / 1640 * size
    const y = cy / 1640 * size
    expect(hitTestFloorPlan(x, y, size, size)).toBe('01')
    expect(hitTestFloorPlan(4, 4, size, size)).toBeUndefined()
    expect(hitTestFloorPlan(size + 20, size + 20, size, size)).toBeUndefined()
  })
})

describe('Canvas 2D 矢量绘制', () => {
  it('左上角麻将室可点选，实时区分待支付、暂停预约与团购', () => {
    expect(hitTestFloorPlan(40, 40, 320, 320)).toBe('MJ')
    expect(hitTestFloorPlan(160, 80, 800, 640)).toBe('MJ')
    for (const [state, label] of [
      [{ status: 'RESERVED', pendingPayment: true }, '待支付'],
      [{ status: 'FREE', paused: true }, '暂停预约'],
      [{ status: 'IN_USE_GROUP' }, '团购中'],
    ] as const) {
      const { ctx, calls } = createMockContext()
      drawFloorPlan(ctx, { width: 320, height: 320, dpr: 2, states: { MJ: state } })
      expect(calls.fillText).toContain('麻将室')
      expect(calls.fillText).toContain(label)
      expect(calls.fillText).not.toContain('（示意范围）')
    }
  })

  it('绘制静态原稿元素并按实时状态着色球台、写状态标签', () => {
    const { ctx, calls } = createMockContext()
    drawFloorPlan(ctx, {
      width: 320,
      height: 320,
      dpr: 2,
      states: {
        '01': { status: 'IN_USE_REGULAR', selected: true, duration: '1小时20分' },
        '02': { status: 'FREE' },
      },
    })
    expect(calls.clearRect).toBe(1)
    expect(calls.lineTo).toBeGreaterThan(100)
    expect(calls.arc.length).toBeGreaterThan(60)
    expect(calls.fillText).toContain('常规中')
    expect(calls.fillText).toContain('空闲')
    expect(calls.fillText).toContain('用台 1小时20分')
    expect(calls.strokeStyle).toContain(STATUS_COLOR.IN_USE_REGULAR)
    expect(calls.strokeStyle).toContain(STATUS_COLOR.FREE)
    expect(calls.fillStyle).toContain(STATUS_COLOR.IN_USE_REGULAR)
    expect(calls.fillStyle).toContain(STATUS_COLOR.FREE)
    expect(calls.fillText).toContain('星牌斯诺克')
    expect(calls.fillText).toContain('大门')
    // 实时状态角标在底图（含台号与球台类型文字）之后绘制，不会被台呢覆盖
    expect(calls.fillText.indexOf('常规中')).toBeGreaterThan(calls.fillText.indexOf('星牌斯诺克'))
  })
})
