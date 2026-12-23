const apiBase = (import.meta.env.VITE_API_URL || '/api').replace(/\/$/, '')
// Socket.IO runs on the same server as the API, so its address follows from VITE_API_URL.
export const socketBase = import.meta.env.VITE_SOCKET_URL || new URL(apiBase, window.location.origin).origin

/** `status` is the HTTP status, or 0 when the server could not be reached. */
export class ApiError extends Error {
  status: number
  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

/** Only this means "sign in again". A network problem or a server fault does not. */
export const isInvalidSession = (reason: unknown) => reason instanceof ApiError && reason.status === 401

export const errorText = (reason: unknown, fallback: string) => reason instanceof Error && reason.message ? reason.message : fallback

/** The `api` function with the current token filled in. */
export type Request = <T>(path: string, options?: RequestInit) => Promise<T>

export async function api<T>(path: string, token?: string, options: RequestInit = {}): Promise<T> {
  let response: Response
  try {
    response = await fetch(`${apiBase}${path}`, {
      ...options,
      headers: {
        'content-type': 'application/json',
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...options.headers,
      },
    })
  } catch {
    throw new ApiError('Cannot reach NovaChat. Check your connection and try again.', 0)
  }
  const body = await response.json().catch(() => ({})) as T & { error?: string }
  if (!response.ok) {
    const fallback = response.status >= 500 ? 'NovaChat is not responding. Try again in a moment.' : 'The request could not be completed.'
    throw new ApiError(body.error ?? fallback, response.status)
  }
  return body
}
