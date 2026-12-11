/**
 * Bootstrap code that runs inside the extension sandbox iframe.
 *
 * It is inlined into the sandbox document (guarded by a per-response CSP nonce)
 * so the frame needs no extra subresource before it can report readiness. The
 * extension module itself is imported from a blob URL that the host fills with
 * source it fetched over an authenticated request.
 *
 * Keep this file free of backticks and `${}` so it can live inside a template
 * literal unchanged.
 */
export const SANDBOX_BOOTSTRAP = String.raw`
;(function () {
  var api = null

  function post(message) {
    try {
      window.parent.postMessage(message, '*')
    } catch (error) {
      /* Structured clone failure: nothing useful can be sent. */
    }
  }

  function serialiseError(error) {
    var code = error && error.code ? String(error.code) : 'extension_error'
    var message = error && error.message ? String(error.message) : String(error === undefined ? 'Unknown error' : error)
    return { code: code.slice(0, 60), message: message.slice(0, 400) }
  }

  window.addEventListener('error', function (event) {
    post({ type: 'rf:log', payload: { level: 'error', message: String(event.message).slice(0, 300) } })
  })

  window.addEventListener('unhandledrejection', function (event) {
    var reason = event.reason
    var message = reason && reason.message ? reason.message : reason
    post({ type: 'rf:log', payload: { level: 'error', message: String(message).slice(0, 300) } })
  })

  window.addEventListener('message', async function (event) {
    if (event.source !== window.parent) return
    var message = event.data
    if (!message || typeof message !== 'object' || typeof message.type !== 'string') return
    var requestId = typeof message.requestId === 'string' ? message.requestId : ''

    if (message.type === 'rf:init') {
      try {
        var code = message.payload && message.payload.code
        if (typeof code !== 'string' || !code) throw new Error('Missing extension source.')
        var url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }))
        var loaded
        try {
          loaded = await import(url)
        } finally {
          URL.revokeObjectURL(url)
        }
        var candidate = loaded.default || (typeof loaded.create === 'function' ? loaded.create() : null)
        if (!candidate || typeof candidate !== 'object') {
          throw new Error('The extension must export a default object.')
        }
        api = candidate
        var methods = Object.keys(api).filter(function (key) {
          return typeof api[key] === 'function'
        })
        post({ type: 'rf:result', requestId: requestId, payload: { ok: true, data: { methods: methods } } })
      } catch (error) {
        post({ type: 'rf:result', requestId: requestId, payload: { ok: false, error: serialiseError(error) } })
      }
      return
    }

    if (message.type === 'rf:call') {
      try {
        if (!api) throw new Error('The extension is not initialised.')
        var method = message.payload && message.payload.method
        var args = (message.payload && message.payload.args) || []
        if (typeof method !== 'string' || typeof api[method] !== 'function') {
          throw new Error('Unsupported method: ' + String(method))
        }
        var result = await Promise.resolve(api[method].apply(api, args))
        post({ type: 'rf:result', requestId: requestId, payload: { ok: true, data: result } })
      } catch (error) {
        post({ type: 'rf:result', requestId: requestId, payload: { ok: false, error: serialiseError(error) } })
      }
      return
    }

    if (message.type === 'rf:ping') {
      post({ type: 'rf:result', requestId: requestId, payload: { ok: true, data: { pong: true } } })
    }
  })

  post({ type: 'rf:ready' })
})()
`
