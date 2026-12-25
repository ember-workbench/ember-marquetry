import { isRecord, type HostCore, type Params } from './host-core'
import type { DisplayMode } from './host-types'
import { toolVisibility } from './tools'
import type { JsonRpcResponse } from './types'

/** The version of the MCP Apps spec that this host follows. */
export const PROTOCOL_VERSION = '2026-01-26'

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

/** Runs the handler of a request. */
export async function answer(core: HostCore, method: string, params: Params): Promise<unknown> {
  if (!Object.hasOwn(REQUEST_HANDLERS, method)) {
    throw new RpcError(NOT_FOUND, `The host does not know the method "${method}"`)
  }
  const result = REQUEST_HANDLERS[method]!(core, params)
  // One await here, as before the split: a promise that answer returns adds more ticks.
  if (!WAITS_FOR_HOST.has(method)) return result
  await result
  return {}
}

/** The reply to a request that failed. */
export function errorReply(id: string | number, error?: unknown): JsonRpcResponse {
  // The message of a handler error stays in the host: it can hold private detail.
  const { code, message } = error instanceof RpcError ? error : { code: DENIED, message: FAILED }
  return { jsonrpc: '2.0', id, error: { code, message } }
}
