import { type HostCore, type Params } from './host-core'
import { SANDBOX_RESOURCE_READY } from './shared'
import type { JsonRpcMessage } from './types'

function clamp(value: number, fixed?: number, max?: number) {
  if (fixed !== undefined) return fixed
  return max !== undefined ? Math.min(value, max) : value
}

const isSize = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0

export function proxyReady({ machine, options, csp, permissions, post }: HostCore) {
  if (machine.state.value !== 'waiting') return
  post({
    jsonrpc: '2.0',
    method: SANDBOX_RESOURCE_READY,
    params: { html: options.resource.html, csp, permissions },
  })
}

export function initialized({ machine, post }: HostCore, queue: JsonRpcMessage[]) {
  if (!machine.can.initialized) return
  machine.initialized()
  for (const message of queue.splice(0)) post(message)
}

export function sizeChanged({ context, options }: HostCore, params: Params) {
  const { width, height } = params
  if (!isSize(width) || !isSize(height)) return
  const box = context.containerDimensions ?? {}
  options.onSizeChange?.({
    width: clamp(width, box.width, box.maxWidth),
    height: clamp(height, box.height, box.maxHeight),
  })
}
