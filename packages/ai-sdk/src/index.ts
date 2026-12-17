import {
  createSpecStream,
  decodeStreamItem,
  patchOpsOf,
  type AgentEvent,
  type SpecStream,
  type StreamEvent,
} from '@ember-marquetry/core'

export interface AiSdkReaderOptions {
  /** The name of the data part that holds spec patches: `data-<name>`. Default: `spec`. */
  specPart?: string
  /** The surface for a spec part with no `id`. Default: `main`. */
  surfaceId?: string
  /**
   * True when the model writes spec patches as lines in its text. Each text part then is a
   * mixed stream, and the id of the text part is the surface.
   */
  mixed?: boolean
}

export interface AiSdkReader {
  /** Converts one part of an AI SDK UI message stream. */
  push(part: unknown): AgentEvent[]
  /** Ends the stream, and gives what the open text parts still hold. */
  end(): AgentEvent[]
}

type Part = Record<string, unknown> & { type: string }

const text = (value: unknown): string => (typeof value === 'string' ? value : '')

/**
 * A problem in one part. It is not an `error`: an `error` ends the run, and the reply then
 * splits in two.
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

/** The parts that only mark structure. The reader needs nothing from them. */
const STRUCTURE = new Set([
  'text-start',
  'reasoning-start',
  'reasoning-end',
  'start-step',
  'finish-step',
])

const dataEvent = (part: Part): AgentEvent => {
  const event: AgentEvent = { type: 'data', name: part.type.slice(5), data: part.data }
  if (typeof part.id === 'string') event.id = part.id
  if (part.transient === true) event.transient = true
  return event
}

const approvalRequest = (part: Part): AgentEvent => {
  const event: AgentEvent = {
    type: 'tool-approval-request',
    toolCallId: text(part.toolCallId),
    approvalId: text(part.approvalId),
  }
  if (typeof part.reason === 'string') event.reason = part.reason
  return event
}

const abortEvent = (part: Part): AgentEvent => {
  const event: AgentEvent = { type: 'finish', aborted: true }
  if (typeof part.reason === 'string') event.reason = part.reason
  return event
}

const toolResult = (part: Part, error: string): AgentEvent => ({
  type: 'tool-result',
  toolCallId: text(part.toolCallId),
  error,
})

/** The parts that convert to one event, with no state. */
const CONVERTERS = new Map<string, (part: Part) => AgentEvent[]>([
  ['start', part => [{ type: 'run-start', messageId: text(part.messageId) }]],
  [
    'reasoning-delta',
    part => [{ type: 'reasoning', messageId: text(part.id), delta: text(part.delta) }],
  ],
  [
    'tool-input-start',
    part => [
      { type: 'tool-call-start', toolCallId: text(part.toolCallId), toolName: text(part.toolName) },
    ],
  ],
  [
    'tool-input-delta',
    part => [
      {
        type: 'tool-call-delta',
        toolCallId: text(part.toolCallId),
        delta: text(part.inputTextDelta),
      },
    ],
  ],
  [
    'tool-input-available',
    part => [
      {
        type: 'tool-call',
        toolCallId: text(part.toolCallId),
        toolName: text(part.toolName),
        input: part.input,
      },
    ],
  ],
  [
    'tool-output-available',
    part => [{ type: 'tool-result', toolCallId: text(part.toolCallId), output: part.output }],
  ],
  ['tool-output-error', part => [toolResult(part, text(part.errorText) || 'The tool failed')]],
  ['tool-output-denied', part => [toolResult(part, 'The user denied the tool call')]],
  ['tool-approval-request', part => [approvalRequest(part)]],
  [
    'error',
    part => [{ type: 'error', message: text(part.errorText) || 'The stream reported an error' }],
  ],
  ['finish', () => [{ type: 'finish' }]],
  ['abort', part => [abortEvent(part)]],
])

/**
 * Reads the parts of a Vercel AI SDK UI message stream (the `x-vercel-ai-ui-message-stream: v1`
 * protocol), and gives agent events. It does not need the `ai` package.
 */
export function createAiSdkReader(options: AiSdkReaderOptions = {}): AiSdkReader {
  const specType = `data-${options.specPart ?? 'spec'}`
  const defaultSurface = options.surfaceId ?? 'main'
  const mixed = new Map<string, SpecStream>()

  function fromMixed(id: string, events: StreamEvent[]): AgentEvent[] {
    return events.map((event): AgentEvent => {
      if (event.type === 'patch') return { type: 'spec', surfaceId: id, op: event.op }
      if (event.type === 'text') return { type: 'text', messageId: id, delta: event.text }
      const { type: _type, ...data } = event
      return streamError(data)
    })
  }

  function textDelta(id: string, delta: string): AgentEvent[] {
    if (!options.mixed) return delta === '' ? [] : [{ type: 'text', messageId: id, delta }]
    let stream = mixed.get(id)
    if (!stream) mixed.set(id, (stream = createSpecStream({ mixed: true })))
    return fromMixed(id, stream.push(delta))
  }

  function endText(id: string): AgentEvent[] {
    const stream = mixed.get(id)
    mixed.delete(id)
    return stream ? fromMixed(id, stream.end()) : []
  }

  function specParts(part: Part): AgentEvent[] {
    const ops = patchOpsOf(part.data)
    if (!ops) return [streamError({ message: `A ${specType} part does not hold patch operations` })]
    const surfaceId = text(part.id) || defaultSurface
    return ops.map(op => ({ type: 'spec', surfaceId, op }))
  }

  function convert(part: Part): AgentEvent[] {
    if (part.type === 'text-delta') return textDelta(text(part.id), text(part.delta))
    if (part.type === 'text-end') return endText(text(part.id))
    const known = CONVERTERS.get(part.type)
    if (known) return known(part)
    if (part.type === specType) return specParts(part)
    if (part.type.startsWith('data-')) return [dataEvent(part)]
    return [unconverted(part)]
  }

  function push(input: unknown): AgentEvent[] {
    if (typeof input !== 'object' || input === null) return [unconverted(input)]
    const part = input as Part
    if (typeof part.type !== 'string') return [unconverted(input)]
    if (STRUCTURE.has(part.type)) return []
    return convert(part)
  }

  return {
    push,
    end: () => [...mixed.keys()].flatMap(endText),
  }
}

/**
 * Converts a stream of AI SDK parts to agent events. An item is a part object, a JSON string,
 * or a Server-Sent Event from `parseSse` in `@ember-marquetry/sse`.
 */
export async function* aiSdkEvents(
  items: AsyncIterable<unknown>,
  options: AiSdkReaderOptions = {},
): AsyncGenerator<AgentEvent> {
  const reader = createAiSdkReader(options)
  for await (const item of items) {
    const decoded = decodeStreamItem(item)
    if (decoded.kind === 'done') break
    if (decoded.kind === 'error') yield streamError({ message: decoded.message })
    else yield* reader.push(decoded.value)
  }
  yield* reader.end()
}

export {
  toAiSdkRequest,
  toUiMessages,
  type AiSdkRequestOptions,
  type UiMessage,
  type UiMessageOptions,
  type UiMessagePart,
} from './request'

export { aiSdkTransport, type AiSdkTransportOptions } from './transport'
