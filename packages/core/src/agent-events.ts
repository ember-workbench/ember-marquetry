import type { PatchOp } from './patch'

/**
 * What an agent stream says, in one shape for every transport. The adapters (`ai-sdk`,
 * `ag-ui`) convert their wire formats to these events, and the chat package reads them.
 */
export type AgentEvent =
  | { type: 'run-start'; runId?: string; threadId?: string; messageId?: string }
  | { type: 'text'; messageId: string; delta: string }
  | { type: 'reasoning'; messageId: string; delta: string }
  /** A patch to the spec of one surface. A message can hold more than one surface. */
  | { type: 'spec'; surfaceId: string; op: PatchOp }
  | { type: 'tool-call-start'; toolCallId: string; toolName: string }
  | { type: 'tool-call-delta'; toolCallId: string; delta: string }
  /** The complete input of a tool call. */
  | { type: 'tool-call'; toolCallId: string; toolName: string; input: unknown }
  | { type: 'tool-result'; toolCallId: string; output?: unknown; error?: string }
  | { type: 'tool-approval-request'; toolCallId: string; approvalId: string; reason?: string }
  /** Data that an app defines. `transient` data is not part of the message history. */
  | { type: 'data'; name: string; id?: string; data: unknown; transient?: boolean }
  | { type: 'state'; snapshot: unknown }
  | { type: 'state-patch'; ops: PatchOp[] }
  | { type: 'error'; message: string; code?: string }
  | { type: 'finish'; aborted?: boolean; reason?: string }

export type AgentEventType = AgentEvent['type']

export type StreamItem =
  { kind: 'value'; value: unknown } | { kind: 'done' } | { kind: 'error'; message: string }

/** True for a Server-Sent Event: an object with text in `data` and `event`, and no `type`. */
function isSseEvent(item: unknown): item is { data: string; event: string } {
  return (
    typeof item === 'object' &&
    item !== null &&
    typeof (item as { data?: unknown }).data === 'string' &&
    typeof (item as { event?: unknown }).event === 'string' &&
    !('type' in item)
  )
}

/**
 * Reads one item of a transport stream: an object, a JSON string, or a Server-Sent Event with
 * JSON in its `data`. The text `[DONE]` ends the stream.
 */
export function decodeStreamItem(item: unknown): StreamItem {
  const text = isSseEvent(item) ? item.data : item
  if (typeof text !== 'string') return { kind: 'value', value: item }
  if (text.trim() === '[DONE]') return { kind: 'done' }
  try {
    return { kind: 'value', value: JSON.parse(text) }
  } catch {
    return { kind: 'error', message: `The stream item is not JSON: ${text.slice(0, 80)}` }
  }
}

/** The patch operations in a value: one operation, a list, or `{ ops }`. */
export function patchOpsOf(value: unknown): PatchOp[] | undefined {
  const isOp = (item: unknown): item is PatchOp =>
    typeof item === 'object' &&
    item !== null &&
    typeof (item as { op?: unknown }).op === 'string' &&
    typeof (item as { path?: unknown }).path === 'string'
  if (isOp(value)) return [value]
  const list = Array.isArray(value) ? value : (value as { ops?: unknown } | null)?.ops
  return Array.isArray(list) && list.every(isOp) ? list : undefined
}
