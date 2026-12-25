import type { JsonRpcMessage } from './types'

export const SANDBOX_PROXY_READY = 'ui/notifications/sandbox-proxy-ready'
export const SANDBOX_RESOURCE_READY = 'ui/notifications/sandbox-resource-ready'

/** True for an object with the shape of a JSON-RPC 2.0 message. */
export function isJsonRpc(value: unknown): value is JsonRpcMessage {
  return (
    typeof value === 'object' &&
    value !== null &&
    (value as { jsonrpc?: unknown }).jsonrpc === '2.0' &&
    (typeof (value as { method?: unknown }).method === 'string' || 'id' in value)
  )
}

/** True for a value that is exactly an origin: a scheme, a host and an optional port. */
export function isOrigin(value: unknown): value is string {
  if (typeof value !== 'string') return false
  try {
    const url = new URL(value)
    return url.origin !== 'null' && url.origin === value
  } catch {
    return false
  }
}

/** True for a list of origins with at least one item. */
export function isOriginList(value: unknown): value is string[] {
  return Array.isArray(value) && value.length > 0 && value.every(isOrigin)
}

/** Permission name in `_meta.ui.permissions` to the feature of the iframe `allow` attribute. */
export const PERMISSION_FEATURES = {
  camera: 'camera',
  microphone: 'microphone',
  geolocation: 'geolocation',
  clipboardWrite: 'clipboard-write',
} as const

export type PermissionName = keyof typeof PERMISSION_FEATURES
