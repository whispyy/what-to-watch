import type { ApiErrorCode } from '@wtw/core'

/** Fetch wrapper for our `/api`: JSON in/out, CSRF header on writes, typed errors. */

export class ApiError extends Error {
  readonly status: number
  readonly code: ApiErrorCode | 'network' | 'http_error'
  readonly data: Record<string, unknown> | null

  constructor(status: number, code: ApiError['code'], data: Record<string, unknown> | null) {
    super(`API ${status}: ${code}`)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.data = data
  }
}

export function isAuthError(error: unknown): boolean {
  return error instanceof ApiError && error.status === 401
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE'
  body?: unknown
  signal?: AbortSignal
  /** Lets the request outlive the page (playback "stopped" reports on page hide). */
  keepalive?: boolean
}

export async function apiFetch<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const method = options.method ?? 'GET'
  const headers: Record<string, string> = { Accept: 'application/json' }
  if (method !== 'GET') headers['x-wtw-request'] = '1'
  if (options.body !== undefined) headers['Content-Type'] = 'application/json'

  let response: Response
  try {
    response = await fetch(path, {
      method,
      headers,
      credentials: 'same-origin',
      signal: options.signal,
      keepalive: options.keepalive,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    })
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error
    throw new ApiError(0, 'network', null)
  }

  if (response.status === 204) return undefined as T
  const data = (await response.json().catch(() => null)) as Record<string, unknown> | null
  if (!response.ok) {
    const code = typeof data?.error === 'string' ? (data.error as ApiErrorCode) : 'http_error'
    throw new ApiError(response.status, code, data)
  }
  return data as T
}
