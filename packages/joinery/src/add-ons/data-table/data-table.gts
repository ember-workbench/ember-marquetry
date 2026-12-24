import Component from '@glimmer/component'
import { tracked } from '@glimmer/tracking'
import type { TOC } from '@ember/component/template-only'
import { fn } from '@ember/helper'
import { on } from '@ember/modifier'
import { ArrowUpDown } from 'lucide'
import {
  Badge,
  Button,
  Checkbox,
  Icon,
  Input,
  Table,
  type TableParts,
} from '@ember-joinery/ember'
import type { CheckedState } from '@ember-joinery/primitives/checkbox'
import {
  DataTable as JoineryDataTable,
  columnFilteringFeature,
  createFilteredRowModel,
  createPaginatedRowModel,
  createSortedRowModel,
  createTable,
  filterFn_includesString,
  functionalUpdate,
  globalFilteringFeature,
  rowPaginationFeature,
  rowSelectionFeature,
  rowSortingFeature,
  sortFn_alphanumeric,
  sortFn_basic,
  sortFn_text,
  tableFeatures,
  type Column,
  type DataTableParts,
  type HeaderGroup,
  type PaginationState,
  type RowSelectionState,
  type Row as TableRow,
  type Table as TanStackTable,
  type Updater,
} from '@ember-joinery/data-table'
import { translate } from '@ember-marquetry/ember'
import { change } from '../../helpers.ts'
import { messages } from '../../messages.ts'
import type { SignatureOf } from '../../types.ts'
import type { CellFormat, DataTableDefinitions } from './catalog.ts'
import { formatCell } from './format.ts'

type Signature = SignatureOf<DataTableDefinitions, 'DataTable'>
type Props = Signature['Args']['props']
type Row = Props['rows'][number]
type ColumnSpec = Props['columns'][number]

const features = tableFeatures({
  columnFilteringFeature,
  globalFilteringFeature,
  rowPaginationFeature,
  rowSelectionFeature,
  rowSortingFeature,
  filteredRowModel: createFilteredRowModel(),
  paginatedRowModel: createPaginatedRowModel(),
  sortedRowModel: createSortedRowModel(),
  filterFns: { includesString: filterFn_includesString },
  sortFns: { alphanumeric: sortFn_alphanumeric, basic: sortFn_basic, text: sortFn_text },
})

type Features = typeof features

/** The header cell of the checkbox column, for `dt.head`. It is not a column of the table. */
const SELECT_HEAD = { isPlaceholder: false, colSpan: 1, column: { id: 'mq-select' } }

const value = (row: Row, key: string) => (Object.hasOwn(row, key) ? row[key] : null)

const isBadge = (format?: CellFormat): boolean => format === 'badge'

const not = (value: boolean): boolean => !value

const pageSelection = (table: TanStackTable<Features, Row>): CheckedState =>
  table.getIsAllPageRowsSelected() || (table.getIsSomePageRowsSelected() && 'indeterminate')

const toggleAllPageRows = (table: TanStackTable<Features, Row>, checked: CheckedState): void =>
  table.toggleAllPageRowsSelected(checked === true)

const toggleRow = (row: TableRow<Features, Row>, checked: CheckedState): void =>
  row.toggleSelected(checked === true)

/** Ascending on the first click, then descending. */
const toggleSorting = (column: Column<Features, Row>): void =>
  column.toggleSorting(column.getIsSorted() === 'asc')

interface RowSignature<Extra> {
  Args: {
    t: TableParts
    dt: DataTableParts<Features, Row>
    /** The component that holds the table and its texts. */
    view: DataTable
    props: Props
  } & Extra
}

const HeadRow: TOC<RowSignature<{ group: HeaderGroup<Features, Row> }>> = <template>
            <@t.Row>
              {{#if @props.selectable}}
                <@t.Head {{@dt.head SELECT_HEAD}}>
                  <Checkbox
                    @checked={{pageSelection @view.table}}
                    @onCheckedChange={{fn toggleAllPageRows @view.table}}
                    aria-label={{@view.selectAllLabel}}
                  />
                </@t.Head>
              {{/if}}
              {{#each @group.headers key="id" as |header|}}
                {{#let (@view.specOf header.column.id) as |spec|}}
                  <@t.Head data-align={{spec.align}} class="mq-table-cell" {{@dt.head header}}>
                    {{#if spec.sortable}}
                      <Button @variant="ghost" {{on "click" (fn toggleSorting header.column)}}>
                        {{spec.label}}
                        <Icon @icon={{ArrowUpDown}} />
                      </Button>
                    {{else}}
                      {{spec.label}}
                    {{/if}}
                  </@t.Head>
                {{/let}}
              {{/each}}
            </@t.Row>
    {{! This line keeps the indent of the row, and so the white space of the table. }}
</template>

const BodyRow: TOC<RowSignature<{ row: TableRow<Features, Row> }>> = <template>
              <@t.Row data-state={{if (@row.getIsSelected) "selected"}} {{@dt.row @row}}>
                {{#if @props.selectable}}
                  <@t.Cell>
                    <Checkbox
                      @checked={{(@row.getIsSelected)}}
                      @onCheckedChange={{fn toggleRow @row}}
                      aria-label={{@view.selectRowLabel}}
                    />
                  </@t.Cell>
                {{/if}}
                {{#each @props.columns as |column|}}
                  <@t.Cell data-align={{column.align}} class="mq-table-cell">
                    {{#if (isBadge column.format)}}
                      <Badge @variant="secondary">{{@view.text @row.original column}}</Badge>
                    {{else}}
                      {{@view.text @row.original column}}
                    {{/if}}
                  </@t.Cell>
                {{/each}}
              </@t.Row>
    {{! This line keeps the indent of the row, and so the white space of the table. }}
</template>

export class DataTable extends Component<Signature> {
  /** The selection without a binding. */
  @tracked own: string[] | undefined
  @tracked pageIndex = 0
  @tracked filterText = ''

  get selection(): readonly string[] {
    const { bindings, props } = this.args
    const selection = Object.hasOwn(bindings, 'selection')
      ? props.selection
      : (this.own ?? props.selection)
    return selection ?? []
  }

  get rowSelection(): RowSelectionState {
    return Object.fromEntries(this.selection.map(id => [id, true]))
  }

  get pagination(): PaginationState {
    const { pageSize, rows } = this.args.props
    return { pageIndex: this.pageIndex, pageSize: pageSize ?? Math.max(rows.length, 1) }
  }

  onRowSelectionChange = (updater: Updater<RowSelectionState>): void => {
    const next = functionalUpdate(updater, this.rowSelection)
    const ids = Object.keys(next).filter(id => next[id])
    this.own = ids
    change(this.args.update, this.args.emit, 'selection', 'selectionChange')(ids)
  }

  onPaginationChange = (updater: Updater<PaginationState>): void => {
    this.pageIndex = functionalUpdate(updater, this.pagination).pageIndex
  }

  onGlobalFilterChange = (updater: Updater<string>): void => {
    this.filterText = functionalUpdate(updater, this.filterText) ?? ''
  }

  filter = (text: string): void => this.table.setGlobalFilter(text)

  table = createTable(() => {
    const { props } = this.args
    return {
      features,
      data: props.rows,
      columns: props.columns.map((column: ColumnSpec) => ({
        id: column.key,
        accessorFn: (row: Row) => value(row, column.key),
        enableSorting: column.sortable === true,
      })),
      getRowId: (row: Row, index: number) => {
        const key = props.rowKey === undefined ? null : value(row, props.rowKey)
        return key === null ? String(index) : String(key)
      },
      enableRowSelection: props.selectable === true,
      globalFilterFn: 'includesString' as const,
      onRowSelectionChange: this.onRowSelectionChange,
      onPaginationChange: this.onPaginationChange,
      onGlobalFilterChange: this.onGlobalFilterChange,
      state: {
        rowSelection: this.rowSelection,
        pagination: this.pagination,
        globalFilter: this.filterText,
      },
    }
  })

  /** The spec of a column, by its id. */
  specOf = (id: string): ColumnSpec | undefined =>
    this.args.props.columns.find(column => column.key === id)

  text = (row: Row, column: ColumnSpec): string =>
    formatCell(value(row, column.key), column.format, this.args.props)

  get columnCount(): number {
    return this.args.props.columns.length + (this.args.props.selectable ? 1 : 0)
  }

  get filterLabel(): string {
    return translate(this, messages.dataTableFilter)
  }
  get selectAllLabel(): string {
    return translate(this, messages.dataTableSelectAll)
  }
  get selectRowLabel(): string {
    return translate(this, messages.dataTableSelectRow)
  }
  get emptyText(): string {
    return translate(this, messages.dataTableEmpty)
  }
  get previousLabel(): string {
    return translate(this, messages.dataTablePrevious)
  }
  get nextLabel(): string {
    return translate(this, messages.dataTableNext)
  }

  <template>
    <JoineryDataTable @table={{this.table}} @name={{@id}} class="mq-data-table" ...attributes as |dt|>
      {{#if @props.filter}}
        <Input
          aria-label={{this.filterLabel}}
          placeholder={{@props.filterPlaceholder}}
          @value={{this.filterText}}
          @onValueChange={{this.filter}}
          class="mq-data-table-filter"
          {{dt.filter}}
        />
      {{/if}}
      <Table as |t|>
        {{#if @props.caption}}<t.Caption>{{@props.caption}}</t.Caption>{{/if}}
        <t.Header>
          {{#each (this.table.getHeaderGroups) key="id" as |group|~}}
            <HeadRow @t={{t}} @dt={{dt}} @view={{this}} @props={{@props}} @group={{group}} />
          {{~/each}}
        </t.Header>
        <t.Body>
          {{#let (this.table.getRowModel) as |model|}}
            {{#each model.rows key="id" as |row|~}}
              <BodyRow @t={{t}} @dt={{dt}} @view={{this}} @props={{@props}} @row={{row}} />
            {{~else}}
              <t.Row>
                <t.Cell colspan={{this.columnCount}}>{{this.emptyText}}</t.Cell>
              </t.Row>
            {{/each}}
          {{/let}}
        </t.Body>
      </Table>
      {{#if @props.pageSize}}
        <div class="mq-data-table-pages">
          <Button
            @variant="outline"
            @size="sm"
            disabled={{not (this.table.getCanPreviousPage)}}
            {{on "click" this.table.previousPage}}
            {{dt.previousPage}}
          >{{this.previousLabel}}</Button>
          <Button
            @variant="outline"
            @size="sm"
            disabled={{not (this.table.getCanNextPage)}}
            {{on "click" this.table.nextPage}}
            {{dt.nextPage}}
          >{{this.nextLabel}}</Button>
        </div>
      {{/if}}
    </JoineryDataTable>
  </template>
}
