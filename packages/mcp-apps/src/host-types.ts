import type { PermissionName } from './shared'
import type { UiTool } from './tools'
import type { UiCsp, UiResourceMeta } from './types'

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
