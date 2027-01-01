import { tableName, type Table, type Order } from '@star/api'
import { clockLabel } from '../counter'

const legend = [['free','空闲'],['using','使用中'],['reserved','预约保留中'],['paused','暂停使用']]
function phase(t:Table) {
  if (t.status === 'DISABLED') return 3
  if (t.status === 'RESERVED' || t.pendingPayment) return 2
  return t.status === 'FREE' ? 0 : 1
}

export function Floor({tables,select,orders,now}:{
  tables:Table[]; select:(id:string)=>void; orders:Order[]; now:number
}) {
  const placed:{x:number;y:number}[]=[]
  const extra:Table[]=[]
  function tile(t:Table,position?:{x:number;y:number}) {
    const [tone,title]=legend[phase(t)]
    const status=t.pendingPayment?'待支付':!t.enabled?'已停用':title
    const o=orders.find(order=>order.id===t.refId && order.status==='IN_USE' && order.tableId===t.id)
    const time=o && Number.isFinite(now) && (o.plannedEndAt
      ? '剩 '+clockLabel(Math.ceil((Date.parse(o.plannedEndAt)-now)/1000))
      : clockLabel((now-Date.parse(o.startedAt))/1000))
    const mj=t.code==='MJ'
    const vertical=!mj && !/^0?[45]$/.test(t.code)
    return <button key={t.id} className={'station '+tone+(mj?' mj':vertical?' vertical':' horizontal')} data-code={t.code}
      aria-label={tableName(t.code)+' '+status} onClick={()=>select(t.id)}
      style={position?{left:position.x+'%',top:position.y+'%'}:undefined}>
      <span className="felt"><span>{mj?'🀄':t.code}</span></span>
      <span className="unit"><b>{mj?'麻将室':tableName(t.code)}{t.reservationPaused && <i title="线上预约已暂停">线下</i>}</b>
        <em>{status}</em>{time && <small>{time}</small>}
      </span>
    </button>
  }
  return <section className="plan">
    <div className="legend">{legend.map(([tone,label],i)=>
      <div key={tone} className={tone}><i/>{label}<b>{tables.filter(t=>phase(t)===i).length}</b></div>)}</div>
    <div className="room">
      <div className="bar">吧 台</div><div className="door">入口　←</div>
      {tables.map(t=>{
        const x=t.code==='MJ'?Number(t.mapX):Math.max(12,Math.min(88,12+(Number(t.mapX)-21)*1.3))
        const y=Math.max(11,Math.min(88,11+(Number(t.mapY)-12.49)*1.39))
        // Keep a second control accessible if custom positions overlap the room or each other.
        if ((x>50&&y<20)||(x>78&&y<43)||placed.some(p=>Math.abs(p.x-x)<21 && Math.abs(p.y-y)<18)) {
          extra.push(t)
          return null
        }
        placed.push({x,y})
        return tile(t,{x,y})
      })}
    </div>
    {!!extra.length && <div className="overflow-stations">{extra.map(t=>tile(t))}</div>}
  </section>
}
