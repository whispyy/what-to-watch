/**
 * Encrypted, stateless session cookies (ADR-001 §2): AES-256-GCM via Web Crypto, key derived from SESSION_SECRET
 * with HKDF. Works identically on Node (Docker) and Vercel. Tampered, expired or foreign cookies unseal to null.
 */

export interface Session {
  v: 1
  serverUrl: string
  serverId: string
  serverName: string
  userId: string
  userName: string
  deviceId: string
  deviceName: string
  token: string
}

export const SESSION_MAX_AGE_SECONDS = 30 * 24 * 3600

/** Web Crypto key type, derived so it works with Node typings and no DOM lib. */
type AesKey = Awaited<ReturnType<typeof crypto.subtle.deriveKey>>

const encoder = new TextEncoder()
const decoder = new TextDecoder()

export class SessionSealer {
  readonly #key: AesKey

  private constructor(key: AesKey) {
    this.#key = key
  }

  static async create(secret: string): Promise<SessionSealer> {
    const material = await crypto.subtle.importKey('raw', encoder.encode(secret), 'HKDF', false, [
      'deriveKey',
    ])
    const key = await crypto.subtle.deriveKey(
      {
        name: 'HKDF',
        hash: 'SHA-256',
        salt: encoder.encode('what-to-watch'),
        info: encoder.encode('session-v1'),
      },
      material,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt'],
    )
    return new SessionSealer(key)
  }

  async seal(payload: object, maxAgeSeconds: number, now = Date.now()): Promise<string> {
    const iv = crypto.getRandomValues(new Uint8Array(12))
    const body = encoder.encode(
      JSON.stringify({ p: payload, exp: Math.floor(now / 1000) + maxAgeSeconds }),
    )
    const cipher = new Uint8Array(
      await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, this.#key, body),
    )
    const out = new Uint8Array(iv.length + cipher.length)
    out.set(iv)
    out.set(cipher, iv.length)
    return toBase64Url(out)
  }

  async unseal<T>(value: string | undefined, now = Date.now()): Promise<T | null> {
    if (!value) return null
    try {
      const bytes = fromBase64Url(value)
      if (bytes.length < 13) return null
      const plain = await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: bytes.slice(0, 12) },
        this.#key,
        bytes.slice(12),
      )
      const { p, exp } = JSON.parse(decoder.decode(plain)) as { p: T; exp: number }
      return exp > Math.floor(now / 1000) ? p : null
    } catch {
      return null
    }
  }
}

export function randomToken(bytes = 16): string {
  return toBase64Url(crypto.getRandomValues(new Uint8Array(bytes)))
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function fromBase64Url(value: string): Uint8Array {
  const binary = atob(value.replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from(binary, (char) => char.charCodeAt(0))
}
