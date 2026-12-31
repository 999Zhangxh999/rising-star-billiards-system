import { MAHJONG_ROOM } from '@star/api'
import type { Table } from '../types'
import {
  FLOOR_PLAN_SHAPES,
  FLOOR_PLAN_TABLE_FRAMES,
  FLOOR_PLAN_VIEWBOX,
  type FloorPlanShape,
} from './floor-plan-scene'
import { tableMapAppearance } from './table-map'

/** Canvas 2D 渲染所需的最小上下文接口（与微信小程序 Canvas 2D node 兼容）。 */
export interface Canvas2DContext {
  clearRect(x: number, y: number, width: number, height: number): void
  fillRect(x: number, y: number, width: number, height: number): void
  setTransform(a: number, b: number, c: number, d: number, e: number, f: number): void
  save(): void
  restore(): void
  scale(x: number, y: number): void
  translate(x: number, y: number): void
  beginPath(): void
  closePath(): void
  moveTo(x: number, y: number): void
  lineTo(x: number, y: number): void
  quadraticCurveTo(cpx: number, cpy: number, x: number, y: number): void
  bezierCurveTo(cp1x: number, cp1y: number, cp2x: number, cp2y: number, x: number, y: number): void
  arc(x: number, y: number, radius: number, startAngle: number, endAngle: number, anticlockwise?: boolean): void
  rect(x: number, y: number, width: number, height: number): void
  fill(): void
  stroke(): void
  setLineDash(segments: number[]): void
  measureText(text: string): { width: number }
  fillText(text: string, x: number, y: number): void
  strokeText(text: string, x: number, y: number): void
  fillStyle: string
  strokeStyle: string
  lineWidth: number
  lineCap: 'butt' | 'round' | 'square'
  lineJoin: 'miter' | 'round' | 'bevel'
  font: string
  textAlign: 'left' | 'center' | 'right' | 'start' | 'end'
  textBaseline: 'alphabetic' | 'top' | 'middle' | 'bottom'
  globalAlpha: number
}

export interface FloorPlanTableState {
  status: Table['status']
  selected?: boolean
  paused?: boolean
  pendingPayment?: boolean
  duration?: string
}

export interface FloorPlanRenderOptions {
  width: number
  height: number
  dpr: number
  states: Record<string, FloorPlanTableState>
}

/** 沿用经理原稿的五种台呢配色，分别对应 PRD 的四类业务状态与停用态。 */
export const STATUS_COLOR: Record<Table['status'], string> = {
  FREE: '#1f7a45',
  RESERVED: '#a06818',
  IN_USE_REGULAR: '#2b6cb0',
  IN_USE_GROUP: '#c53030',
  DISABLED: '#64748b',
}

export function floorPlanTransform(width: number, height: number) {
  const scale = Math.min(width / FLOOR_PLAN_VIEWBOX.width, height / FLOOR_PLAN_VIEWBOX.height)
  return {
    scale,
    offsetX: (width - FLOOR_PLAN_VIEWBOX.width * scale) / 2,
    offsetY: (height - FLOOR_PLAN_VIEWBOX.height * scale) / 2,
  }
}

// The room is already drawn in the source SVG, outside the eleven numbered table groups.
const frames: typeof FLOOR_PLAN_TABLE_FRAMES = {
  ...FLOOR_PLAN_TABLE_FRAMES,
  [MAHJONG_ROOM]: { x: 124.8, y: 124.8, width: 160, height: 160 },
}

/** 按 viewBox 坐标命中球台或麻将室外框。 */
export function hitTestFloorPlan(x: number, y: number, width: number, height: number): string | undefined {
  const { scale, offsetX, offsetY } = floorPlanTransform(width, height)
  const vx = (x - offsetX) / scale
  const vy = (y - offsetY) / scale
  for (const [code, frame] of Object.entries(frames)) {
    if (vx >= frame.x && vx <= frame.x + frame.width && vy >= frame.y && vy <= frame.y + frame.height) return code
  }
  return undefined
}

function roundRect(ctx: Canvas2DContext, x: number, y: number, w: number, h: number, r: number) {
  const radius = Math.min(r, w / 2, h / 2)
  ctx.beginPath()
  ctx.moveTo(x + radius, y)
  ctx.lineTo(x + w - radius, y)
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius)
  ctx.lineTo(x + w, y + h - radius)
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h)
  ctx.lineTo(x + radius, y + h)
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius)
  ctx.lineTo(x, y + radius)
  ctx.quadraticCurveTo(x, y, x + radius, y)
  ctx.closePath()
}

/** 解析 SVG path（支持 M/L/H/V/A/Z 及相对指令），当前平面图仅含直线与圆弧。 */
function tracePath(ctx: Canvas2DContext, d: string) {
  const tokens = d.match(/[A-Za-z]|-?\d*\.?\d+(?:e[-+]?\d+)?/g) ?? []
  let i = 0
  let cx = 0
  let cy = 0
  let sx = 0
  let sy = 0
  let cmd = ''
  const num = () => Number(tokens[i++])

  ctx.beginPath()
  while (i < tokens.length) {
    if (/^[A-Za-z]$/.test(tokens[i])) cmd = tokens[i++]
    const rel = cmd === cmd.toLowerCase()
    const upper = cmd.toUpperCase()
    if (upper === 'M' || upper === 'L') {
      const x = num()
      const y = num()
      const px = rel ? cx + x : x
      const py = rel ? cy + y : y
      if (upper === 'M') {
        ctx.moveTo(px, py)
        sx = px
        sy = py
        cmd = rel ? 'l' : 'L'
      } else {
        ctx.lineTo(px, py)
      }
      cx = px
      cy = py
    } else if (upper === 'H') {
      cx = rel ? cx + num() : num()
      ctx.lineTo(cx, cy)
    } else if (upper === 'V') {
      cy = rel ? cy + num() : num()
      ctx.lineTo(cx, cy)
    } else if (upper === 'Z') {
      ctx.closePath()
      cx = sx
      cy = sy
    } else if (upper === 'A') {
      const rx = num()
      const ry = num()
      num() // x-axis-rotation
      num() // large-arc-flag
      const sweep = num()
      const x = num()
      const y = num()
      const ex = rel ? cx + x : x
      const ey = rel ? cy + y : y
      // SVG 中弧线均为 rx === ry 的正圆；按圆心角绘制即可
      const r = rx
      const midX = (cx + ex) / 2
      const midY = (cy + ey) / 2
      const dx = (cx - ex) / 2
      const dy = (cy - ey) / 2
      const dist = Math.hypot(dx, dy)
      const h = Math.sqrt(Math.max(0, r * r - dist * dist))
      const sign = sweep === 1 ? 1 : -1
      const ox = midX + sign * (dy / dist) * h
      const oy = midY - sign * (dx / dist) * h
      const start = Math.atan2(cy - oy, cx - ox)
      const end = Math.atan2(ey - oy, ex - ox)
      ctx.arc(ox, oy, r, start, end, sweep === 0)
      cx = ex
      cy = ey
    } else {
      throw new Error(`不支持的 SVG path 指令: ${cmd}`)
    }
  }
}

function applyStyle(ctx: Canvas2DContext, attrs: Record<string, number | string>, opacity: number) {
  ctx.globalAlpha = Math.max(0, Math.min(1, opacity * Number(attrs.opacity ?? 1)))
  if (attrs.fill !== undefined && attrs.fill !== 'none') ctx.fillStyle = String(attrs.fill)
  if (attrs.stroke !== undefined && attrs.stroke !== 'none') ctx.strokeStyle = String(attrs.stroke)
  ctx.lineWidth = Number(attrs['stroke-width'] ?? 1)
  const cap = String(attrs['stroke-linecap'] ?? '')
  ctx.lineCap = cap === 'round' || cap === 'square' ? cap : 'butt'
  const join = String(attrs['stroke-linejoin'] ?? '')
  ctx.lineJoin = join === 'round' || join === 'bevel' ? join : 'miter'
  const dash = String(attrs['stroke-dasharray'] ?? '')
  ctx.setLineDash(dash ? dash.split(/[\s,]+/).map(Number) : [])
  const size = Number(attrs['font-size'] ?? 12)
  const weight = Number(attrs['font-weight'] ?? 400)
  ctx.font = `${weight >= 600 ? 'bold ' : ''}${size}px sans-serif`
  const anchor = String(attrs['text-anchor'] ?? '')
  ctx.textAlign = anchor === 'middle' ? 'center' : anchor === 'end' ? 'right' : 'left'
  ctx.textBaseline = 'alphabetic'
}

function drawShape(
  ctx: Canvas2DContext,
  shape: FloorPlanShape,
  opacity: number,
  states: Record<string, FloorPlanTableState>,
) {
  const a = shape.attrs
  ctx.save()
  applyStyle(ctx, a, opacity)
  const hasFill = a.fill !== undefined && a.fill !== 'none'
  const hasStroke = a.stroke !== undefined && a.stroke !== 'none'
  // 台呢颜色由实时台态驱动，不沿用原稿示意色
  if (shape.role === 'felt' && shape.tableId && states[shape.tableId]) {
    ctx.fillStyle = STATUS_COLOR[states[shape.tableId].status]
  }

  if (shape.op === 'rect') {
    const r = Number(a.rx ?? 0)
    if (r > 0) roundRect(ctx, Number(a.x), Number(a.y), Number(a.width), Number(a.height), r)
    else ctx.rect(Number(a.x), Number(a.y), Number(a.width), Number(a.height))
    if (hasFill) ctx.fill()
    if (hasStroke) ctx.stroke()
  } else if (shape.op === 'circle') {
    ctx.beginPath()
    ctx.arc(Number(a.cx), Number(a.cy), Number(a.r), 0, Math.PI * 2)
    if (hasFill) ctx.fill()
    if (hasStroke) ctx.stroke()
  } else if (shape.op === 'line') {
    ctx.beginPath()
    ctx.moveTo(Number(a.x1), Number(a.y1))
    ctx.lineTo(Number(a.x2), Number(a.y2))
    if (hasStroke) ctx.stroke()
  } else if (shape.op === 'polygon') {
    const pts = String(a.points ?? '').trim().split(/[\s,]+/).map(Number)
    ctx.beginPath()
    for (let i = 0; i + 1 < pts.length; i += 2) {
      if (i === 0) ctx.moveTo(pts[i], pts[i + 1])
      else ctx.lineTo(pts[i], pts[i + 1])
    }
    ctx.closePath()
    if (hasFill) ctx.fill()
    if (hasStroke) ctx.stroke()
  } else if (shape.op === 'path') {
    tracePath(ctx, String(a.d ?? ''))
    if (hasFill) ctx.fill()
    if (hasStroke) ctx.stroke()
  } else if (shape.op === 'text') {
    const segments = shape.segments ?? [{ text: shape.text ?? '' }]
    const x = Number(a.x ?? 0)
    const y = Number(a.y ?? 0)
    const total = segments.reduce((sum, seg) => sum + ctx.measureText(seg.text).width, 0)
    const anchor = String(a['text-anchor'] ?? '')
    let cursor = anchor === 'middle' ? x - total / 2 : anchor === 'end' ? x - total : x
    for (const seg of segments) {
      if (seg.fill) ctx.fillStyle = seg.fill
      // 对应 SVG 的 paint-order:stroke，先描边再填充
      if (hasStroke) ctx.strokeText(seg.text, cursor, y)
      if (hasFill || seg.fill) ctx.fillText(seg.text, cursor, y)
      cursor += ctx.measureText(seg.text).width
    }
    // 大门箭头 marker-end（url(#arGreen)）
    if (a['marker-end'] === 'url(#arGreen)') {
      const tipX = Number(a.x2)
      const tipY = Number(a.y2)
      ctx.beginPath()
      ctx.moveTo(tipX, tipY)
      ctx.lineTo(tipX + 16, tipY - 6)
      ctx.lineTo(tipX + 16, tipY + 6)
      ctx.closePath()
      ctx.fillStyle = '#15803d'
      ctx.globalAlpha = 1
      ctx.fill()
    }
  }
  ctx.restore()
}

function drawTableOverlay(ctx: Canvas2DContext, code: string, state: FloorPlanTableState, opacity: number) {
  const frame = frames[code]
  if (!frame) return
  const appearance = tableMapAppearance(state.status)
  const color = STATUS_COLOR[state.status]
  const { x, y, width, height } = frame

  ctx.save()
  ctx.globalAlpha = Math.max(0, Math.min(1, opacity))
  if (state.selected) {
    roundRect(ctx, x - 6, y - 6, width + 12, height + 12, 10)
    ctx.strokeStyle = `rgba(${parseInt(color.slice(1, 3), 16)}, ${parseInt(color.slice(3, 5), 16)}, ${parseInt(color.slice(5, 7), 16)}, 0.32)`
    ctx.lineWidth = 14
    ctx.setLineDash([])
    ctx.stroke()
  }
  roundRect(ctx, x, y, width, height, 5)
  ctx.strokeStyle = color
  ctx.lineWidth = state.selected ? 8 : 5
  ctx.setLineDash([])
  ctx.stroke()

  // 状态胶囊：贴在球台右上角内侧，与台号错开
  const room = code === MAHJONG_ROOM
  const label = room && state.pendingPayment ? '待支付'
    : room && state.status === 'FREE' && state.paused ? '暂停预约' : appearance.shortLabel
  if (room) {
    ctx.font = 'bold 24px sans-serif'
    ctx.fillStyle = '#173e32'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText('麻将室', x + width / 2, y + 24)
  }
  const badgeW = Math.max(48, label.length * 16 + 16)
  const badgeH = 28
  const badgeX = room ? x + (width - badgeW) / 2 : x + width - badgeW - 6
  const badgeY = y + (room ? 41 : 6)
  roundRect(ctx, badgeX, badgeY, badgeW, badgeH, 6)
  ctx.fillStyle = color
  ctx.fill()
  ctx.fillStyle = '#ffffff'
  ctx.font = 'bold 15px sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(label, badgeX + badgeW / 2, badgeY + badgeH / 2 + 1)

  if (state.selected && state.duration) {
    ctx.font = 'bold 14px sans-serif'
    ctx.fillStyle = color
    ctx.textAlign = 'center'
    ctx.fillText(`用台 ${state.duration}`, x + width / 2, y + height + 22)
  }
  ctx.restore()
}

/** 将经理提供的平面布置图按矢量场景逐元素绘制到 Canvas，并叠加实时台态。 */
export function drawFloorPlan(ctx: Canvas2DContext, options: FloorPlanRenderOptions) {
  const { width, height, dpr, states } = options
  ctx.save()
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.clearRect(0, 0, width, height)
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, width, height)
  const { scale, offsetX, offsetY } = floorPlanTransform(width, height)
  ctx.translate(offsetX, offsetY)
  ctx.scale(scale, scale)

  // 第一遍：按原稿顺序绘制全部矢量底图元素
  for (const shape of FLOOR_PLAN_SHAPES) {
    if (states[MAHJONG_ROOM] && (shape.text === '麻将' || shape.text === '（示意范围）')) continue
    drawShape(ctx, shape, 1, states)
  }
  if (states[MAHJONG_ROOM]) drawTableOverlay(ctx, MAHJONG_ROOM, states[MAHJONG_ROOM], 1)
  // 第二遍：实时台态边框、角标与选中高亮置于台呢和台号之上，避免被覆盖
  for (const shape of FLOOR_PLAN_SHAPES) {
    if (shape.role === 'frame' && shape.tableId && states[shape.tableId]) {
      drawTableOverlay(ctx, shape.tableId, states[shape.tableId], 1)
    }
  }
  ctx.restore()
}
