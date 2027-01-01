import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const host='http://127.0.0.1:18080'
assert.equal((await (await fetch(host+'/actuator/health')).json()).status,'UP')
let dutyFlag=true
const user=async (role,code)=>{
 let token
 async function call(path,body,method=body?'POST':'GET',expect=200,key=crypto.randomUUID()){
  const r=await fetch(host+'/api/v1'+path,{method,headers:{'Content-Type':'application/json','Idempotency-Key':key,...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify(body)})
  const j=await r.json()
  console.log(method,path.split('?')[0].replace(/PAY[A-F0-9]+/gi,'[payment]'),r.status,j.code,j.traceId)
  if(expect==='race')return [r.status,j.code]
  assert.equal(r.status,expect); if(!dutyFlag && path.endsWith('/regular'))assert.equal(j.code,'BUSINESS_DAY_CLOSED')
  return j.data
 }
 if(role){
  const password=readFileSync('.env.local','utf8').match(new RegExp('^'+role.toUpperCase()+'_PASSWORD=(.+)$','m'))[1]
  token=(await call('/auth/login',{username:role+'01',password})).accessToken
 } else token=(await call('/auth/wx-login',{code})).accessToken
 return call
}
const b=await user('staff'), a=await user(null,'1234'), a2=await user(null,'5678'), c=await user('admin')
const current='/staff/business-days/current',closeDay='/staff/business-days/close-and-clock-out',checks={allTablesCleared:true,noTablesInUse:true,lightsOff:true}
const orders='/staff/consumptions/',book='/customer/reservations',queue='/staff/reservations/',tables=async()=> (await b('/staff/tables')).items
let [one,two,three]=(await tables()).filter(t=>['01','02','03'].includes(t.code)).sort((x,y)=>x.code.localeCompare(y.code)).map(t=>t.id)
assert.ok(three)
const regular={tableId:one},clock=body=>a('/dev/clock',body)
const duty=await b(current)
console.log('day',duty.day?.id,duty.serverTime,(await b('/auth/me')).onDuty)
if(process.argv[2]==='start'){
 assert.equal(duty.onDuty,false); dutyFlag=false
 await b(orders+'regular',regular,'POST',409)
 const day=await b('/staff/attendance/clock-in',{})
 console.log(day.id,day.businessDate)
 await b(closeDay,checks,'POST',409)
 console.log('PASS T01 opening')
}
const reserve=async (token,id=one,status=200)=>token(book,{tableId:id,expectedDepositAmount:'20.00'},'POST',status)
const pay=t=>a('/dev/payments/'+t.paymentNo+'/simulate-success',{})
const lookup=async id=>(await tables()).find(t=>t.id===id)
const path='/staff/appeals',dayId=duty.day?.id
const active=async()=> (await a(book+'/active')).booking
if(process.argv[2]==='lock'){
 for(const [f,code] of [[a,'1234'],[a2,'5678']])await f('/customer/phone/authorize',{code})
 const t=await reserve(a)
 assert.equal(t.status,'WAIT_PAY')
 assert.ok((await lookup(one)).pendingPayment)
 await reserve(a2,one,409)
 await b(orders+'regular',regular,'POST',409)
 console.log('PASS T02 lock')
}
const close=(id,amount)=>b(orders+id+'/close',{actualAmount:amount})
const summary=async()=> (await c('/admin/overview?businessDayId='+dayId)).totalActual
if(process.argv[2]==='sale'){
 const pending=await active()
 if(pending)await a('/customer/payments/'+pending.paymentNo+'/cancel',{})
 assert.equal((await lookup(one)).status,'FREE')
 const ticket=await pay(await reserve(a))
 assert.equal(ticket.status,'ACTIVE')
 const key=crypto.randomUUID(),arrival=()=>b(queue+ticket.bookingId+'/open-session',{...regular,type:'REGULAR'},'POST',200,key)
 const row=await arrival()
 assert.equal((await arrival()).consumptionOrderId,row.consumptionOrderId)
 assert.equal((await a(book+'/'+ticket.bookingId)).refundStatus,'SUCCESS')
 await b(orders+row.consumptionOrderId+'/close',{},'POST',422)
 await close(row.consumptionOrderId,'138.50')
 await close((await b(orders+'regular',regular)).id,'0.00')
 assert.equal(await summary(),'138.50')
 console.log('PASS T04 T05 normal')
}
if(process.argv[2]==='group'){
 const offer=await b('/staff/group-packages',{name:'Web H2',channel:'OTHER',minutes:60,faceAmount:'55.00'})
 const g=await b(orders+'group',{...regular,packageId:offer.id,faceAmount:'55.00'})
 assert.equal(g.actualAmount,null)
 await b('/staff/group-packages/'+offer.id,{name:'Web H2 updated',enabled:false},'PATCH')
 await b(orders+g.id+'/continuation',{continueAsRegular:true},'PATCH')
 await b('/staff/tables/'+two+'/pause',{})
 const m=await b(orders+g.id+'/transfer',{fromTableId:one,toTableId:two})
 for(const k of ['id','packageName','startedAt','plannedEndAt','faceAmount'])assert.equal(m[k],g[k])
 assert.equal(m.continueAsRegular,true)
 await close(g.id)
 await b('/staff/tables/'+two+'/resume',{})
 console.log('PASS T06',g.id)
}
const at=time=>clock({now:duty.day.businessDate+'T'+time+':00'})
const next=()=>clock({now:new Date(Date.parse(duty.day.businessDate)+86400000).toISOString().slice(0,10)+'T00:01:00'})
if(process.argv[2]==='night'){
 await at('23:50')
 const wait=await reserve(a)
 assert.equal(wait.payDeadline.slice(11,16),'23:55')
 await at('23:52')
 const paid=await pay(wait)
 assert.equal(paid.expiresAt.slice(11,16),'00:00')
 await a(book+'/'+paid.bookingId+'/cancel',{})
 await at('23:58')
 assert.equal((await reserve(a2,two)).payDeadline.slice(11,16),'00:00')
 const o=await b(orders+'regular',regular)
 await next()
 await b(closeDay,checks,'POST',409)
 await close(o.id,'0.00')
 await b(closeDay,{...checks,lightsOff:false},'POST',422)
 console.log('PASS midnight')
}
if(process.argv[2]==='settle'){
 const rows=(await b(orders.slice(0,-1)+'?size=100')).items
 const g=rows.find(x=>x.type==='GROUP')
 assert.equal(g.faceAmount,'55.00')
 await b(closeDay,checks)
 for(const actualAmount of ['38.50','39.00']){
 const saved=await c('/admin/consumptions/'+g.id+'/group-actual-amount',{actualAmount,reason:'H2 reconciliation'},'PATCH')
 assert.equal(saved.faceAmount,'55.00')
 }
 assert.equal(await summary(),'177.50')
 console.log('PASS 177.50')
 await b(orders+g.id+'/amount',{field:'faceAmount',amount:'1.00',reason:'H2'},'PATCH',409)
}
const open=()=>b('/staff/attendance/clock-in',{})
const dispute=async()=>{
 const t=await pay(await reserve(a))
 await clock({advanceSeconds:1860})
 const issue=await a(book+'/'+t.bookingId+'/appeals',{reason:'OVERDUE_DISPUTE',description:'H2 test'})
 return issue.appealId
}
const pending=async()=> (await b(path+'?status=PENDING')).items[0]
const yes={result:'ACCEPTED',note:'H2 verified'}
if(process.argv[2]==='issue'){
 const day=await open()
 const id=await dispute()
 assert.equal((await pending()).appealId,id)
 assert.equal((await c('/admin/appeals?status=PENDING')).items[0].appealId,id)
 console.log('PASS pending',day.id)
}
if(process.argv[2]==='off'){
 const item=await pending()
 assert.equal(await summary(),'20.00')
 await next()
 await b(closeDay,checks)
 await b(path+'/'+item.appealId,yes,'PATCH',409)
}
if(process.argv[2]==='resolve'){
 const item=await pending()
 assert.equal(duty.onDuty,false)
 await b(path+'/'+item.appealId,yes,'PATCH',409)
 const day=await open()
 const total=async id=>(await c('/admin/overview?businessDayId='+id)).totalActual
 const original=()=>total(item.businessDayId)
 assert.equal(await original(),'20.00')
 await a('/dev/refund-mode',{mode:'REFUNDING'})
 try{
 const detail=await b(path+'/'+item.appealId)
 assert.equal(detail.status,'PENDING')
 const result=await b(path+'/'+item.appealId,yes,'PATCH')
 assert.equal(result.refundStatus,'REFUNDING')
 assert.equal(await original(),'20.00')
 await c('/admin/appeals/'+item.appealId,yes,'PATCH',409)
 for(let n=0;n<2;n++){
 await a('/dev/refunds/'+item.bookingId+'/simulate-success',{})
 assert.equal(await original(),'0.00')
 assert.equal(await total(day.id),'0.00')
 }
 console.log('PASS cross day refund once')
 }finally{await a('/dev/refund-mode',{mode:'SUCCESS'})}
}
if(process.argv[2]==='reject'){
 const id=await dispute()
 const x=await b(path+'/'+id,{result:'REJECTED',note:'H2 reviewed'},'PATCH')
 await a(book+'/'+x.bookingId+'/appeals',{reason:'OVERDUE_DISPUTE'},'POST',409)
 console.log('PASS reject')
}
if(process.argv[2]==='race'){
 const id=await dispute()
 const result=await Promise.all([b(path+'/'+id,yes,'PATCH','race'),c('/admin/appeals/'+id,{result:'REJECTED',note:'review'},'PATCH','race')])
 assert.deepEqual(result.sort(),[[200,'OK'],[409,'APPEAL_ALREADY_RESOLVED']])
 console.log('PASS race')
}
if(process.argv[2]==='ui'){
 const id=await dispute()
 assert.equal((await pending()).appealId,id)
 console.log('PENDING',id)
}
