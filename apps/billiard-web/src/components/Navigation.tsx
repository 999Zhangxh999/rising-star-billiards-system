import { environmentLabel } from '../environment'
export const menu = [
  ['floor','营业情况','M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z'],
  ['queue','预约列表','M3 6h18v15H3z M3 10h18 M8 3v5 M16 3v5 M8 15h3 M14 15h2'],
  ['packages','团购套餐','M3 5h18v5a2 2 0 0 0 0 4v5H3v-5a2 2 0 0 0 0-4z M14 6v2m0 3v2m0 3v2'],
  ['orders','消费单','M5 3h14v18l-3-2-4 2-4-2-3 2z M9 8h6 M9 12h6'],
  ['deposits','押金记录','M3 7h17v13H3z M3 7l14-4v4 M21 12h-6v4h6z'],
  ['appeals','押金申诉','M3 4h18v13H9l-6 4z M12 8v3m0 2v.3'],
  ['settings','设置','M3 6h9m4 0h5M3 12h3m4 0h11M3 18h10m4 0h4 M12 4h4v4h-4z M6 10h4v4H6z M13 16h4v4h-4z'],
]
export function Navigation({tab,onChange,count}:{tab:string;onChange:(id:string)=>void;count:number}) {
  return <aside className="rail">
    <div className="brand"><span>8</span><div>明日之星<small>台球俱乐部</small></div></div>
    <nav>{menu.map(([key,title,path])=><button key={key} aria-current={tab===key?'page':undefined} onClick={()=>onChange(key)}>
      <svg width="19" height="19" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.65" fill="none" strokeLinejoin="round" strokeLinecap="round"><path d={path}/></svg>
      {title}{key==='queue'&&count>0&&<b>{count}</b>}
    </button>)}</nav>
    <div className="rail-footer">吧台工作台<small>{environmentLabel}</small></div>
  </aside>
}
