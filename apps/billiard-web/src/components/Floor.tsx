import type { Table } from '@star/api'
import floor from '../assets/floor.svg'
import { plotCode, tableLabels } from '../counter'

// Bounds are the first rectangle inside each original SVG table-node, in its 1640×1640 viewBox.
const bounds = {
  MJ: [119,120,165,166], '01': [923.4, 355.4, 137.2, 252.4], '02': [609.8, 355.4, 137.2, 252.4],
  '03': [277, 355.4, 137.2, 252.4], '04': [249.8, 726.6, 191.6, 111.6],
  '05': [249.8, 1021, 191.6, 111.6], '06': [622.6, 726.6, 111.6, 191.6],
  '07': [936.2, 726.6, 111.6, 191.6], '08': [1249.8, 726.6, 111.6, 191.6],
  '09': [1249.8, 1021, 111.6, 191.6], '10': [936.2, 1021, 111.6, 191.6],
  '11': [622.6, 1021, 111.6, 191.6],
} as const

export function Floor({ tables, select }: { tables: Table[]; select: (id: string) => void }) {
  const lookup = new Map<string, Table[]>()
  for (const table of tables) {
    const code = table.code === 'MJ' ? 'MJ' : plotCode(table.code)
    lookup.set(code, [...(lookup.get(code) ?? []), table])
  }
  const mapped = new Set<string>()
  const nodes = Object.entries(bounds).map(([code, [x, y, w, h]]) => {
    const matches = lookup.get(code)
    const table = matches?.length === 1 ? matches[0] : undefined
    const state = table?.pendingPayment ? '待支付锁台' : table ? tableLabels[table.status] : '未匹配'
    if (table) mapped.add(table.id)
    return <button type='button' key={code} data-id={table?.id} data-state={table?.pendingPayment ? 'PENDING' : table?.status}
      aria-label={(code === 'MJ' ? '麻将室' : code + ' 号台') + ' · ' + state} disabled={!table}
      className='floor-target' onClick={() => table && select(table.id)}
      style={{ left: x/16.4+'%', top: y/16.4+'%', width: w/16.4+'%', height: h/16.4+'%' }}>
      <span>{state}{table?.reservationPaused && <i>暂停预约</i>}</span>
    </button>
  })
  const extra = tables.filter(t => !mapped.has(t.id))
  return <section className='panel map-panel'>
    <div className='panel-head'><div><h2>球房平面图</h2><p>选择球台查看详情 · 示意图</p></div><strong>{tables.length} 张台</strong></div>
    <div className='legend'>{Object.entries(tableLabels).map(([key, value]) =>
      <span key={key} data-state={key}>{value}</span>)}<span data-state='PENDING'>待支付锁台</span><span className='paused-key'>暂停预约</span></div>
    <div className='floor'><img src={floor} alt='球房入口、通道、吧台和 01 到 11 号球台平面示意' />{nodes}</div>
    {!!extra.length && <div className='extra-tables'><h3>未匹配图纸位置</h3>
      {extra.map(t => <button key={t.id} type='button' data-id={t.id} onClick={() => select(t.id)}>
        {t.code} · {t.type} · {tableLabels[t.status]}</button>)}</div>}
  </section>
}
