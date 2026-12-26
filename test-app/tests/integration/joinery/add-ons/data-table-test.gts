import { module, test } from 'qunit'
import { setupRenderingTest } from 'test-app/tests/helpers'
import { settled } from '@ember/test-helpers'
import { a11yAudit } from 'ember-a11y-testing/test-support'
import { DataTableHarness } from '@ember-joinery/data-table/test-support'
import { mergeCatalogs } from '@ember-marquetry/core'
import { mergeRegistries } from '@ember-marquetry/ember'
import { catalog, registry } from '@ember-marquetry/joinery'
import { dataTableCatalog, dataTableRegistry } from '@ember-marquetry/joinery/data-table'
import { RenderHarness } from '@ember-marquetry/test-support'
import { renderSpec } from '../../../helpers/joinery.gts'

const options = {
  catalog: mergeCatalogs(catalog, dataTableCatalog),
  registry: mergeRegistries(registry, dataTableRegistry),
}

const payments = [
  {
    id: 'p1',
    email: 'ken@example.com',
    amount: 316,
    share: 0.25,
    paid: '2024-03-05',
    status: 'paid',
  },
  {
    id: 'p2',
    email: '<b>abe</b>@example.com',
    amount: 242,
    share: 0.5,
    paid: null,
    status: 'open',
  },
  {
    id: 'p3',
    email: 'sue@example.com',
    amount: 837,
    share: 0.125,
    paid: '2024-01-31',
    status: 'paid',
  },
]

const columns = [
  { key: 'email', label: 'Email', sortable: true },
  { key: 'amount', label: 'Amount', sortable: true, align: 'end', format: 'currency' },
  { key: 'share', label: 'Share', format: 'percent' },
  { key: 'paid', label: 'Paid on', format: 'date' },
  { key: 'status', label: 'Status', format: 'badge' },
]

module('Integration | joinery | add-ons | DataTable', function (hooks) {
  setupRenderingTest(hooks)

  test('it formats the cells, and sorts, filters and pages the rows', async function (assert) {
    const scene = await renderSpec(
      {
        root: {
          type: 'DataTable',
          props: {
            caption: 'Payments',
            columns,
            rows: { $state: '/payments' },
            rowKey: 'id',
            filter: true,
            filterPlaceholder: 'Filter emails',
            pageSize: 2,
            locale: 'en-US',
          },
        },
      },
      { ...options, state: { payments } },
    )
    const table = new DataTableHarness('root')

    assert.strictEqual(table.element, scene.harness.find('root'))
    assert.strictEqual(table.table.caption, 'Payments')
    assert.deepEqual(table.columns, ['Email', 'Amount', 'Share', 'Paid on', 'Status'])
    assert.deepEqual(table.rows, [
      ['ken@example.com', '$316.00', '25%', 'Mar 5, 2024', 'paid'],
      ['<b>abe</b>@example.com', '$242.00', '50%', '', 'open'],
    ])
    assert.deepEqual(table.rowIds, ['p1', 'p2'])
    // A cell is text, not HTML.
    await new RenderHarness({ within: table.element }).countOf('b').should.equal(0)
    await scene.harness.attributeOf(table.cell(0, 'amount'), 'data-align').should.equal('end')
    await new RenderHarness({ within: table.cell(0, 'status') })
      .textOf('[data-slot="badge"]')
      .should.equal('paid')

    assert.false(table.canPreviousPage)
    assert.true(table.canNextPage)
    await table.nextPage()
    assert.deepEqual(table.rowIds, ['p3'])
    await table.previousPage()

    await table.sort('amount')
    assert.strictEqual(table.sortOf('amount'), 'ascending')
    assert.deepEqual(table.column('amount'), ['$242.00', '$316.00'])
    await table.sort('amount')
    assert.strictEqual(table.sortOf('amount'), 'descending')
    assert.deepEqual(table.rowIds, ['p3', 'p1'])

    await table.filter('ken')
    assert.deepEqual(table.rowIds, ['p1'])
    await table.filter('nobody')
    assert.true(table.isEmpty)
    assert.strictEqual(table.emptyText, 'No results.')
    await a11yAudit()
  })

  test('a bound selection holds the row keys, and the change starts selectionChange', async function (assert) {
    const scene = await renderSpec(
      {
        root: {
          type: 'DataTable',
          props: {
            columns,
            rows: payments,
            rowKey: 'id',
            selectable: true,
            selection: { $bind: '/selected' },
          },
          on: {
            selectionChange: { action: 'state.set', params: { path: '/changed', value: true } },
          },
        },
      },
      { ...options, state: { selected: ['p2'] } },
    )
    const table = new DataTableHarness('root')

    assert.deepEqual(table.columns, ['', 'Email', 'Amount', 'Share', 'Paid on', 'Status'])
    assert.deepEqual(table.selectedRows, [1])

    await table.toggleRow(0)
    assert.deepEqual(scene.state['selected'], ['p2', 'p1'])
    assert.strictEqual(scene.state['changed'], true)
    assert.deepEqual(table.selectedRows, [0, 1])

    await table.toggleAll()
    assert.deepEqual(table.selectedRows, [0, 1, 2])
    assert.deepEqual([...(scene.state['selected'] as string[])].sort(), ['p1', 'p2', 'p3'])
    await a11yAudit()
  })

  test('without a binding, it keeps its own selection by row index', async function (assert) {
    const scene = await renderSpec(
      { root: { type: 'DataTable', props: { columns, rows: payments, selectable: true } } },
      options,
    )
    const table = new DataTableHarness('root')

    assert.strictEqual(table.previousPageButton, null, 'no pagination without a page size')
    await table.toggleRow(2)
    assert.deepEqual(table.selectedRows, [2])
    assert.deepEqual(scene.state, {})
    await a11yAudit()
  })

  test('it shows the last page that exists when a filter or new rows make the pages fewer', async function (assert) {
    const props = (rows: unknown) => ({
      root: {
        type: 'DataTable',
        props: { columns, rows, rowKey: 'id', filter: true, pageSize: 1 },
      },
    })
    const scene = await renderSpec(props(payments), options)
    const table = new DataTableHarness('root')
    await table.nextPage()
    await table.nextPage()
    assert.deepEqual(table.rowIds, ['p3'])

    await table.filter('ken')
    assert.deepEqual(table.rowIds, ['p1'])
    assert.false(table.canPreviousPage)
    assert.false(table.canNextPage)

    await table.filter('')
    await table.nextPage()
    await table.nextPage()
    assert.deepEqual(table.rowIds, ['p3'])
    scene.spec = { ...scene.spec, elements: props(payments.slice(0, 2)) }
    await settled()
    assert.strictEqual(table.rowIds.length, 1, 'the table shows a page with a row')
    await a11yAudit()
  })
})
