import { createCore, isRecord, type Params } from './host-core'
import { initialized, proxyReady, sizeChanged } from './host-notifications'
import { answer, errorReply } from './host-requests'
import type { AppHost, AppHostOptions, AppHostState } from './host-types'
import { isJsonRpc, SANDBOX_PROXY_READY } from './shared'
import type { JsonRpcMessage, JsonRpcResponse } from './types'

export { McpAppsError } from './host-core'
export { PROTOCOL_VERSION } from './host-requests'
export type * from './host-types'

const paramsOf = (data: JsonRpcMessage): Params =>
  'params' in data && isRecord(data.params) ? data.params : {}

type ToolSender = Pick<
  AppHost,
  'sendToolInputPartial' | 'sendToolInput' | 'sendToolResult' | 'sendToolCancelled'
>

/** Sends the tool call to the app in the order of the spec: one input, then one end. */
function createToolSender(
  send: (method: string, params: Params) => void,
  issues: string[],
): ToolSender {
  let inputSent = false
  let resultSent = false
  return {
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
  }
}

/**
 * Makes the host side of an MCP App: it sends the resource to the sandbox proxy, answers the
 * requests of the app, and sends the tool input and result in the order of the spec. Each
 * request of the app is refused unless the host gives a handler for it.
 */
export function createAppHost(options: AppHostOptions): AppHost {
  const { proxyOrigin, frame } = options
  const issues: string[] = []
  const core = createCore(options, issues)
  const { machine, post } = core

  const state = () => machine.state.value as AppHostState
  let nextId = 1
  const queue: JsonRpcMessage[] = []
  const pending = new Map<string | number, () => void>()

  /** Sends a notification after the app is initialized, and queues it before. */
  function send(method: string, params: Record<string, unknown>) {
    const message: JsonRpcMessage = { jsonrpc: '2.0', method, params }
    if (state() === 'ready') post(message)
    else if (state() !== 'closed') queue.push(message)
  }

  const notificationHandlers: Record<string, (params: Params) => void> = {
    [SANDBOX_PROXY_READY]: () => proxyReady(core),
    'ui/notifications/initialized': () => initialized(core, queue),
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
      reply = errorReply(id, error)
    }
    if (state() === 'closed') return
    try {
      post(reply)
    } catch {
      // The frame cannot copy the result, for example a function in it. The app still gets a reply.
      post(errorReply(id))
    }
  }

  function onMessage(event: MessageEvent) {
    if (state() === 'closed' || event.source !== frame || event.origin !== proxyOrigin) return
    const data: unknown = event.data
    if (isJsonRpc(data)) dispatch(data)
  }

  function dispatch(data: JsonRpcMessage) {
    const { id, method } = data as { id?: string | number; method?: unknown }
    if (typeof method !== 'string') {
      if (!('id' in data)) return
      pending.get(data.id)?.()
      pending.delete(data.id)
    } else if (id !== undefined) void onRequest(id, method, paramsOf(data))
    else onNotification(method, paramsOf(data))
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
    ...createToolSender(send, issues),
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
