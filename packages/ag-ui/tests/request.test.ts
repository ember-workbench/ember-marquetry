import type { Thread } from '@ember-marquetry/core'
import { describe, expect, it } from 'vitest'
import { toAgUiInput } from '../src/index'

const thread: Thread = {
  status: 'done',
  state: { count: 2 },
  stateErrors: [],
  messages: [
    { id: 'u1', role: 'user', status: 'done', parts: [{ type: 'text', id: 'u1', text: 'Hi' }] },
    {
      id: 'm1',
      role: 'assistant',
      status: 'done',
      parts: [
        { type: 'reasoning', id: 'r', text: 'think' },
        { type: 'text', id: 'a', text: 'Let me ' },
        { type: 'text', id: 'b', text: 'look.' },
        {
          type: 'surface',
          surfaceId: 'ui',
          spec: { root: null, elements: {}, state: {} },
          errors: [],
        },
        {
          type: 'tool',
          toolCallId: 'c1',
          toolName: 'search',
          status: 'output-available',
          inputText: '',
          input: { q: 'x' },
          output: { hits: 3 },
        },
        {
          type: 'tool',
          toolCallId: 'c2',
          toolName: 'pick',
          status: 'output-error',
          inputText: '',
          input: {},
          error: 'Closed',
        },
        {
          type: 'tool',
          toolCallId: 'c3',
          toolName: 'ask',
          status: 'input-available',
          inputText: '',
          input: { t: 'a' },
        },
        {
          type: 'tool',
          toolCallId: 'c4',
          toolName: 'draft',
          status: 'input-streaming',
          inputText: '{"',
        },
      ],
    },
  ],
}

describe('toAgUiInput', () => {
  it('makes a RunAgentInput with the messages, the tool calls and the tool results', () => {
    expect(toAgUiInput(thread, { threadId: 'th', runId: 'r2' })).toEqual({
      threadId: 'th',
      runId: 'r2',
      protocolVersion: '1.0',
      state: { count: 2 },
      messages: [
        { id: 'u1', role: 'user', content: 'Hi' },
        {
          id: 'm1',
          role: 'assistant',
          content: 'Let me look.',
          toolCalls: [
            { id: 'c1', type: 'function', function: { name: 'search', arguments: '{"q":"x"}' } },
            { id: 'c2', type: 'function', function: { name: 'pick', arguments: '{}' } },
            { id: 'c3', type: 'function', function: { name: 'ask', arguments: '{"t":"a"}' } },
          ],
        },
        { id: 'c1-result', role: 'tool', toolCallId: 'c1', content: '{"hits":3}' },
        { id: 'c2-result', role: 'tool', toolCallId: 'c2', content: '', error: 'Closed' },
      ],
    })
  })

  it('sends the default reason for a denied tool call, and the parent run id', () => {
    const denied: Thread = {
      ...thread,
      messages: [
        {
          id: 'm',
          role: 'assistant',
          status: 'done',
          parts: [
            {
              type: 'tool',
              toolCallId: 'c',
              toolName: 't',
              status: 'output-denied',
              inputText: '',
              input: {},
            },
          ],
        },
      ],
    }
    const input = toAgUiInput(denied, { threadId: 't', runId: 'r', parentRunId: 'p' })
    expect(input.messages.at(-1)).toEqual({
      id: 'c-result',
      role: 'tool',
      toolCallId: 'c',
      content: '',
      error: 'The user denied the tool call',
    })
    expect(input).toMatchObject({ parentRunId: 'p' })
  })

  it('sends a string output as it is, and adds the options of the caller', () => {
    const small: Thread = {
      ...thread,
      state: undefined,
      messages: [
        {
          id: 'm',
          role: 'assistant',
          status: 'done',
          parts: [
            {
              type: 'tool',
              toolCallId: 'c',
              toolName: 't',
              status: 'output-available',
              inputText: '',
              input: {},
              output: 'plain',
            },
          ],
        },
      ],
    }
    const input = toAgUiInput(small, {
      threadId: 't',
      runId: 'r',
      tools: [{ name: 'pick', description: 'Picks one.', parameters: { type: 'object' } }],
      context: [{ description: 'Locale', value: 'en-CA' }],
      forwardedProps: { model: 'x' },
      resume: [{ interruptId: 'i1', status: 'resolved', payload: { approved: true } }],
    })
    expect(input.messages.at(-1)).toEqual({
      id: 'c-result',
      role: 'tool',
      toolCallId: 'c',
      content: 'plain',
    })
    expect(input).not.toHaveProperty('state')
    expect(input).toMatchObject({
      tools: [{ name: 'pick' }],
      context: [{ value: 'en-CA' }],
      forwardedProps: { model: 'x' },
      resume: [{ interruptId: 'i1' }],
    })
  })
})

describe('the state of the surfaces', () => {
  const withSurface: Thread = {
    status: 'done',
    state: undefined,
    stateErrors: [],
    messages: [
      {
        id: 'm',
        role: 'assistant',
        status: 'done',
        parts: [
          {
            type: 'surface',
            surfaceId: 'form',
            spec: { root: 'a', elements: {}, state: { name: 'Ada' } },
            errors: [],
          },
        ],
      },
    ],
  }

  it('goes in the context, because a client does not send activities back', () => {
    const input = toAgUiInput(withSurface, {
      threadId: 't',
      runId: 'r',
      context: [{ description: 'Locale', value: 'en' }],
    })
    expect(input.context).toEqual([
      { description: 'Locale', value: 'en' },
      { description: 'The state of the surface "form"', value: '{"name":"Ada"}' },
    ])
  })

  it('stays out when the caller turns it off, or when the state is empty', () => {
    expect(
      toAgUiInput(withSurface, { threadId: 't', runId: 'r', surfaceState: false }),
    ).not.toHaveProperty('context')
    const empty: Thread = {
      ...withSurface,
      messages: [
        {
          ...withSurface.messages[0]!,
          parts: [
            {
              type: 'surface',
              surfaceId: 'f',
              spec: { root: null, elements: {}, state: {} },
              errors: [],
            },
          ],
        },
      ],
    }
    expect(toAgUiInput(empty, { threadId: 't', runId: 'r' })).not.toHaveProperty('context')
  })
})
