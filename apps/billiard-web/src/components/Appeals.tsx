import {Alert,Button,Drawer,Input,Popconfirm,Select,Space,Table} from 'antd'
import {useState} from 'react'
import {useQuery} from '@tanstack/react-query'
import { BusinessDate } from './BusinessDate'
import {dailyNumber,tableName,type AppealStatus,type AppealDecision} from '@star/api'
import {api} from '../api/client'
import {refundLabel} from '../counter'
import type {Access} from './Operations'

const labels={PENDING:'待处理',ACCEPTED:'已同意',REJECTED:'已驳回'}
const reasons={OVERDUE_DISPUTE:'超时异议',REFUND_NOT_RECEIVED:'未收到退款'}
export function Appeals({run,writable}:Access){
 const [day,setDay]=useState('')
 const [status,setStatus]=useState<AppealStatus|undefined>('PENDING')
 const [page,setPage]=useState(1)
 const [id,select]=useState('')
 const [note,setNote]=useState('')
 const list=useQuery({queryKey:['counter','appeals',day,status,page],refetchInterval:6000,
   queryFn:()=>api.staff.appeals({businessDayId:day||undefined,status,page,size:20})})
 const detail=useQuery({queryKey:['counter','appeal',id],enabled:!!id,refetchInterval:6000,
   queryFn:()=>api.staff.appealDetail(id)})
 const a=detail.data
 const ready=writable && !detail.error && a?.appealId===id && a?.status==='PENDING' && !!note.trim()
 async function decide(result:AppealDecision['result']){
   if(!ready)return
   if(await run(()=>api.staff.resolveAppeal(id,{result,note:note.trim()})))setNote('')
 }
 return <section className="panel ledger">
 <Space wrap>
 <BusinessDate all value={day} onChange={v=>{setDay(v);setPage(1)}}/>
 <Select style={{width:140}} allowClear placeholder="全部状态" value={status}
 options={Object.entries(labels).map(([value,label])=>({value,label}))} onChange={v=>{setStatus(v);setPage(1)}}/>
 <span>处理申诉须在岗</span></Space>
 {list.error && <Alert type="error" message={list.error.message}/>}
 <Table rowKey="appealId" scroll={{x:960}} loading={list.isPending} dataSource={list.data?.items}
 pagination={{current:page,pageSize:20,total:list.data?.total,showSizeChanger:false,onChange:setPage}}
 columns={[{title:'预约单号',render:(_,r)=>dailyNumber(r.dailyNo)},{title:'原营业日',dataIndex:'businessDate'},
 {title:'球台',render:(_,r)=>tableName(r.tableCode)},{title:'申诉原因',render:(_,r)=>reasons[r.reason]},
 {title:'押金（元）',dataIndex:'depositAmount'},{title:'处理',render:(_,r)=>labels[r.status]},
 {title:'退款',render:(_,r)=>refundLabel(r.refundStatus)},
 {title:'操作',render:(_,r)=><Button onClick={()=>{select(r.appealId);setNote('')}}>核对详情</Button>}]}/>
 <Drawer width={460} title="押金申诉" open={!!id} onClose={()=>select('')}>
 {detail.error && <Alert type="error" message={detail.error.message}/>}
 {a && <><p>预约单 {dailyNumber(a.dailyNo)}</p><p>原营业日 {a.businessDate}</p>
 <p>{tableName(a.tableCode)} · 尾号 {a.phoneLast4} · ¥{a.depositAmount}</p>
 <h3>{reasons[a.reason]} · {labels[a.status]}</h3><p>{a.description||'未填写说明'}</p>
 <p>{refundLabel(a.refundStatus)} · 仅退款成功后冲减原营业日</p>
 <p>提交 {a.createdAt}</p><p>处理人 {a.resolvedBy||'—'}　{a.resolvedAt}</p><p>处理备注 {a.resolutionNote||'—'}</p>
 {a.status==='PENDING' && <Space direction="vertical" className="full">
 <Input.TextArea disabled={!writable} placeholder="请先核实原单，填写处理备注" rows={4} value={note} onChange={e=>setNote(e.target.value)} showCount maxLength={200}/>
 <Space>{(['ACCEPTED','REJECTED'] as const).map(result=>
 <Popconfirm key={result} title={result==='ACCEPTED'?'确认同意并由后台处理原退款单？':'确认驳回？顾客将不能再次提交'} onConfirm={()=>decide(result)}>
 <Button disabled={!ready} danger={result==='REJECTED'}>{result==='ACCEPTED'?'同意申诉':'驳回申诉'}</Button>
 </Popconfirm>)}</Space></Space>}</>}
 </Drawer></section>
}
