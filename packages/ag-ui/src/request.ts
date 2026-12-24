import type { MessagePart, Thread } from '@ember-marquetry/core'

export type AgUiMessage =
  | { id: string; role: 'user'; content: string }
  | {
      id: string
      role: 'assistant'
      content?: string
      toolCalls?: {
        id: string
        type: 'function'
        function: { name: string; arguments: string }
      }[]
    }
  | { id: string; role: 'tool'; toolCallId: string; content: string; error?: string }

export interface AgUiInputOptions {
  threadId: string
  runId: string
  parentRunId?: string
  /** The frontend tools that the agent can call. */
  tools?: { name: string; description: string; parameters?: unknown }[]
  context?: { description: string; value: string }[]
  forwardedProps?: unknown
  /**
   * Sends the state of each surface as a context entry, so the agent sees what the user changed.
   * Default: true.
   */
  surfaceState?: boolean
  /** The answers to the interrupts of the run that this run continues. */
  resume?: { interruptId: string; status: 'resolved' | 'cancelled'; payload?: unknown }[]
}

type ToolPart = Extract<MessagePart, { type: 'tool' }>

const textOf = (parts: MessagePart[]) =>
  parts.map(part => (part.type === 'text' ? part.text : '')).join('')

function userMessage(message: Thread['messages'][number]): AgUiMessage {
  return { id: message.id, role: 'user', content: textOf(message.parts) }
}

function toolMessage(call: ToolPart): AgUiMessage | undefined {
  const id = `${call.toolCallId}-result`
  if (call.status === 'output-available') {
    const output = call.output
    const content = typeof output === 'string' ? output : JSON.stringify(output ?? null)
    return { id, role: 'tool', toolCallId: call.toolCallId, content }
  }
  if (call.status === 'output-error' || call.status === 'output-denied') {
    const error = call.error ?? call.reason ?? 'The user denied the tool call'
    return { id, role: 'tool', toolCallId: call.toolCallId, content: '', error }
  }
  return undefined
}

function assistantMessages(message: Thread['messages'][number]): AgUiMessage[] {
  const calls = message.parts.filter(
    (part): part is ToolPart => part.type === 'tool' && part.status !== 'input-streaming',
  )
  const assistant: Extract<AgUiMessage, { role: 'assistant' }> = {
    id: message.id,
    role: 'assistant',
  }
  const content = textOf(message.parts)
  if (content !== '') assistant.content = content
  if (calls.length > 0) {
    assistant.toolCalls = calls.map(call => ({
      id: call.toolCallId,
      type: 'function',
      function: { name: call.toolName, arguments: JSON.stringify(call.input ?? {}) },
    }))
  }
  const results = calls.map(toolMessage).filter(m => m !== undefined)
  return [assistant, ...results]
}

type SurfaceEntry = { description: string; value: string }

function surfaceEntry(part: MessagePart): SurfaceEntry | undefined {
  if (part.type !== 'surface' || Object.keys(part.spec.state).length === 0) return undefined
  return {
    description: `The state of the surface "${part.surfaceId}"`,
    value: JSON.stringify(part.spec.state),
  }
}

// The loops use `for...of`, so the messages and the parts can be any iterable.
function surfaceContext(thread: Thread): SurfaceEntry[] {
  const context: SurfaceEntry[] = []
  for (const message of thread.messages) {
    for (const part of message.parts) {
      const entry = surfaceEntry(part)
      if (entry) context.push(entry)
    }
  }
  return context
}

/** Adds each optional field that the caller or the thread sets. */
function addOptional(input: Record<string, unknown>, thread: Thread, options: AgUiInputOptions) {
  if (options.parentRunId !== undefined) input.parentRunId = options.parentRunId
  const state = thread.state
  if (typeof state === 'object' && state !== null) input.state = state
  if (options.tools) input.tools = options.tools
  const context = [...(options.context ?? [])]
  if (options.surfaceState !== false) context.push(...surfaceContext(thread))
  if (context.length > 0) input.context = context
  if (options.forwardedProps !== undefined && options.forwardedProps !== null) {
    input.forwardedProps = options.forwardedProps
  }
  if (options.resume) input.resume = options.resume
}

/**
 * Makes the RunAgentInput of AG-UI 1.0 for the next run. A tool call goes on the assistant
 * message, and its output or error goes in a tool message after it. Reasoning, surfaces and
 * data stay out: AG-UI says that a client does not send its activities back.
 */
export function toAgUiInput(thread: Thread, options: AgUiInputOptions) {
  const messages: AgUiMessage[] = []
  for (const message of thread.messages) {
    if (message.role === 'user') messages.push(userMessage(message))
    else messages.push(...assistantMessages(message))
  }
  const input: Record<string, unknown> = {
    threadId: options.threadId,
    runId: options.runId,
    protocolVersion: '1.0',
    messages,
  }
  addOptional(input, thread, options)
  return input as {
    threadId: string
    runId: string
    protocolVersion: '1.0'
    messages: AgUiMessage[]
  } & Record<string, unknown>
}
