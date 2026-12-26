import Component from '@glimmer/component'
import { tracked } from '@glimmer/tracking'
import { isDestroying } from '@ember/destroyable'
import { on } from '@ember/modifier'
import { guidFor } from '@ember/object/internals'
import { waitForPromise } from '@ember/test-waiters'
import type { ComponentLike } from '@glint/template'
import {
  Alert,
  Button,
  Label,
  MessageScrollerProvider,
  Textarea,
} from '@ember-joinery/ember'
import {
  addToolOutput,
  addUserMessage,
  answerToolApproval,
  emptyThread,
  reduceThread,
  setSurfaceState,
  type AgentEvent,
  type ChatTransport,
  type Thread,
} from '@ember-marquetry/core'
import {
  translate,
  type ActionHandler,
  type Message as BuiltInMessage,
  type Registry,
  type RenderCatalog,
} from '@ember-marquetry/ember'
import { messages } from '../messages.ts'
import type { ToolPart } from './mcp-app.gts'
import {
  ChatMessage,
  type ChatContext,
  type McpAppsConfig,
  type ToolComponentSignature,
} from './parts.gts'

export interface ChatSignature {
  Args: {
    /** Sends the thread to the agent, and gives the events of the reply. */
    transport: ChatTransport
    /** The catalog and the registry of the surfaces that the agent builds. */
    catalog: RenderCatalog
    registry: Registry
    /** Controlled thread. Pass it together with `@onThreadChange`. */
    thread?: Thread
    /** Runs after each change of the thread, with the new thread. */
    onThreadChange?: (thread: Thread) => void
    /** Tool name to the component that shows a call of the tool. */
    toolComponents?: Record<string, ComponentLike<ToolComponentSignature>>
    /** The MCP Apps: a tool with a `ui://` resource shows as an app. */
    mcpApps?: McpAppsConfig
    /** Catalog action name to handler, for the surfaces. */
    actions?: Record<string, ActionHandler>
    /** Says if a link or an image in the markdown can use a URL. */
    isSafeUrl?: (url: string) => boolean
    /** Says if an image in the markdown can use a URL. Default: a relative URL only. */
    isSafeImageUrl?: (url: string) => boolean
    /** The label of the text field. Default: "Message". */
    label?: string
  }
  Element: HTMLElement
}

/** True when a tool of the last message waits for the user or for the app. */
function waits(thread: Thread): boolean {
  const last = thread.messages.at(-1)
  return (
    last?.role !== 'assistant' ||
    last.parts.some(
      part =>
        part.type === 'tool' &&
        (part.status === 'approval-requested' || part.status === 'input-available'),
    )
  )
}

const errorEvent = (error: unknown): AgentEvent => ({
  type: 'error',
  message: error instanceof Error ? error.message : String(error),
})

const finishEvent = (aborted: boolean): AgentEvent =>
  aborted ? { type: 'finish', aborted: true } : { type: 'finish' }

/**
 * A chat thread with an agent: the messages, a composer, and a stop button while a reply
 * streams. Each message part has its component: markdown text, reasoning, surfaces with
 * `<Render>`, tool calls with approvals, and MCP Apps.
 *
 *   <Chat @transport={{this.transport}} @catalog={{catalog}} @registry={{registry}} />
 *
 * The thread is uncontrolled unless you give `@thread` and `@onThreadChange`. An answer to an
 * approval, or the output of a tool of the app, starts the next run when no other tool waits.
 * An answer that arrives while a reply streams starts the next run when that reply ends.
 */
export class Chat extends Component<ChatSignature> implements ChatContext {
  @tracked local: Thread = emptyThread()
  @tracked draft = ''
  @tracked running = false
  #controller: AbortController | undefined
  /** The thread that this chat wrote last during a run. Each event of the run changes it. */
  #latest: Thread | undefined
  /** True when an answer or a tool output arrived while a run streamed. */
  #answered = false

  readonly inputId = `${guidFor(this)}-input`

  get thread(): Thread {
    return this.args.thread ?? this.local
  }

  get catalog(): RenderCatalog {
    return this.args.catalog
  }

  get registry(): Registry {
    return this.args.registry
  }

  get actions() {
    return this.args.actions
  }

  get toolComponents() {
    return this.args.toolComponents
  }

  get mcpApps() {
    return this.args.mcpApps
  }

  get isSafeUrl() {
    return this.args.isSafeUrl
  }

  get isSafeImageUrl() {
    return this.args.isSafeImageUrl
  }

  get label(): string {
    return this.args.label ?? this.t(messages.composerLabel)
  }

  t = (message: BuiltInMessage): string => translate(this, message)

  /** The thread to change: during a run, the last thread of the run. */
  get #base(): Thread {
    return (this.running && this.#latest) || this.thread
  }

  #update(next: Thread): void {
    if (isDestroying(this)) return
    if (this.running) this.#latest = next
    if (this.args.thread === undefined) this.local = next
    this.args.onThreadChange?.(next)
  }

  setDraft = (value: string) => (this.draft = value)

  submit = (event: SubmitEvent) => {
    event.preventDefault()
    const text = this.draft.trim()
    if (text === '' || this.running) return
    this.draft = ''
    const next = addUserMessage(this.#base, text)
    this.#update(next)
    this.#run(next)
  }

  stop = () => this.#controller?.abort()

  needsApproval = (toolName: string): boolean =>
    this.#base.messages.some(message =>
      message.parts.some(
        part => part.type === 'tool' && part.toolName === toolName && part.approvalId !== undefined,
      ),
    )

  approve(part: ToolPart, approved: boolean, reason?: string): void {
    if (part.approvalId === undefined) return
    this.#continue(answerToolApproval(this.#base, part.approvalId, approved, reason))
  }

  output(part: ToolPart, output: unknown): void {
    this.#continue(addToolOutput(this.#base, part.toolCallId, { output }))
  }

  writeSurface(surfaceId: string, state: Record<string, unknown>): void {
    this.#update(setSurfaceState(this.#base, surfaceId, state))
  }

  /** Writes `next`, and starts a run from it when no tool waits. */
  #continue(next: Thread): void {
    this.#update(next)
    // During a run, the end of the run starts the next run.
    if (this.running) this.#answered = true
    else if (!waits(next)) this.#run(next)
  }

  // A run starts from the thread that this chat made: the owner can write `@thread` later.
  #run(start: Thread): void {
    const controller = new AbortController()
    this.#controller = controller
    this.#latest = start
    this.#answered = false
    this.running = true
    void waitForPromise(this.#read(controller))
  }

  async #read(controller: AbortController): Promise<void> {
    const apply = (event: AgentEvent) => this.#update(reduceThread(this.#base, event))
    try {
      for await (const event of this.args.transport.send(this.#base, controller.signal)) {
        if (isDestroying(this)) break
        apply(event)
      }
    } catch (error) {
      // An error after an abort is the result of the abort.
      if (!controller.signal.aborted) apply(errorEvent(error))
    } finally {
      // A transport that stops with no `finish` or `error` still ends the message.
      if (this.#base.status === 'streaming') apply(finishEvent(controller.signal.aborted))
      this.#endRun(controller)
    }
  }

  #endRun(controller: AbortController): void {
    // Read the thread before `#latest` goes: then `#base` is `@thread`, which can be older.
    const end = this.#base
    const answered = this.#answered
    this.running = false
    this.#controller = undefined
    this.#latest = undefined
    this.#answered = false
    if (answered && !controller.signal.aborted && !isDestroying(this) && !waits(end)) {
      this.#run(end)
    }
  }

  override willDestroy(): void {
    super.willDestroy()
    this.#controller?.abort()
  }

  <template>
    <section class="mq-chat" data-test-mq-chat ...attributes>
      <MessageScrollerProvider @autoScroll={{true}} as |s|>
        <s.Root>
          <s.Viewport @label={{this.t messages.transcript}}>
            <s.Content>
              {{#each this.thread.messages key="id" as |message|}}
                {{! No @scrollAnchor: with two anchors in a frame of no height, the Joinery
                  scroller hangs the page when it is removed. }}
                <s.Item @messageId={{message.id}}>
                  <ChatMessage @message={{message}} @chat={{this}} />
                </s.Item>
              {{/each}}
            </s.Content>
          </s.Viewport>
          <s.Button />
        </s.Root>
      </MessageScrollerProvider>
      {{#if this.thread.error}}
        {{! The default variant: Joinery draws a destructive description under 4.5:1. }}
        <Alert data-test-mq-chat-error as |a|>
          <a.Description>{{this.thread.error}}</a.Description>
        </Alert>
      {{/if}}
      <form {{on "submit" this.submit}}>
        <Label for={{this.inputId}}>{{this.label}}</Label>
        <Textarea
          id={{this.inputId}}
          data-test-mq-chat-input
          @value={{this.draft}}
          @onValueChange={{this.setDraft}}
        />
        {{#if this.running}}
          <Button type="button" @variant="outline" data-test-mq-chat-stop {{on "click" this.stop}}>
            {{this.t messages.stop}}
          </Button>
        {{/if}}
        <Button type="submit" disabled={{this.running}} data-test-mq-chat-send>
          {{this.t messages.send}}
        </Button>
      </form>
    </section>
  </template>
}
