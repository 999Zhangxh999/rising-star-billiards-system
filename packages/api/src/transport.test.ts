import { dailyNumber } from './models'
import { describe, expect, it } from 'vitest'
import { createApi, tableName, type Envelope, type Request, type Session } from './index'

const session: Session = { accessToken: 'new', refreshToken: null, user: { id: 'staff01', role: 'STAFF' } }
const response = (code: string, data: unknown = null): Envelope => ({ code, data, traceId: 'test', message: code })

function harness(reply: (req: Request) => Envelope) {
  const requests: Request[] = []
  let saved: Session | null = { ...session, accessToken: 'old' }
  const api = createApi({
    load: () => saved,
    save: value => { saved = value },
    async send(req) {
      requests.push(req)
      return reply(req)
    },
  })
  return { api, requests }
}

describe('shared transport', () => {
  it('uses the shared booking route and confirmed price for the mahjong room', async () => {
    const { api, requests } = harness(() => response('OK'))
    await api.customer.reserve('MJ', '阿明', '35.50')
    expect(requests[0].body).toEqual({ tableId: 'MJ', name: '阿明', expectedDepositAmount: '35.50' })
    expect(requests[0].path).toBe('/api/v1/customer/reservations')
    expect(tableName('MJ')).toBe('麻将室')
    expect(tableName('01')).toBe('01 号台')
  })

  it('retains the original key when retrying an expired session', async () => {
    const { api, requests } = harness(req => req.path.endsWith('refresh') ? response('OK', session)
      : req.headers.Authorization === 'Bearer old' ? response('AUTH_TOKEN_EXPIRED') : response('OK'))
    await api.staff.regular('2')
    expect(requests).toHaveLength(3)
    expect(requests[0].body).toEqual({ tableId: '2' })
    expect(requests[2].headers['Idempotency-Key']).toBe(requests[0].headers['Idempotency-Key'])
    expect(requests[2].headers.Authorization).toBe('Bearer new')
  })

  it('does not retry occupancy conflicts', async () => {
    const { api, requests } = harness(() => response('TABLE_NOT_AVAILABLE'))
    await expect(api.customer.reserve('3')).rejects.toThrow('TABLE_NOT_AVAILABLE')
    expect(requests).toHaveLength(1)
  })

  it('distinguishes a zero receipt from a missing amount', async () => {
    const { api, requests } = harness(() => response('OK'))
    await api.staff.close('order', '0.00')
    expect(requests[0].body).toEqual({ actualAmount: '0.00' })
    expect(requests[0].headers['Idempotency-Key']).toMatch(/^[a-f0-9-]{36}$/)
  })
})

describe('admin contracts', () => {
  it('reads business days, reports, attendance and audit without a write key', async () => {
    const { api, requests } = harness(() => response('OK'))
    await api.admin.days({ page: 2, size: 10 })
    await api.admin.breakdown('channels', 'd 1')
    await api.admin.breakdown('tables')
    await api.admin.attendance('d1')
    await api.admin.corrections({ businessDayId: 'd1', targetId: 'a' })
    expect(requests.map(r => r.path)).toEqual([
      '/api/v1/admin/business-days?page=2&size=10',
      '/api/v1/admin/reports/channels?businessDayId=d%201',
      '/api/v1/admin/reports/tables',
      '/api/v1/admin/attendance?businessDayId=d1',
      '/api/v1/admin/corrections?businessDayId=d1&targetId=a',
    ])
    for (const r of requests) {
      expect(r.method).toBe('GET')
      expect(r.headers['Idempotency-Key']).toBeUndefined()
    }
  })

  it('sends only the requested switch and preserves explicit retry keys', async () => {
    const { api, requests } = harness(() => response('OK'))
    const table = { code: '12', type: '金腿', mapX: 10, mapY: 15 }
    const correction = {
      businessDayId: 'd', targetId: 'o', field: 'actualAmount' as const,
      expectedAmount: '90.00', amount: '80.00', reason: '核对小票',
    }
    const key = '55aa7733-0000-4000-8000-111111111111'
    await api.admin.createTable(table)
    await api.admin.setTableEnabled('t', false)
    await api.admin.setReservationPaused('t', true)
    await api.admin.actual('o', '0.00', '确认到账', key)
    await api.admin.correct(correction)
    await api.admin.correct(correction, requests[4].headers['Idempotency-Key'])
    expect(requests.slice(0, 5).map(r => [r.method, r.path, r.body])).toEqual([
      ['POST', '/api/v1/admin/tables', table],
      ['PATCH', '/api/v1/admin/tables/t', { enabled: false }],
      ['PATCH', '/api/v1/admin/tables/t', { reservationPaused: true }],
      ['PATCH', '/api/v1/admin/consumptions/o/group-actual-amount', { actualAmount: '0.00', reason: '确认到账' }],
      ['POST', '/api/v1/admin/corrections', correction],
    ])
    expect(requests[3].headers['Idempotency-Key']).toBe(key)
    expect(requests[5].headers['Idempotency-Key']).toBe(requests[4].headers['Idempotency-Key'])
    expect(new Set(requests.map(r => r.headers['Idempotency-Key'])).size).toBe(5)
  })
})

describe('staff session operations', () => {
  it('deletes a package without a body and keeps the retry key', async () => {
    const { api, requests } = harness(() => response('OK'))
    const key = '11111111-2222-4333-8444-555555555555'
    await api.staff.deletePackage('mt3', key)
    expect(requests[0]).toMatchObject({ method: 'DELETE', path: '/api/v1/staff/group-packages/mt3',
      body: undefined, headers: { 'Idempotency-Key': key } })
  })

  it('uses the consumption ID, explicit switches and retry keys', async () => {
    const { api, requests } = harness(() => response('OK'))
    const key = '11111111-2222-4333-8444-555555555555'
    const offer = { applicableType: '星牌斯诺克', name: '一小时', channel: 'MEITUAN' as const, minutes: 60, faceAmount: '30.00' }
    await api.staff.packages()
    await api.staff.allPackages()
    await api.staff.createPackage(offer)
    await api.staff.editPackage('mt3', { enabled: false })
    await api.staff.transfer('order', '1', '2', key)
    await api.staff.setContinuation('order', false)
    expect(requests.map(r => [r.method, r.path, r.body])).toEqual([
      ['GET', '/api/v1/staff/group-packages', undefined],
      ['GET', '/api/v1/staff/group-packages?includeDisabled=true', undefined],
      ['POST', '/api/v1/staff/group-packages', offer],
      ['PATCH', '/api/v1/staff/group-packages/mt3', { enabled: false }],
      ['POST', '/api/v1/staff/consumptions/order/transfer', { fromTableId: '1', toTableId: '2' }],
      ['PATCH', '/api/v1/staff/consumptions/order/continuation', { continueAsRegular: false }],
    ])
    expect(requests[4].headers['Idempotency-Key']).toBe(key)
  })
})

it('isolates appeal routes by role and sends explicit day, filters and retry keys', async () => {
  const { api, requests } = harness(() => response('OK'))
  const key = '11001100-2222-4333-8444-555555555555'
  await api.admin.bookings({ businessDayId: 'd 1', status: 'PAY_CLOSED', page: 2 })
  await api.staff.appeals({ status: 'PENDING' })
  await api.admin.appealDetail('a')
  await api.staff.resolveAppeal('a', { result: 'ACCEPTED', note: '已核对' }, key)
  await api.customer.appeal('b', { reason: 'OVERDUE_DISPUTE' })
  await api.customer.cancelPayment('PAY01')
  expect(requests.map(r => r.path)).toEqual([
    '/api/v1/admin/reservations?businessDayId=d%201&status=PAY_CLOSED&page=2',
    '/api/v1/staff/appeals?status=PENDING', '/api/v1/admin/appeals/a',
    '/api/v1/staff/appeals/a', '/api/v1/customer/reservations/b/appeals', '/api/v1/customer/payments/PAY01/cancel',
  ])
  expect(requests[3].method).toBe('PATCH')
  expect(requests[3].headers['Idempotency-Key']).toBe(key)
})

it('keeps phone searches in a POST body and supplies expected IDs for counter operations', async () => {
  const {api,requests} = harness(() => response('OK'))
  const search = {status:'CURRENT',phone:'1234',period:'2026-12',page:1,size:8}
  await api.staff.searchBookings(search)
  await api.staff.maintenance('MJ',true)
  await api.staff.voidSession('order','2','错台')
  await api.admin.hourlyRate('1','40.00')
  expect(requests.map(r=>[r.method,r.path,r.body])).toEqual([
    ['POST','/api/v1/staff/reservations/search',search],
    ['PATCH','/api/v1/staff/tables/MJ/maintenance',{paused:true}],
    ['POST','/api/v1/staff/consumptions/order/void',{tableId:'2',reason:'错台'}],
    ['PUT','/api/v1/admin/tables/1/hourly-rate',{amount:'40.00'}],
  ])
})

it('formats permanent daily numbers without truncation or guessing missing values', () => {
  expect([1, 9, 120, 999, 1000, null].map(dailyNumber)).toEqual(['001','009','120','999','1000','—'])
})
it('uses the same business day for purchases and deposits', async () => {
  const {api,requests} = harness(() => response('OK'))
  await api.staff.days()
  await api.staff.orders({businessDayId:'d1'})
  await api.staff.bookings({businessDayId:'d1'})
  expect(requests.map(r=>r.path)).toEqual([
    '/api/v1/staff/business-days','/api/v1/staff/consumptions?businessDayId=d1','/api/v1/staff/reservations?businessDayId=d1',
  ])
})
