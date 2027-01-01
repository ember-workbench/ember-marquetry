import { addUserMessage, emptyThread, reduceThread } from '@ember-marquetry/core'
import { describe, expect, it } from 'vitest'
import { agUiTransport } from '../src/index'

const encoder = new TextEncoder()

function sse(events: unknown[]) {
  const text = events.map(event => `data: ${JSON.stringify(event)}\n\n`).join('')
  return new Response(
    new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode(text))
        controller.close()
      },
    }),
    { headers: { 'content-type': 'text/event-stream' } },
  )
}

async function collect<T>(source: AsyncIterable<T>): Promise<T[]> {
  const out: T[] = []
  for await (const item of source) out.push(item)
  return out
}

describe('agUiTransport', () => {
  it('posts a RunAgentInput with a new run id, and reads the events', async () => {
    const bodies: Record<string, unknown>[] = []
    let accept: string | null = null
    let run = 0
    const transport = agUiTransport('/agent', {
      threadId: 't1',
      runId: () => `r${++run}`,
      fetch: async (_url, init) => {
        bodies.push(JSON.parse(String(init!.body)))
        accept = new Headers(init!.headers).get('accept')
        return sse([
          { type: 'RUN_STARTED', threadId: 't1', runId: `r${run}` },
          { type: 'TEXT_MESSAGE_START', messageId: 'm1', role: 'assistant' },
          { type: 'TEXT_MESSAGE_CONTENT', messageId: 'm1', delta: 'Hi' },
          { type: 'TEXT_MESSAGE_END', messageId: 'm1' },
          { type: 'RUN_FINISHED', threadId: 't1', runId: `r${run}` },
        ])
      },
    })
    let thread = addUserMessage(emptyThread(), 'Hello', 'u1')
    thread = reduceThread(thread, { type: 'state', snapshot: { count: 1 } })
    const events = await collect(transport.send(thread, new AbortController().signal))
    await collect(transport.send(thread, new AbortController().signal))

    expect(accept).toBe('text/event-stream')
    expect(bodies.map(body => body.runId)).toEqual(['r1', 'r2'])
    expect(bodies[0]).toMatchObject({
      threadId: 't1',
      state: { count: 1 },
      messages: [{ id: 'u1', role: 'user', content: 'Hello' }],
    })
    expect(events).toEqual([
      { type: 'run-start', threadId: 't1', runId: 'r1' },
      { type: 'text', messageId: 'm1', delta: 'Hi' },
      { type: 'finish' },
    ])
  })

  it('puts each request option of the caller in the input', async () => {
    let body: Record<string, unknown> = {}
    const transport = agUiTransport('/agent', {
      threadId: 't1',
      parentRunId: 'p1',
      tools: [{ name: 'pick', description: 'Picks one.' }],
      context: [{ description: 'Locale', value: 'en-CA' }],
      forwardedProps: { model: 'x' },
      surfaceState: false,
      resume: [{ interruptId: 'i1', status: 'cancelled' }],
      fetch: async (_url, init) => {
        body = JSON.parse(String(init!.body))
        return sse([{ type: 'RUN_FINISHED', threadId: 't1', runId: 'r' }])
      },
    })
    const spec = { root: 'a', elements: {}, state: { name: 'Ada' } }
    const thread = reduceThread(emptyThread(), {
      type: 'spec',
      surfaceId: 'form',
      op: { op: 'replace', path: '', value: spec },
    })
    await collect(transport.send(thread, new AbortController().signal))
    // With `surfaceState: false`, the context does not get the state of the surface.
    expect(body.context).toEqual([{ description: 'Locale', value: 'en-CA' }])
    expect(body).toMatchObject({
      parentRunId: 'p1',
      tools: [{ name: 'pick' }],
      forwardedProps: { model: 'x' },
      resume: [{ interruptId: 'i1', status: 'cancelled' }],
    })
  })

  it('gives an error event for a failed request', async () => {
    const transport = agUiTransport('/agent', {
      threadId: 't1',
      fetch: async () => new Response('', { status: 503, statusText: 'Unavailable' }),
    })
    const events = await collect(
      transport.send(addUserMessage(emptyThread(), 'Hi'), new AbortController().signal),
    )
    expect(events).toEqual([
      { type: 'error', message: 'The request failed with status 503 Unavailable' },
    ])
  })
})
