import {
  addUserMessage,
  emptyThread,
  reduceThread,
  type AgentEvent,
  type Thread,
} from '@ember-marquetry/core'
import { describe, expect, it } from 'vitest'
import { guardRun, jsonlTransport } from '../src/index'

const encoder = new TextEncoder()

function response(chunks: string[], init: ResponseInit = {}) {
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk))
      controller.close()
    },
  })
  return new Response(body, init)
}

async function collect<T>(source: AsyncIterable<T>): Promise<T[]> {
  const out: T[] = []
  for await (const item of source) out.push(item)
  return out
}

async function* of(...events: AgentEvent[]) {
  yield* events
}

describe('guardRun', () => {
  it('adds a finish event when the stream ends without one', async () => {
    const signal = new AbortController().signal
    expect(
      await collect(guardRun(of({ type: 'text', messageId: 'a', delta: 'hi' }), signal)),
    ).toEqual([{ type: 'text', messageId: 'a', delta: 'hi' }, { type: 'finish' }])
  })

  it('does not add a finish event after an error', async () => {
    const signal = new AbortController().signal
    expect(await collect(guardRun(of({ type: 'error', message: 'no' }), signal))).toEqual([
      { type: 'error', message: 'no' },
    ])
  })

  it('makes an error event from an exception', async () => {
    async function* broken(): AsyncGenerator<AgentEvent> {
      yield { type: 'run-start' }
      throw new Error('The network failed')
    }
    const signal = new AbortController().signal
    expect(await collect(guardRun(broken(), signal))).toEqual([
      { type: 'run-start' },
      { type: 'error', message: 'The network failed' },
    ])
  })

  it('makes the message of a thrown value that is not an Error', async () => {
    async function* broken(): AsyncGenerator<AgentEvent> {
      yield* of()
      throw 'no network'
    }
    const signal = new AbortController().signal
    expect(await collect(guardRun(broken(), signal))).toEqual([
      { type: 'error', message: 'no network' },
    ])
  })

  it('does not add a finish event after a finish event', async () => {
    const signal = new AbortController().signal
    expect(await collect(guardRun(of({ type: 'finish' }), signal))).toEqual([{ type: 'finish' }])
  })

  it('makes an aborted finish event when an aborted stream ends with no exception', async () => {
    expect(await collect(guardRun(of({ type: 'run-start' }), AbortSignal.abort()))).toEqual([
      { type: 'run-start' },
      { type: 'finish', aborted: true },
    ])
  })

  it('makes an aborted finish event when the signal aborts', async () => {
    const controller = new AbortController()
    async function* aborted(): AsyncGenerator<AgentEvent> {
      // An empty `yield*`: the abort comes before the first event.
      yield* of()
      controller.abort()
      throw new DOMException('Aborted', 'AbortError')
    }
    expect(await collect(guardRun(aborted(), controller.signal))).toEqual([
      { type: 'finish', aborted: true },
    ])
  })
})

describe('jsonlTransport', () => {
  const thread = (): Thread => addUserMessage(emptyThread(), 'Make a dashboard')

  it('posts the prompt and the current spec, and gives spec events', async () => {
    const requests: { url: string; init: RequestInit }[] = []
    const transport = jsonlTransport('/ui', {
      headers: { 'x-test': '1' },
      fetch: async (url, init) => {
        requests.push({ url: String(url), init: init! })
        return response([
          '{"op":"add","path":"/root","value":"a"}\n{"op":"add","path":"/elements/a",',
          '"value":{"type":"Text","props":{"text":"Hi"}}}\n',
        ])
      },
    })
    const events = await collect(transport.send(thread(), new AbortController().signal))

    expect(requests).toHaveLength(1)
    expect(requests[0]!.url).toBe('/ui')
    expect(requests[0]!.init.method).toBe('POST')
    expect(new Headers(requests[0]!.init.headers).get('content-type')).toBe('application/json')
    expect(new Headers(requests[0]!.init.headers).get('x-test')).toBe('1')
    expect(JSON.parse(String(requests[0]!.init.body))).toEqual({ prompt: 'Make a dashboard' })
    expect(events).toEqual([
      { type: 'run-start' },
      { type: 'spec', surfaceId: 'main', op: { op: 'add', path: '/root', value: 'a' } },
      {
        type: 'spec',
        surfaceId: 'main',
        op: {
          op: 'add',
          path: '/elements/a',
          value: { type: 'Text', props: { text: 'Hi' } },
        },
      },
      { type: 'finish' },
    ])
  })

  it('sends the spec of the surface, and the stream continues from it', async () => {
    let first = emptyThread()
    for (const event of [
      { type: 'run-start' },
      { type: 'spec', surfaceId: 'main', op: { op: 'add', path: '/root', value: 'a' } },
      { type: 'finish' },
    ] as AgentEvent[]) {
      first = reduceThread(first, event)
    }
    const next = addUserMessage(first, 'Change it')
    let body: unknown
    const transport = jsonlTransport('/ui', {
      fetch: async (_url, init) => {
        body = JSON.parse(String(init!.body))
        // This patch replaces a key that only the earlier spec has.
        return response(['{"op":"replace","path":"/root","value":"b"}\n'])
      },
    })
    const events = await collect(transport.send(next, new AbortController().signal))
    expect(body).toEqual({
      prompt: 'Change it',
      spec: { root: 'a', elements: {}, state: {} },
    })
    expect(events).toContainEqual({
      type: 'spec',
      surfaceId: 'main',
      op: { op: 'replace', path: '/root', value: 'b' },
    })
  })

  it('records a line that is not a patch as a data part, and the run continues', async () => {
    const transport = jsonlTransport('/ui', {
      fetch: async () => response(['not a patch\n{"op":"add","path":"/root","value":"a"}\n']),
    })
    const events = await collect(transport.send(thread(), new AbortController().signal))
    expect(events[1]).toMatchObject({
      type: 'data',
      name: 'stream-error',
      data: { line: 1, source: 'not a patch' },
    })
    expect(events[1]).not.toHaveProperty('transient')
    expect(events.at(-1)).toEqual({ type: 'finish' })
    expect(events).toHaveLength(4)
  })

  it('gives text events in mixed mode', async () => {
    const transport = jsonlTransport('/ui', {
      mixed: true,
      fetch: async () => response(['Here it is.\n{"op":"add","path":"/root","value":"a"}\n']),
    })
    const events = await collect(transport.send(thread(), new AbortController().signal))
    expect(events[1]).toMatchObject({ type: 'text', delta: 'Here it is.\n' })
  })

  it('gives an error event for a failed request', async () => {
    const transport = jsonlTransport('/ui', {
      fetch: async () => new Response('No', { status: 500, statusText: 'Server Error' }),
    })
    const events = await collect(transport.send(thread(), new AbortController().signal))
    expect(events).toEqual([
      { type: 'run-start' },
      { type: 'error', message: 'The request failed with status 500 Server Error' },
    ])
  })

  it('uses the method of the app, and POST when the app gives none', async () => {
    const methods: unknown[] = []
    const fetch = async (_url: unknown, init?: RequestInit) => {
      methods.push(init!.method)
      return response([])
    }
    for (const options of [{ method: 'PUT' }, {}, { method: undefined }]) {
      const transport = jsonlTransport('/ui', { ...options, fetch } as never)
      await collect(transport.send(thread(), new AbortController().signal))
    }
    expect(methods).toEqual(['PUT', 'POST', 'POST'])
  })

  it('uses the body function of the app', async () => {
    let body: unknown
    const transport = jsonlTransport('/ui', {
      body: t => ({ count: t.messages.length }),
      fetch: async (_url, init) => {
        body = JSON.parse(String(init!.body))
        return response([])
      },
    })
    await collect(transport.send(thread(), new AbortController().signal))
    expect(body).toEqual({ count: 1 })
  })
})
