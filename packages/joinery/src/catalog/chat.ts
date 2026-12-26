import type { ComponentDefinition } from '@ember-marquetry/core'
import { z } from 'zod'
import type { CatalogContext } from '../options.ts'
import type { Definitions } from '../types.ts'

const align = z
  .enum(['start', 'end'])
  .optional()
  .describe('Default: start (the other person). end is the user.')

function messageDefinition() {
  return {
    description:
      'One message of a conversation: an author, its children (Bubble elements) and a footer. Put an Avatar in the `avatar` slot.',
    props: z.strictObject({
      align,
      author: z.string().optional().describe('The name above the message.'),
      footer: z.string().optional().describe('A short text below, such as a time or a status.'),
    }),
    children: true,
    slots: ['avatar'],
  } satisfies ComponentDefinition
}

function bubbleDefinition() {
  return {
    description: 'A speech bubble with plain text. Put it in a Message.',
    props: z.strictObject({
      text: z.string(),
      variant: z
        .enum(['default', 'secondary', 'muted', 'tinted', 'outline', 'ghost', 'destructive'])
        .optional(),
      align,
    }),
  } satisfies ComponentDefinition
}

function markerDefinition(context: CatalogContext) {
  return {
    description:
      'A short note in a conversation, such as "Ada joined", or a status, such as "Thinking".',
    props: z.strictObject({
      text: z.string(),
      variant: z
        .enum(['default', 'separator', 'border'])
        .optional()
        .describe('separator puts the text between two lines.'),
      icon: context.icon.optional(),
      status: z
        .boolean()
        .optional()
        .describe('True for work that runs now: a spinner shows, and a screen reader reads it.'),
    }),
  } satisfies ComponentDefinition
}

function traceDefinition(context: CatalogContext) {
  return {
    description: 'The steps of the work of an agent, one line for each step.',
    props: z.strictObject({
      lines: z
        .array(
          z.strictObject({
            title: z.string().describe('What happened, in one short sentence.'),
            description: z.string().optional().describe('Such as a count or a duration.'),
            status: z
              .enum(['running', 'error', 'pending'])
              .optional()
              .describe('No status for a step that is done.'),
            icon: context.icon.optional(),
          }),
        )
        .min(1),
    }),
  } satisfies ComponentDefinition
}

function attachmentDefinition(context: CatalogContext) {
  return {
    description:
      'A file: its name, a description, an icon or an image, and its upload state. Put Buttons in the `actions` slot.',
    props: z.strictObject({
      title: z.string().describe('The name of the file.'),
      description: z
        .string()
        .optional()
        .describe('Such as the type and the size, or why the upload failed.'),
      state: z
        .enum(['idle', 'uploading', 'processing', 'error', 'done'])
        .optional()
        .describe('Default: done.'),
      icon: context.icon.optional().describe('Default: file.'),
      image: context.mediaUrl.optional().describe('The URL of an image preview.'),
      alt: z.string().optional().describe('The text for the image.'),
      href: context.url.optional().describe('A link that opens the file.'),
      size: z.enum(['default', 'sm', 'xs']).optional(),
      orientation: z.enum(['horizontal', 'vertical']).optional(),
    }),
    slots: ['actions'],
  } satisfies ComponentDefinition
}

/** The parts of a conversation. Each text prop is plain text, never markdown or HTML. */
export function chatDefinitions(context: CatalogContext) {
  return {
    Message: messageDefinition(),
    Bubble: bubbleDefinition(),
    Marker: markerDefinition(context),
    Trace: traceDefinition(context),
    Attachment: attachmentDefinition(context),
  } satisfies Definitions
}

export type ChatDefinitions = ReturnType<typeof chatDefinitions>
