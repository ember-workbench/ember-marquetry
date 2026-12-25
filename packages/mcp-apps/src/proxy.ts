import { buildCsp, insertCsp } from './csp'
import {
  isJsonRpc,
  isOriginList,
  PERMISSION_FEATURES,
  SANDBOX_PROXY_READY,
  SANDBOX_RESOURCE_READY,
  type PermissionName,
} from './shared'
import type { JsonRpcMessage, UiCsp } from './types'

export interface SandboxProxyConfig {
  /** The origins of the host pages that can use this proxy. The proxy drops other messages. */
  hostOrigins: string[]
}

interface ProxyWindow {
  parent: ProxyWindow
  top: ProxyWindow | null
  self: ProxyWindow
  postMessage(data: unknown, targetOrigin: string): void
  addEventListener(type: 'message', listener: (event: MessageEvent) => void): void
  removeEventListener(type: 'message', listener: (event: MessageEvent) => void): void
}

interface ProxyEnv {
  window: ProxyWindow
  document: Pick<Document, 'createElement'> & {
    head: Pick<HTMLElement, 'appendChild'>
    body: Pick<HTMLElement, 'appendChild'>
  }
}

/**
 * The sandbox flags that the host can add. `allow-scripts` is always on. `allow-same-origin`
 * is never on: the app has an opaque origin, so it cannot script this page, which has no CSP.
 */
const EXTRA_FLAGS = new Set(['allow-forms', 'allow-popups', 'allow-modals', 'allow-downloads'])

function sandboxFlags(requested: unknown): string[] {
  const flags = ['allow-scripts']
  if (typeof requested === 'string') {
    for (const flag of requested.split(/\s+/)) {
      if (EXTRA_FLAGS.has(flag) && !flags.includes(flag)) flags.push(flag)
    }
  }
  return flags
}

function allowFeatures(value: unknown): string[] {
  const permissions = (value ?? {}) as Record<string, unknown>
  return (Object.keys(PERMISSION_FEATURES) as PermissionName[])
    .filter(name => permissions[name] !== undefined)
    .map(name => PERMISSION_FEATURES[name])
}

/**
 * Runs the sandbox proxy of the MCP Apps spec, in a page on an origin that is not the origin of
 * the host. It makes the app frame from the HTML that the host sends, with the CSP of the app,
 * and sends messages between the host and the app. Returns a function that stops it.
 */
export function runSandboxProxy(
  config: SandboxProxyConfig,
  env: ProxyEnv = { window: window as unknown as ProxyWindow, document },
): () => void {
  const win = env.window
  if (win.self === win.top || win.parent === win.self) {
    throw new Error('The sandbox proxy must run in a frame')
  }
  const origins = config.hostOrigins
  if (!isOriginList(origins)) {
    throw new Error(
      'The sandbox proxy needs a list of host origins, for example "https://app.example.com"',
    )
  }

  let app: HTMLIFrameElement | undefined
  let hostOrigin: string | undefined
  /** False after the app frame loads a second document. That document has no CSP. */
  let bridged = true

  function createApp(params: Record<string, unknown>) {
    const html = typeof params.html === 'string' ? params.html : ''
    const { policy, csp } = buildCsp((params.csp ?? {}) as UiCsp)
    // The app frame inherits this policy. It also limits where the app frame can go: without
    // it, the app can load a page with no CSP in its own frame. A meta that a script adds
    // applies from then on, so it goes in before the frame.
    const meta = env.document.createElement('meta')
    meta.httpEquiv = 'Content-Security-Policy'
    meta.content = `frame-src ${csp.frameDomains.length ? csp.frameDomains.join(' ') : "'none'"}`
    env.document.head.appendChild(meta)
    const flags = sandboxFlags(params.sandbox)
    const allow = allowFeatures(params.permissions)

    const frame = env.document.createElement('iframe')
    frame.setAttribute('sandbox', flags.join(' '))
    if (allow.length > 0) frame.setAttribute('allow', allow.join('; '))
    frame.setAttribute('title', 'App')
    frame.style.border = '0'
    frame.style.width = '100%'
    frame.style.height = '100%'
    frame.srcdoc = insertCsp(html, policy)
    let loads = 0
    // Best effort: a script of the new document can post before its load event.
    frame.addEventListener('load', () => {
      if (++loads > 1) bridged = false
    })
    env.document.body.appendChild(frame)
    app = frame
  }

  const isSandboxMethod = (method: string | undefined) =>
    method?.startsWith('ui/notifications/sandbox-') === true

  function fromHost(data: JsonRpcMessage, method: string | undefined, origin: string) {
    if (method === SANDBOX_RESOURCE_READY) {
      if (app) return
      hostOrigin = origin
      createApp(('params' in data && data.params) || {})
      return
    }
    if (!isSandboxMethod(method) && origin === hostOrigin) toApp(data)
  }

  function toApp(data: JsonRpcMessage) {
    // The app has an opaque origin, so only "*" reaches it. The target window is fixed.
    if (app && bridged) app.contentWindow?.postMessage(data, '*')
  }

  function fromApp(data: JsonRpcMessage, method: string | undefined) {
    // The app must not send the messages of the proxy.
    if (isSandboxMethod(method)) return
    if (hostOrigin) win.parent.postMessage(data, hostOrigin)
  }

  const isFromApp = (event: MessageEvent) =>
    app !== undefined && bridged && event.source === app.contentWindow

  function onMessage(event: MessageEvent) {
    const data: unknown = event.data
    if (!isJsonRpc(data)) return
    const method = 'method' in data ? data.method : undefined

    if (event.source === win.parent && origins.includes(event.origin)) {
      fromHost(data, method, event.origin)
    } else if (isFromApp(event)) fromApp(data, method)
  }

  win.addEventListener('message', onMessage)
  // A target origin that does not match the parent drops the message, so this reaches only a
  // permitted host.
  for (const origin of origins) {
    win.parent.postMessage({ jsonrpc: '2.0', method: SANDBOX_PROXY_READY, params: {} }, origin)
  }
  return () => win.removeEventListener('message', onMessage)
}
