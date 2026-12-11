import { db } from './supabase.js'
import { ApiError } from './http.js'

/**
 * Fixed-window rate limit stored in Postgres so limits hold across serverless
 * instances. Falls back to allowing the request if the limiter itself fails —
 * availability over a hard block for non-critical endpoints.
 */
export async function rateLimit(key: string, limit: number, windowSeconds: number): Promise<void> {
  try {
    const { data, error } = await db().rpc('rf_rate_limit', {
      p_key: key,
      p_limit: limit,
      p_window: windowSeconds,
    })
    if (error) {
      console.error('[ratelimit] rpc failed', error.message)
      return
    }
    if (data === false) {
      throw new ApiError(429, 'rate_limited', 'Too many requests. Wait a moment and try again.')
    }
  } catch (error) {
    if (error instanceof ApiError) throw error
    console.error('[ratelimit] unexpected failure')
  }
}
