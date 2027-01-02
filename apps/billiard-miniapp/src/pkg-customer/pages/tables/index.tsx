import { useRef, useState } from 'react'
import { Button, Input, Text, View } from '@tarojs/components'
import Taro, { useDidHide, useDidShow, useUnload } from '@tarojs/taro'
import { dailyNumber, tableName, type Ticket, type TableMap, type CustomerProfile, type MapTable, type Page, type AppealReason } from '@star/api'
import { api, report } from '../../../services/request'
import './index.css'

const customer = api.customer
const reasonLabels = { OVERDUE_DISPUTE:'超时扣款异议', REFUND_NOT_RECEIVED:'未收到押金退款' }
const date = (s?:string|null) => s?.slice(0,16).replace('T',' ') || '—'
const live = (t?:Ticket) => t?.status==='WAIT_PAY' || t?.status==='ACTIVE'
function countdown(s:number) {
  return String(Math.floor(s/60)).padStart(2,'0')+' : '+String(s%60).padStart(2,'0')
}

function Plan({tables,select,selected}:{tables:MapTable[];select:(t:MapTable)=>void;selected?:string}) {
  const layout:{x:number;y:number}[]=[]
  const others:MapTable[]=[]
  function tile(t:MapTable,point?:{x:number;y:number}) {
    const free=t.state==='FREE'
    const paused=t.state==='CLOSED'||t.state==='PAUSED'
    return <View key={t.id} className={'guest-tile '+(paused?'off':free?'free':'taken')+(selected===t.id?' chosen':'')}
      style={point?{left:point.x+'%',top:point.y+'%'}:{}} onClick={()=>select(t)}>
      <View>{t.code==='MJ'?'麻将室':t.code}</View>
      <Text>{t.pendingPayment?'待支付':free?'可预约':paused?'暂停中':t.state==='HELD'?'已保留':'已占用'}</Text>
    </View>
  }
  return <View>
    <View className="guest-plan">
      <View className="guest-bar">吧　台</View><Text className="guest-door">入口 ←</Text>
      {tables.map(t=>{
        const x=t.code==='MJ'?Number(t.mapX):Math.min(87,Math.max(13,13+(t.mapX-21)*1.26))
        const y=Math.min(87,Math.max(12,12+(t.mapY-12.49)*1.36))
        if ((x>54&&y<22)||(x>78&&y<43)||layout.some(s=>Math.abs(s.x-x)<21&&Math.abs(s.y-y)<19)) {
          others.push(t)
          return null
        }
        layout.push({x,y})
        return tile(t,{x,y})
      })}
    </View>
    {others.length>0 && <View className="guest-more">{others.map(t=>tile(t))}</View>}
  </View>
}

export default function Tables() {
  const [board,setBoard] = useState<TableMap>()
  const [profile,setProfile] = useState<CustomerProfile>()
  const [ticket,setTicket] = useState<Ticket>()
  const [history,setHistory] = useState<Page<Ticket>>()
  const [page,setPage] = useState(0)
  const [selected,setSelected] = useState<string>()
  const [name,setName] = useState<string>()
  const [busy,setBusy] = useState(false)
  const [stale,setStale] = useState(true)
  const [elapsed,setElapsed] = useState(0)
  const [note,setNote] = useState('')
  const focus = useRef<string>()
  const historyPage = useRef(0)
  const sync = useRef(0)
  const saving = useRef(false)
  const visible = useRef(false)
  const anchor = useRef(Date.now())
  const timer = useRef<ReturnType<typeof setInterval>>()

  async function reload(quiet=false) {
    if (!visible.current) return
    const revision=++sync.current
    const p=historyPage.current
    try {
      const [map,me,current,records]=await Promise.all([
        customer.map(), customer.me(), p?undefined:customer.active(), p?customer.history({page:p,size:8}):undefined,
      ])
      if (revision!==sync.current) return
      const id=focus.current
      // Always restore the live server ticket first. Keep the last terminal receipt visible until dismissed.
      const next = p ? (id?await customer.detail(id):undefined)
        : current?.booking ?? (id?await customer.detail(id):undefined)
      if (revision!==sync.current) return
      focus.current=next?.bookingId
      anchor.current=Date.now()
      setElapsed(0)
      setBoard(map);setProfile(me.user);setTicket(next);setHistory(records)
      setStale(false)
      if (next) setSelected(undefined)
    } catch (e) {
      if (revision!==sync.current) return
      setStale(true)
      if (!quiet) report(e)
    }
  }
  function stop() {visible.current=false; ++sync.current; clearInterval(timer.current)}
  useDidShow(()=>{
    stop()
    visible.current=true
    setStale(true)
    void reload()
    let ticks=0
    timer.current=setInterval(()=>{
      setElapsed(Math.max(0,Math.floor((Date.now()-anchor.current)/1000)))
      if (++ticks%5===0 && !saving.current) void reload(true)
    },1000)
  })
  useDidHide(stop)
  useUnload(stop)
  function go(p:number,id?:string) {
    if (saving.current) return
    historyPage.current=p;focus.current=id
    setSelected(undefined);setTicket(undefined);setHistory(undefined);setPage(p);setNote('');setStale(true)
    void reload()
  }
  async function run(action:()=>Promise<unknown>,question?:string) {
    if (saving.current||stale) return
    saving.current=true;setBusy(true);++sync.current
    try {
      if (question && !(await Taro.showModal({title:question,confirmText:'确定',cancelText:'返回'})).confirm) return
      const receipt=await action()
      if (receipt && typeof receipt==='object' && 'bookingId' in receipt) focus.current=String(receipt.bookingId)
      setNote('')
    } catch (e) {report(e)}
    finally {await reload(true); saving.current=false;setBusy(false)}
  }
  const selectedTable=board?.tables.find(t=>t.id===selected)
  const seconds=Math.max(0,(ticket?.payRemainingSeconds??ticket?.remainingSeconds??0)-elapsed)
  const disabled=busy||stale
  const appeal=(t:Ticket,reason:AppealReason)=>run(()=>customer.appeal(t.bookingId,{reason,description:note.trim()||undefined}),'提交'+reasonLabels[reason]+'？')
  const select=(t:MapTable)=>{
    if (busy) return
    if (board?.myActive || live(ticket)) {go(0);return}
    if (board && !board.accepting) {
      void Taro.showModal({title:'暂不可预约',content:board.store.bookingHint,showCancel:false,confirmText:'我知道了'})
      return
    }
    focus.current=undefined;setTicket(undefined);setSelected(t.id)
  }
  return <View className="guest">
    <View className="guest-head">
      <Text className="guest-mark">{board?.store.name || '明日之星台球俱乐部'}</Text>
      <View className="row"><Text className="guest-title">{page?'我的预约':ticket?'预约票根':'选台预约'}</Text>
        <View className="guest-tab" onClick={()=>go(page?0:1)}>{page?'返回选台':'我的预约'}　›</View></View>
      <View className="row"><Text>{board?.accepting?'今日开放预约':'暂未开放预约'}</Text>
        <Text>预约押金 ¥{board?.store.depositAmount??'—'}</Text></View>
    </View>
    <View className="guest-body">
      {stale && <View className="alert" onClick={()=>void reload()}>正在核对服务器状态，点击重试</View>}
      {ticket && <View className="surface guest-ticket">
        <View className="row"><Text className="guest-strong">{tableName(ticket.tableCode)}</Text><Text>{ticket.statusText}</Text></View>
        <View>{ticket.typeLabel} · {ticket.name || '顾客'} · 尾号 {ticket.phoneLast4}</View>
        {live(ticket) && <View className="guest-clock">
          <View>{ticket.status==='WAIT_PAY'?'支付剩余时间':'到店剩余时间'}</View>
          <View className="amount">{seconds?countdown(seconds):'正在核对'}</View>
          <View>截止 {date(ticket.status==='WAIT_PAY'?ticket.payDeadline:ticket.expiresAt)}</View>
        </View>}
        <View className="row"><Text>押金 ¥{ticket.depositAmount}</Text><Text>{ticket.depositStateText}</Text></View>
        <View className="note">预约单 {dailyNumber(ticket.dailyNo)} · {date(ticket.createdAt)}</View>
        {ticket.canPay && ticket.paymentNo && <View>
          <Button disabled={disabled||!seconds} onClick={()=>void run(()=>customer.simulate(ticket.paymentNo!))}>模拟支付 ¥{ticket.depositAmount}</Button>
          <Button className="secondary" disabled={disabled} onClick={()=>void run(()=>customer.cancelPayment(ticket.paymentNo!),'放弃支付并释放场地？')}>取消支付</Button>
        </View>}
        {ticket.canCancel && <View>
          <View className="note">到店请向吧台报手机号后四位，开台后押金原路退回。</View>
          <Button className="secondary" disabled={disabled||!seconds} onClick={()=>void run(()=>customer.cancel(ticket.bookingId),'取消预约并原路退还全部押金？')}>取消预约并退款</Button>
        </View>}
        {ticket.appeal && <View className="guest-clock">{ticket.appeal.reasonText} · {ticket.appeal.statusText}
          <View>{ticket.appeal.resolutionNote}</View></View>}
        {ticket.canAppeal && <View>
          <Input placeholder="补充申诉说明（选填）" value={note} maxlength={200} onInput={e=>setNote(e.detail.value)}/>
          {ticket.appealReasons.map(r=><Button key={r} disabled={disabled} onClick={()=>void appeal(ticket,r)}>{reasonLabels[r]}</Button>)}
        </View>}
        {(page>0||!live(ticket)) && <Button className="secondary" disabled={busy} onClick={()=>go(page)}>{page?'返回记录':'继续选台'}</Button>}
      </View>}
      {!!page && !ticket && history && <View>
        {!history.total && <View className="surface">还没有预约记录</View>}
        {history.items.map(t=><View className="surface" key={t.bookingId} onClick={()=>go(page,t.bookingId)}>
          <View className="row"><Text className="guest-strong">{tableName(t.tableCode)}</Text><Text>{t.statusText}　›</Text></View>
          <View className="note">预约单 {dailyNumber(t.dailyNo)} · {date(t.createdAt)} · ¥{t.depositAmount} · {t.depositStateText}</View>
        </View>)}
        <View className="row"><Button disabled={page<=1} onClick={()=>go(page-1)}>上一页</Button><Text>第 {page} 页</Text>
          <Button disabled={page*history.size>=history.total} onClick={()=>go(page+1)}>下一页</Button></View>
      </View>}
      {!page && board && !ticket && <View>
        <View className="guest-caption">
          <Text>{board.tables.filter(t=>t.canReserve).length} 处可预约</Text>
          <Text>共 {board.tables.length} 处场地</Text>
        </View>
        {!board.accepting && <View className="note">{board.store.bookingHint}</View>}
        <Plan tables={board.tables} select={select} selected={selected}/>
        <View className="guest-key"><Text>● 可预约</Text><Text className="guest-busy">● 已占用</Text><Text className="guest-pause">● 暂停中</Text></View>
        {selectedTable && <View className="surface">
          <View className="row"><Text className="guest-strong">{tableName(selectedTable.code)}</Text><Text>{selectedTable.typeLabel}</Text></View>
          <View>{selectedTable.stateText} · {profile?.phoneLast4 ? '手机尾号 '+profile.phoneLast4 : '未授权手机号'}</View>
          {selectedTable.action==='AUTHORIZE_PHONE' && profile && <Button disabled={disabled}
            onClick={()=>void run(()=>customer.authorizePhone(profile.code),'授权使用联调手机号？')}>授权模拟手机号</Button>}
          {selectedTable.canReserve && <View>
            <Input placeholder="预约称呼（选填）" value={name??profile?.nickname??''} maxlength={32} onInput={e=>setName(e.detail.value)}/>
            <Button disabled={disabled} onClick={()=>void run(()=>customer.reserve(selectedTable.id,(name??profile?.nickname)?.trim()||undefined,board.store.depositAmount))}>
              预约并支付押金 ¥{board.store.depositAmount}</Button>
          </View>}
        </View>}
        <View className="note">选中场地查看详情。付款后最多保留 {board.store.holdMinutes} 分钟，最晚至当日 24:00。按时到店或有效期内取消可全额退押金，超时未到将扣留押金。</View>
      </View>}
      <View className="guest-foot">内部联调 · 支付和退款均为模拟操作</View>
    </View>
  </View>
}
