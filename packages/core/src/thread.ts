import type { AgentEvent } from './agent-events'
import { applyPatch, deepEqual } from './patch'
import { emptySpec, type Spec } from './spec'
import { isSpec } from './stream'

export type ToolStatus =
  | 'input-streaming'
  | 'input-available'
  | 'approval-requested'
  /** The user approved the call, and the tool did not run yet. */
  | 'approval-responded'
  | 'output-available'
  | 'output-error'
  /** The user refused the call. */
  | 'output-denied'

export type MessagePart =
  | { type: 'text'; id: string; text: string }
  | { type: 'reasoning'; id: string; text: string }
  /** A user interface that the agent builds. `errors` lists the patches that did not apply. */
  | { type: 'surface'; surfaceId: string; spec: Spec; errors: string[] }
  | {
      type: 'tool'
      toolCallId: string
      toolName: string
      status: ToolStatus
      /** The input as the model writes it, before it is complete JSON. */
      inputText: string
      input?: unknown
      output?: unknown
      error?: string
      approvalId?: string
      /** The answer of the user to the approval request. */
      approved?: boolean
      reason?: string
    }
  | { type: 'data'; name: string; id?: string; data: unknown }

export type MessageStatus = 'streaming' | 'done' | 'error' | 'aborted'

export interface ThreadMessage {
  id: string
  role: 'user' | 'assistant'
  status: MessageStatus
  parts: MessagePart[]
}

export interface Thread {
  messages: ThreadMessage[]
  /** `idle` before the first run. */
  status: 'idle' | MessageStatus
  error?: string
  /** The state that the agent shares with the app (AG-UI `STATE_SNAPSHOT`). */
  state: unknown
  /** The state patches that did not apply. */
  stateErrors: string[]
}

/**
 * Sends a thread to an agent, and gives the events of its reply. The adapter packages make
 * transports for the AI SDK, AG-UI and plain JSONL endpoints.
 */
export interface ChatTransport {
  send(thread: Thread, signal: AbortSignal): AsyncIterable<AgentEvent>
}

/** The surface part of a thread, from the last message back. */
export function findSurface(
  thread: Thread,
  surfaceId: string,
): Extract<MessagePart, { type: 'surface' }> | undefined {
  const at = findPart(thread, part => part.type === 'surface' && part.surfaceId === surfaceId)
  return (
    at && (thread.messages[at.message]!.parts[at.part] as Extract<MessagePart, { type: 'surface' }>)
  )
}

// A random id, so the ids of a thread that the app restores from storage do not repeat.
const nextId = (prefix: string) => `${prefix}-${globalThis.crypto.randomUUID()}`

export function emptyThread(): Thread {
  return { messages: [], status: 'idle', state: undefined, stateErrors: [] }
}

/** Adds a message from the user. */
export function addUserMessage(thread: Thread, text: string, id = nextId('user')): Thread {
  const message: ThreadMessage = {
    id,
    role: 'user',
    status: 'done',
    parts: [{ type: 'text', id, text }],
  }
  return { ...thread, messages: [...thread.messages, message] }
}

function replaceAt<T>(list: readonly T[], index: number, item: T): T[] {
  const copy = list.slice()
  copy[index] = item
  return copy
}

/** The index of the assistant message that streams now. A new message when there is none. */
function current(thread: Thread): { thread: Thread; index: number } {
  const last = thread.messages.at(-1)
  if (last?.role === 'assistant' && last.status === 'streaming') {
    return { thread, index: thread.messages.length - 1 }
  }
  const message: ThreadMessage = {
    id: nextId('assistant'),
    role: 'assistant',
    status: 'streaming',
    parts: [],
  }
  return {
    thread: { ...thread, status: 'streaming', messages: [...thread.messages, message] },
    index: thread.messages.length,
  }
}

/** Changes the parts of the current assistant message. */
function editParts(thread: Thread, edit: (parts: MessagePart[]) => MessagePart[]): Thread {
  const { thread: next, index } = current(thread)
  const message = next.messages[index]!
  const parts = edit(message.parts)
  if (parts === message.parts && next === thread) return thread
  return { ...next, messages: replaceAt(next.messages, index, { ...message, parts }) }
}

/** Finds a part in any message, from the last message back. */
function findPart(
  thread: Thread,
  test: (part: MessagePart) => boolean,
): { message: number; part: number } | undefined {
  for (let message = thread.messages.length - 1; message >= 0; message--) {
    const part = thread.messages[message]!.parts.findIndex(test)
    if (part !== -1) return { message, part }
  }
  return undefined
}

function updatePart(thread: Thread, at: { message: number; part: number }, part: MessagePart) {
  const message = thread.messages[at.message]!
  return {
    ...thread,
    messages: replaceAt(thread.messages, at.message, {
      ...message,
      parts: replaceAt(message.parts, at.part, part),
    }),
  }
}

function appendText(thread: Thread, type: 'text' | 'reasoning', id: string, delta: string) {
  if (delta === '') return thread
  return editParts(thread, parts => {
    const index = parts.findIndex(part => part.type === type && part.id === id)
    if (index === -1) return [...parts, { type, id, text: delta }]
    const part = parts[index] as { type: typeof type; id: string; text: string }
    return replaceAt(parts, index, { ...part, text: part.text + delta })
  })
}

type ToolPart = Extract<MessagePart, { type: 'tool' }>

/** Changes the tool part of a call in any message, or adds it to the current message. */
function editTool(
  thread: Thread,
  toolCallId: string,
  toolName: string,
  edit: (part: ToolPart) => ToolPart,
): Thread {
  const at = findPart(thread, part => part.type === 'tool' && part.toolCallId === toolCallId)
  if (at) {
    const part = thread.messages[at.message]!.parts[at.part] as ToolPart
    return updatePart(thread, at, edit(part))
  }
  const fresh: ToolPart = {
    type: 'tool',
    toolCallId,
    toolName,
    status: 'input-streaming',
    inputText: '',
  }
  return editParts(thread, parts => [...parts, edit(fresh)])
}

function applySpec(thread: Thread, event: Extract<AgentEvent, { type: 'spec' }>): Thread {
  const test = (part: MessagePart) => part.type === 'surface' && part.surfaceId === event.surfaceId
  const at = findPart(thread, test)
  const part = (at && thread.messages[at.message]!.parts[at.part]) as
    Extract<MessagePart, { type: 'surface' }> | undefined
  const base = part ?? {
    type: 'surface' as const,
    surfaceId: event.surfaceId,
    spec: emptySpec(),
    errors: [],
  }
  let next: MessagePart
  try {
    const spec = applyPatch(base.spec, event.op)
    if (!isSpec(spec)) throw new Error('The patch makes a document that is not a spec')
    next = { ...base, spec }
  } catch (error) {
    next = { ...base, errors: [...base.errors, (error as Error).message] }
  }
  return at ? updatePart(thread, at, next) : editParts(thread, parts => [...parts, next])
}

function finish(thread: Thread, status: MessageStatus, error?: string): Thread {
  const last = thread.messages.at(-1)
  const messages =
    last?.role === 'assistant' && last.status === 'streaming'
      ? replaceAt(thread.messages, thread.messages.length - 1, { ...last, status })
      : thread.messages
  const next: Thread = { ...thread, messages, status }
  if (error !== undefined) next.error = error
  return next
}

type EventOf<T extends AgentEvent['type']> = Extract<AgentEvent, { type: T }>
type RunEvent = EventOf<'run-start' | 'state' | 'state-patch' | 'error' | 'finish'>
type ToolEvent = EventOf<
  'tool-call-start' | 'tool-call-delta' | 'tool-call' | 'tool-approval-request' | 'tool-result'
>

const RUN_EVENTS: ReadonlySet<string> = new Set([
  'run-start',
  'state',
  'state-patch',
  'error',
  'finish',
])
const TOOL_EVENTS: ReadonlySet<string> = new Set([
  'tool-call-start',
  'tool-call-delta',
  'tool-call',
  'tool-approval-request',
  'tool-result',
])

const isRunEvent = (event: AgentEvent): event is RunEvent => RUN_EVENTS.has(event.type)
const isToolEvent = (event: AgentEvent): event is ToolEvent => TOOL_EVENTS.has(event.type)

function startRun(thread: Thread, event: EventOf<'run-start'>): Thread {
  const last = thread.messages.at(-1)
  if (last?.role === 'assistant' && last.status === 'streaming' && last.parts.length > 0) {
    thread = finish(thread, 'done')
  }
  const message: ThreadMessage = {
    id: event.messageId || nextId('assistant'),
    role: 'assistant',
    status: 'streaming',
    parts: [],
  }
  const reuse =
    thread.messages.at(-1)?.role === 'assistant' && thread.messages.at(-1)!.status === 'streaming'
  const messages = reuse
    ? replaceAt(thread.messages, thread.messages.length - 1, message)
    : [...thread.messages, message]
  const { error: _error, ...rest } = thread
  return { ...rest, status: 'streaming', messages }
}

function patchState(thread: Thread, event: EventOf<'state-patch'>): Thread {
  let state = thread.state
  try {
    for (const op of event.ops) state = applyPatch(state, op)
  } catch (error) {
    return { ...thread, stateErrors: [...thread.stateErrors, (error as Error).message] }
  }
  return { ...thread, state }
}

function reduceRun(thread: Thread, event: RunEvent): Thread {
  switch (event.type) {
    case 'run-start':
      return startRun(thread, event)
    case 'state':
      return { ...thread, state: event.snapshot }
    case 'state-patch':
      return patchState(thread, event)
    case 'error':
      return finish(thread, 'error', event.message)
    case 'finish':
      // The error ended the run. A finish after it does not make the run a success.
      if (thread.status === 'error') return thread
      return finish(thread, event.aborted ? 'aborted' : 'done')
  }
}

function askApproval(part: ToolPart, event: EventOf<'tool-approval-request'>): ToolPart {
  const next: ToolPart = { ...part, status: 'approval-requested', approvalId: event.approvalId }
  if (event.reason !== undefined) next.reason = event.reason
  return next
}

function reduceTool(thread: Thread, event: ToolEvent): Thread {
  switch (event.type) {
    case 'tool-call-start':
      return editTool(thread, event.toolCallId, event.toolName, part => part)
    case 'tool-call-delta':
      return editTool(thread, event.toolCallId, '', part => ({
        ...part,
        inputText: part.inputText + event.delta,
      }))
    case 'tool-call':
      return editTool(thread, event.toolCallId, event.toolName, part => ({
        ...part,
        toolName: event.toolName || part.toolName,
        status: 'input-available',
        input: event.input,
      }))
    case 'tool-approval-request':
      return editTool(thread, event.toolCallId, '', part => askApproval(part, event))
    case 'tool-result':
      return editTool(thread, event.toolCallId, '', part =>
        event.error !== undefined
          ? { ...part, status: 'output-error', error: event.error }
          : { ...part, status: 'output-available', output: event.output },
      )
  }
}

function addData(thread: Thread, event: EventOf<'data'>): Thread {
  if (event.transient) return thread
  const part: MessagePart = { type: 'data', name: event.name, data: event.data }
  if (event.id !== undefined) part.id = event.id
  return editParts(thread, parts => {
    const index =
      event.id === undefined
        ? -1
        : parts.findIndex(p => p.type === 'data' && p.name === event.name && p.id === event.id)
    return index === -1 ? [...parts, part] : replaceAt(parts, index, part)
  })
}

/**
 * Applies one agent event to a thread, and returns the new thread. The input does not change.
 * Only the objects on the path to the change are new, so a renderer can compare identities.
 */
export function reduceThread(thread: Thread, event: AgentEvent): Thread {
  if (isRunEvent(event)) return reduceRun(thread, event)
  if (isToolEvent(event)) return reduceTool(thread, event)
  switch (event.type) {
    case 'text':
    case 'reasoning':
      return appendText(thread, event.type, event.messageId, event.delta)
    case 'spec':
      return applySpec(thread, event)
    case 'data':
      return addData(thread, event)
  }
}

/**
 * Records the answer of the user to an approval request. An approval sets the status
 * `approval-responded`. A refusal sets `output-denied`. A call that does not wait for this
 * approval keeps its status.
 */
export function answerToolApproval(
  thread: Thread,
  approvalId: string,
  approved: boolean,
  reason?: string,
): Thread {
  const at = findPart(
    thread,
    part =>
      part.type === 'tool' &&
      part.approvalId === approvalId &&
      part.status === 'approval-requested',
  )
  if (!at) return thread
  const part = thread.messages[at.message]!.parts[at.part] as ToolPart
  const next: ToolPart = {
    ...part,
    status: approved ? 'approval-responded' : 'output-denied',
    approved,
  }
  if (reason !== undefined) next.reason = reason
  return updatePart(thread, at, next)
}

/** Records the output, or the error, of a tool that the app runs. */
export function addToolOutput(
  thread: Thread,
  toolCallId: string,
  result: { output: unknown } | { error: string },
): Thread {
  const at = findPart(thread, part => part.type === 'tool' && part.toolCallId === toolCallId)
  if (!at) return thread
  const part = thread.messages[at.message]!.parts[at.part] as ToolPart
  const { output: _output, error: _error, ...rest } = part
  const next: ToolPart =
    'error' in result
      ? { ...rest, status: 'output-error', error: result.error }
      : { ...rest, status: 'output-available', output: result.output }
  return updatePart(thread, at, next)
}

/**
 * Writes the state of a surface: the values that the user changed in it. `<Render>` keeps these
 * values, so the app writes them here with `@onStateChange`, and the next request sends them.
 */
export function setSurfaceState(
  thread: Thread,
  surfaceId: string,
  state: Record<string, unknown>,
): Thread {
  const at = findPart(thread, part => part.type === 'surface' && part.surfaceId === surfaceId)
  if (!at) return thread
  const part = thread.messages[at.message]!.parts[at.part] as Extract<
    MessagePart,
    { type: 'surface' }
  >
  if (deepEqual(part.spec.state, state)) return thread
  return updatePart(thread, at, { ...part, spec: { ...part.spec, state } })
}
