import Component from '@glimmer/component'
import type { TOC } from '@ember/component/template-only'
import { fn } from '@ember/helper'
import { on } from '@ember/modifier'
import type { ComponentLike } from '@glint/template'
import {
  Bubble,
  Button,
  Message,
  TraceCollapsible,
  TraceLine,
  Trace,
  type TraceLineStatus,
} from '@ember-joinery/ember'
import type { MessagePart, ThreadMessage } from '@ember-marquetry/core'
import {
  Render,
  translate,
  type ActionHandler,
  type Message as BuiltInMessage,
  type Registry,
  type RenderCatalog,
} from '@ember-marquetry/ember'
import { uiResourceUri, type UiTool } from '@ember-marquetry/mcp-apps'
import { messages } from '../messages.ts'
import { Markdown } from './markdown.gts'
import { McpApp, type McpAppHandlers, type McpAppResource, type ToolPart } from './mcp-app.gts'

/** What a tool component gets. */
export interface ToolComponentSignature {
  Args: {
    part: ToolPart
    /** Approves the call that waits in `approval-requested`. The next run sends the answer. */
    onApprove: (reason?: string) => void
    /** Refuses the call that waits in `approval-requested`. The next run sends the answer. */
    onDeny: (reason?: string) => void
    /** Records the output of a tool that the app runs. The next run sends it. */
    onOutput: (output: unknown) => void
  }
}

/** The MCP Apps of a chat: a tool whose `_meta.ui.resourceUri` is set shows as an app. */
export interface McpAppsConfig extends McpAppHandlers {
  /** The tools of the MCP server, with their `_meta`. */
  tools: UiTool[]
  /** The sandbox proxy page, on an origin that is not the origin of the app. */
  proxyUrl: string
  loadResource: (uri: string) => Promise<McpAppResource>
}

/** What the parts of a message read from the chat. */
export interface ChatContext {
  readonly catalog: RenderCatalog
  readonly registry: Registry
  readonly actions: Record<string, ActionHandler> | undefined
  readonly toolComponents: Record<string, ComponentLike<ToolComponentSignature>> | undefined
  readonly mcpApps: McpAppsConfig | undefined
  readonly isSafeUrl: ((url: string) => boolean) | undefined
  readonly isSafeImageUrl: ((url: string) => boolean) | undefined
  /** True when a call of the tool in the thread needed the approval of the user. */
  needsApproval(toolName: string): boolean
  approve(part: ToolPart, approved: boolean, reason?: string): void
  output(part: ToolPart, output: unknown): void
  writeSurface(surfaceId: string, state: Record<string, unknown>): void
  /** A built-in string, from the translator of the app. */
  t(message: BuiltInMessage): string
}

/** The part of a type, or `undefined`: a template cannot narrow a union. */
function as<T extends MessagePart['type']>(
  part: MessagePart,
  type: T,
): Extract<MessagePart, { type: T }> | undefined {
  return part.type === type ? (part as Extract<MessagePart, { type: T }>) : undefined
}

const is = (a: unknown, b: unknown): boolean => a === b

/** Text: plain for the user, streamed markdown for the agent. */
export const TextPart: TOC<{
  Args: {
    part: Extract<MessagePart, { type: 'text' }>
    role: string
    isSafeUrl?: (url: string) => boolean
    isSafeImageUrl?: (url: string) => boolean
  }
}> = <template>
  <Bubble
    data-test-mq-part="text"
    @variant={{if (is @role "user") "default" "ghost"}}
    @align={{if (is @role "user") "end" "start"}}
    as |b|
  >
    <b.Content>
      {{#if (is @role "user")}}
        {{@part.text}}
      {{else}}
        <Markdown
          @text={{@part.text}}
          @isSafeUrl={{@isSafeUrl}}
          @isSafeImageUrl={{@isSafeImageUrl}}
        />
      {{/if}}
    </b.Content>
  </Bubble>
</template>

/** Reasoning: a closed trace row that the user can open. */
export const ReasoningPart: TOC<{
  Args: { part: Extract<MessagePart, { type: 'reasoning' }>; streaming: boolean; chat: ChatContext }
}> = <template>
  <Trace data-test-mq-part="reasoning">
    <TraceCollapsible as |c|>
      <c.Trigger>
        <TraceLine @status={{if @streaming "running"}} as |l|>
          <l.Title>{{@chat.t messages.reasoning}}</l.Title>
        </TraceLine>
      </c.Trigger>
      <c.Content><p>{{@part.text}}</p></c.Content>
    </TraceCollapsible>
  </Trace>
</template>

/** A surface of the agent. Its state is controlled, so the thread keeps each change. */
export class SurfacePart extends Component<{
  Args: { part: Extract<MessagePart, { type: 'surface' }>; streaming: boolean; chat: ChatContext }
}> {
  onStateChange = (state: Record<string, unknown>) =>
    this.args.chat.writeSurface(this.args.part.surfaceId, state)

  <template>
    <div data-test-mq-part="surface">
      <Render
        @spec={{@part.spec}}
        @catalog={{@chat.catalog}}
        @registry={{@chat.registry}}
        @streaming={{@streaming}}
        @state={{@part.spec.state}}
        @onStateChange={{this.onStateChange}}
        @actions={{@chat.actions}}
      />
    </div>
  </template>
}

/** The tool part when the app has no component for the tool. */
export class DefaultTool extends Component<ToolComponentSignature> {
  get lineStatus(): TraceLineStatus | undefined {
    const status = this.args.part.status
    if (status === 'output-error') return 'error'
    if (status === 'approval-requested') return 'pending'
    if (status === 'output-available' || status === 'output-denied') return undefined
    return 'running'
  }

  get statusText(): string {
    return translate(this, messages[this.args.part.status])
  }

  get approveLabel(): string {
    return translate(this, messages.approve)
  }

  get denyLabel(): string {
    return translate(this, messages.deny)
  }

  <template>
    <Trace>
      <TraceLine @status={{this.lineStatus}} as |l|>
        <l.Title>{{@part.toolName}}</l.Title>
        <l.Description>{{this.statusText}}</l.Description>
      </TraceLine>
    </Trace>
    {{#if @part.reason}}<p>{{@part.reason}}</p>{{/if}}
    {{#if @part.error}}<p>{{@part.error}}</p>{{/if}}
    {{#if (is @part.status "approval-requested")}}
      <div>
        <Button @size="sm" data-test-mq-tool-approve {{on "click" (fn @onApprove undefined)}}>
          {{this.approveLabel}}
        </Button>
        <Button
          @size="sm"
          @variant="outline"
          data-test-mq-tool-deny
          {{on "click" (fn @onDeny undefined)}}
        >
          {{this.denyLabel}}
        </Button>
      </div>
    {{/if}}
  </template>
}

/** A tool call: an MCP App, the component of the app for the tool, or `DefaultTool`. */
export class ToolPartView extends Component<{ Args: { part: ToolPart; chat: ChatContext } }> {
  /** The app shows after the user approves the call, so it gets no input before. */
  get app(): UiTool | undefined {
    const { status } = this.args.part
    if (status === 'approval-requested' || status === 'output-denied') return undefined
    const tool = this.args.chat.mcpApps?.tools.find(t => t.name === this.args.part.toolName)
    return tool && uiResourceUri(tool).uri !== undefined ? tool : undefined
  }

  get Tool(): ComponentLike<ToolComponentSignature> {
    const components = this.args.chat.toolComponents
    const name = this.args.part.toolName
    return (components && Object.hasOwn(components, name) && components[name]) || DefaultTool
  }

  needsApproval = (toolName: string) => this.args.chat.needsApproval(toolName)
  onApprove = (reason?: string) => this.args.chat.approve(this.args.part, true, reason)
  onDeny = (reason?: string) => this.args.chat.approve(this.args.part, false, reason)
  onOutput = (output: unknown) => this.args.chat.output(this.args.part, output)

  <template>
    <div
      data-test-mq-part="tool"
      data-test-mq-tool={{@part.toolCallId}}
      data-test-mq-status={{@part.status}}
    >
      {{#if this.app}}
        {{#let @chat.mcpApps as |config|}}
          {{#if config}}
            <McpApp
              @part={{@part}}
              @tool={{this.app}}
              @proxyUrl={{config.proxyUrl}}
              @loadResource={{config.loadResource}}
              @serverTools={{config.serverTools}}
              @onOpenLink={{config.onOpenLink}}
              @onMessage={{config.onMessage}}
              @onUpdateModelContext={{config.onUpdateModelContext}}
              @onCallTool={{config.onCallTool}}
              @onReadResource={{config.onReadResource}}
              @approvePermissions={{config.approvePermissions}}
              @approveDomain={{config.approveDomain}}
              @needsApproval={{this.needsApproval}}
            />
          {{/if}}
        {{/let}}
      {{else}}
        <this.Tool
          @part={{@part}}
          @onApprove={{this.onApprove}}
          @onDeny={{this.onDeny}}
          @onOutput={{this.onOutput}}
        />
      {{/if}}
    </div>
  </template>
}

const streamError = (part: Extract<MessagePart, { type: 'data' }>) => {
  if (part.name !== 'stream-error') return undefined
  const data = part.data as { line?: unknown; message?: unknown } | null
  return {
    line: typeof data?.line === 'number' ? data.line : undefined,
    message: typeof data?.message === 'string' ? data.message : '',
  }
}

/** Data: nothing, except a `stream-error`, which shows a small notice. */
export const DataPart: TOC<{
  Args: { part: Extract<MessagePart, { type: 'data' }>; chat: ChatContext }
}> = <template>
  {{#let (streamError @part) as |error|}}
    {{#if error}}
      <p role="status" data-test-mq-part="data" data-test-mq-notice>
        {{#if error.line}}{{@chat.t messages.line}} {{error.line}}: {{/if}}{{error.message}}
      </p>
    {{/if}}
  {{/let}}
</template>

/** The component for the type of the part. */
const Part: TOC<{ Args: { part: MessagePart; message: ThreadMessage; chat: ChatContext } }> = <template>
  {{! This line keeps the indent of the parts, and so the white space of the page. }}
        {{#let (as @part "text") as |p|}}
          {{#if p}}<TextPart
              @part={{p}}
              @role={{@message.role}}
              @isSafeUrl={{@chat.isSafeUrl}}
              @isSafeImageUrl={{@chat.isSafeImageUrl}}
            />{{/if}}
        {{/let}}
        {{#let (as @part "reasoning") as |p|}}
          {{#if p}}<ReasoningPart
              @part={{p}}
              @streaming={{is @message.status "streaming"}}
              @chat={{@chat}}
            />{{/if}}
        {{/let}}
        {{#let (as @part "surface") as |p|}}
          {{#if p}}
            <SurfacePart @part={{p}} @streaming={{is @message.status "streaming"}} @chat={{@chat}} />
          {{/if}}
        {{/let}}
        {{#let (as @part "tool") as |p|}}
          {{#if p}}<ToolPartView @part={{p}} @chat={{@chat}} />{{/if}}
        {{/let}}
        {{#let (as @part "data") as |p|}}
          {{#if p}}<DataPart @part={{p}} @chat={{@chat}} />{{/if}}
        {{/let}}
</template>

/** The id that the agent gives the part. It does not change while the part streams. */
function idOf(part: MessagePart): string {
  if (part.type === 'tool') return part.toolCallId
  if (part.type === 'surface') return part.surfaceId
  return part.id ?? ''
}

/**
 * The parts with a key. A part keeps its place and its id. Another part in the same place, in a
 * thread that the owner replaces, gets its own component: it does not get an open dialog, or the
 * answer of an action, of the part before.
 */
const keyed = (parts: MessagePart[]) =>
  parts.map((part, index) => ({ part, key: `${index}:${idOf(part)}` }))

/** One message of the thread, with a component for each part. */
export const ChatMessage: TOC<{ Args: { message: ThreadMessage; chat: ChatContext } }> = <template>
  <Message
    @align={{if (is @message.role "user") "end" "start"}}
    data-test-mq-message={{@message.id}}
    data-test-mq-role={{@message.role}}
    data-test-mq-status={{@message.status}}
    as |m|
  >
    <m.Content>
      {{#each (keyed @message.parts) key="key" as |item|~}}
        <Part @part={{item.part}} @message={{@message}} @chat={{@chat}} />
      {{~/each}}
    </m.Content>
  </Message>
</template>
