import { useCallback, useEffect, useState } from 'react'

const base = (import.meta.env.VITE_API_URL || '/api').replace(/\/$/, '')
export class RequestError extends Error {
  constructor(readonly code: string, readonly status = 0) { super(code) }
}
export async function api<T>(path: string, method = 'GET', body?: unknown, signal?: AbortSignal): Promise<T> {
  let response: Response
  try {
    response = await fetch(base + path, {
      method, credentials: 'include', signal: signal ?? AbortSignal.timeout(12000), cache: 'no-store',
      headers: method === 'GET' ? undefined : { 'Content-Type': 'application/json', 'X-Jeju-Request': '1' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch {
    throw new RequestError('offline')
  }
  const value = await response.json().catch(() => null)
  if (!response.ok || !value?.mode) throw new RequestError(value?.error?.code ?? 'offline', response.status)
  return value.data as T
}
export function useRemote<T>(path: string | null) {
  const [data, setData] = useState<T>()
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(Boolean(path))
  const [attempt, setAttempt] = useState(0)
  const refresh = useCallback(() => setAttempt(a => a + 1), [])
  useEffect(() => {
    if (!path) { setLoading(false); return }
    const controller = new AbortController()
    setLoading(true)
    setError('')
    api<T>(path, 'GET', undefined, AbortSignal.any([controller.signal, AbortSignal.timeout(12000)]))
      .then(value => { if (!controller.signal.aborted) setData(value) })
      .catch(error => { if (!controller.signal.aborted) setError(error.code ?? 'serverError') })
      .finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [path, attempt])
  return { data, error, loading, refresh, setData }
}
export type Remote<T> = ReturnType<typeof useRemote<T>>
export type Results<T> = { total: number; items: T[]; perPage: number }
export function readLocal<T>(key: string, fallback: T): T {
  try { return JSON.parse(window.localStorage.getItem(key) ?? 'null') ?? fallback } catch { return fallback }
}
export function writeLocal<T>(key: string, value: T) {
  try { window.localStorage.setItem(key, JSON.stringify(value)) } catch { /* Private browsing can block persistence. */ }
}

export function analyticsSession(): string | null {
  try {
    if (!readLocal<{ consent?: boolean }>('jeju.planPrefs', {}).consent) return null
    const existing = sessionStorage.getItem('jeju.analyticsSession')
    if (existing) return existing
    const id = crypto.randomUUID()
    sessionStorage.setItem('jeju.analyticsSession', id)
    return id
  } catch {
    return null
  }
}
