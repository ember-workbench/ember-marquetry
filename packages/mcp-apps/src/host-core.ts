import { buildCsp } from './csp'
import { HostMachine } from './host-state'
import type { AppHostOptions, DisplayMode, HostContext } from './host-types'
import { isOrigin, PERMISSION_FEATURES, type PermissionName } from './shared'
import type { JsonRpcMessage, UiCsp, UiResourceMeta } from './types'

export class McpAppsError extends Error {
  override name = 'McpAppsError'
  constructor(
    readonly code: 'same-origin' | 'invalid-origin',
    message: string,
  ) {
    super(message)
  }
}

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

export type Params = Record<string, unknown>

/** The state that the handlers of one host share. */
export interface HostCore {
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

/** Checks the options, and makes the state of a host. It adds what it refuses to `issues`. */
export function createCore(options: AppHostOptions, issues: string[]): HostCore {
  const { proxyOrigin, hostOrigin, frame } = options
  assertOrigins(proxyOrigin, hostOrigin)

  const meta = options.resource.meta ?? {}
  if (meta.domain !== undefined) issues.push(domainIssue(meta.domain))
  const built = buildCsp(meta.csp ?? {}, options.approveDomain)
  issues.push(...built.issues)

  return {
    options,
    machine: new HostMachine().start(),
    context: initialContext(options),
    appModes: ['inline'],
    permissions: approvePermissions(options, meta, issues),
    csp: built.csp,
    post: message => frame.postMessage(message, proxyOrigin),
  }
}
