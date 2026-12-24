import { buildCsp } from './csp'
import { HostMachine } from './host-state'
import {
  isJsonRpc,
  isOrigin,
  PERMISSION_FEATURES,
  SANDBOX_PROXY_READY,
  SANDBOX_RESOURCE_READY,
  type PermissionName,
} from './shared'
import { toolVisibility, type UiTool } from './tools'
import type { JsonRpcMessage, JsonRpcResponse, UiCsp, UiResourceMeta } from './types'

/** The version of the MCP Apps spec that this host follows. */
export const PROTOCOL_VERSION = '2026-01-26'

export type DisplayMode = 'inline' | 'fullscreen' | 'pip'

export interface ContainerDimensions {
  height?: number
  maxHeight?: number
  width?: number
  maxWidth?: number
}

/** The `hostContext` of the spec. The host sends changes with `setContext`. */
export interface HostContext {
  theme?: 'light' | 'dark'
  styles?: { variables?: Record<string, string>; css?: { fonts?: string } }
  displayMode?: DisplayMode
  availableDisplayModes?: DisplayMode[]
  containerDimensions?: ContainerDimensions
  locale?: string
  timeZone?: string
  userAgent?: string
  platform?: 'web' | 'desktop' | 'mobile'
  deviceCapabilities?: { touch?: boolean; hover?: boolean }
  safeAreaInsets?: { top: number; right: number; bottom: number; left: number }
  toolInfo?: { id?: string | number; tool: UiTool }
}

export interface CallToolResult {
  content: unknown[]
  structuredContent?: unknown
  isError?: boolean
  _meta?: Record<string, unknown>
}

interface HostWindow {
  addEventListener(type: 'message', listener: (event: MessageEvent) => void): void
  removeEventListener(type: 'message', listener: (event: MessageEvent) => void): void
}

export interface AppHostOptions {
  /** The window of the host page. */
  window: HostWindow
  /** The window of the sandbox proxy frame (`iframe.contentWindow`). */
  frame: Pick<Window, 'postMessage'>
  /** The origin of the host page (`location.origin`). */
  hostOrigin: string
  /** The origin of the sandbox proxy. It must not be the origin of the host. */
  proxyOrigin: string
  /** The HTML of the `ui://` resource, and its `_meta.ui`. */
  resource: { html: string; meta?: UiResourceMeta }
  /** The tool that the app shows. It goes to the app in `hostContext.toolInfo`. */
  tool?: UiTool
  /** The tools of the same server. The app can call only a tool here whose visibility has "app". */
  serverTools?: UiTool[]
  hostInfo?: { name: string; version: string }
  context?: HostContext
  /** Approves the permissions that the app asks for. Default: none. */
  approvePermissions?: (requested: PermissionName[]) => PermissionName[]
  /** Approves each CSP domain. Default: each valid domain. */
  approveDomain?: (source: string, key: keyof UiCsp) => boolean
  onOpenLink?: (url: string) => void | Promise<void>
  onMessage?: (params: Record<string, unknown>) => void | Promise<void>
  onUpdateModelContext?: (params: Record<string, unknown>) => void | Promise<void>
  onCallTool?: (name: string, args: Record<string, unknown>) => Promise<CallToolResult>
  onReadResource?: (uri: string) => Promise<unknown>
  onLog?: (params: Record<string, unknown>) => void
  onSizeChange?: (size: { width: number; height: number }) => void
  /** Gets a mode that the host and the app both have. Returns the mode that applies. */
  onDisplayMode?: (mode: DisplayMode) => DisplayMode
}

export type AppHostState = 'waiting' | 'loading' | 'ready' | 'closed'

export interface AppHost {
  readonly state: AppHostState
  readonly context: HostContext
  /** What the host did not support or refused. */
  readonly issues: readonly string[]
  start(): void
  sendToolInputPartial(args: Record<string, unknown>): void
  sendToolInput(args: Record<string, unknown>): void
  sendToolResult(result: CallToolResult): void
  sendToolCancelled(reason: string): void
  setContext(change: Partial<HostContext>): void
  /** Asks the app to tear down, and waits for the answer or the timeout. Then it stops. */
  teardown(reason: string, timeout?: number): Promise<void>
  dispose(): void
}

export class McpAppsError extends Error {
  override name = 'McpAppsError'
  constructor(
    readonly code: 'same-origin' | 'invalid-origin',
    message: string,
  ) {
    super(message)
  }
}

const DENIED = -32000
const INVALID_PARAMS = -32602
const NOT_FOUND = -32601
const FAILED = 'The host could not complete the request'

class RpcError extends Error {
  constructor(
    readonly code: number,
    message: string,
  ) {
    super(message)
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

type Params = Record<string, unknown>

/** The state that the handlers of one host share. */
interface HostCore {
  options: AppHostOptions
  machine: HostMachine
  context: HostContext
  appModes: DisplayMode[]
  permissions: Record<string, object>
  csp: Required<UiCsp>
  post(message: JsonRpcMessage): void
}

function assertOrigins(proxyOrigin: string, hostOrigin: string): void {
  if (!isOrigin(proxyOrigin) || !isOrigin(hostOrigin)) {
    throw new McpAppsError(
      'invalid-origin',
      'proxyOrigin and hostOrigin must be origins, for example "https://apps.example.com"',
    )
  }
  if (proxyOrigin === hostOrigin) {
    throw new McpAppsError(
      'same-origin',
      'The sandbox proxy must be on another origin than the host. On the same origin, the sandbox does not isolate the app.',
    )
  }
}

/** Asks the host to approve each permission of the app, and reports each refusal. */
function approvePermissions(
  options: AppHostOptions,
  meta: UiResourceMeta,
  issues: string[],
): Record<string, object> {
  const requested = (Object.keys(PERMISSION_FEATURES) as PermissionName[]).filter(
    name => isRecord(meta.permissions) && meta.permissions[name] !== undefined,
  )
  const approved = new Set(options.approvePermissions?.(requested) ?? [])
  const permissions: Record<string, object> = {}
  for (const name of requested) {
    if (approved.has(name)) permissions[name] = {}
    else issues.push(`The host did not approve the permission "${name}"`)
  }
  return permissions
}

function capabilities({ options, permissions, csp }: HostCore) {
  const out: Record<string, unknown> = {}
  if (options.onOpenLink) out.openLinks = {}
  if (options.onCallTool) out.serverTools = {}
  if (options.onReadResource) out.serverResources = {}
  if (options.onLog) out.logging = {}
  if (options.onMessage) out.message = { text: {} }
  if (options.onUpdateModelContext) out.updateModelContext = { text: {} }
  out.sandbox = { permissions, csp }
  return out
}

function initialize(core: HostCore, params: Params) {
  const modes = isRecord(params.appCapabilities)
    ? params.appCapabilities.availableDisplayModes
    : undefined
  if (Array.isArray(modes))
    core.appModes = modes.filter(
      (mode): mode is DisplayMode => typeof mode === 'string',
    ) as DisplayMode[]
  if (core.machine.can.initialize) core.machine.initialize()
  return {
    protocolVersion: PROTOCOL_VERSION,
    hostCapabilities: capabilities(core),
    hostInfo: core.options.hostInfo ?? { name: 'Marquetry', version: '1.0.0' },
    hostContext: core.context,
  }
}

function openLink({ options }: HostCore, params: Params) {
  if (typeof params.url !== 'string') throw new RpcError(INVALID_PARAMS, 'url must be a string')
  const protocol = URL.canParse(params.url) ? new URL(params.url).protocol : undefined
  if (protocol === undefined) throw new RpcError(INVALID_PARAMS, 'url is not a URL')
  if (!options.onOpenLink) throw new RpcError(DENIED, 'The host does not open links')
  if (protocol !== 'https:' && protocol !== 'http:') {
    throw new RpcError(DENIED, 'The host opens only http and https links')
  }
  return options.onOpenLink(params.url)
}

function sendMessage({ options }: HostCore, params: Params) {
  if (!options.onMessage) throw new RpcError(DENIED, 'The host does not accept messages')
  return options.onMessage(params)
}

function updateModelContext({ options }: HostCore, params: Params) {
  if (!options.onUpdateModelContext)
    throw new RpcError(DENIED, 'The host does not accept model context')
  return options.onUpdateModelContext(params)
}

function requestDisplayMode(core: HostCore, params: Params) {
  const mode = params.mode as DisplayMode
  const hostModes = core.context.availableDisplayModes ?? ['inline']
  const { options } = core
  if (options.onDisplayMode && hostModes.includes(mode) && core.appModes.includes(mode)) {
    core.context = { ...core.context, displayMode: options.onDisplayMode(mode) }
  }
  return { mode: core.context.displayMode ?? 'inline' }
}

function callTool({ options }: HostCore, params: Params) {
  if (typeof params.name !== 'string') throw new RpcError(INVALID_PARAMS, 'name must be a string')
  if (!options.onCallTool) throw new RpcError(DENIED, 'The host does not call tools for the app')
  const tool = options.serverTools?.find(candidate => candidate.name === params.name)
  if (!tool || !toolVisibility(tool).includes('app')) {
    throw new RpcError(DENIED, `The app cannot call the tool "${params.name}"`)
  }
  return options.onCallTool(params.name, isRecord(params.arguments) ? params.arguments : {})
}

function readResource({ options }: HostCore, params: Params) {
  if (typeof params.uri !== 'string') throw new RpcError(INVALID_PARAMS, 'uri must be a string')
  if (!options.onReadResource)
    throw new RpcError(DENIED, 'The host does not read resources for the app')
  return options.onReadResource(params.uri)
}

const REQUEST_HANDLERS: Record<string, (core: HostCore, params: Params) => unknown> = {
  'ui/initialize': initialize,
  ping: () => ({}),
  'ui/open-link': openLink,
  'ui/message': sendMessage,
  'ui/update-model-context': updateModelContext,
  'ui/request-display-mode': requestDisplayMode,
  'tools/call': callTool,
  'resources/read': readResource,
}

/** These handlers give the call of the host. The reply waits for it and has an empty result. */
const WAITS_FOR_HOST = new Set(['ui/open-link', 'ui/message', 'ui/update-model-context'])

async function answer(core: HostCore, method: string, params: Params): Promise<unknown> {
  if (!Object.hasOwn(REQUEST_HANDLERS, method)) {
    throw new RpcError(NOT_FOUND, `The host does not know the method "${method}"`)
  }
  const result = REQUEST_HANDLERS[method]!(core, params)
  // One await here, as before the split: a promise that answer returns adds more ticks.
  if (!WAITS_FOR_HOST.has(method)) return result
  await result
  return {}
}

function clamp(value: number, fixed?: number, max?: number) {
  if (fixed !== undefined) return fixed
  return max !== undefined ? Math.min(value, max) : value
}

const isSize = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0

function proxyReady({ machine, options, csp, permissions, post }: HostCore, _params: Params) {
  if (machine.state.value !== 'waiting') return
  post({
    jsonrpc: '2.0',
    method: SANDBOX_RESOURCE_READY,
    params: { html: options.resource.html, csp, permissions },
  })
}

function initialized({ machine, post }: HostCore, _params: Params, queue: JsonRpcMessage[]) {
  if (!machine.can.initialized) return
  machine.initialized()
  for (const message of queue.splice(0)) post(message)
}

function sizeChanged({ context, options }: HostCore, params: Params) {
  const { width, height } = params
  if (!isSize(width) || !isSize(height)) return
  const box = context.containerDimensions ?? {}
  options.onSizeChange?.({
    width: clamp(width, box.width, box.maxWidth),
    height: clamp(height, box.height, box.maxHeight),
  })
}

function initialContext(options: AppHostOptions): HostContext {
  const context: HostContext = {
    platform: 'web',
    displayMode: 'inline',
    availableDisplayModes: ['inline'],
    ...options.context,
  }
  if (options.tool) context.toolInfo = { tool: options.tool }
  return context
}

const domainIssue = (domain: unknown) =>
  `_meta.ui.domain "${String(domain)}" is not supported: the host uses one proxy origin for each app`

/**
 * Makes the host side of an MCP App: it sends the resource to the sandbox proxy, answers the
 * requests of the app, and sends the tool input and result in the order of the spec. Each
 * request of the app is refused unless the host gives a handler for it.
 */
export function createAppHost(options: AppHostOptions): AppHost {
  const { proxyOrigin, hostOrigin, frame } = options
  assertOrigins(proxyOrigin, hostOrigin)

  const issues: string[] = []
  const meta = options.resource.meta ?? {}
  if (meta.domain !== undefined) issues.push(domainIssue(meta.domain))
  const built = buildCsp(meta.csp ?? {}, options.approveDomain)
  issues.push(...built.issues)

  const machine = new HostMachine().start()
  const core: HostCore = {
    options,
    machine,
    context: initialContext(options),
    appModes: ['inline'],
    permissions: approvePermissions(options, meta, issues),
    csp: built.csp,
    post: message => frame.postMessage(message, proxyOrigin),
  }

  const state = () => machine.state.value as AppHostState
  let inputSent = false
  let resultSent = false
  let nextId = 1
  const queue: JsonRpcMessage[] = []
  const pending = new Map<string | number, () => void>()
  const post = core.post

  /** Sends a notification after the app is initialized, and queues it before. */
  function send(method: string, params: Record<string, unknown>) {
    const message: JsonRpcMessage = { jsonrpc: '2.0', method, params }
    if (state() === 'ready') post(message)
    else if (state() !== 'closed') queue.push(message)
  }

  const notificationHandlers: Record<string, (params: Params) => void> = {
    [SANDBOX_PROXY_READY]: params => proxyReady(core, params),
    'ui/notifications/initialized': params => initialized(core, params, queue),
    'ui/notifications/size-changed': params => sizeChanged(core, params),
    'notifications/message': params => options.onLog?.(params),
  }

  function onNotification(method: string, params: Record<string, unknown>) {
    if (Object.hasOwn(notificationHandlers, method)) notificationHandlers[method]!(params)
  }

  async function onRequest(id: string | number, method: string, params: Record<string, unknown>) {
    let reply: JsonRpcResponse
    try {
      reply = { jsonrpc: '2.0', id, result: await answer(core, method, params) }
    } catch (error) {
      // The message of a handler error stays in the host: it can hold private detail.
      const code = error instanceof RpcError ? error.code : DENIED
      const message = error instanceof RpcError ? error.message : FAILED
      reply = { jsonrpc: '2.0', id, error: { code, message } }
    }
    if (state() === 'closed') return
    try {
      post(reply)
    } catch {
      // The frame cannot copy the result, for example a function in it. The app still gets a reply.
      post({ jsonrpc: '2.0', id, error: { code: DENIED, message: FAILED } })
    }
  }

  function onMessage(event: MessageEvent) {
    if (state() === 'closed' || event.source !== frame || event.origin !== proxyOrigin) return
    const data: unknown = event.data
    if (isJsonRpc(data)) dispatch(data)
  }

  function dispatch(data: JsonRpcMessage) {
    const params = 'params' in data && isRecord(data.params) ? data.params : {}
    if ('method' in data && typeof data.method === 'string') {
      if ('id' in data && data.id !== undefined) void onRequest(data.id, data.method, params)
      else onNotification(data.method, params)
    } else if ('id' in data) {
      pending.get(data.id)?.()
      pending.delete(data.id)
    }
  }

  function dispose() {
    if (machine.can.close) machine.close()
    queue.length = 0
    for (const done of [...pending.values()]) done()
    pending.clear()
    options.window.removeEventListener('message', onMessage)
  }

  return {
    get state() {
      return state()
    },
    get context() {
      return core.context
    },
    issues,
    start() {
      options.window.addEventListener('message', onMessage)
    },
    sendToolInputPartial(args) {
      if (inputSent) return
      send('ui/notifications/tool-input-partial', { arguments: args })
    },
    sendToolInput(args) {
      if (inputSent) {
        issues.push('The host sends the tool input one time only')
        return
      }
      inputSent = true
      send('ui/notifications/tool-input', { arguments: args })
    },
    sendToolResult(result) {
      if (!inputSent) throw new Error('Send the tool input before the tool result')
      if (resultSent) return
      resultSent = true
      send('ui/notifications/tool-result', result as unknown as Record<string, unknown>)
    },
    sendToolCancelled(reason) {
      if (resultSent) return
      resultSent = true
      send('ui/notifications/tool-cancelled', { reason })
    },
    setContext(change) {
      core.context = { ...core.context, ...change }
      if (state() === 'ready')
        post({ jsonrpc: '2.0', method: 'ui/notifications/host-context-changed', params: change })
    },
    async teardown(reason, timeout = 3000) {
      if (state() !== 'ready') {
        dispose()
        return
      }
      const id = `teardown-${nextId++}`
      await new Promise<void>(resolve => {
        const timer = setTimeout(resolve, timeout)
        pending.set(id, () => {
          clearTimeout(timer)
          resolve()
        })
        post({ jsonrpc: '2.0', id, method: 'ui/resource-teardown', params: { reason } })
      })
      dispose()
    },
    dispose,
  }
}
