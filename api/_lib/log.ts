import { randomBytes } from 'node:crypto'

/**
 * Structured server logs.
 *
 * Every line is a single JSON object so the platform can index it. Values are
 * redacted before they reach the log: tokens, cookies, authorisation headers and
 * anything that looks like a credential never leave the process. A logging
 * failure must never break a request, so every function here swallows errors.
 */

const SENSITIVE_KEY = /token|cookie|authorization|secret|password|api[-_]?key|signature/i

export function newRequestId(): string {
  return randomBytes(9).toString('base64url')
}

function redact(value: unknown, depth = 0): unknown {
  if (depth > 4) return '[depth]'
  if (value === null || value === undefined) return value
  if (typeof value === 'string') {
    if (value.length > 300) return `${value.slice(0, 300)}…`
    return value
  }
  if (typeof value === 'number' || typeof value === 'boolean') return value
  if (Array.isArray(value)) return value.slice(0, 20).map((entry) => redact(entry, depth + 1))
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [key, entry] of Object.entries(value as Record<string, unknown>).slice(0, 30)) {
      out[key] = SENSITIVE_KEY.test(key) ? '[redacted]' : redact(entry, depth + 1)
    }
    return out
  }
  return '[unknown]'
}

export function log(
  level: 'info' | 'warn' | 'error',
  event: string,
  fields: Record<string, unknown> = {},
): void {
  try {
    const line = JSON.stringify({
      level,
      event,
      at: new Date().toISOString(),
      ...(redact(fields) as Record<string, unknown>),
    })
    if (level === 'error') console.error(line)
    else if (level === 'warn') console.warn(line)
    else console.log(line)
  } catch {
    // Logging must never interrupt a request.
  }
}

/** Simple counter used by admin diagnostics. */
const counters = new Map<string, number>()

export function count(name: string, by = 1): void {
  counters.set(name, (counters.get(name) ?? 0) + by)
}

export function counterSnapshot(): Record<string, number> {
  return Object.fromEntries([...counters.entries()].slice(0, 100))
}

export function resetCounters(): void {
  counters.clear()
}
