/** A response whose status is not in the 200 range. */
export class HttpError extends Error {
  override name = 'HttpError'
  constructor(
    readonly status: number,
    readonly statusText: string,
    readonly body: string,
  ) {
    super(`The request failed with status ${status}${statusText ? ` ${statusText}` : ''}`)
  }
}

export interface SseEvent {
  event: string
  data: string
  id?: string
}

/** Decodes a byte stream to text chunks. It releases the stream when the reader stops. */
export async function* readText(stream: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const reader = stream.getReader()
  const decoder = new TextDecoder()
  let finished = false
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) {
        finished = true
        break
      }
      const text = decoder.decode(value, { stream: true })
      if (text !== '') yield text
    }
    const rest = decoder.decode()
    if (rest !== '') yield rest
  } finally {
    if (!finished) await reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}

interface EventBuilder {
  /** Reads one line. It gives an event at a blank line when the event has data. */
  feed(text: string): SseEvent | undefined
}

function createEventBuilder(): EventBuilder {
  let event = 'message'
  let id: string | undefined
  let data: string[] = []

  function build(joined: string): SseEvent {
    return id === undefined ? { event, data: joined } : { event, data: joined, id }
  }

  function finish(): SseEvent | undefined {
    const result = data.length === 0 ? undefined : build(data.join('\n'))
    event = 'message'
    id = undefined
    data = []
    return result
  }

  function field(name: string, value: string): void {
    if (name === 'data') data.push(value)
    // The specification gives the name `message` to an event with an empty name.
    else if (name === 'event') event = value || 'message'
    else if (name === 'id') id = value
  }

  return {
    feed(text) {
      if (text === '') return finish()
      if (text.startsWith(':')) return undefined
      const colon = text.indexOf(':')
      if (colon === -1) field(text, '')
      else field(text.slice(0, colon), text.slice(colon + 1).replace(/^ /, ''))
      return undefined
    },
  }
}

/** Takes one line from the start of the buffer. It gives nothing when the line is not complete. */
function takeLine(buffer: string): { text: string; rest: string } | undefined {
  const end = buffer.search(/\r\n|\n|\r/)
  // A lone "\r" at the end of the buffer can be the first half of "\r\n".
  if (end === -1 || (buffer[end] === '\r' && end === buffer.length - 1)) return undefined
  const length = buffer.startsWith('\r\n', end) ? 2 : 1
  return { text: buffer.slice(0, end), rest: buffer.slice(end + length) }
}

interface LineReader {
  /** Adds a chunk, and gives each line that is complete now. */
  push(chunk: string): Generator<string>
  /** Gives the text that is left, and a blank line that ends the last event. */
  end(): Generator<string>
}

function createLineReader(): LineReader {
  let buffer = ''
  let first = true

  function withoutMark(chunk: string): string {
    if (!first || chunk === '') return chunk
    first = false
    return chunk.startsWith('\uFEFF') ? chunk.slice(1) : chunk
  }

  return {
    *push(chunk) {
      buffer += withoutMark(chunk)
      for (let next = takeLine(buffer); next; next = takeLine(buffer)) {
        buffer = next.rest
        yield next.text
      }
    },
    *end() {
      if (buffer !== '') yield buffer.replace(/\r$/, '')
      yield ''
    },
  }
}

function* eventsOf(builder: EventBuilder, lines: Iterable<string>): Generator<SseEvent> {
  for (const line of lines) {
    const event = builder.feed(line)
    if (event) yield event
  }
}

/** Parses Server-Sent Events from text chunks. An event with no data does not go out. */
export async function* parseSse(chunks: AsyncIterable<string>): AsyncGenerator<SseEvent> {
  const builder = createEventBuilder()
  const lines = createLineReader()
  for await (const chunk of chunks) {
    for (const event of eventsOf(builder, lines.push(chunk))) yield event
  }
  for (const event of eventsOf(builder, lines.end())) yield event
}

export interface StreamFromOptions extends Omit<RequestInit, 'signal'> {
  /** Default: the global `fetch`. */
  fetch?: (input: string | URL | Request, init?: RequestInit) => Promise<Response>
  /** `auto` reads SSE when the content type is `text/event-stream`. Default: `auto`. */
  format?: 'auto' | 'jsonl' | 'sse'
}

/**
 * Makes a stream source for an endpoint. Each call of the source makes one request. A JSONL
 * body goes out unchanged. An SSE body gives one line for each event, and stops at `[DONE]`.
 */
export function streamFrom(
  input: string | URL | Request,
  options: StreamFromOptions = {},
): (signal: AbortSignal) => AsyncGenerator<string> {
  const { fetch: fetcher = globalThis.fetch, format = 'auto', ...init } = options

  return async function* (signal) {
    // A `Request` gives its body one time only, so each call sends a copy.
    const target = typeof input === 'object' && 'clone' in input ? input.clone() : input
    const response = await fetcher(target, { ...init, signal })
    await assertOk(response)
    if (!response.body) return
    if (!isSse(response, format)) {
      yield* readText(response.body)
      return
    }
    yield* sseLines(response.body)
  }
}

async function assertOk(response: Response): Promise<void> {
  if (response.ok) return
  const text = await response.text().catch(() => '')
  throw new HttpError(response.status, response.statusText, text)
}

function isSse(response: Response, format: 'auto' | 'jsonl' | 'sse'): boolean {
  // The header is read in each format, as before.
  const type = (response.headers.get('content-type') ?? '').toLowerCase()
  return format === 'sse' || (format === 'auto' && type.includes('text/event-stream'))
}

async function* sseLines(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  for await (const event of parseSse(readText(body))) {
    if (event.data === '[DONE]') return
    yield event.data + '\n'
  }
}

export { guardRun, jsonlTransport, lastUserText, type JsonlTransportOptions } from './transport'
