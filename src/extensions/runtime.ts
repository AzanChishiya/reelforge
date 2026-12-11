import { z } from 'zod'
import type { ExtensionManifest } from '@/lib/types'

/**
 * The extension sandbox.
 *
 * Third-party code runs inside `<iframe sandbox="allow-scripts">`, which gives
 * it an opaque origin: no cookies, no same-origin DOM access, no access to the
 * parent's storage or the authenticated API. The iframe document is served by
 * `/api/extensions/sandbox`, which returns a Content-Security-Policy limited to
 * the hosts the extension declared in its manifest. Communication is limited to
 * validated JSON messages.
 */

const resultSchema = z.object({
  type: z.literal('rf:result'),
  requestId: z.string().min(1).max(64),
  payload: z.object({
    ok: z.boolean(),
    data: z.unknown().optional(),
    error: z.object({ code: z.string().max(60), message: z.string().max(500) }).optional(),
  }),
})

const inboundSchema = z.union([
  resultSchema,
  z.object({ type: z.literal('rf:ready') }),
  z.object({
    type: z.literal('rf:log'),
    payload: z.object({ level: z.string().max(20), message: z.string().max(500) }),
  }),
])

type Inbound = z.infer<typeof inboundSchema>

interface Pending {
  resolve: (value: unknown) => void
  reject: (reason: Error) => void
  timer: ReturnType<typeof setTimeout>
}

export class ExtensionError extends Error {
  code: string
  constructor(code: string, message: string) {
    super(message)
    this.code = code
  }
}

export type SandboxLog = (message: string) => void

export class ExtensionSandbox {
  readonly extensionId: string
  private iframe: HTMLIFrameElement | null = null
  private pending = new Map<string, Pending>()
  private sequence = 0
  private disposed = false
  private readyResolve: (() => void) | null = null
  private readyReject: ((reason: Error) => void) | null = null
  private startPromise: Promise<void> | null = null
  private readonly manifest: ExtensionManifest
  private readonly onLog?: SandboxLog

  constructor(manifest: ExtensionManifest, onLog?: SandboxLog) {
    this.manifest = manifest
    this.extensionId = manifest.id
    this.onLog = onLog
  }

  private handleMessage = (event: MessageEvent) => {
    if (!this.iframe || event.source !== this.iframe.contentWindow) return
    const parsed = inboundSchema.safeParse(event.data)
    if (!parsed.success) return
    const message: Inbound = parsed.data
    if (message.type === 'rf:ready') {
      this.readyResolve?.()
      return
    }
    if (message.type === 'rf:log') {
      this.onLog?.(`[${this.extensionId}] ${message.payload.message}`)
      return
    }
    const pending = this.pending.get(message.requestId)
    if (!pending) return
    clearTimeout(pending.timer)
    this.pending.delete(message.requestId)
    if (message.payload.ok) {
      pending.resolve(message.payload.data)
    } else {
      const err = message.payload.error
      pending.reject(new ExtensionError(err?.code ?? 'extension_error', err?.message ?? 'The extension failed.'))
    }
  }

  start(): Promise<void> {
    if (this.startPromise) return this.startPromise
    this.startPromise = new Promise<void>((resolve, reject) => {
      const iframe = document.createElement('iframe')
      iframe.src = `/api/extensions/sandbox?extensionId=${encodeURIComponent(this.extensionId)}`
      iframe.setAttribute('sandbox', 'allow-scripts')
      iframe.setAttribute('title', `Extension sandbox: ${this.manifest.name}`)
      iframe.setAttribute('aria-hidden', 'true')
      iframe.tabIndex = -1
      iframe.style.cssText =
        'position:fixed;width:0;height:0;border:0;opacity:0;pointer-events:none;left:-9999px;top:-9999px'
      this.iframe = iframe
      window.addEventListener('message', this.handleMessage)

      const timeout = setTimeout(() => {
        reject(new ExtensionError('sandbox_timeout', 'The extension did not start in time.'))
      }, 15_000)
      this.readyResolve = () => {
        clearTimeout(timeout)
        resolve()
      }
      this.readyReject = (error: Error) => {
        clearTimeout(timeout)
        reject(error)
      }
      iframe.onerror = () => {
        clearTimeout(timeout)
        reject(new ExtensionError('sandbox_failed', 'The extension sandbox failed to load.'))
      }
      document.body.appendChild(iframe)
    })
    return this.startPromise
  }

  private send(message: unknown) {
    this.iframe?.contentWindow?.postMessage(message, '*')
  }

  private callWithTimeout<T>(type: string, payload: unknown, timeoutMs: number): Promise<T> {
    if (this.disposed) return Promise.reject(new ExtensionError('disposed', 'The extension was stopped.'))
    this.sequence += 1
    const requestId = `r${this.sequence}`
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(requestId)
        reject(new ExtensionError('timeout', 'The extension did not respond in time.'))
      }, timeoutMs)
      this.pending.set(requestId, {
        resolve: resolve as (value: unknown) => void,
        reject,
        timer,
      })
      this.send({ type, requestId, payload })
    })
  }

  /**
   * @param source Extension module source, fetched by the host over an
   * authenticated request. The sandbox imports it from a blob URL inside its
   * own opaque origin, so the frame never needs an authenticated subresource.
   */
  async init(source: string): Promise<{ methods: string[] }> {
    await this.start()
    return this.callWithTimeout<{ methods: string[] }>('rf:init', { code: source }, 15_000)
  }

  async call<T>(method: string, args: unknown[], timeoutMs = 15_000): Promise<T> {
    if (!this.manifest.capabilities.includes(method as never)) {
      throw new ExtensionError('permission_denied', `The extension did not declare the "${method}" capability.`)
    }
    return this.callWithTimeout<T>('rf:call', { method, args }, timeoutMs)
  }

  dispose() {
    this.disposed = true
    window.removeEventListener('message', this.handleMessage)
    for (const [, pending] of this.pending) {
      clearTimeout(pending.timer)
      pending.reject(new ExtensionError('disposed', 'The sandbox stopped.'))
    }
    this.pending.clear()
    this.readyReject?.(new ExtensionError('disposed', 'The sandbox stopped.'))
    this.iframe?.remove()
    this.iframe = null
  }
}
