import { module, test } from 'qunit'
import { setupRenderingTest } from 'test-app/tests/helpers'
import { render } from '@ember/test-helpers'
import Component from '@glimmer/component'
import { on } from '@ember/modifier'
import { a11yAudit } from 'ember-a11y-testing/test-support'
import type { TOC } from '@ember/component/template-only'
import type { ActionCall, PropsOf, Spec } from '@ember-marquetry/core'
import {
  defineRegistry,
  Render,
  type ActionContext,
  type ActionEvent,
  type ConfirmSignature,
  type MarquetryError,
  type MarquetryComponentSignature,
} from '@ember-marquetry/ember'
import { ConfirmHarness, RenderHarness } from '@ember-marquetry/test-support'
import { catalog, makeSpec } from '../fixtures/catalog'
import { registry } from '../fixtures/registry.gts'

/** A button that starts `calls`, and a text that shows `/count` and `/log`. */
function buttonSpec(calls: ActionCall | ActionCall[], state: Record<string, unknown> = {}): Spec {
  return makeSpec(
    'main',
    {
      main: { type: 'Stack', children: ['button', 'out'] },
      button: { type: 'Button', props: { label: 'Go' }, on: { press: calls } },
      out: { type: 'Text', props: { text: { $template: 'count=${/count} log=${/log}' } } },
    },
    { count: 0, log: [], ...state },
  )
}

class Log {
  events: ActionEvent[] = []
  errors: MarquetryError[] = []
  calls: { name: string; params: unknown; context: ActionContext }[] = []

  onAction = (event: ActionEvent) => {
    this.events.push(event)
  }

  onError = (error: MarquetryError) => {
    this.errors.push(error)
  }

  handler(name: string, result?: unknown) {
    return (params: unknown, context: ActionContext) => {
      this.calls.push({ name, params, context })
      return result
    }
  }
}

const markDone: ActionCall = { action: 'state.set', params: { path: '/count', value: 99 } }

/** What the promise of the last `emit` of a probe button gave: its rejection, if any. */
const emitted: { outcome?: Promise<unknown> } = {}

class ProbeButton extends Component<
  MarquetryComponentSignature<PropsOf<typeof catalog, 'Button'>>
> {
  press = () => {
    emitted.outcome = this.args.emit('press').then(
      () => undefined,
      (error: unknown) => error,
    )
  }

  <template>
    <button type="button" {{on "click" this.press}} ...attributes>{{@props.label}}</button>
  </template>
}

const ProbeText: TOC<MarquetryComponentSignature<PropsOf<typeof catalog, 'Text'>>> = <template>
  <span ...attributes>{{@props.text}}</span>
</template>

const ProbeStack: TOC<MarquetryComponentSignature<PropsOf<typeof catalog, 'Stack'>>> = <template>
  <div ...attributes>{{yield}}</div>
</template>

const probeRegistry = defineRegistry(catalog.pick(['Text', 'Stack', 'Button']), {
  Text: ProbeText,
  Stack: ProbeStack,
  Button: ProbeButton,
})

module('Integration | Render | actions', function (hooks) {
  setupRenderingTest(hooks)

  test('state actions change the state in order', async function (assert) {
    const spec = buttonSpec(
      [
        { action: 'state.set', params: { path: '/count', value: 2 } },
        { action: 'state.push', params: { path: '/log', value: { $state: '/count' } } },
        { action: 'state.toggle', params: { path: '/open' } },
        { action: 'state.remove', params: { path: '/extra' } },
      ],
      { extra: 1 },
    )
    const seen = new Log()
    let state: Record<string, unknown> = {}
    const onStateChange = (next: Record<string, unknown>) => (state = next)
    await render(
      <template>
        <Render
          @spec={{spec}}
          @catalog={{catalog}}
          @registry={{registry}}
          @onStateChange={{onStateChange}}
          @onAction={{seen.onAction}}
        />
      </template>,
    )
    const harness = new RenderHarness()

    await harness.press('button')

    await harness.text('out').should.equal('count=2 log=[2]')
    assert.deepEqual(state, { count: 2, log: [2], open: true })
    assert.deepEqual(
      seen.events.map(event => event.action),
      ['state.set', 'state.push', 'state.toggle', 'state.remove'],
    )
    // @onAction gets resolved params, as for a catalog action.
    assert.deepEqual(seen.events[1]!.params, { path: '/log', value: 2 })
    await a11yAudit()
  })

  test('a catalog action gets resolved params, and its result goes to @onAction', async function (assert) {
    const spec = buttonSpec([{ action: 'save', params: { name: { $state: '/name' } } }, markDone], {
      name: 'Ada',
    })
    const seen = new Log()
    const actions = { save: seen.handler('save', Promise.resolve({ saved: true })) }
    await render(
      <template>
        <Render
          @spec={{spec}}
          @catalog={{catalog}}
          @registry={{registry}}
          @actions={{actions}}
          @onAction={{seen.onAction}}
          @onError={{seen.onError}}
        />
      </template>,
    )
    const harness = new RenderHarness()

    await harness.press('button')

    assert.deepEqual(seen.calls[0]!.params, { name: 'Ada' })
    assert.strictEqual(seen.calls[0]!.context.elementId, 'button')
    assert.strictEqual(seen.calls[0]!.context.event, 'press')
    assert.strictEqual(seen.calls[0]!.context.detail, 'pressed')
    assert.deepEqual(seen.calls[0]!.context.state, { count: 0, log: [], name: 'Ada' })
    assert.deepEqual(seen.events[0], {
      action: 'save',
      params: { name: 'Ada' },
      elementId: 'button',
      event: 'press',
      detail: 'pressed',
      result: { saved: true },
    })
    // The next action ran.
    await harness.text('out').should.equal('count=99 log=[]')
    assert.deepEqual(seen.errors, [])
    await a11yAudit()
  })

  test('an action with no handler reports an error and stops the list', async function (assert) {
    const spec = buttonSpec([{ action: 'ping' }, markDone])
    const seen = new Log()
    await render(
      <template>
        <Render
          @spec={{spec}}
          @catalog={{catalog}}
          @registry={{registry}}
          @onAction={{seen.onAction}}
          @onError={{seen.onError}}
        />
      </template>,
    )
    const harness = new RenderHarness()

    await harness.press('button')

    assert.deepEqual(
      seen.errors.map(error => [error.code, error.elementId, error.action]),
      [['missing-handler', 'button', 'ping']],
    )
    assert.deepEqual(seen.events, [])
    await harness.text('out').should.equal('count=0 log=[]')
    await a11yAudit()
  })

  test('a handler that rejects reports to @onAction and @onError, and stops the list', async function (assert) {
    const spec = buttonSpec([{ action: 'ping' }, markDone])
    const seen = new Log()
    const failure = new Error('The server said no')
    const actions = { ping: () => Promise.reject(failure) }
    await render(
      <template>
        <Render
          @spec={{spec}}
          @catalog={{catalog}}
          @registry={{registry}}
          @actions={{actions}}
          @onAction={{seen.onAction}}
          @onError={{seen.onError}}
        />
      </template>,
    )
    const harness = new RenderHarness()

    await harness.press('button')

    assert.strictEqual(seen.events.length, 1)
    assert.strictEqual(seen.events[0]!.error, failure)
    assert.false('result' in seen.events[0]!)
    assert.deepEqual(
      seen.errors.map(error => [error.code, error.cause]),
      [['action-failed', failure]],
    )
    await harness.text('out').should.equal('count=0 log=[]')
    await a11yAudit()
  })

  test('a handler that throws stops the list', async function (assert) {
    const spec = buttonSpec([{ action: 'ping' }, markDone])
    const seen = new Log()
    const actions = {
      ping: () => {
        throw new Error('No')
      },
    }
    await render(
      <template>
        <Render
          @spec={{spec}}
          @catalog={{catalog}}
          @registry={{registry}}
          @actions={{actions}}
          @onError={{seen.onError}}
        />
      </template>,
    )
    await new RenderHarness().press('button')

    assert.deepEqual(
      seen.errors.map(error => error.code),
      ['action-failed'],
    )
    await new RenderHarness().text('out').should.equal('count=0 log=[]')
    await a11yAudit()
  })

  test('the promise of @emit waits for an async @onError and rejects with it', async function (assert) {
    const failures: [string, ActionCall[]][] = [
      ['state-failed', [{ action: 'state.set', params: { value: 1 } }]],
      ['invalid-params', [{ action: 'save', params: { name: 5 } }]],
      ['unknown-action', [{ action: 'eval' }]],
      ['missing-handler', [{ action: 'ping' }]],
      ['action-failed', [{ action: 'save', params: { name: 'Ada' } }]],
    ]
    for (const [code, calls] of failures) {
      const spec = buttonSpec(calls)
      const late = new Error(`late ${code}`)
      let reported = false
      const onError = async () => {
        await new Promise(resolve => setTimeout(resolve, 20))
        reported = true
        throw late
      }
      const actions: Record<string, (params: unknown, context: ActionContext) => unknown> = {}
      if (code === 'action-failed' || code === 'invalid-params' || code === 'unknown-action') {
        actions.save = () => {
          throw new Error('No')
        }
        actions.eval = () => undefined
      }
      await render(
        <template>
          <Render
            @spec={{spec}}
            @catalog={{catalog}}
            @registry={{probeRegistry}}
            @actions={{actions}}
            @onError={{onError}}
          />
        </template>,
      )
      emitted.outcome = undefined
      await new RenderHarness().press('button')

      const rejection = await emitted.outcome
      assert.true(reported, `${code}: emit waits for @onError`)
      assert.strictEqual(rejection, late, `${code}: emit rejects with the rejection of @onError`)
    }
  })

  test('params that are not valid, and an action outside the catalog, do not run', async function (assert) {
    const spec = makeSpec('main', {
      main: { type: 'Stack', children: ['bad', 'unknown'] },
      bad: {
        type: 'Button',
        props: { label: 'Bad' },
        on: { press: { action: 'save', params: { name: 5 } } },
      },
      unknown: { type: 'Button', props: { label: 'Unknown' }, on: { press: { action: 'eval' } } },
    })
    const seen = new Log()
    const actions = { save: seen.handler('save'), eval: seen.handler('eval') }
    await render(
      <template>
        <Render
          @spec={{spec}}
          @catalog={{catalog}}
          @registry={{registry}}
          @actions={{actions}}
          @onError={{seen.onError}}
        />
      </template>,
    )
    const harness = new RenderHarness()

    await harness.press('bad')
    await harness.press('unknown')

    assert.deepEqual(seen.calls, [])
    assert.deepEqual(
      seen.errors.map(error => [error.code, error.action]),
      [
        ['invalid-params', 'save'],
        ['unknown-action', 'eval'],
      ],
    )
    assert.deepEqual(seen.errors[0]!.issues[0]!.path, ['name'])
    await a11yAudit()
  })

  test('confirm: the action runs after the user agrees', async function (assert) {
    const spec = buttonSpec([{ action: 'remove', params: { id: 7 } }, markDone])
    const seen = new Log()
    const actions = { remove: seen.handler('remove') }
    await render(
      <template>
        <Render
          @spec={{spec}}
          @catalog={{catalog}}
          @registry={{registry}}
          @actions={{actions}}
          @onAction={{seen.onAction}}
        />
      </template>,
    )
    const harness = new RenderHarness()
    assert.false(harness.isConfirmOpen)

    await harness.press('button')

    assert.true(harness.isConfirmOpen)
    assert.deepEqual(seen.calls, [], 'the handler waits for the answer')
    const confirm = harness.confirmDialog
    assert.strictEqual(confirm.title, 'Delete the item?')
    assert.strictEqual(confirm.description, 'You cannot undo this.')
    await confirm.attributeOf(confirm.element, 'role').should.equal('alertdialog')
    await confirm.textOf(confirm.cancelButton).should.equal('Cancel')
    await confirm.isFocused(confirm.cancelButton).should.be.true()
    await confirm.textOf(confirm.confirmButton).should.equal('Confirm')
    await a11yAudit()

    await harness.confirm()

    assert.false(harness.isConfirmOpen)
    assert.deepEqual(seen.calls[0]!.params, { id: 7 })
    await harness.text('out').should.equal('count=99 log=[]')
    // The focus goes back to the control.
    await harness.isFocused(harness.find('button')).should.be.true()
    await a11yAudit()
  })

  test('confirm: a refusal stops the list', async function (assert) {
    const spec = buttonSpec([{ action: 'remove', params: { id: 7 } }, markDone])
    const seen = new Log()
    const actions = { remove: seen.handler('remove') }
    await render(
      <template>
        <Render
          @spec={{spec}}
          @catalog={{catalog}}
          @registry={{registry}}
          @actions={{actions}}
          @onAction={{seen.onAction}}
          @onError={{seen.onError}}
        />
      </template>,
    )
    const harness = new RenderHarness()

    await harness.press('button')
    await harness.cancel()

    assert.false(harness.isConfirmOpen)
    assert.deepEqual(seen.calls, [])
    assert.deepEqual(seen.events, [])
    assert.deepEqual(seen.errors, [])
    await harness.text('out').should.equal('count=0 log=[]')
    await harness.isFocused(harness.find('button')).should.be.true()
    await a11yAudit()
  })

  test('confirm: Escape cancels', async function (assert) {
    const spec = buttonSpec([{ action: 'archive' }, markDone])
    const seen = new Log()
    const actions = { archive: seen.handler('archive') }
    await render(
      <template>
        <Render @spec={{spec}} @catalog={{catalog}} @registry={{registry}} @actions={{actions}} />
      </template>,
    )
    const harness = new RenderHarness()

    await harness.press('button')
    const confirm = new ConfirmHarness()
    assert.strictEqual(confirm.title, 'Are you sure?', 'the default title')
    assert.strictEqual(confirm.description, null)

    await confirm.pressEscape()

    assert.false(confirm.isOpen)
    assert.deepEqual(seen.calls, [])
    await harness.isFocused(harness.find('button')).should.be.true()
    await a11yAudit()
  })

  test('confirm: the labels are arguments', async function (assert) {
    const spec = buttonSpec({ action: 'archive' })
    const actions = { archive: () => undefined }
    await render(
      <template>
        <Render
          @spec={{spec}}
          @catalog={{catalog}}
          @registry={{registry}}
          @actions={{actions}}
          @confirmTitle="Sûr ?"
          @confirmLabel="Oui"
          @cancelLabel="Non"
        />
      </template>,
    )
    const harness = new RenderHarness()
    await harness.press('button')

    assert.strictEqual(harness.confirmDialog.title, 'Sûr ?')
    await harness.textOf(harness.confirmDialog.confirmButton).should.equal('Oui')
    await harness.textOf(harness.confirmDialog.cancelButton).should.equal('Non')
    await a11yAudit()
  })

  test('@Confirm replaces the built-in dialog', async function (assert) {
    const Confirm: TOC<ConfirmSignature> = <template>
      <div role="group" aria-label={{@title}} ...attributes>
        {{@description}}
        for
        {{@action}}
        <button type="button" data-yes {{on "click" @onConfirm}}>{{@confirmLabel}}</button>
        <button type="button" data-no {{on "click" @onCancel}}>{{@cancelLabel}}</button>
      </div>
    </template>
    const spec = buttonSpec({ action: 'remove', params: { id: 7 } })
    const seen = new Log()
    const actions = { remove: seen.handler('remove') }
    await render(
      <template>
        <Render
          @spec={{spec}}
          @catalog={{catalog}}
          @registry={{registry}}
          @actions={{actions}}
          @Confirm={{Confirm}}
        />
      </template>,
    )
    const harness = new RenderHarness()

    await harness.press('button')

    assert.true(harness.isConfirmOpen)
    await harness.tagNameOf(harness.confirmDialog.element).should.equal('div')
    await harness.textOf(harness.confirmDialog.element).should.include('for remove')
    await a11yAudit()

    await harness.clickOn('[data-no]')
    assert.false(harness.isConfirmOpen)
    assert.deepEqual(seen.calls, [])

    await harness.press('button')
    await harness.clickOn('[data-yes]')
    assert.deepEqual(seen.calls[0]!.params, { id: 7 })
    await a11yAudit()
  })
})
