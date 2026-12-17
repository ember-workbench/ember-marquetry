import {
  applyPatch,
  decodeStreamItem,
  patchOpsOf,
  type AgentEvent,
  type PatchOp,
} from '@ember-marquetry/core'

/** The name of the CUSTOM event that holds spec patches. */
export const MARQUETRY_PATCH = 'marquetry.patch'

export interface AgUiReaderOptions {
  /** The `activityType` of an activity whose content is a Marquetry spec. Default: `marquetry`. */
  activityType?: string
  /** The surface for a `marquetry.patch` event with no `surfaceId`. Default: `main`. */
  surfaceId?: string
}

export interface AgUiReader {
  /** Converts one AG-UI event. */
  push(event: unknown): AgentEvent[]
}

interface ToolCall {
  toolName: string
  args: string
}

const text = (value: unknown): string => (typeof value === 'string' ? value : '')

/**
 * A problem in one event. It is not an `error`: an `error` ends the run, and the reply then
 * splits in two. AG-UI makes only a value that the schema refuses fatal.
 */
const streamError = (data: Record<string, unknown>): AgentEvent => ({
  type: 'data',
  name: 'stream-error',
  data,
})

/** A value that the reader does not convert. The adapter reports it, and does not drop it. */
const unconverted = (value: unknown): AgentEvent => ({
  type: 'data',
  name: 'unconverted',
  data: value,
})

/** The events that only mark structure. The reader needs nothing from them. */
const STRUCTURE = new Set([
  'STEP_STARTED',
  'STEP_FINISHED',
  'TEXT_MESSAGE_END',
  'REASONING_START',
  'REASONING_END',
  'REASONING_MESSAGE_END',
])

interface ReaderState {
  activityType: string
  defaultSurface: string
  calls: Map<string, ToolCall>
  surfaces: Set<string>
  /** The content of each activity of another type, so that a delta can patch it. */
  activities: Map<string, unknown>
  lastMessageId: string
  lastReasoningId: string
  /** The tool call that chunks with no id continue. A chunk has no end event of its own. */
  chunkCallId: string
}

type Event = Record<string, unknown>
type Handler = (state: ReaderState, event: Event) => AgentEvent[]

function endCall(state: ReaderState, toolCallId: string): AgentEvent[] {
  const call = state.calls.get(toolCallId)
  if (!call) return []
  state.calls.delete(toolCallId)
  if (state.chunkCallId === toolCallId) state.chunkCallId = ''
  let input: unknown = {}
  if (call.args.trim() !== '') {
    try {
      input = JSON.parse(call.args)
    } catch {
      const message = `The arguments of the tool call "${call.toolName}" are not JSON`
      return [
        streamError({ message, toolCallId }),
        { type: 'tool-result', toolCallId, error: message },
      ]
    }
  }
  return [{ type: 'tool-call', toolCallId, toolName: call.toolName, input }]
}

function startCall(state: ReaderState, toolCallId: string, toolName: string): AgentEvent[] {
  state.calls.set(toolCallId, { toolName, args: '' })
  return [{ type: 'tool-call-start', toolCallId, toolName }]
}

function addArgs(state: ReaderState, toolCallId: string, event: Event): AgentEvent[] {
  const delta = text(event.delta)
  const call = state.calls.get(toolCallId)
  if (!call) return delta === '' ? [] : [unconverted(event)]
  if (delta === '') return []
  call.args += delta
  return [{ type: 'tool-call-delta', toolCallId, delta }]
}

const runError: Handler = (_state, event) => {
  const error: AgentEvent = { type: 'error', message: text(event.message) || 'The run failed' }
  if (typeof event.code === 'string') error.code = event.code
  return [error]
}

const textContent: Handler = (state, event) => {
  const messageId = text(event.messageId)
  if (messageId) state.lastMessageId = messageId
  const delta = text(event.delta)
  return delta === '' ? [] : [{ type: 'text', messageId: state.lastMessageId, delta }]
}

const reasoningContent: Handler = (state, event) => {
  const messageId = text(event.messageId)
  if (messageId) state.lastReasoningId = messageId
  const delta = text(event.delta)
  return delta === '' ? [] : [{ type: 'reasoning', messageId: state.lastReasoningId, delta }]
}

const toolCallChunk: Handler = (state, event) => {
  const toolCallId = text(event.toolCallId)
  const out: AgentEvent[] = []
  if (toolCallId && toolCallId !== state.chunkCallId) {
    out.push(
      ...endCall(state, state.chunkCallId),
      ...startCall(state, toolCallId, text(event.toolCallName)),
    )
    state.chunkCallId = toolCallId
  }
  out.push(...addArgs(state, state.chunkCallId, event))
  return out
}

const stateDelta: Handler = (_state, event) => {
  // AG-UI: "A structurally malformed patch is fatal".
  const ops = patchOpsOf(event.delta)
  if (!ops) return [{ type: 'error', message: 'A STATE_DELTA does not hold patch operations' }]
  return [{ type: 'state-patch', ops }]
}

const activitySnapshot: Handler = (state, event) => {
  const messageId = text(event.messageId)
  if (event.activityType !== state.activityType) {
    if (event.replace === false && state.activities.has(messageId)) return []
    state.activities.set(messageId, event.content)
    return [{ type: 'data', name: text(event.activityType), id: messageId, data: event.content }]
  }
  if (event.replace === false && state.surfaces.has(messageId)) return []
  state.surfaces.add(messageId)
  const op: PatchOp = { op: 'replace', path: '', value: event.content }
  return [{ type: 'spec', surfaceId: messageId, op }]
}

function patchActivity(state: ReaderState, event: Event, ops: PatchOp[]): AgentEvent[] {
  const messageId = text(event.messageId)
  let content = state.activities.get(messageId)
  try {
    for (const op of ops) content = applyPatch(content, op)
  } catch (error) {
    // AG-UI: a patch that does not apply is skipped with a warning.
    const reason = error instanceof Error ? error.message : String(error)
    return [streamError({ message: `An ACTIVITY_DELTA does not apply: ${reason}`, messageId })]
  }
  state.activities.set(messageId, content)
  return [{ type: 'data', name: text(event.activityType), id: messageId, data: content }]
}

const activityDelta: Handler = (state, event) => {
  const messageId = text(event.messageId)
  const isSurface = event.activityType === state.activityType && state.surfaces.has(messageId)
  // AG-UI: a delta for an activity that does not exist is skipped with a warning.
  if (!isSurface && !state.activities.has(messageId)) return [unconverted(event)]
  const ops = patchOpsOf(event.patch)
  if (!ops) return [{ type: 'error', message: 'An ACTIVITY_DELTA does not hold patch operations' }]
  if (isSurface) return ops.map(op => ({ type: 'spec', surfaceId: messageId, op }))
  return patchActivity(state, event, ops)
}

const custom: Handler = (state, event) => {
  if (event.name !== MARQUETRY_PATCH) {
    return [{ type: 'data', name: text(event.name), data: event.value }]
  }
  const ops = patchOpsOf(event.value)
  if (!ops) {
    return [streamError({ message: `A ${MARQUETRY_PATCH} event does not hold patch operations` })]
  }
  const surfaceId =
    text((event.value as { surfaceId?: unknown } | null)?.surfaceId) || state.defaultSurface
  return ops.map(op => ({ type: 'spec', surfaceId, op }))
}

const HANDLERS: Record<string, Handler> = {
  RUN_STARTED: (_state, event) => [
    { type: 'run-start', threadId: text(event.threadId), runId: text(event.runId) },
  ],
  RUN_FINISHED: state => [
    ...[...state.calls.keys()].flatMap(id => endCall(state, id)),
    { type: 'finish' },
  ],
  RUN_ERROR: runError,
  TEXT_MESSAGE_START: (state, event) => {
    state.lastMessageId = text(event.messageId)
    return []
  },
  TEXT_MESSAGE_CONTENT: textContent,
  TEXT_MESSAGE_CHUNK: textContent,
  REASONING_MESSAGE_START: (state, event) => {
    state.lastReasoningId = text(event.messageId)
    return []
  },
  REASONING_MESSAGE_CONTENT: reasoningContent,
  REASONING_MESSAGE_CHUNK: reasoningContent,
  TOOL_CALL_START: (state, event) =>
    startCall(state, text(event.toolCallId), text(event.toolCallName)),
  TOOL_CALL_ARGS: (state, event) => addArgs(state, text(event.toolCallId), event),
  TOOL_CALL_END: (state, event) => endCall(state, text(event.toolCallId)),
  TOOL_CALL_CHUNK: toolCallChunk,
  TOOL_CALL_RESULT: (_state, event) => [
    { type: 'tool-result', toolCallId: text(event.toolCallId), output: event.content },
  ],
  STATE_SNAPSHOT: (_state, event) => [{ type: 'state', snapshot: event.snapshot }],
  STATE_DELTA: stateDelta,
  ACTIVITY_SNAPSHOT: activitySnapshot,
  ACTIVITY_DELTA: activityDelta,
  CUSTOM: custom,
}

/**
 * Reads AG-UI events and gives agent events. A spec arrives as an activity with the type
 * `marquetry` (the snapshot is the spec, each delta is a list of patches to it), or as patches
 * in a `marquetry.patch` CUSTOM event.
 */
export function createAgUiReader(options: AgUiReaderOptions = {}): AgUiReader {
  const state: ReaderState = {
    activityType: options.activityType ?? 'marquetry',
    defaultSurface: options.surfaceId ?? 'main',
    calls: new Map(),
    surfaces: new Set(),
    activities: new Map(),
    lastMessageId: '',
    lastReasoningId: '',
    chunkCallId: '',
  }

  function push(input: unknown): AgentEvent[] {
    if (typeof input !== 'object' || input === null) return [unconverted(input)]
    const event = input as Event
    const type = event.type
    if (typeof type !== 'string') return [unconverted(event)]
    if (STRUCTURE.has(type)) return []
    const handler = Object.hasOwn(HANDLERS, type) ? HANDLERS[type] : undefined
    return handler ? handler(state, event) : [unconverted(event)]
  }

  return { push }
}

/**
 * Converts a stream of AG-UI events to agent events. An item is an event object, a JSON
 * string, or a Server-Sent Event from `parseSse` in `@ember-marquetry/sse`.
 */
export async function* agUiEvents(
  items: AsyncIterable<unknown>,
  options: AgUiReaderOptions = {},
): AsyncGenerator<AgentEvent> {
  const reader = createAgUiReader(options)
  for await (const item of items) {
    const decoded = decodeStreamItem(item)
    if (decoded.kind === 'done') break
    if (decoded.kind === 'error') yield streamError({ message: decoded.message })
    else yield* reader.push(decoded.value)
  }
}

export { toAgUiInput, type AgUiInputOptions, type AgUiMessage } from './request'
export { agUiTransport, type AgUiTransportOptions } from './transport'
