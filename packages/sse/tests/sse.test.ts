import { describe, expect, it } from 'vitest'
import { HttpError, parseSse, readText, streamFrom, type SseEvent } from '../src/index'

const encoder = new TextEncoder()

function body(chunks: (string | Uint8Array)[]): ReadableStream<Uint8Array> {
  return new ReadableStream({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(typeof chunk === 'string' ? encoder.encode(chunk) : chunk)
      }
      controller.close()
    },
  })
}

async function* chunksOf(...chunks: string[]) {
  yield* chunks
}

async function collect<T>(source: AsyncIterable<T>): Promise<T[]> {
  const out: T[] = []
  for await (const item of source) out.push(item)
  return out
}

describe('readText', () => {
  it('decodes the chunks of a byte stream', async () => {
    expect(await collect(readText(body(['ab', 'c'])))).toEqual(['ab', 'c'])
  })

  it('joins a character that two chunks divide', async () => {
    const bytes = encoder.encode('é')
    const out = await collect(readText(body([bytes.slice(0, 1), bytes.slice(1)])))
    expect(out.join('')).toBe('é')
  })

  it('releases the stream when the reader stops early', async () => {
    let cancelled = false
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        controller.enqueue(encoder.encode('x'))
      },
      cancel() {
        cancelled = true
      },
    })
    for await (const _chunk of readText(stream)) break
    expect(cancelled).toBe(true)
  })
})

describe('parseSse', () => {
  const parse = (...chunks: string[]): Promise<SseEvent[]> => collect(parseSse(chunksOf(...chunks)))

  it('reads one event for each blank line', async () => {
    expect(await parse('data: one\n\ndata: two\n\n')).toEqual([
      { event: 'message', data: 'one' },
      { event: 'message', data: 'two' },
    ])
  })

  it('joins the data lines of one event with a newline', async () => {
    expect(await parse('data: a\ndata: b\n\n')).toEqual([{ event: 'message', data: 'a\nb' }])
  })

  it('reads the event name and the id', async () => {
    expect(await parse('event: patch\nid: 7\ndata: x\n\n')).toEqual([
      { event: 'patch', data: 'x', id: '7' },
    ])
  })

  it('reads events that chunks divide at any place', async () => {
    const text = 'event: patch\r\ndata: {"a":1}\r\n\r\ndata: last\n\n'
    for (let size = 1; size < text.length; size++) {
      const chunks = text.match(new RegExp(`[\\s\\S]{1,${size}}`, 'g'))!
      expect(await parse(...chunks)).toEqual([
        { event: 'patch', data: '{"a":1}' },
        { event: 'message', data: 'last' },
      ])
    }
  })

  it('ignores comments, unknown fields and events with no data', async () => {
    expect(await parse(': ping\n\nretry: 10\n\nevent: x\n\ndata: ok\n\n')).toEqual([
      { event: 'message', data: 'ok' },
    ])
  })

  it('keeps the text after the first colon, and removes only one space', async () => {
    expect(await parse('data:  a: b\n\ndata:c\n\n')).toEqual([
      { event: 'message', data: ' a: b' },
      { event: 'message', data: 'c' },
    ])
  })

  it('gives the last event when the stream ends with no blank line', async () => {
    expect(await parse('data: end')).toEqual([{ event: 'message', data: 'end' }])
  })

  it('ignores a byte order mark at the start', async () => {
    expect(await parse('﻿data: x\n\n')).toEqual([{ event: 'message', data: 'x' }])
  })

  it('ignores a byte order mark that comes after an empty chunk', async () => {
    expect(await parse('', '\uFEFFdata: x\n\n')).toEqual([{ event: 'message', data: 'x' }])
  })

  it('keeps a byte order mark that is not at the start', async () => {
    expect(await parse('data: x', '\uFEFF\n\n')).toEqual([{ event: 'message', data: 'x\uFEFF' }])
  })

  it('gives the event name message for an event field with no value', async () => {
    expect(await parse('event:\ndata: a\n\nevent\ndata: b\n\n')).toEqual([
      { event: 'message', data: 'a' },
      { event: 'message', data: 'b' },
    ])
  })

  it('keeps an id that is empty', async () => {
    expect(await parse('id\ndata: a\n\n')).toEqual([{ event: 'message', data: 'a', id: '' }])
  })

  it('reads a lone carriage return as the end of a line', async () => {
    expect(await parse('data: a\r', '\rdata: b\r')).toEqual([
      { event: 'message', data: 'a' },
      { event: 'message', data: 'b' },
    ])
  })

  it('stops the source when the reader stops early', async () => {
    let stopped = false
    async function* source() {
      try {
        yield 'data: a\n\ndata: b\n\n'
        yield 'data: c\n\n'
      } finally {
        stopped = true
      }
    }
    for await (const event of parseSse(source())) {
      expect(event.data).toBe('a')
      break
    }
    expect(stopped).toBe(true)
  })
})

describe('streamFrom', () => {
  const signal = () => new AbortController().signal
  const respond =
    (response: Response, seen?: { url?: string; init?: RequestInit }) =>
    async (url: string | URL | Request, init?: RequestInit) => {
      if (seen) Object.assign(seen, { url: String(url), init })
      return response
    }

  it('gives the chunks of a JSONL body unchanged', async () => {
    const source = streamFrom('/api/ui', {
      fetch: respond(new Response(body(['{"op":"add"', ',"path":"/root","value":"a"}\n']))),
    })
    expect((await collect(source(signal()))).join('')).toBe(
      '{"op":"add","path":"/root","value":"a"}\n',
    )
  })

  it('gives one line for each event of an SSE body, and stops at [DONE]', async () => {
    const response = new Response(body(['data: {"op":"add"}\n\ndata: [DONE]\n\ndata: late\n\n']), {
      headers: { 'content-type': 'text/event-stream; charset=utf-8' },
    })
    const source = streamFrom('/api/ui', { fetch: respond(response) })
    expect(await collect(source(signal()))).toEqual(['{"op":"add"}\n'])
  })

  it('reads SSE when the caller sets the format, whatever the content type is', async () => {
    const source = streamFrom('/api/ui', {
      format: 'sse',
      fetch: respond(new Response(body(['data: x\n\n']))),
    })
    expect(await collect(source(signal()))).toEqual(['x\n'])
  })

  it('reads SSE for a content type in upper case', async () => {
    const response = new Response(body(['data: x\n\n']), {
      headers: { 'content-type': 'Text/Event-Stream' },
    })
    const source = streamFrom('/api/ui', { fetch: respond(response) })
    expect(await collect(source(signal()))).toEqual(['x\n'])
  })

  it('does not read SSE when the caller sets the format jsonl', async () => {
    const response = new Response(body(['data: x\n\n']), {
      headers: { 'content-type': 'text/event-stream' },
    })
    const source = streamFrom('/api/ui', { format: 'jsonl', fetch: respond(response) })
    expect(await collect(source(signal()))).toEqual(['data: x\n\n'])
  })

  it('reads the headers of the response also when the caller sets the format sse', async () => {
    const reads: string[] = []
    const response = {
      ok: true,
      body: body(['data: x\n\n']),
      headers: { get: (name: string) => (reads.push(name), null) },
    } as unknown as Response
    const source = streamFrom('/api/ui', { format: 'sse', fetch: respond(response) })
    expect(await collect(source(signal()))).toEqual(['x\n'])
    expect(reads).toEqual(['content-type'])
  })

  it('throws a TypeError for a response with no headers, in each format', async () => {
    for (const format of ['auto', 'jsonl', 'sse'] as const) {
      const response = { ok: true, body: body(['data: x\n\n']) } as unknown as Response
      const source = streamFrom('/api/ui', { format, fetch: respond(response) })
      await expect(collect(source(signal()))).rejects.toThrow(
        new TypeError("Cannot read properties of undefined (reading 'get')"),
      )
    }
  })

  it('sends the request options and the abort signal to fetch', async () => {
    const seen: { url?: string; init?: RequestInit } = {}
    const controller = new AbortController()
    const source = streamFrom('/api/ui', {
      method: 'POST',
      body: '{"prompt":"hi"}',
      headers: { 'content-type': 'application/json' },
      fetch: respond(new Response(body([])), seen),
    })
    await collect(source(controller.signal))
    expect(seen.url).toBe('/api/ui')
    expect(seen.init).toMatchObject({ method: 'POST', body: '{"prompt":"hi"}' })
    expect(seen.init?.signal).toBe(controller.signal)
    expect(seen.init).not.toHaveProperty('fetch')
    expect(seen.init).not.toHaveProperty('format')
  })

  it('throws an HttpError with the status and the body for a response that is not ok', async () => {
    const source = streamFrom('/api/ui', {
      fetch: respond(new Response('No key', { status: 401, statusText: 'Unauthorized' })),
    })
    const error = await collect(source(signal())).catch(e => e)
    expect(error).toBeInstanceOf(HttpError)
    expect(error).toMatchObject({ status: 401, body: 'No key' })
    expect(error.message).toContain('401')
  })

  it('gives nothing for a response with no body', async () => {
    const source = streamFrom('/api/ui', { fetch: respond(new Response(null, { status: 204 })) })
    expect(await collect(source(signal()))).toEqual([])
  })

  it('makes a new request for each call of the source', async () => {
    let calls = 0
    const source = streamFrom('/api/ui', {
      fetch: async () => {
        calls++
        return new Response(body(['x']))
      },
    })
    await collect(source(signal()))
    await collect(source(signal()))
    expect(calls).toBe(2)
  })

  it('sends the body of a Request again in each call of the source', async () => {
    const bodies: string[] = []
    const source = streamFrom(new Request('https://x.test/ui', { method: 'POST', body: 'hi' }), {
      fetch: async (input, init) => {
        bodies.push(await new Request(input, init).text())
        return new Response(body([]))
      },
    })
    await collect(source(signal()))
    await collect(source(signal()))
    expect(bodies).toEqual(['hi', 'hi'])
  })
})
