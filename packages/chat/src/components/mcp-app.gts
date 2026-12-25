import Component from '@glimmer/component'
import { tracked } from '@glimmer/tracking'
import { registerDestructor } from '@ember/destroyable'
import { waitForPromise } from '@ember/test-waiters'
import { modifier } from 'ember-modifier'
import { Alert } from '@ember-joinery/ember'
import type { MessagePart } from '@ember-marquetry/core'
import { translate } from '@ember-marquetry/ember'
import {
  createAppHost,
  PERMISSION_FEATURES,
  uiResourceUri,
  type AppHost,
  type AppHostOptions,
  type CallToolResult,
  type PermissionName,
  type UiCsp,
  type UiPermissions,
  type UiTool,
} from '@ember-marquetry/mcp-apps'
import { messages } from '../messages.ts'

export type ToolPart = Extract<MessagePart, { type: 'tool' }>

/** What `@loadResource` gives: the HTML of the `ui://` resource, and its `_meta.ui`. */
export interface McpAppResource {
  html: string
  csp?: UiCsp
  permissions?: UiPermissions
}

/** The handlers for the requests of an app. Each request without a handler fails. */
export type McpAppHandlers = Pick<
  AppHostOptions,
  | 'onOpenLink'
  | 'onMessage'
  | 'onUpdateModelContext'
  | 'onCallTool'
  | 'onReadResource'
  | 'approvePermissions'
  | 'approveDomain'
  | 'serverTools'
> & {
  /**
   * True for a tool whose call needs the approval of the user. The app cannot call such a tool:
   * the host refuses the call. The tool of the part needs approval when the part has an
   * `approvalId`. In a chat, each tool that needed an approval in the thread needs it.
   */
  needsApproval?: (toolName: string) => boolean
}

export interface McpAppSignature {
  Args: McpAppHandlers & {
    /** The tool call that the app shows. */
    part: ToolPart
    /** The tool, with the `ui://` resource in `_meta.ui.resourceUri`. */
    tool: UiTool
    /** The sandbox proxy page, on an origin that is not the origin of the app. */
    proxyUrl: string
    /** Reads the `ui://` resource, for example with `resources/read` on the MCP server. */
    loadResource: (uri: string) => Promise<McpAppResource>
    /** The name of the frame. Default: the name of the tool. */
    title?: string
  }
  Element: HTMLDivElement
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** A tool output as a `CallToolResult`. Other values go in `structuredContent`, and as text. */
function toResult(output: unknown): CallToolResult {
  if (isRecord(output) && Array.isArray(output.content)) return output as unknown as CallToolResult
  return {
    content: [{ type: 'text', text: JSON.stringify(output) ?? '' }],
    structuredContent: output,
  }
}

/** Sends the end of the tool call to the app. False when the call has not ended. */
function sendResult(host: AppHost, part: ToolPart): boolean {
  if (part.status === 'output-available') {
    host.sendToolResult(toResult(part.output))
    return true
  }
  if (part.status === 'output-error') {
    host.sendToolCancelled(part.error ?? 'error')
    return true
  }
  if (part.status === 'output-denied') {
    host.sendToolCancelled('denied')
    return true
  }
  return false
}

const message = (error: unknown) => (error instanceof Error ? error.message : String(error))

/**
 * Shows an MCP App for a tool call. The frame loads the sandbox proxy from `@proxyUrl`, on a
 * second origin, and the proxy makes the app frame with no `allow-same-origin`. The host sends
 * the tool input and then the result, as the part changes. A proxy on the origin of the app is
 * refused.
 *
 *   <McpApp @part={{part}} @tool={{tool}} @proxyUrl="https://apps.example.com/sandbox.html"
 *     @loadResource={{this.readResource}} @onOpenLink={{this.openLink}} />
 */
export class McpApp extends Component<McpAppSignature> {
  @tracked error: string | undefined
  @tracked host: AppHost | undefined
  /** The app that this component shows: the call, the tool, the resource and the proxy page. */
  #app: string | undefined
  /** The number of the last start. A load of a start before it is too late. */
  #start = 0
  /** The host of `#app`, for code that must not track it. Nothing while the app loads. */
  #started: AppHost | undefined
  /** The host before it, which can still wait for the answer to its teardown. */
  #old: AppHost | undefined
  #inputSent = false
  #resultSent = false

  get title(): string {
    return this.args.title ?? this.args.tool.name
  }

  /**
   * Loads the resource, starts the host, and then loads the proxy page in the frame. A change of
   * the part runs this again, so it starts again only for another app or another proxy page.
   */
  setup = modifier((frame: HTMLIFrameElement) => {
    const { part, tool, proxyUrl } = this.args
    const app = JSON.stringify([part.toolCallId, tool.name, uiResourceUri(tool).uri, proxyUrl])
    if (app === this.#app) return
    this.#app = app
    // The host reads and changes tracked state, which a modifier must not do while it runs.
    const old = this.#started
    this.#started = undefined
    if (old) {
      this.#old = old
      queueMicrotask(() => void old.teardown('closed'))
    }
    void waitForPromise(this.#run(frame, ++this.#start))
  })

  /** Sends the tool input and the result to the app, when they are there. */
  sync = modifier((_frame: HTMLIFrameElement, [host, part]: [AppHost | undefined, ToolPart]) => {
    if (!host || host !== this.#started || part.status === 'input-streaming') return
    if (!this.#inputSent) {
      this.#inputSent = true
      host.sendToolInput(isRecord(part.input) ? part.input : {})
    }
    if (!this.#resultSent) this.#resultSent = sendResult(host, part)
  })

  /**
   * The handler for `tools/call`. A call from the app has no approval step, so the app cannot
   * call a tool that needs the approval of the user.
   */
  #callTool(): AppHostOptions['onCallTool'] {
    const call = this.args.onCallTool
    if (!call) return undefined
    return (name, args) => {
      const { part, needsApproval } = this.args
      if ((part.approvalId !== undefined && name === part.toolName) || needsApproval?.(name)) {
        return Promise.reject(new Error(`The tool "${name}" needs the approval of the user`))
      }
      return call(name, args)
    }
  }

  /** Reads the resource of the tool. On a failure, it sets `error` and gives no resource. */
  async #loadResource(start: number): Promise<McpAppResource | undefined> {
    const failed = translate(this, messages.appFailed)
    const { uri } = uiResourceUri(this.args.tool)
    if (uri === undefined) {
      this.error = `${failed}: the tool "${this.args.tool.name}" has no ui:// resource`
      return undefined
    }
    try {
      return await this.args.loadResource(uri)
    } catch (error) {
      // A late failure of the app before this one is not an error of this one.
      if (start === this.#start) this.error = `${failed}: ${message(error)}`
      return undefined
    }
  }

  #createHost(frame: HTMLIFrameElement, resource: McpAppResource, approved: PermissionName[]) {
    const { proxyUrl } = this.args
    return createAppHost({
      window,
      frame: frame.contentWindow!,
      hostOrigin: window.location.origin,
      proxyOrigin: new URL(proxyUrl, window.location.href).origin,
      resource: {
        html: resource.html,
        meta: { csp: resource.csp ?? {}, permissions: resource.permissions ?? {} },
      },
      tool: this.args.tool,
      serverTools: this.args.serverTools ?? [this.args.tool],
      approvePermissions: () => approved,
      // An app that declares a domain gets it only when the app approves it.
      approveDomain: this.args.approveDomain ?? (() => false),
      onOpenLink: this.args.onOpenLink,
      onMessage: this.args.onMessage,
      onUpdateModelContext: this.args.onUpdateModelContext,
      onCallTool: this.#callTool(),
      onReadResource: this.args.onReadResource,
      onSizeChange: ({ height }) => (frame.style.height = `${height}px`),
    })
  }

  async #run(frame: HTMLIFrameElement, start: number): Promise<void> {
    const resource = await this.#loadResource(start)
    if (!resource || this.isDestroying || start !== this.#start) return

    const requested = (Object.keys(PERMISSION_FEATURES) as PermissionName[]).filter(
      name => resource.permissions?.[name] !== undefined,
    )
    const approved = this.args.approvePermissions?.(requested) ?? []
    const { proxyUrl } = this.args
    try {
      const host = this.#createHost(frame, resource, approved)
      registerDestructor(this, () => void host.teardown('closed'))
      // The two hosts have the same frame, so the old one must not wait and answer the new app.
      this.#old?.dispose()
      host.start()
      this.#started = host
      this.#inputSent = false
      this.#resultSent = false
      this.host = host
      // The proxy frame delegates the approved features to the app frame.
      if (approved.length > 0) {
        frame.setAttribute('allow', approved.map(name => PERMISSION_FEATURES[name]).join('; '))
      } else frame.removeAttribute('allow')
      // The host listens before the proxy page loads, so it gets the first message.
      frame.src = proxyUrl
    } catch (error) {
      this.error = `${translate(this, messages.appFailed)}: ${message(error)}`
    }
  }

  <template>
    <div data-test-mq-mcp-app={{@part.toolCallId}} ...attributes>
      {{#if this.error}}
        <Alert role="status" data-test-mq-mcp-app-error as |a|>
          <a.Description>{{this.error}}</a.Description>
        </Alert>
      {{else}}
        <iframe
          title={{this.title}}
          sandbox="allow-scripts allow-same-origin"
          referrerpolicy="no-referrer"
          style="border: 0; width: 100%;"
          {{this.setup}}
          {{this.sync this.host @part}}
        ></iframe>
      {{/if}}
    </div>
  </template>
}
