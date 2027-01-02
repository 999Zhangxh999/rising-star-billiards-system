import type { Session } from './models'

export interface Envelope<T = unknown> {
  code: string
  message: string
  traceId: string
  data: T
}
export interface Request {
  path: string
  method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE'
  headers: Record<string, string>
  body?: object
}
export interface Transport {
  send(request: Request): Promise<Envelope>
  load(): Session | null
  save(session: Session | null): void
}
export class ApiError extends Error {
  constructor(public response: Envelope) {
    super(response.message)
  }
}

// Request correlation only. Never use this fallback for authentication or secrets.
export function requestId() {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, x => {
    const n = Math.floor(Math.random() * 16)
    return (x === 'x' ? n : (n & 3) | 8).toString(16)
  })
}

export function client(transport: Transport) {
  let refreshing: Promise<Session> | undefined
  async function refresh() {
    if (!refreshing) {
      const token = transport.load()?.refreshToken
      refreshing = call<Session>('/auth/refresh', 'POST', token ? { refreshToken: token } : {})
        .then(session => {
          transport.save(session)
          return session
        })
        .catch(error => {
          transport.save(null)
          throw error
        })
        .finally(() => { refreshing = undefined })
    }
    return refreshing
  }
  async function call<T>(path: string, method: Request['method'] = 'GET', body?: object,
                         key = requestId(), retry = true): Promise<T> {
    const token = transport.load()?.accessToken
    const headers: Record<string, string> = { 'Content-Type': 'application/json' }
    if (method !== 'GET') headers['Idempotency-Key'] = key
    if (token) headers.Authorization = 'Bearer ' + token
    const response = await transport.send({ method, path: '/api/v1' + path, body, headers })
    if (response.code === 'OK') return response.data as T
    if (retry && (!path.startsWith('/auth/') || path === '/auth/me' || path === '/auth/ws-ticket') && token &&
        ['AUTH_TOKEN_EXPIRED', 'AUTH_TOKEN_INVALID'].includes(response.code)) {
      if (token === transport.load()?.accessToken) await refresh()
      return call<T>(path, method, body, key, false)
    }
    throw new ApiError(response)
  }
  return { call, refresh }
}
