import {Button, Form, Input, InputNumber, Modal, Select, Space, Switch, Table, Popconfirm, Alert} from 'antd'
import {useState} from 'react'
import {useQuery} from '@tanstack/react-query'
import {dailyNumber,channelLabels, tableName, type Table as Ball, type Offer, type OfferInput, type Order} from '@star/api'
import {api} from '../api/client'
import {money} from '../counter'
import type {Run} from './ShiftControls'
export type Access = {run:Run; writable:boolean}
const staff=api.staff
export function Move({order,tables,run,writable,finish,expired}:Access & {order:Order;tables:Ball[];finish:()=>void;expired:boolean}){
 const [id,set]=useState<string>()
 const ready=(t:Ball)=>t.enabled && !t.pendingPayment && t.status==='FREE' && t.id!==order.tableId
   && t.code!=='MJ' && (!order.applicableType || order.applicableType===t.type)
 const target=tables.find(t=>t.id===id && ready(t))
 const enabled=writable && !expired
 return <Space direction="vertical">
   <div>消费单 {dailyNumber(order.dailyNo)} {order.packageName} {order.sourceGroupId && ' · 团购转常规'}</div>
   {tables.some(t=>t.id===order.tableId && t.code!=='MJ') && <Space><Select style={{width:225}} placeholder="选择空闲球台" notFoundContent="暂无可换入的球台" value={target?.id} onChange={set}
     options={tables.filter(ready).map(t=>({label:tableName(t.code)+" · "+t.type,value:t.id}))}/>
   <Popconfirm title={'保留原单并换到'+(target?tableName(target.code):'目标台')+'？'}
     onConfirm={async()=>{if(enabled && target && ready(target) && await run(()=>staff.transfer(order.id,order.tableId,target.id)))finish()}}>
     <Button disabled={!enabled||!target||!ready(target)}>换台</Button></Popconfirm></Space>}
   {order.type==='GROUP' && <Popconfirm title="提前关台会取消接续，确认变更？"
     onConfirm={async()=>{if(enabled) await run(()=>staff.setContinuation(order.id,!order.continueAsRegular))}}>
     <Button disabled={!enabled}>{order.continueAsRegular?'取消到期转常规':'到期转常规'}</Button></Popconfirm>}
 </Space>
}
export function Packages({writable,run,tables}:Access & {tables:Ball[]}){
 const q=useQuery({queryKey:['counter','packages'],queryFn:staff.allPackages,refetchInterval:8000})
 const [edit,set]=useState<Offer|null>()
 const [form]=Form.useForm<OfferInput>()
 const open=(o:Offer|null)=>{set(o);form.resetFields();form.setFieldsValue(o?{...o,applicableType:o.applicableType??undefined,channel:o.channel as OfferInput['channel']}:{enabled:true,channel:'OTHER'})}
 return <section className="panel ledger">
 <Button type="primary" disabled={!writable} onClick={()=>open(null)}>新增团购套餐</Button>
 <p>请在美团或抖音核对券面时段、新客及预约条件。修改套餐仅影响新单。</p>
 {q.error && <Alert type="error" message={q.error.message}/>}
 <Table rowKey="id" pagination={{defaultPageSize:20,showSizeChanger:true}} dataSource={q.data} loading={q.isPending} columns={[
 {title:'名称',dataIndex:'name'},{title:'渠道',filters:['MEITUAN','DOUYIN','OTHER'].map(value=>({text:channelLabels[value],value})),
  onFilter:(value,o)=>o.channel===value,render:(_,o)=>channelLabels[o.channel]??o.channel},{title:'适用台型',render:(_,o)=>o.applicableType||'通用（旧套餐）'},{title:'时长（分钟）',dataIndex:'minutes'},
 {title:'表面金额（元）',dataIndex:'faceAmount'},{title:'状态',render:(_,o)=>o.enabled?'启用':'停用'},
 {title:'操作',width:204,render:(_,o)=><Space>
   <Button disabled={!writable||q.isError} onClick={()=>open(o)}>编辑及启停</Button>
   <Popconfirm title="确认删除团购套餐？" placement="topRight"
     description={<div style={{maxWidth:280,overflowWrap:'anywhere'}}>
       <strong>{channelLabels[o.channel]??o.channel} · {o.name}</strong>
       <div>删除后无法在页面恢复。正在计时的订单和历史账目不受影响。</div>
     </div>}
     disabled={!writable||q.isError} okText="确认删除" cancelText="取消" okButtonProps={{danger:true,disabled:!writable||q.isError}}
     onConfirm={async()=>{if(writable && !q.isError) await run(()=>staff.deletePackage(o.id))}}>
     <Button danger disabled={!writable||q.isError}>删除</Button>
   </Popconfirm>
 </Space>}]}/>
 <Modal forceRender title="团购套餐" open={edit!==undefined} onCancel={()=>set(undefined)} okButtonProps={{disabled:!writable}} onOk={()=>form.submit()}>
 <Form form={form} layout="vertical" onFinish={async v=>{
 const input={...v,name:v.name.trim(),faceAmount:money(v.faceAmount)!}
 const changes=Object.fromEntries(Object.entries(input).filter(([k,x])=>x!==undefined && x!==edit?.[k as keyof Offer]))
 if(writable && await run(()=>edit?staff.editPackage(edit.id,changes):staff.createPackage(input)))set(undefined)
 }}>
 <Form.Item label="套餐名称" name="name" rules={[{required:true,whitespace:true,max:64}]}><Input/></Form.Item>
 <Form.Item label="渠道" name="channel" rules={[{required:true}]}><Select options={['MEITUAN','DOUYIN','OTHER'].map(value=>({value,label:channelLabels[value]}))}/></Form.Item>
 <Form.Item label="适用台型" name="applicableType" rules={[{required:!edit || !!edit.applicableType,message:'请选择适用台型'}]}>
   <Select placeholder={edit?'通用（旧套餐）':'选择台型或麻将室'} options={[...new Set(tables.map(t=>t.type))].map(value=>({value}))}/>
 </Form.Item>
 <Form.Item label="时长（分钟）"  name="minutes" rules={[{type:'integer',min:1,required:true}]}><InputNumber/></Form.Item>
 <Form.Item label="表面金额（元）" name="faceAmount" rules={[{validator:(_,v)=>money(v??'')?Promise.resolve():Promise.reject('请填写有效金额')}]}><Input/></Form.Item>
 <Form.Item label="启用" name="enabled" valuePropName="checked"><Switch/></Form.Item>
 </Form></Modal></section>
}
