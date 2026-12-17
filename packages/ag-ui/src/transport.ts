import type { ChatTransport } from '@ember-marquetry/core'
import { guardRun, streamFrom, type StreamFromOptions } from '@ember-marquetry/sse'
import { agUiEvents, type AgUiReaderOptions } from './index'
import { toAgUiInput, type AgUiInputOptions } from './request'

export interface AgUiTransportOptions
  extends
    AgUiReaderOptions,
    Omit<AgUiInputOptions, 'runId'>,
    Omit<StreamFromOptions, 'body' | 'format'> {
  /** Makes the id of each run. Default: a random UUID. */
  runId?: () => string
}

type RequestParts = Pick<
  AgUiInputOptions,
  'parentRunId' | 'tools' | 'context' | 'forwardedProps' | 'surfaceState' | 'resume'
>

/** Copies each request option that is set, so an unset one stays out of the input. */
function requestOptions(parts: RequestParts, threadId: string, runId: string): AgUiInputOptions {
  const set = (Object.entries(parts) as [keyof RequestParts, unknown][]).filter(
    ([, value]) => value !== undefined,
  )
  return { threadId, runId, ...Object.fromEntries(set) }
}

/** A transport for an AG-UI agent endpoint. Each send is one run, with a new run id. */
export function agUiTransport(input: string | URL, options: AgUiTransportOptions): ChatTransport {
  const {
    activityType,
    surfaceId,
    runId = () => globalThis.crypto.randomUUID(),
    threadId,
    parentRunId,
    tools,
    context,
    forwardedProps,
    surfaceState,
    resume,
    headers,
    ...init
  } = options
  const reader: AgUiReaderOptions = {}
  if (activityType !== undefined) reader.activityType = activityType
  if (surfaceId !== undefined) reader.surfaceId = surfaceId

  return {
    send(thread, signal) {
      const request = requestOptions(
        { parentRunId, tools, context, forwardedProps, surfaceState, resume },
        threadId,
        runId(),
      )
      const requestHeaders = new Headers(headers)
      requestHeaders.set('content-type', 'application/json')
      requestHeaders.set('accept', 'text/event-stream')
      const source = streamFrom(input, {
        ...init,
        method: 'POST',
        headers: requestHeaders,
        body: JSON.stringify(toAgUiInput(thread, request)),
        format: 'sse',
      })
      return guardRun(agUiEvents(source(signal), reader), signal)
    },
  }
}
