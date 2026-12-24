import {
  createSpecStream,
  findSurface,
  type AgentEvent,
  type ChatTransport,
  type Spec,
  type Thread,
} from '@ember-marquetry/core'
import { streamFrom, type StreamFromOptions } from './index'

/**
 * Makes a run safe for a thread. An exception becomes an `error` event, an abort becomes an
 * aborted `finish` event, and a stream that stops without `finish` or `error` gets `finish`.
 */
export async function* guardRun(
  events: AsyncIterable<AgentEvent>,
  signal: AbortSignal,
): AsyncGenerator<AgentEvent> {
  let ended = false
  try {
    for await (const event of events) {
      if (isEnd(event)) ended = true
      yield event
    }
  } catch (error) {
    yield signal.aborted ? abortedFinish() : errorEvent(error)
    return
  }
  if (!ended) yield signal.aborted ? abortedFinish() : { type: 'finish' }
}

function isEnd(event: AgentEvent): boolean {
  return event.type === 'finish' || event.type === 'error'
}

function abortedFinish(): AgentEvent {
  return { type: 'finish', aborted: true }
}

function errorEvent(error: unknown): AgentEvent {
  return { type: 'error', message: error instanceof Error ? error.message : String(error) }
}

/** The text of the last message of the user. */
export function lastUserText(thread: Thread): string {
  const message = [...thread.messages].reverse().find(m => m.role === 'user')
  return (message?.parts ?? []).map(part => (part.type === 'text' ? part.text : '')).join('')
}

export interface JsonlTransportOptions extends Omit<StreamFromOptions, 'body' | 'format'> {
  /** The surface that the patches change. Default: `main`. */
  surfaceId?: string
  /** True when the endpoint writes text lines between the patches. */
  mixed?: boolean
  /** Makes the request body. Default: `{ prompt, spec? }`, as the example servers read it. */
  body?: (thread: Thread) => unknown
}

function defaultBody(thread: Thread, spec: Spec | undefined): { prompt: string; spec?: Spec } {
  const prompt = lastUserText(thread)
  return spec ? { prompt, spec } : { prompt }
}

/**
 * A transport for an endpoint that streams JSONL spec patches, such as the example servers.
 * A line that is not a patch becomes a `stream-error` data part, and the run continues.
 */
export function jsonlTransport(
  input: string | URL,
  options: JsonlTransportOptions = {},
): ChatTransport {
  const { surfaceId = 'main', mixed = false, method = 'POST', body, headers, ...init } = options

  async function* run(thread: Thread, signal: AbortSignal): AsyncGenerator<AgentEvent> {
    yield { type: 'run-start' }
    const spec = findSurface(thread, surfaceId)?.spec
    const payload = body ? body(thread) : defaultBody(thread, spec)
    const requestHeaders = new Headers(headers)
    requestHeaders.set('content-type', 'application/json')
    const source = streamFrom(input, {
      ...init,
      method,
      headers: requestHeaders,
      body: JSON.stringify(payload),
      format: 'jsonl',
    })
    const stream = createSpecStream(spec ? { spec, mixed } : { mixed })
    const convert = (events: ReturnType<typeof stream.push>): AgentEvent[] =>
      events.map(event => {
        if (event.type === 'patch') return { type: 'spec', surfaceId, op: event.op }
        if (event.type === 'text') return { type: 'text', messageId: surfaceId, delta: event.text }
        const { type: _type, ...data } = event
        return { type: 'data', name: 'stream-error', data }
      })
    for await (const chunk of source(signal)) yield* convert(stream.push(chunk))
    yield* convert(stream.end())
  }

  return { send: (thread, signal) => guardRun(run(thread, signal), signal) }
}
