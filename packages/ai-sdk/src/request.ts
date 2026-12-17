import type { MessagePart, Thread } from '@ember-marquetry/core'

/** A part of a UIMessage of the AI SDK. Only the parts that a thread holds. */
export type UiMessagePart =
  | { type: 'text'; text: string; state: 'done' }
  | { type: 'reasoning'; text: string; state: 'done' }
  | { type: `data-${string}`; id?: string; data: unknown }
  | {
      type: `tool-${string}`
      toolCallId: string
      state: string
      input?: unknown
      output?: unknown
      errorText?: string
      approval?: { id: string; approved?: boolean; reason?: string }
    }

/** The UIMessage of the AI SDK. */
export interface UiMessage {
  id: string
  role: 'user' | 'assistant'
  parts: UiMessagePart[]
}

export interface UiMessageOptions {
  /** The data part name for a surface: `data-<name>` holds the whole spec. Default: `spec`. */
  specPart?: string
}

function approvalOf(
  part: Extract<MessagePart, { type: 'tool' }>,
  id: string,
): { id: string; approved?: boolean; reason?: string } {
  const approval: { id: string; approved?: boolean; reason?: string } = { id }
  if (part.approved !== undefined) approval.approved = part.approved
  if (part.reason !== undefined && part.approved === false) approval.reason = part.reason
  return approval
}

function toolPart(part: Extract<MessagePart, { type: 'tool' }>): UiMessagePart {
  const out: Extract<UiMessagePart, { toolCallId: string }> = {
    type: `tool-${part.toolName}`,
    toolCallId: part.toolCallId,
    state: part.status,
  }
  // A call that streams has no complete input yet.
  if (part.status !== 'input-streaming') out.input = part.input
  if (part.status === 'output-available') out.output = part.output
  if (part.status === 'output-error') out.errorText = part.error ?? ''
  if (part.approvalId !== undefined) out.approval = approvalOf(part, part.approvalId)
  return out
}

/** Converts the messages of a thread to the UIMessages that an AI SDK server reads. */
export function toUiMessages(thread: Thread, options: UiMessageOptions = {}): UiMessage[] {
  const specPart = options.specPart ?? 'spec'
  // The readers make these data parts in the browser: reports for the app, not conversation.
  const isContent = (part: MessagePart) =>
    part.type !== 'data' || (part.name !== 'stream-error' && part.name !== 'unconverted')
  return thread.messages.map(message => ({
    id: message.id,
    role: message.role,
    parts: message.parts.filter(isContent).map((part): UiMessagePart => {
      switch (part.type) {
        case 'text':
          return { type: 'text', text: part.text, state: 'done' }
        case 'reasoning':
          return { type: 'reasoning', text: part.text, state: 'done' }
        case 'surface':
          return { type: `data-${specPart}`, id: part.surfaceId, data: part.spec }
        case 'data': {
          const data: UiMessagePart = { type: `data-${part.name}`, data: part.data }
          if (part.id !== undefined) data.id = part.id
          return data
        }
        case 'tool':
          return toolPart(part)
      }
    }),
  }))
}

export interface AiSdkRequestOptions extends UiMessageOptions {
  /** The id of the chat. */
  chatId: string
  /** Default: `submit-message`. */
  trigger?: 'submit-message' | 'regenerate-message'
  /** The id of the message to make again, for `regenerate-message`. */
  messageId?: string
  /** More keys for the body, as the `body` option of `useChat` adds them. */
  body?: Record<string, unknown>
}

/** Makes the request body that the `DefaultChatTransport` of the AI SDK sends. */
export function toAiSdkRequest(thread: Thread, options: AiSdkRequestOptions) {
  const body: Record<string, unknown> = {
    ...options.body,
    id: options.chatId,
    messages: toUiMessages(thread, options),
    trigger: options.trigger ?? 'submit-message',
  }
  if (options.messageId !== undefined) body.messageId = options.messageId
  return body
}
