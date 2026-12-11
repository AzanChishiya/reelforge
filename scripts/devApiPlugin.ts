import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Plugin, ViteDevServer } from 'vite'
import { loadEnv } from 'vite'

interface Route {
  pattern: RegExp
  file: string
  param?: string
}

const ROUTES: Route[] = [
  { pattern: /^\/api\/health$/, file: '/api/health.ts' },
  { pattern: /^\/api\/media\/sign$/, file: '/api/media/sign.ts' },
  { pattern: /^\/api\/media\/proxy$/, file: '/api/media/proxy.ts' },
  { pattern: /^\/api\/auth\/([\w-]+)\/?$/, file: '/api/auth/[action].ts', param: 'action' },
  { pattern: /^\/api\/library\/([\w-]+)\/?$/, file: '/api/library/[action].ts', param: 'action' },
  { pattern: /^\/api\/extensions\/([\w-]+)\/?$/, file: '/api/extensions/[action].ts', param: 'action' },
  { pattern: /^\/api\/admin\/([\w-]+)\/?$/, file: '/api/admin/[action].ts', param: 'action' },
  { pattern: /^\/api\/media\/?$/, file: '/api/media.ts' },
  { pattern: /^\/api\/progress\/?$/, file: '/api/progress.ts' },
  { pattern: /^\/api\/history\/?$/, file: '/api/history.ts' },
  { pattern: /^\/api\/search\/?$/, file: '/api/search.ts' },
  { pattern: /^\/api\/events\/?$/, file: '/api/events.ts' },
]

/**
 * Serves the Vercel functions under /api during `vite dev` so the same handler
 * code runs locally and in production.
 */
export function devApiPlugin(): Plugin {
  return {
    name: 'reelforge-dev-api',
    apply: 'serve',
    configResolved(config) {
      const env = loadEnv(config.mode, config.root, '')
      for (const [key, value] of Object.entries(env)) {
        if (process.env[key] === undefined) process.env[key] = value
      }
    },
    configureServer(server: ViteDevServer) {
      server.middlewares.use(async (req: IncomingMessage, res: ServerResponse, next) => {
        const url = new URL(req.url ?? '/', 'http://localhost')
        if (!url.pathname.startsWith('/api/')) return next()
        const route = ROUTES.find((r) => r.pattern.test(url.pathname))
        if (!route) {
          res.statusCode = 404
          res.setHeader('content-type', 'application/json')
          res.end(JSON.stringify({ error: { code: 'not_found', message: 'No such API route.' } }))
          return
        }
        const query: Record<string, string> = {}
        url.searchParams.forEach((value, key) => {
          query[key] = value
        })
        const match = url.pathname.match(route.pattern)
        if (route.param && match?.[1]) query[route.param] = match[1]
        ;(req as IncomingMessage & { query: Record<string, string> }).query = query
        try {
          const mod = await server.ssrLoadModule(route.file)
          // Serverless handlers in this project may be plain functions. Wrap the
          // Node response so a handler's writeHead/end pair works the same here.
          await mod.default(req, res)
        } catch (error) {
          console.error('[dev-api]', error)
          if (!res.headersSent) {
            res.statusCode = 500
            res.setHeader('content-type', 'application/json')
          }
          res.end(JSON.stringify({ error: { code: 'dev_error', message: 'API handler failed in dev.' } }))
        }
      })
    },
  }
}
