import { z } from 'zod'
import type { CatalogContext } from '../options.ts'
import type { Definitions } from '../types.ts'

const cell = z.union([z.string(), z.number(), z.boolean(), z.null()])

/** A length in pixels. The component sets it with the CSSOM, so it is a number, not CSS. */
const pixels = z.number().positive().max(4096)

function displayPart1(context: CatalogContext) {
  return {
    Card: {
      description:
        'A card: a title, a description and content. Its children are the content. Use it for one group of related content, such as a metric.',
      props: z.strictObject({
        title: z.string().optional(),
        description: z.string().optional(),
        size: z.enum(['default', 'sm']).optional(),
      }),
      children: true,
      slots: ['action', 'footer'],
    },
    Table: {
      description: 'A table of plain data. Put the rows in the state and read them with $state.',
      props: z.strictObject({
        columns: z
          .array(
            z.strictObject({
              key: z.string().describe('The key of the row object that the column shows.'),
              label: z.string(),
              align: z.enum(['start', 'center', 'end']).optional(),
            }),
          )
          .min(1),
        rows: z.array(z.record(z.string(), cell)).describe('One object for each row.'),
        caption: z.string().optional(),
      }),
    },
    Alert: {
      description:
        'A callout with a title and a description, for a message that is important to the user.',
      props: z.strictObject({
        title: z.string().optional(),
        description: z.string().optional(),
        variant: z.enum(['default', 'destructive']).optional(),
        icon: context.icon.optional(),
      }),
      slots: ['action'],
    },
  } satisfies Definitions
}

function displayPart2(context: CatalogContext) {
  return {
    Badge: {
      description: 'A small label for a status, a count or a category.',
      props: z.strictObject({
        text: z.string(),
        variant: z.enum(['default', 'secondary', 'destructive', 'outline', 'ghost']).optional(),
        icon: context.icon.optional(),
      }),
    },
    Avatar: {
      description: 'The image of a person or an organization, with initials as the fallback.',
      props: z.strictObject({
        src: context.mediaUrl.optional(),
        alt: z.string().describe('The name of the person or the organization.'),
        fallback: z.string().max(3).describe('The initials that show without the image.'),
        size: z.enum(['default', 'sm', 'lg']).optional(),
      }),
    },
    Separator: {
      description: 'A line between two groups of content.',
      props: z.strictObject({
        orientation: z.enum(['horizontal', 'vertical']).optional(),
        decorative: z
          .boolean()
          .optional()
          .describe('Default: true. False gives the line the separator role.'),
      }),
    },
    Progress: {
      description: 'A bar that shows how much of a task is complete.',
      props: z.strictObject({
        label: z.string().describe('The accessible name.'),
        value: z
          .number()
          .min(0)
          .nullable()
          .optional()
          .describe('From 0 to max. Without a value, the bar is indeterminate.'),
        max: z.number().positive().optional().describe('Default: 100.'),
      }),
    },
  } satisfies Definitions
}

function displayPart3(context: CatalogContext) {
  return {
    Skeleton: {
      description: 'A placeholder shape that shows while content loads.',
      props: z.strictObject({
        width: pixels.optional().describe('In pixels. Default: the full width.'),
        height: pixels.optional().describe('In pixels. Default: 16.'),
        shape: z.enum(['rect', 'circle']).optional(),
      }),
    },
    Empty: {
      description:
        'The empty state of a list or a page: an icon, a title and a description. Its children are the content, such as a Button.',
      props: z.strictObject({
        title: z.string(),
        description: z.string().optional(),
        icon: context.icon.optional(),
      }),
      children: true,
    },
    Item: {
      description:
        'A row with an icon, a title, a description and actions. Use a list of items for settings or records.',
      props: z.strictObject({
        title: z.string(),
        description: z.string().optional(),
        icon: context.icon.optional(),
        variant: z.enum(['default', 'outline', 'muted']).optional(),
        size: z.enum(['default', 'sm', 'xs']).optional(),
      }),
      slots: ['actions'],
    },
    Kbd: {
      description: 'A keyboard shortcut: one key or more.',
      props: z.strictObject({
        keys: z.array(z.string().min(1)).min(1).describe('The keys, such as ["Ctrl", "K"].'),
      }),
    },
    Spinner: {
      description: 'A spinning icon that shows that something loads.',
      props: z.strictObject({
        label: z.string().optional().describe('The accessible name. Default: "Loading".'),
      }),
    },
  } satisfies Definitions
}

function displayPart4(context: CatalogContext) {
  return {
    AspectRatio: {
      description: 'A box with a fixed ratio of width to height. Its children fill the box.',
      props: z.strictObject({
        ratio: z
          .number()
          .positive()
          .max(10)
          .describe('The width divided by the height, such as 1.78.'),
      }),
      children: true,
    },
    ScrollArea: {
      description: 'A box with a fixed height. Its children scroll in the box.',
      props: z.strictObject({
        height: pixels.describe('The height in pixels.'),
      }),
      children: true,
    },
    Breadcrumb: {
      description:
        'The path to the current page, as a list of links. The last item is the current page.',
      props: z.strictObject({
        items: z
          .array(z.strictObject({ label: z.string(), href: context.url.optional() }))
          .min(1)
          .describe('From the top level to the current page.'),
        label: z.string().optional().describe('The accessible name. Default: "breadcrumb".'),
      }),
    },
    Pagination: {
      description:
        'Buttons that move between the pages of a list. Bind `page` and read it to show that page.',
      props: z.strictObject({
        page: z.number().int().min(1).optional().describe('The current page. Default: 1. Bind it.'),
        pageCount: z.number().int().min(1).describe('The number of pages.'),
        label: z.string().optional().describe('The accessible name. Default: "pagination".'),
      }),
      events: ['change'],
    },
  } satisfies Definitions
}

function displayPart5() {
  return {
    Rating: {
      description:
        'Stars that show a rating. The user can select a rating, unless it is read-only.',
      props: z.strictObject({
        label: z.string().describe('The accessible name.'),
        value: z.number().min(0).optional().describe('The number of stars. Bind it.'),
        max: z.number().int().min(1).max(10).optional().describe('Default: 5.'),
        step: z
          .union([z.literal(1), z.literal(0.5)])
          .optional()
          .describe('0.5 permits half stars.'),
        readonly: z.boolean().optional(),
        disabled: z.boolean().optional(),
        size: z.enum(['sm', 'default', 'lg']).optional(),
      }),
      events: ['change'],
    },
  } satisfies Definitions
}

/** The components that show content. */
export function displayDefinitions(context: CatalogContext) {
  return {
    ...displayPart1(context),
    ...displayPart2(context),
    ...displayPart3(context),
    ...displayPart4(context),
    ...displayPart5(),
  }
}

export type DisplayDefinitions = ReturnType<typeof displayDefinitions>
