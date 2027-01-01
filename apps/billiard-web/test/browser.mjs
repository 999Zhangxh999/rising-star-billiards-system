// H2 only. Pass a local playwright-core directory. Uses only local test credentials.
import {readFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import {resolve} from 'node:path'
import assert from 'node:assert/strict'
const {chromium}=createRequire(import.meta.url)(resolve(process.argv[2]))
const browser=await chromium.launch({channel:'msedge',headless:true})
const page=await browser.newPage({viewport:{width:1440,height:960}})
page.setDefaultTimeout(12000)
try {
 await page.goto('http://localhost:5173/login')
 await page.getByText('进入工作台').waitFor()
 console.log('PASS login page')
 const password=readFileSync('.env.local','utf8').match(/^STAFF_PASSWORD=(.+)$/m)[1]
 await page.locator('#password').fill(password)
 await page.getByText('进入工作台').click()
 await page.locator('.floor-target[data-id]').first().waitFor({timeout:25000})
 const mask=[page.locator('.topbar .ant-space'),page.locator('.queue-panel article')]
 if(!process.argv[3]) await page.screenshot({path:'apps/billiard-web/test/map.png',fullPage:true,mask,maskColor:'#e0ebe6'})
 const ids=new Set()
 for(let n=1;n<=11;n++){
  const code=String(n).padStart(2,'0')
  const t=page.locator('.floor-target[aria-label^="'+code+' "]')
  ids.add(await t.getAttribute('data-id'))
  await t.click()
  await page.locator('.ant-drawer-title').getByText(code+' 号台').or(page.locator('.ant-drawer-title').filter({hasText:code})).first().waitFor()
  await page.locator('.ant-drawer-close:visible').click()
  await page.locator('.ant-drawer-content').waitFor({state:'hidden'})
 }
 assert.equal(ids.size,11)
 assert.ok(!ids.has(null))
 for(const label of ['团购套餐','押金申诉']){
  const response=page.waitForResponse(r=>r.url().includes(label==='团购套餐'?'/staff/group-packages':'/staff/appeals'))
  await page.getByRole('tab',{name:label}).click()
  assert.equal((await response).status(),200)
  console.log('PASS',label)
 }
 if(process.argv[3]){
   const id=process.argv[3]
   await page.locator('tr').filter({hasText:id}).getByText('核对详情').click()
   const accept=page.getByText('同意申诉',{exact:true})
   assert.ok(await accept.isDisabled())
   await page.locator('.ant-drawer textarea').fill('H2 人工核实')
   await accept.click()
   const reply=page.waitForResponse(r=>r.url().endsWith('/staff/appeals/'+id)&&r.request().method()==='PATCH')
   await page.locator('.ant-popconfirm .ant-btn-primary').click()
   const body=await (await reply).json()
   assert.equal(body.data.appealId,id)
   assert.equal(body.data.status,'ACCEPTED')
   console.log('PASS approval',body.code,body.traceId)
   await page.locator('.ant-drawer-close:visible').click()
 }
 await page.getByRole('tab',{name:'球房总览'}).click()
 await page.context().setOffline(true)
 await page.getByText(/暂停操作/).waitFor()
 await page.context().setOffline(false)
 await page.getByText('实时连接').waitFor()
 console.log('PASS map and reconnect')
} finally {await browser.close()}
