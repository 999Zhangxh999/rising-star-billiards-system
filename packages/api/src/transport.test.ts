import { describe, expect, it } from 'vitest'
import { createApi, type Envelope, type Request, type Session } from './index'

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
