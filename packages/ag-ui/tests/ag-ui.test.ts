import type { AgentEvent } from '@ember-marquetry/core'
import { describe, expect, it } from 'vitest'
import { agUiEvents, createAgUiReader } from '../src/index'

const read = (
  events: unknown[],
  options?: Parameters<typeof createAgUiReader>[0],
): AgentEvent[] => {
  const reader = createAgUiReader(options)
  return events.flatMap(event => reader.push(event))
}
const add = { op: 'add', path: '/root', value: 'a' }
const spec = { root: 'a', elements: { a: { type: 'Text', props: { text: 'Hi' } } }, state: {} }

describe('createAgUiReader', () => {
  it('converts the events of a run with text', () => {
    expect(
      read([
        { type: 'RUN_STARTED', threadId: 'th', runId: 'r1' },
        { type: 'TEXT_MESSAGE_START', messageId: 'm1', role: 'assistant' },
        { type: 'TEXT_MESSAGE_CONTENT', messageId: 'm1', delta: 'Hello.' },
        { type: 'TEXT_MESSAGE_END', messageId: 'm1' },
        { type: 'RUN_FINISHED', threadId: 'th', runId: 'r1' },
      ]),
    ).toEqual([
      { type: 'run-start', threadId: 'th', runId: 'r1' },
      { type: 'text', messageId: 'm1', delta: 'Hello.' },
      { type: 'finish' },
    ])
  })

  it('converts text chunks, and uses the last message id when a chunk has none', () => {
    expect(
      read([
        { type: 'TEXT_MESSAGE_CHUNK', messageId: 'm1', delta: 'a' },
        { type: 'TEXT_MESSAGE_CHUNK', delta: 'b' },
        { type: 'TEXT_MESSAGE_CHUNK', messageId: 'm1' },
      ]),
    ).toEqual([
      { type: 'text', messageId: 'm1', delta: 'a' },
      { type: 'text', messageId: 'm1', delta: 'b' },
    ])
  })

  it('converts reasoning', () => {
    expect(
      read([
        { type: 'REASONING_MESSAGE_CONTENT', messageId: 'r', delta: 'x' },
        { type: 'REASONING_MESSAGE_CHUNK', messageId: 'r', delta: 'y' },
      ]),
    ).toEqual([
      { type: 'reasoning', messageId: 'r', delta: 'x' },
      { type: 'reasoning', messageId: 'r', delta: 'y' },
    ])
  })

  it('collects the arguments of a tool call and parses them at the end', () => {
    expect(
      read([
        { type: 'TOOL_CALL_START', toolCallId: 'c1', toolCallName: 'search' },
        { type: 'TOOL_CALL_ARGS', toolCallId: 'c1', delta: '{"q":' },
        { type: 'TOOL_CALL_ARGS', toolCallId: 'c1', delta: '"ember"}' },
        { type: 'TOOL_CALL_END', toolCallId: 'c1' },
        { type: 'TOOL_CALL_RESULT', messageId: 'm2', toolCallId: 'c1', content: '3 results' },
      ]),
    ).toEqual([
      { type: 'tool-call-start', toolCallId: 'c1', toolName: 'search' },
      { type: 'tool-call-delta', toolCallId: 'c1', delta: '{"q":' },
      { type: 'tool-call-delta', toolCallId: 'c1', delta: '"ember"}' },
      { type: 'tool-call', toolCallId: 'c1', toolName: 'search', input: { q: 'ember' } },
      { type: 'tool-result', toolCallId: 'c1', output: '3 results' },
    ])
  })

  // An `error` ends the run, and the reply splits in two. AG-UI says that text that does not
  // parse is the decision of the application, not a failed run.
  it('gives empty input for a tool call with no arguments, and a failed tool for arguments that are not JSON', () => {
    const events = read([
      { type: 'TOOL_CALL_START', toolCallId: 'c1', toolCallName: 'now' },
      { type: 'TOOL_CALL_END', toolCallId: 'c1' },
      { type: 'TOOL_CALL_START', toolCallId: 'c2', toolCallName: 'bad' },
      { type: 'TOOL_CALL_ARGS', toolCallId: 'c2', delta: '{"q"' },
      { type: 'TOOL_CALL_END', toolCallId: 'c2' },
    ])
    expect(events[1]).toEqual({ type: 'tool-call', toolCallId: 'c1', toolName: 'now', input: {} })
    expect(events.slice(-2)).toEqual([
      {
        type: 'data',
        name: 'stream-error',
        data: { message: 'The arguments of the tool call "bad" are not JSON', toolCallId: 'c2' },
      },
      {
        type: 'tool-result',
        toolCallId: 'c2',
        error: 'The arguments of the tool call "bad" are not JSON',
      },
    ])
  })

  it('reports the arguments of a tool call that it does not know', () => {
    const args = { type: 'TOOL_CALL_ARGS', toolCallId: 'nope', delta: '{}' }
    expect(read([args])).toEqual([{ type: 'data', name: 'unconverted', data: args }])
  })

  it('converts tool call chunks, and ends the call when the run ends', () => {
    expect(
      read([
        { type: 'TOOL_CALL_CHUNK', toolCallId: 'c1', toolCallName: 'search', delta: '{"q":1' },
        { type: 'TOOL_CALL_CHUNK', delta: '}' },
        { type: 'RUN_FINISHED', threadId: 't', runId: 'r' },
      ]),
    ).toEqual([
      { type: 'tool-call-start', toolCallId: 'c1', toolName: 'search' },
      { type: 'tool-call-delta', toolCallId: 'c1', delta: '{"q":1' },
      { type: 'tool-call-delta', toolCallId: 'c1', delta: '}' },
      { type: 'tool-call', toolCallId: 'c1', toolName: 'search', input: { q: 1 } },
      { type: 'finish' },
    ])
  })

  it('converts the shared state', () => {
    expect(
      read([
        { type: 'STATE_SNAPSHOT', snapshot: { n: 1 } },
        { type: 'STATE_DELTA', delta: [{ op: 'replace', path: '/n', value: 2 }] },
      ]),
    ).toEqual([
      { type: 'state', snapshot: { n: 1 } },
      { type: 'state-patch', ops: [{ op: 'replace', path: '/n', value: 2 }] },
    ])
  })

  // AG-UI: "A structurally malformed patch is fatal".
  it('fails the run for a state delta that is not a patch', () => {
    expect(read([{ type: 'STATE_DELTA', delta: { n: 2 } }])).toEqual([
      { type: 'error', message: 'A STATE_DELTA does not hold patch operations' },
    ])
  })

  it('reads a spec from a marquetry activity, and patches from its deltas', () => {
    expect(
      read([
        { type: 'ACTIVITY_SNAPSHOT', messageId: 'ui1', activityType: 'marquetry', content: spec },
        { type: 'ACTIVITY_DELTA', messageId: 'ui1', activityType: 'marquetry', patch: [add] },
      ]),
    ).toEqual([
      { type: 'spec', surfaceId: 'ui1', op: { op: 'replace', path: '', value: spec } },
      { type: 'spec', surfaceId: 'ui1', op: add },
    ])
  })

  it('ignores a snapshot with replace false for an activity that exists, and a delta for one that does not', () => {
    expect(
      read([
        { type: 'ACTIVITY_SNAPSHOT', messageId: 'ui1', activityType: 'marquetry', content: spec },
        {
          type: 'ACTIVITY_SNAPSHOT',
          messageId: 'ui1',
          activityType: 'marquetry',
          content: spec,
          replace: false,
        },
      ]),
    ).toHaveLength(1)
  })

  it('reports a delta for an activity that does not exist, and skips it', () => {
    const delta = {
      type: 'ACTIVITY_DELTA',
      messageId: 'other',
      activityType: 'marquetry',
      patch: [add],
    }
    expect(read([delta])).toEqual([{ type: 'data', name: 'unconverted', data: delta }])
  })

  it('gives the other activities as data', () => {
    expect(
      read([
        {
          type: 'ACTIVITY_SNAPSHOT',
          messageId: 'a1',
          activityType: 'web_search',
          content: { found: 3 },
        },
      ]),
    ).toEqual([{ type: 'data', name: 'web_search', id: 'a1', data: { found: 3 } }])
  })

  it('applies a delta of another activity to its content, and gives the new content as data', () => {
    expect(
      read([
        {
          type: 'ACTIVITY_SNAPSHOT',
          messageId: 'a1',
          activityType: 'web_search',
          content: { found: 3 },
        },
        {
          type: 'ACTIVITY_DELTA',
          messageId: 'a1',
          activityType: 'web_search',
          patch: [{ op: 'replace', path: '/found', value: 4 }],
        },
        {
          type: 'ACTIVITY_DELTA',
          messageId: 'a1',
          activityType: 'web_search',
          patch: [{ op: 'remove', path: '/missing' }],
        },
      ]),
    ).toEqual([
      { type: 'data', name: 'web_search', id: 'a1', data: { found: 3 } },
      { type: 'data', name: 'web_search', id: 'a1', data: { found: 4 } },
      {
        type: 'data',
        name: 'stream-error',
        data: { message: expect.stringContaining('ACTIVITY_DELTA'), messageId: 'a1' },
      },
    ])
  })

  it('reads spec patches from the marquetry.patch custom event', () => {
    expect(
      read([
        { type: 'CUSTOM', name: 'marquetry.patch', value: add },
        { type: 'CUSTOM', name: 'marquetry.patch', value: { surfaceId: 'side', ops: [add] } },
        { type: 'CUSTOM', name: 'com.example.cart', value: { items: 3 } },
      ]),
    ).toEqual([
      { type: 'spec', surfaceId: 'main', op: add },
      { type: 'spec', surfaceId: 'side', op: add },
      { type: 'data', name: 'com.example.cart', data: { items: 3 } },
    ])
  })

  it('reads the activity type that the caller sets', () => {
    expect(
      read([{ type: 'ACTIVITY_SNAPSHOT', messageId: 'u', activityType: 'ui', content: spec }], {
        activityType: 'ui',
      }),
    ).toMatchObject([{ type: 'spec', surfaceId: 'u' }])
  })

  it('fails the run for an activity delta that is not a patch', () => {
    expect(
      read([
        { type: 'ACTIVITY_SNAPSHOT', messageId: 'a1', activityType: 'web_search', content: {} },
        { type: 'ACTIVITY_DELTA', messageId: 'a1', activityType: 'web_search', patch: 'no' },
      ]).at(-1),
    ).toEqual({ type: 'error', message: 'An ACTIVITY_DELTA does not hold patch operations' })
  })

  it('converts a run error', () => {
    expect(read([{ type: 'RUN_ERROR', message: 'Failed', code: 'E1' }])).toEqual([
      { type: 'error', message: 'Failed', code: 'E1' },
    ])
  })

  it('ignores the events that only mark structure', () => {
    expect(
      read([
        { type: 'STEP_STARTED', stepName: 's' },
        { type: 'STEP_FINISHED', stepName: 's' },
        { type: 'TEXT_MESSAGE_END', messageId: 'm' },
        { type: 'REASONING_START', messageId: 'r' },
        { type: 'REASONING_MESSAGE_END', messageId: 'r' },
        { type: 'REASONING_END', messageId: 'r' },
      ]),
    ).toEqual([])
  })

  it('reports each event and each value that it does not convert', () => {
    const values = [
      { type: 'RAW', event: {} },
      { type: 'MESSAGES_SNAPSHOT', messages: [] },
      { type: 'REASONING_ENCRYPTED_VALUE', subtype: 'message', entityId: 'r', encryptedValue: 'x' },
      { type: 'SUBAGENT_STARTED', subagentRunId: 's' },
      { type: 'SOMETHING_NEW' },
      null,
      'x',
    ]
    expect(read(values)).toEqual(
      values.map(value => ({ type: 'data', name: 'unconverted', data: value })),
    )
  })

  it('reports a marquetry.patch that holds no patch as a stream-error', () => {
    expect(read([{ type: 'CUSTOM', name: 'marquetry.patch', value: { a: 1 } }])).toEqual([
      {
        type: 'data',
        name: 'stream-error',
        data: { message: 'A marquetry.patch event does not hold patch operations' },
      },
    ])
  })
})

describe('agUiEvents', () => {
  it('reads objects, JSON strings and SSE events', async () => {
    async function* source() {
      yield { type: 'TEXT_MESSAGE_CONTENT', messageId: 'm', delta: 'a' }
      yield '{"type":"TEXT_MESSAGE_CONTENT","messageId":"m","delta":"b"}'
      yield {
        event: 'message',
        data: '{"type":"TEXT_MESSAGE_CONTENT","messageId":"m","delta":"c"}',
      }
      yield '{nope'
    }
    const out: AgentEvent[] = []
    for await (const event of agUiEvents(source())) out.push(event)
    expect(out.map(e => (e.type === 'text' ? e.delta : e.type))).toEqual(['a', 'b', 'c', 'data'])
    expect(out.at(-1)).toMatchObject({ name: 'stream-error' })
  })
})
