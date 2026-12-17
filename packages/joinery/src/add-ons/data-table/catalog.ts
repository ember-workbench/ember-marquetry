import { z } from 'zod'
import type { Definitions } from '../../types.ts'

/** How a cell shows its value. */
export const CELL_FORMATS = ['text', 'number', 'currency', 'percent', 'date', 'badge'] as const

export type CellFormat = (typeof CELL_FORMATS)[number]

const cell = z.union([z.string(), z.number(), z.boolean(), z.null()])

const columns = z
  .array(
    z.strictObject({
      key: z.string().describe('The key of the row value that the column shows.'),
      label: z.string(),
      sortable: z.boolean().optional().describe('Default: false.'),
      align: z.enum(['start', 'center', 'end']).optional(),
      format: z
        .enum(CELL_FORMATS)
        .optional()
        .describe(
          'Default: text. A percent value is a fraction: 0.25 shows as 25%. A date is an ISO date.',
        ),
    }),
  )
  .min(1)

const currency = z
  .string()
  .regex(/^[A-Z]{3}$/)
  .optional()
  .describe('The ISO 4217 code of the currency columns. Default: USD.')

const locale = z
  .string()
  .regex(/^[a-zA-Z]{2,3}(-[a-zA-Z0-9]{2,8})*$/)
  .optional()
  .describe('The BCP 47 locale of the formats, such as "en-US". Default: the browser locale.')

/** The data table add-on: `@ember-marquetry/joinery/data-table`. */
export function dataTableDefinitions() {
  return {
    DataTable: {
      description:
        'A table of plain data that the user can sort, filter, page and select. Put the rows in the state and read them with $state. Bind `selection` to read the selected rows.',
      props: z.strictObject({
        columns,
        rows: z.array(z.record(z.string(), cell)).describe('One object for each row.'),
        rowKey: z
          .string()
          .optional()
          .describe('The key of the row value that identifies the row. Default: the row index.'),
        caption: z.string().optional(),
        filter: z
          .boolean()
          .optional()
          .describe('Default: false. Shows a box that filters the rows.'),
        filterPlaceholder: z.string().optional(),
        pageSize: z
          .number()
          .int()
          .min(1)
          .max(100)
          .optional()
          .describe('The number of rows on a page. Without it, all rows show on one page.'),
        selectable: z
          .boolean()
          .optional()
          .describe('Default: false. Shows a checkbox on each row.'),
        selection: z
          .array(z.string())
          .optional()
          .describe('The row keys of the selected rows. Bind it.'),
        currency,
        locale,
      }),
      events: ['selectionChange'],
    },
  } satisfies Definitions
}

export type DataTableDefinitions = ReturnType<typeof dataTableDefinitions>
