/**
 * 将经理提供的 `src/static/floor-plan.svg` 解析为小程序可矢量绘制的场景数据。
 * 生成物：`src/pkg-admin/utils/floor-plan-scene.ts`
 *
 * 用途：球房平面布置图不通过 <Image> 贴图渲染，而是由 Canvas 2D 按场景数据逐元素绘制，
 * 球台节点与实时台态绑定，支持命中检测、状态着色与选中联动。
 */
const fs = require('fs')
const path = require('path')

const ROOT = path.resolve(__dirname, '..')
const SVG_PATH = path.join(ROOT, 'src/static/floor-plan.svg')
const OUT_PATH = path.join(ROOT, 'src/pkg-admin/utils/floor-plan-scene.ts')

const INHERITABLE = [
  'fill', 'fill-opacity', 'stroke', 'stroke-width', 'stroke-opacity',
  'stroke-linecap', 'stroke-linejoin', 'stroke-dasharray', 'opacity',
  'font-size', 'font-weight', 'text-anchor', 'letter-spacing',
]

function parseAttrs(raw) {
  const attrs = {}
  const re = /([a-zA-Z_:][\w:.-]*)\s*=\s*"([^"]*)"/g
  let match
  while ((match = re.exec(raw))) attrs[match[1]] = match[2]
  return attrs
}

function normalizeAttrs(attrs, inherited = {}) {
  const out = {}
  for (const key of INHERITABLE) {
    if (inherited[key] !== undefined) out[key] = inherited[key]
  }
  for (const [key, value] of Object.entries(attrs)) {
    if (key === 'class' || key === 'style' || key === 'id' || key.startsWith('data-') || key === 'marker-end') continue
    out[key] = value
  }
  return out
}

function toNumberAttrs(attrs) {
  const out = {}
  for (const [key, value] of Object.entries(attrs)) {
    const num = Number(value)
    out[key] = Number.isFinite(num) && value.trim() !== '' ? num : value
  }
  return out
}

function parseSvg(svg) {
  const shapes = []
  const frames = {}
  const stack = []
  let inDefs = false
  let tableId
  let feltFound = false
  let skipDepth = 0
  const tagRe = /<(\/?)([a-zA-Z][\w:-]*)((?:\s[^<>]*?)?)(\/?)>/g
  let lastIndex = 0
  let match

  while ((match = tagRe.exec(svg))) {
    const text = svg.slice(lastIndex, match.index).trim()
    lastIndex = tagRe.lastIndex
    const [, closing, tag, rawAttrs, selfClosing] = match
    const lower = tag.toLowerCase()

    if (lower === 'defs' || lower === 'marker') {
      if (closing) inDefs = false
      else inDefs = true
      continue
    }
    if (inDefs) continue

    if (closing) {
      if (skipDepth > 0) skipDepth--
      const top = stack.pop()
      if (top && top.tableId) {
        tableId = undefined
        feltFound = false
      }
      continue
    }
    if (skipDepth > 0) {
      if (!selfClosing) skipDepth++
      continue
    }
    if (lower === 'svg') continue

    const attrs = parseAttrs(rawAttrs)
    const parent = stack.length ? stack[stack.length - 1].attrs : {}
    const merged = normalizeAttrs(attrs, parent)

    if (lower === 'g') {
      const gTableId = attrs['data-id']
      const isTableNode = attrs.class === 'table-node' && !!gTableId
      stack.push({ attrs: merged, tableId: isTableNode ? gTableId : undefined })
      if (isTableNode) {
        tableId = gTableId
        feltFound = false
      }
      continue
    }

    if (lower === 'text') {
      // 收集文本及 tspan；本图中 tspan 只用于局部颜色，不另设坐标
      const endRe = /<\/text>/g
      endRe.lastIndex = tagRe.lastIndex
      const end = endRe.exec(svg)
      if (!end) throw new Error('未闭合的 <text> 标签')
      const inner = svg.slice(tagRe.lastIndex, end.index)
      const plain = inner.replace(/<[^>]+>/g, '')
      const segments = []
      const segRe = /(<tspan([^>]*)>)?([^<]+)(<\/tspan>)?/g
      let seg
      while ((seg = segRe.exec(inner))) {
        const tspanAttrs = seg[2] ? parseAttrs(seg[2]) : {}
        segments.push({ text: seg[3], fill: tspanAttrs.fill })
      }
      shapes.push({
        op: 'text',
        ...(tableId ? { tableId } : {}),
        attrs: toNumberAttrs(merged),
        text: plain,
        segments,
      })
      tagRe.lastIndex = endRe.lastIndex
      lastIndex = endRe.lastIndex
      continue
    }

    if (lower === 'tspan') continue

    const shape = {
      op: lower,
      ...(tableId ? { tableId } : {}),
      attrs: toNumberAttrs(merged),
    }
    if (lower === 'rect') {
      shape.attrs.x = Number(attrs.x ?? 0)
      shape.attrs.y = Number(attrs.y ?? 0)
      shape.attrs.width = Number(attrs.width ?? 0)
      shape.attrs.height = Number(attrs.height ?? 0)
      if (tableId && shape.attrs.fill === '#6b4226' && !frames[tableId]) {
        frames[tableId] = {
          x: shape.attrs.x,
          y: shape.attrs.y,
          width: shape.attrs.width,
          height: shape.attrs.height,
        }
        shape.role = 'frame'
      } else if (
        tableId && !feltFound &&
        shape.attrs.fill && shape.attrs.fill !== '#6b4226' && shape.attrs.fill !== 'none' &&
        Number(shape.attrs.opacity ?? 1) > 0.5 &&
        shape.attrs.width > 80 && shape.attrs.height > 80
      ) {
        shape.role = 'felt'
        feltFound = true
      }
    }
    shapes.push(shape)
  }

  return { shapes, frames }
}

function main() {
  const svg = fs.readFileSync(SVG_PATH, 'utf8')
  const viewBox = /viewBox="0 0 (\d+) (\d+)"/.exec(svg)
  if (!viewBox) throw new Error('无法解析 viewBox')
  const { shapes, frames } = parseSvg(svg)
  const ids = Object.keys(frames).sort()
  if (ids.length !== 11) throw new Error(`期望 11 张球台外框，实际解析到 ${ids.length} 张：${ids.join(',')}`)

  const content = `// 由 scripts/generate-floor-plan-scene.cjs 从 src/static/floor-plan.svg 自动生成，请勿手工编辑。
// 场景矢量数据与经理提供的平面布置图逐元素同源，供 Canvas 2D 动态绘制与命中检测使用。

export interface FloorPlanTextSegment {
  text: string
  fill?: string
}

export interface FloorPlanShape {
  op: 'rect' | 'circle' | 'line' | 'polygon' | 'path' | 'text'
  attrs: Record<string, number | string>
  tableId?: string
  role?: 'frame' | 'felt'
  text?: string
  segments?: FloorPlanTextSegment[]
}

export interface FloorPlanFrame {
  x: number
  y: number
  width: number
  height: number
}

export const FLOOR_PLAN_VIEWBOX = { width: ${viewBox[1]}, height: ${viewBox[2]} } as const

export const FLOOR_PLAN_SHAPES: FloorPlanShape[] = ${JSON.stringify(shapes)}

export const FLOOR_PLAN_TABLE_FRAMES: Record<string, FloorPlanFrame> = ${JSON.stringify(frames)}
`
  fs.writeFileSync(OUT_PATH, content, 'utf8')
  console.log(`生成 ${OUT_PATH}：${shapes.length} 个矢量元素，${ids.length} 张球台外框`)
}

main()
