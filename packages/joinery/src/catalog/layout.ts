import type { ComponentDefinition } from '@ember-marquetry/core'
import { z } from 'zod'
import type { CatalogContext } from '../options.ts'
import { responsive } from '../responsive.ts'
import { checkAreas, isAreaName, parseTrack } from '../tracks.ts'
import type { Definitions } from '../types.ts'

const gap = responsive(z.number().min(0).max(24))
  .optional()
  .describe('The space between the children, in units of 0.25rem.')

const track = z
  .string()
  .refine(value => parseTrack(value) !== null, { error: 'The track size is not valid' })
  .describe(
    'A track size: <n>fr, <n>px, <n>rem, <n>%, auto, min-content, max-content or minmax(a, b).',
  )
const tracks = z.array(track).min(1).max(24)

const areaRows = z
  .array(z.array(z.string()))
  .superRefine((rows, context) => {
    const problem = checkAreas(rows)
    if (problem) context.addIssue({ code: 'custom', message: problem })
  })
  .describe(
    'The rows of the grid. Each row is a list of area names, one for each column. Repeat a name to make an area larger. "." is an empty cell.',
  )

const page = {
  title: z.string().describe('The title of the page.'),
  description: z.string().optional().describe('A line of text below the title.'),
  headingLevel: z.number().int().min(1).max(3).optional().describe('Default: 1.'),
}

function textDefinition() {
  return {
    description: 'A paragraph of plain text.',
    props: z.strictObject({
      text: z.string(),
      variant: z.enum(['body', 'lead', 'large', 'small', 'muted', 'code']).optional(),
      align: z.enum(['start', 'center', 'end']).optional(),
    }),
  } satisfies ComponentDefinition
}

function headingDefinition() {
  return {
    description: 'A heading.',
    props: z.strictObject({
      text: z.string(),
      level: z.number().int().min(1).max(4).optional().describe('Default: 2.'),
    }),
  } satisfies ComponentDefinition
}

function linkDefinition(context: CatalogContext) {
  return {
    description: 'A text link to a URL.',
    props: z.strictObject({
      text: z.string(),
      href: context.url,
      external: z.boolean().optional().describe('True to open the link in a new tab.'),
    }),
  } satisfies ComponentDefinition
}

function imageDefinition(context: CatalogContext) {
  return {
    description: 'An image from a URL.',
    props: z.strictObject({
      src: context.mediaUrl,
      alt: z.string().describe('What the image shows. Use "" for a decoration.'),
      fit: z.enum(['cover', 'contain']).optional(),
      rounded: z.boolean().optional(),
    }),
  } satisfies ComponentDefinition
}

function iconDefinition(context: CatalogContext) {
  return {
    description: 'An icon from the list of icon names.',
    props: z.strictObject({
      name: context.iconName,
      size: z.number().min(8).max(96).optional().describe('In pixels. Default: 16.'),
      label: z.string().optional().describe('The accessible name. Without it, a decoration.'),
    }),
  } satisfies ComponentDefinition
}

function stackDefinition() {
  return {
    description: 'Puts its children in a column or a row. Use it for most layout.',
    props: z.strictObject({
      direction: responsive(z.enum(['column', 'row']))
        .optional()
        .describe('Default: column.'),
      gap,
      align: responsive(z.enum(['start', 'center', 'end', 'stretch', 'baseline']))
        .optional()
        .describe('The position on the cross axis.'),
      justify: responsive(z.enum(['start', 'center', 'end', 'between', 'around', 'evenly']))
        .optional()
        .describe('The position on the main axis.'),
      wrap: responsive(z.boolean()).optional(),
    }),
    children: true,
  } satisfies ComponentDefinition
}

function gridDefinition() {
  return {
    description: 'Puts its children in equal columns.',
    props: z.strictObject({
      columns: responsive(z.number().int().min(1).max(12)).optional().describe('Default: 1.'),
      gap,
    }),
    children: true,
  } satisfies ComponentDefinition
}

function splitDefinition() {
  return {
    description: 'Panes that the user can resize. Its children are SplitPane elements.',
    props: z.strictObject({
      orientation: z.enum(['horizontal', 'vertical']).optional(),
      withHandle: z.boolean().optional().describe('True to show a grip on each handle.'),
    }),
    children: true,
  } satisfies ComponentDefinition
}

function splitPaneDefinition() {
  return {
    description: 'One pane of a Split.',
    props: z.strictObject({
      size: z.number().min(1).max(100).optional().describe('The first size, in percent.'),
      minSize: z.number().min(0).max(100).optional().describe('In percent.'),
    }),
    children: true,
  } satisfies ComponentDefinition
}

function gridAreasDefinition() {
  return {
    description:
      'A free grid with named areas. Its children are GridArea elements. Each of `areas`, `columns` and `rows` can have a value for each breakpoint.',
    props: z.strictObject({
      areas: responsive(areaRows),
      columns: responsive(tracks).optional().describe('One track size for each column.'),
      rows: responsive(tracks).optional().describe('One track size for each row.'),
      gap,
    }),
    children: true,
  } satisfies ComponentDefinition
}

function gridAreaDefinition() {
  return {
    description:
      'The content of one area of a GridAreas. It does not show at a breakpoint that does not have its area.',
    props: z.strictObject({
      area: z
        .string()
        .refine(value => value !== '.' && isAreaName(value), {
          error: 'The area name is not valid',
        })
        .describe('An area name from `areas` of the parent.'),
    }),
    children: true,
  } satisfies ComponentDefinition
}

function dashboardPageDefinition() {
  return {
    description:
      'A page template for a dashboard: a header, a row of metrics, the main content and an optional column at the side.',
    props: z.strictObject(page),
    children: true,
    slots: ['actions', 'metrics', 'aside'],
  } satisfies ComponentDefinition
}

function detailPageDefinition() {
  return {
    description:
      'A page template for one record: a header with a breadcrumb and actions, the main content and an optional column of facts at the side.',
    props: z.strictObject(page),
    children: true,
    slots: ['breadcrumb', 'actions', 'aside'],
  } satisfies ComponentDefinition
}

function wizardPageDefinition() {
  return {
    description:
      'A page template for a task in steps. Its children are WizardStep elements. Only the current step shows. The page has Back, Next and Finish buttons.',
    props: z.strictObject({
      ...page,
      step: z.number().int().min(0).optional().describe('The current step, from 0. Bind it.'),
    }),
    children: true,
    slots: ['actions'],
    events: ['stepChange', 'finish'],
  } satisfies ComponentDefinition
}

function wizardStepDefinition() {
  return {
    description: 'One step of a WizardPage.',
    props: z.strictObject({ label: z.string().describe('The name of the step.') }),
    children: true,
  } satisfies ComponentDefinition
}

/** The content parts, the layout parts, the page templates and the free grid. */
export function layoutDefinitions(context: CatalogContext) {
  return {
    Text: textDefinition(),
    Heading: headingDefinition(),
    Link: linkDefinition(context),
    Image: imageDefinition(context),
    Icon: iconDefinition(context),
    Stack: stackDefinition(),
    Grid: gridDefinition(),
    Split: splitDefinition(),
    SplitPane: splitPaneDefinition(),
    GridAreas: gridAreasDefinition(),
    GridArea: gridAreaDefinition(),
    DashboardPage: dashboardPageDefinition(),
    DetailPage: detailPageDefinition(),
    WizardPage: wizardPageDefinition(),
    WizardStep: wizardStepDefinition(),
  } satisfies Definitions
}

export type LayoutDefinitions = ReturnType<typeof layoutDefinitions>
