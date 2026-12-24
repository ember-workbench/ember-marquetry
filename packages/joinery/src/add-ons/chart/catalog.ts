import type { ComponentDefinition } from '@ember-marquetry/core'
import { z } from 'zod'
import type { Definitions } from '../../types.ts'

/** The colours of a chart: the `--chart-1` to `--chart-5` variables of the theme. */
export const CHART_COLORS = ['chart-1', 'chart-2', 'chart-3', 'chart-4', 'chart-5'] as const

/**
 * The row values that Joinery reads as SVG attributes of a bar or a sector. The charts never
 * give them to Joinery, and no key can have their names.
 */
export const RESERVED_KEYS = ['fill', 'fillOpacity', 'stroke', 'strokeWidth'] as const

const reserved = new Set<string>(RESERVED_KEYS)
const notReserved = [
  (value: string) => !reserved.has(value),
  { error: 'The key is the name of an SVG attribute' },
] as const

/**
 * A name that becomes the name of a CSS variable (`--color-<name>`). Only a plain name is
 * permitted, so that a name cannot change the style sheet of the chart.
 */
const name = z
  .string()
  .regex(/^[A-Za-z][A-Za-z0-9_-]{0,39}$/)
  .describe('A plain name: letters, digits, "_" and "-". It starts with a letter.')

/** A key of the rows that is also a CSS variable name. */
const key = name.refine(...notReserved)

/** A key of the rows. */
const dataKey = z.string().refine(...notReserved)

const color = z.enum(CHART_COLORS).describe('A colour of the theme.')

const rows = z
  .array(z.record(z.string(), z.union([z.string(), z.number(), z.null()])))
  .describe(
    'The rows of data. Put them in the state and read them with $state. A key cannot be fill, fillOpacity, stroke or strokeWidth.',
  )

const series = z
  .array(
    z.strictObject({
      key: key.describe('The key of the row value that the series shows. A plain name.'),
      label: z.string(),
      color,
    }),
  )
  .min(1)
  .max(10)

const categories = z
  .array(
    z.strictObject({
      key: name.describe('A value of `nameKey` in the rows. A plain name.'),
      label: z.string(),
      color,
    }),
  )
  .max(10)
  .describe(
    'The label and the colour of each category. Give a category to each value of `nameKey`: a row with no category is grey and has no label.',
  )

const title = z.string().describe('The accessible name of the chart.')
const legend = z.boolean().optional().describe('Default: false.')
const tooltip = z.boolean().optional().describe('Default: true. Shows the values on hover.')

function cartesian<Extra extends z.ZodRawShape>(description: string, extra: Extra) {
  return {
    description,
    props: z.strictObject({
      title,
      data: rows,
      xKey: dataKey.describe('The key of the row value on the horizontal axis.'),
      series,
      legend,
      tooltip,
      grid: z.boolean().optional().describe('Default: true. Shows horizontal grid lines.'),
      ...extra,
    }),
  }
}

const curve = z
  .enum(['linear', 'monotone', 'natural', 'step'])
  .optional()
  .describe('Default: natural.')
const stacked = z.boolean().optional().describe('Default: false. Stacks the series.')

const radial = {
  title,
  data: rows,
  nameKey: dataKey.describe('The key of the row value that names its category.'),
  valueKey: key.describe('The key of the row value that sets its size. A plain name.'),
  categories,
  legend,
  tooltip,
}

function radarDefinition() {
  return {
    description: 'A radar chart: a shape for each series around the categories.',
    props: z.strictObject({
      title,
      data: rows,
      angleKey: dataKey.describe('The key of the row value that names each spoke.'),
      series,
      legend,
      tooltip,
    }),
  } satisfies ComponentDefinition
}

/** The chart add-on: `@ember-marquetry/joinery/chart`. */
export function chartDefinitions() {
  return {
    AreaChart: cartesian(
      'An area chart: a filled line for each series over a category axis, such as months.',
      { curve, stacked },
    ),
    BarChart: cartesian('A bar chart: a bar for each series in each row.', { stacked }),
    LineChart: cartesian('A line chart: a line for each series over a category axis.', {
      curve,
    }),
    RadarChart: radarDefinition(),
    PieChart: {
      description: 'A pie chart: a sector for each row, in the colour of its category.',
      props: z.strictObject({
        ...radial,
        donut: z.boolean().optional().describe('Default: false. True gives a ring.'),
      }),
    },
    RadialChart: {
      description: 'A radial bar chart: a ring for each row, in the colour of its category.',
      props: z.strictObject(radial),
    },
  } satisfies Definitions
}

export type ChartDefinitions = ReturnType<typeof chartDefinitions>
