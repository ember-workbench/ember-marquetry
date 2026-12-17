import type { AgentEvent, ChatTransport, Thread } from '@ember-marquetry/core'
import { Harness, selector, type HarnessInit } from '@ember-marquetry/test-support'

/**
 * The `data-test-mq-*` attributes of the chat components. They are public API: the harnesses
 * find the parts with them, and your tests can use them too.
 */
export const chatAttributes = {
  chat: 'data-test-mq-chat',
  input: 'data-test-mq-chat-input',
  send: 'data-test-mq-chat-send',
  stop: 'data-test-mq-chat-stop',
  error: 'data-test-mq-chat-error',
  /** The id of a message. */
  message: 'data-test-mq-message',
  /** `user` or `assistant`, on the element of a message. */
  role: 'data-test-mq-role',
  /** The status of a message, or of a tool call. */
  status: 'data-test-mq-status',
  /** The type of a part: `text`, `reasoning`, `surface`, `tool` or `data`. */
  part: 'data-test-mq-part',
  /** The id of a tool call. */
  tool: 'data-test-mq-tool',
  approve: 'data-test-mq-tool-approve',
  deny: 'data-test-mq-tool-deny',
  notice: 'data-test-mq-notice',
  markdown: 'data-test-mq-markdown',
  /** The id of the tool call that an MCP App shows. */
  mcpApp: 'data-test-mq-mcp-app',
  mcpAppError: 'data-test-mq-mcp-app-error',
} as const

const text = (element: Element | null | undefined) =>
  (element?.textContent ?? '').replace(/\s+/g, ' ').trim()

/**
 * Reads and drives a `<Chat>`.
 *
 *   const chat = new ChatHarness()
 *   await chat.send('Show my orders')
 *   await chat.messages[1]!.read('text').should.equal('Here are your orders.')
 *
 * `send` waits for the end of the run. While a stream stays open, do not wait for it: use
 * `waitUntil(() => chat.isStreaming)`, then `chat.stop()`.
 */
export class ChatHarness extends Harness {
  get element(): HTMLElement {
    return this.query(selector(chatAttributes.chat), 'chat')
  }

  /** The text field of the composer. */
  get input(): HTMLTextAreaElement {
    return this.query(selector(chatAttributes.input), 'chat input') as HTMLTextAreaElement
  }

  /** The text of the label of the text field. */
  get label(): string {
    return text(this.input.labels?.[0])
  }

  get sendButton(): HTMLButtonElement {
    return this.query(selector(chatAttributes.send), 'send button') as HTMLButtonElement
  }

  /** True while a run streams: the stop button shows. */
  get isStreaming(): boolean {
    return this.queryAll(selector(chatAttributes.stop)).length > 0
  }

  /** The error of the thread, or `''`. */
  get error(): string {
    return text(this.queryAll(selector(chatAttributes.error))[0])
  }

  /** Each message, in order. */
  get messages(): MessageHarness[] {
    return this.queryAll(selector(chatAttributes.message)).map(
      element =>
        new MessageHarness(
          element.getAttribute(chatAttributes.message) ?? '',
          this.within(this.element),
        ),
    )
  }

  /** The text of each notice, for example a line of the stream that is not valid. */
  get notices(): string[] {
    return this.queryAll(selector(chatAttributes.notice)).map(text)
  }

  /** The tool call with this id. */
  tool(toolCallId: string): ToolPartHarness {
    return new ToolPartHarness(toolCallId, this.within(this.element))
  }

  /** Types `message` and clicks the send button. */
  async send(message: string): Promise<void> {
    await this.fillInto(this.input, message)
    await this.clickOn(this.sendButton)
  }

  /** Clicks the stop button. */
  async stop(): Promise<void> {
    await this.clickOn(this.query(selector(chatAttributes.stop), 'stop button'))
  }
}

/** One message of a chat, by its id. */
export class MessageHarness extends Harness {
  readonly id: string

  constructor(id: string, options: HarnessInit = {}) {
    super(options)
    this.id = id
  }

  get element(): HTMLElement {
    return this.query(selector(chatAttributes.message, this.id), `message "${this.id}"`)
  }

  get role(): string {
    return this.element.getAttribute(chatAttributes.role) ?? ''
  }

  /** `streaming`, `done`, `error` or `aborted`. */
  get status(): string {
    return this.element.getAttribute(chatAttributes.status) ?? ''
  }

  /** All the text of the message, with the whitespace collapsed. */
  get text(): string {
    return text(this.element)
  }

  /** The type of each part, in order. */
  get parts(): string[] {
    return [...this.element.querySelectorAll(selector(chatAttributes.part))].map(
      part => part.getAttribute(chatAttributes.part) ?? '',
    )
  }
}

/** The part of one tool call, by the id of the call. */
export class ToolPartHarness extends Harness {
  readonly toolCallId: string

  constructor(toolCallId: string, options: HarnessInit = {}) {
    super(options)
    this.toolCallId = toolCallId
  }

  get element(): HTMLElement {
    return this.query(selector(chatAttributes.tool, this.toolCallId), `tool "${this.toolCallId}"`)
  }

  /** The status of the call, for example `approval-requested`. */
  get status(): string {
    return this.element.getAttribute(chatAttributes.status) ?? ''
  }

  get text(): string {
    return text(this.element)
  }

  /** True while the approve and deny buttons show. */
  get waitsForApproval(): boolean {
    return this.element.querySelector(selector(chatAttributes.approve)) !== null
  }

  async approve(): Promise<void> {
    await this.clickOn(
      this.query(`${this.#scope} ${selector(chatAttributes.approve)}`, 'approve button'),
    )
  }

  async deny(): Promise<void> {
    await this.clickOn(this.query(`${this.#scope} ${selector(chatAttributes.deny)}`, 'deny button'))
  }

  get #scope(): string {
    return selector(chatAttributes.tool, this.toolCallId)
  }
}

/** The `<McpApp>` of one tool call. */
export class McpAppHarness extends Harness {
  readonly toolCallId: string

  constructor(toolCallId: string, options: HarnessInit = {}) {
    super(options)
    this.toolCallId = toolCallId
  }

  get element(): HTMLElement {
    return this.query(
      selector(chatAttributes.mcpApp, this.toolCallId),
      `MCP App "${this.toolCallId}"`,
    )
  }

  /** The frame of the sandbox proxy, or `null` before it shows. */
  get frame(): HTMLIFrameElement | null {
    return this.element.querySelector('iframe')
  }

  /** The error that stops the app, or `''`. */
  get error(): string {
    return text(this.element.querySelector(selector(chatAttributes.mcpAppError)))
  }
}

/**
 * Reads a `<Markdown>`: the first one in the scope, or the one in `{ within }`.
 *
 *   const markdown = new MarkdownHarness()
 *   await markdown.headings().should.eql(['Release notes'])
 *   await markdown.scripts().should.equal(0)
 */
export class MarkdownHarness extends Harness {
  get element(): HTMLElement {
    return this.query(selector(chatAttributes.markdown), 'markdown')
  }

  /** All the text, with the whitespace collapsed. HTML in the markdown stays text. */
  async text(): Promise<string> {
    return text(this.element)
  }

  /** The text of each heading, in order. */
  async headings(): Promise<string[]> {
    return this.#texts('h1, h2, h3, h4, h5, h6')
  }

  /** The text of each bold (`**`) span, in order. */
  async bold(): Promise<string[]> {
    return this.#texts('strong')
  }

  /** The number of tables. */
  async tables(): Promise<number> {
    return this.element.querySelectorAll('table').length
  }

  /** The number of `<script>` elements. It is always 0: markdown never renders HTML. */
  async scripts(): Promise<number> {
    return this.element.querySelectorAll('script').length
  }

  /** The `href` of each link that renders. A link with an unsafe URL shows as its text. */
  async links(): Promise<string[]> {
    return [...this.element.querySelectorAll('a[href]')].map(link => link.getAttribute('href')!)
  }

  #texts(css: string): string[] {
    return [...this.element.querySelectorAll(css)].map(text)
  }
}

/** A chat transport that a test controls. No model and no network are necessary. */
export interface ScriptedTransport extends ChatTransport {
  /** The thread of each `send`, in order. */
  readonly threads: Thread[]
  /** True after the signal of the last run aborted. */
  readonly aborted: boolean
  /** Sends events to the run that streams now, or to the next run. */
  push(...events: AgentEvent[]): void
  /** Ends the run that streams now, or the next run. It adds no `finish` event. */
  end(): void
  /** Makes the run throw `error` after the events that wait. */
  fail(error: unknown): void
}

type Item = { event: AgentEvent } | { error: unknown } | { done: true }

/**
 * Makes a chat transport for tests. Each `send` plays the next reply of `replies` and ends.
 * After the last reply, a run waits for `push`, `end` and `fail`. An abort removes the events
 * that the run did not read.
 *
 *   const transport = scriptedTransport([
 *     [{ type: 'run-start' }, { type: 'text', messageId: 'm1', delta: 'Hello' }, { type: 'finish' }],
 *   ])
 */
export function scriptedTransport(replies: readonly AgentEvent[][] = []): ScriptedTransport {
  const threads: Thread[] = []
  const queue: Item[] = []
  let wake: (() => void) | undefined
  let aborted = false

  const add = (item: Item) => {
    queue.push(item)
    wake?.()
  }

  async function* read(signal: AbortSignal): AsyncGenerator<AgentEvent> {
    while (!signal.aborted) {
      const item = queue.shift()
      if (!item) {
        await new Promise<void>(resolve => (wake = resolve))
        wake = undefined
        continue
      }
      if ('event' in item) yield item.event
      else if ('error' in item) throw item.error
      else return
    }
  }

  return {
    threads,
    get aborted() {
      return aborted
    },
    send(thread, signal) {
      const reply = replies[threads.length]
      threads.push(thread)
      aborted = false
      if (reply) queue.push(...reply.map(event => ({ event })), { done: true })
      const onAbort = () => {
        aborted = true
        // The next run does not get the events that this run did not read.
        queue.length = 0
        wake?.()
      }
      if (signal.aborted) onAbort()
      else signal.addEventListener('abort', onAbort, { once: true })
      return read(signal)
    },
    push: (...events) => events.forEach(event => add({ event })),
    end: () => add({ done: true }),
    fail: error => add({ error }),
  }
}
