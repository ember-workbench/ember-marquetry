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
  const request: AgUiInputOptions = { threadId, runId }
  if (parts.parentRunId !== undefined) request.parentRunId = parts.parentRunId
  if (parts.tools !== undefined) request.tools = parts.tools
  if (parts.context !== undefined) request.context = parts.context
  if (parts.forwardedProps !== undefined) request.forwardedProps = parts.forwardedProps
  if (parts.surfaceState !== undefined) request.surfaceState = parts.surfaceState
  if (parts.resume !== undefined) request.resume = parts.resume
  return request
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
