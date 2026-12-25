import { module, test } from 'qunit'
import { setupRenderingTest } from 'test-app/tests/helpers'
import { render, rerender, settled, waitUntil } from '@ember/test-helpers'
import { fn } from '@ember/helper'
import { on } from '@ember/modifier'
import { tracked } from '@glimmer/tracking'
import type { TOC } from '@ember/component/template-only'
import { a11yAudit } from 'ember-a11y-testing/test-support'
import { InputHarness } from '@ember-joinery/test-support'
import {
  emptyThread,
  findSurface,
  type AgentEvent,
  type MessagePart,
  type Thread,
} from '@ember-marquetry/core'
import { Chat, type ToolComponentSignature } from '@ember-marquetry/chat'
import { ChatHarness, scriptedTransport } from '@ember-marquetry/chat/test-support'
import { catalog, registry } from '@ember-marquetry/joinery'
import { RenderHarness } from '@ember-marquetry/test-support'
import { catalog as demoCatalog, makeSpec } from '../../fixtures/catalog'
import { registry as demoRegistry } from '../../fixtures/registry.gts'

const start: AgentEvent = { type: 'run-start' }
const finish: AgentEvent = { type: 'finish' }
const say = (delta: string): AgentEvent => ({ type: 'text', messageId: 'reply', delta })

type ToolPart = Extract<MessagePart, { type: 'tool' }>

/** The tool part of a call in a thread that the transport got. */
function toolOf(thread: Thread | undefined, toolCallId: string): ToolPart | undefined {
  for (const message of thread?.messages ?? []) {
    for (const part of message.parts) {
      if (part.type === 'tool' && part.toolCallId === toolCallId) return part
    }
  }
  return undefined
}

const askToDelete: AgentEvent[] = [
  start,
  { type: 'tool-call', toolCallId: 'c1', toolName: 'deleteFile', input: { path: 'a.txt' } },
  { type: 'tool-approval-request', toolCallId: 'c1', approvalId: 'a1' },
  finish,
]

module('Integration | chat | Chat', function (hooks) {
  setupRenderingTest(hooks)

  test('it sends a message and shows the streamed reply as markdown', async function (assert) {
    const transport = scriptedTransport([[start, say('Hello '), say('**world**'), finish]])
    await render(
      <template>
        <Chat @transport={{transport}} @catalog={{catalog}} @registry={{registry}} />
      </template>,
    )
    const chat = new ChatHarness()

    assert.strictEqual(chat.label, 'Message')
    assert.deepEqual(chat.messages, [])
    await chat.send('Hi')

    const [question, reply] = chat.messages
    assert.strictEqual(question?.role, 'user')
    assert.strictEqual(question?.text, 'Hi')
    assert.strictEqual(reply?.role, 'assistant')
    assert.strictEqual(reply?.status, 'done')
    assert.strictEqual(reply?.text, 'Hello world')
    await new RenderHarness({ within: reply!.element }).textOf('strong').should.equal('world')
    assert.strictEqual(chat.input.value, '', 'the composer is empty again')
    assert.false(chat.isStreaming)
    assert.strictEqual(transport.threads.length, 1)
    const sent = transport.threads[0]!.messages
    assert.deepEqual(sent.at(-1)?.parts, [{ type: 'text', id: sent.at(-1)!.id, text: 'Hi' }])
    await a11yAudit()
  })

  test('it does not send an empty message', async function (assert) {
    const transport = scriptedTransport()
    await render(
      <template>
        <Chat @transport={{transport}} @catalog={{catalog}} @registry={{registry}} />
      </template>,
    )
    const chat = new ChatHarness()

    await chat.send('   ')
    assert.strictEqual(transport.threads.length, 0)
    assert.deepEqual(chat.messages, [])
    await a11yAudit()
  })

  test('the stop button aborts the run and keeps the text so far', async function (assert) {
    const transport = scriptedTransport()
    transport.push(start, say('Partial'))
    await render(
      <template>
        <Chat @transport={{transport}} @catalog={{catalog}} @registry={{registry}} />
      </template>,
    )
    const chat = new ChatHarness()

    // `send` waits for the end of the run, so the test does not wait for it here.
    const sent = chat.send('Write a long story')
    await waitUntil(() => chat.isStreaming && chat.messages[1]?.text === 'Partial')
    assert.true(chat.sendButton.disabled, 'the send button waits for the end of the run')
    await chat.stop()
    await sent

    assert.true(transport.aborted)
    assert.false(chat.isStreaming)
    assert.strictEqual(chat.messages[1]?.status, 'aborted')
    assert.strictEqual(chat.messages[1]?.text, 'Partial')
    assert.false(chat.sendButton.disabled)
    await a11yAudit()
  })

  test('a part keeps its element while it streams', async function (assert) {
    const transport = scriptedTransport()
    transport.push(start, say('First.\n\nSec'))
    await render(
      <template>
        <Chat @transport={{transport}} @catalog={{catalog}} @registry={{registry}} />
      </template>,
    )
    const chat = new ChatHarness()
    const sent = chat.send('Hi')
    await waitUntil(() => chat.messages[1]?.text === 'First. Sec')
    const first = chat.messages[1]!.element.querySelector('p')

    transport.push(say('ond.'))
    await waitUntil(() => chat.messages[1]?.text === 'First. Second.')
    assert.strictEqual(chat.messages[1]!.element.querySelector('p'), first)
    transport.push({ type: 'text', messageId: 'other', delta: 'More.' }, finish)
    transport.end()
    await sent
    assert.deepEqual(chat.messages[1]!.parts, ['text', 'text'])
    assert.strictEqual(chat.messages[1]!.element.querySelector('p'), first)
    await a11yAudit()
  })

  test('it shows the error of the thread', async function (assert) {
    const transport = scriptedTransport([
      [start, say('One moment'), { type: 'error', message: 'The model is busy' }],
    ])
    await render(
      <template>
        <Chat @transport={{transport}} @catalog={{catalog}} @registry={{registry}} />
      </template>,
    )
    const chat = new ChatHarness()

    await chat.send('Hi')
    assert.strictEqual(chat.error, 'The model is busy')
    await chat.attributeOf('[data-test-mq-chat-error]', 'role').should.equal('alert')
    assert.strictEqual(chat.messages[1]?.status, 'error')
    await a11yAudit()
  })

  test('a transport that throws shows its error', async function (assert) {
    const transport = scriptedTransport()
    transport.push(start)
    transport.fail(new Error('Network down'))
    await render(
      <template>
        <Chat @transport={{transport}} @catalog={{catalog}} @registry={{registry}} />
      </template>,
    )
    const chat = new ChatHarness()

    await chat.send('Hi')
    assert.strictEqual(chat.error, 'Network down')
    assert.false(chat.isStreaming)
    await a11yAudit()
  })

  test('with @thread, the owner keeps the thread', async function (assert) {
    class Owner {
      @tracked thread: Thread = emptyThread()
      changes = 0
      onThreadChange = (thread: Thread) => {
        this.thread = thread
        this.changes++
      }
    }
    const owner = new Owner()
    const transport = scriptedTransport([[start, say('Saved'), finish]])
    await render(
      <template>
        <Chat
          @transport={{transport}}
          @catalog={{catalog}}
          @registry={{registry}}
          @thread={{owner.thread}}
          @onThreadChange={{owner.onThreadChange}}
        />
      </template>,
    )
    const chat = new ChatHarness()

    await chat.send('Keep this')
    assert.true(owner.changes > 1)
    assert.strictEqual(owner.thread.messages.length, 2)
    assert.strictEqual(owner.thread.status, 'done')

    owner.thread = emptyThread()
    await settled()
    assert.deepEqual(chat.messages, [], 'a new thread from the owner replaces the messages')
    await a11yAudit()
  })

  test('with @thread, an owner that writes the thread later still gets each change', async function (assert) {
    class Owner {
      @tracked thread: Thread = emptyThread()
      // For example, an owner that writes the thread after it saves it.
      onThreadChange = (thread: Thread) => void Promise.resolve().then(() => (this.thread = thread))
    }
    const owner = new Owner()
    const transport = scriptedTransport([
      askToDelete,
      [start, { type: 'tool-result', toolCallId: 'c1', output: 'deleted' }, finish],
    ])
    await render(
      <template>
        <Chat
          @transport={{transport}}
          @catalog={{catalog}}
          @registry={{registry}}
          @thread={{owner.thread}}
          @onThreadChange={{owner.onThreadChange}}
        />
      </template>,
    )
    const chat = new ChatHarness()

    await chat.send('Delete a.txt')
    const sent = transport.threads[0]!.messages.at(-1)
    assert.deepEqual(sent?.parts, [{ type: 'text', id: sent!.id, text: 'Delete a.txt' }])
    await settled()
    assert.strictEqual(owner.thread.messages.length, 2)

    await chat.tool('c1').approve()
    await settled()
    assert.strictEqual(transport.threads.length, 2, 'the approval starts a new run')
    assert.strictEqual(toolOf(transport.threads[1], 'c1')?.status, 'approval-responded')
    assert.strictEqual(chat.tool('c1').status, 'output-available')
    await a11yAudit()
  })

  test('the default tool part asks for approval, and the answer goes to the agent', async function (assert) {
    const transport = scriptedTransport([
      askToDelete,
      [start, { type: 'tool-result', toolCallId: 'c1', output: 'deleted' }, finish],
    ])
    await render(
      <template>
        <Chat @transport={{transport}} @catalog={{catalog}} @registry={{registry}} />
      </template>,
    )
    const chat = new ChatHarness()

    await chat.send('Delete a.txt')
    const tool = chat.tool('c1')
    assert.strictEqual(tool.status, 'approval-requested')
    assert.true(tool.waitsForApproval)
    assert.true(tool.text.includes('deleteFile'))
    await a11yAudit()

    await tool.approve()
    assert.strictEqual(transport.threads.length, 2, 'the approval starts a new run')
    assert.strictEqual(toolOf(transport.threads[1], 'c1')?.status, 'approval-responded')
    assert.true(toolOf(transport.threads[1], 'c1')?.approved)
    assert.strictEqual(tool.status, 'output-available')
    assert.false(tool.waitsForApproval)
    await a11yAudit()
  })

  test('an answer while the stream is still open starts the next run when the stream ends', async function (assert) {
    // The first run waits for `push`: the stream stays open after the approval request.
    const replies: AgentEvent[][] = []
    replies[1] = [start, { type: 'tool-result', toolCallId: 'c1', output: 'deleted' }, finish]
    const transport = scriptedTransport(replies)
    transport.push(...askToDelete.slice(0, -1))
    let released = false
    // The test cannot wait for the end of the run before the click: the run ends only after the
    // answer, so the stream ends when the thread has the answer.
    const onThreadChange = (thread: Thread) => {
      if (!released && toolOf(thread, 'c1')?.status === 'approval-responded') {
        released = true
        transport.push(finish)
        transport.end()
      }
    }
    await render(
      <template>
        <Chat
          @transport={{transport}}
          @catalog={{catalog}}
          @registry={{registry}}
          @onThreadChange={{onThreadChange}}
        />
      </template>,
    )
    const chat = new ChatHarness()

    const sent = chat.send('Delete a.txt')
    await waitUntil(() => chat.isStreaming && chat.messages[1] && chat.tool('c1').waitsForApproval)
    await chat.tool('c1').approve()
    await sent

    assert.strictEqual(transport.threads.length, 2, 'the end of the stream starts the next run')
    assert.strictEqual(toolOf(transport.threads[1], 'c1')?.status, 'approval-responded')
    assert.strictEqual(chat.tool('c1').status, 'output-available')
    await a11yAudit()
  })

  test('a denial goes to the agent', async function (assert) {
    const transport = scriptedTransport([askToDelete, [start, say('I did not delete it.'), finish]])
    await render(
      <template>
        <Chat @transport={{transport}} @catalog={{catalog}} @registry={{registry}} />
      </template>,
    )
    const chat = new ChatHarness()

    await chat.send('Delete a.txt')
    await chat.tool('c1').deny()
    assert.strictEqual(toolOf(transport.threads[1], 'c1')?.status, 'output-denied')
    assert.strictEqual(chat.tool('c1').status, 'output-denied')
    await a11yAudit()
  })

  test('@toolComponents shows a tool with the component of the app', async function (assert) {
    const PickCity: TOC<ToolComponentSignature> = <template>
      <div class="pick-city">
        <p>Pick a city for {{@part.toolName}}</p>
        <button type="button" {{on "click" (fn @onOutput "Paris")}}>Paris</button>
      </div>
    </template>
    const toolComponents = { pickCity: PickCity }
    const transport = scriptedTransport([
      [start, { type: 'tool-call', toolCallId: 'c2', toolName: 'pickCity', input: {} }, finish],
      [start, say('Paris it is.'), finish],
    ])
    await render(
      <template>
        <Chat
          @transport={{transport}}
          @catalog={{catalog}}
          @registry={{registry}}
          @toolComponents={{toolComponents}}
        />
      </template>,
    )
    const chat = new ChatHarness()

    await chat.send('Plan a trip')
    assert.strictEqual(chat.tool('c2').text, 'Pick a city for pickCity Paris')
    await chat.clickOn('.pick-city button')

    assert.strictEqual(transport.threads.length, 2, 'the output starts a new run')
    assert.strictEqual(toolOf(transport.threads[1], 'c2')?.output, 'Paris')
    assert.true(chat.messages.at(-1)?.text.includes('Paris it is.'))
    await a11yAudit()
  })

  test('a surface renders with <Render>, and its state goes with the next message', async function (assert) {
    const transport = scriptedTransport([
      [
        start,
        { type: 'spec', surfaceId: 'main', op: { op: 'add', path: '/root', value: 'city' } },
        {
          type: 'spec',
          surfaceId: 'main',
          op: {
            op: 'add',
            path: '/elements/city',
            value: { type: 'Input', props: { label: 'City', value: { $bind: '/city' } } },
          },
        },
        finish,
      ],
      [start, say('Thanks'), finish],
    ])
    await render(
      <template>
        <Chat @transport={{transport}} @catalog={{catalog}} @registry={{registry}} />
      </template>,
    )
    const chat = new ChatHarness()

    await chat.send('Ask me for a city')
    assert.deepEqual(chat.messages[1]?.parts, ['surface'])
    const city = new InputHarness('city')
    await city.fillIn('Oslo')
    await chat.send('Done')

    const surface = findSurface(transport.threads[1]!, 'main')
    assert.deepEqual(surface?.spec.state, { city: 'Oslo' })
    await a11yAudit()
  })

  /** A thread of the owner with one part. The agent gives the same id to the message of each thread. */
  const threadOf = (part: MessagePart): Thread => ({
    ...emptyThread(),
    messages: [{ id: 'm1', role: 'assistant', status: 'done', parts: [part] }],
  })

  test('with @thread, another surface in the same place gets its own <Render>', async function (assert) {
    const surfaceOf = (surfaceId: string) =>
      threadOf({
        type: 'surface',
        surfaceId,
        errors: [],
        spec: makeSpec(
          'main',
          {
            main: { type: 'Stack', children: ['remove', 'ping'] },
            remove: {
              type: 'Button',
              props: { label: 'Remove' },
              on: { press: { action: 'remove', params: { id: 1 } } },
            },
            ping: {
              type: 'Button',
              props: { label: 'Ping' },
              on: {
                press: [
                  { action: 'ping' },
                  { action: 'state.set', params: { path: '/done', value: true } },
                ],
              },
            },
          },
          { done: false },
        ),
      })
    class Owner {
      @tracked thread = surfaceOf('s1')
      changes: Thread[] = []
      onThreadChange = (thread: Thread) => void this.changes.push(thread)
    }
    const owner = new Owner()
    const none = () => {}
    let answer = none
    const calls: string[] = []
    const actions = {
      remove: () => void calls.push('remove'),
      ping: () => new Promise<void>(resolve => (answer = resolve)),
    }
    const transport = scriptedTransport()
    await render(
      <template>
        <Chat
          @thread={{owner.thread}}
          @onThreadChange={{owner.onThreadChange}}
          @transport={{transport}}
          @catalog={{demoCatalog}}
          @registry={{demoRegistry}}
          @actions={{actions}}
        />
      </template>,
    )
    const surface = new RenderHarness()
    await surface.press('remove')
    assert.true(surface.isConfirmOpen)

    owner.thread = surfaceOf('s1')
    await settled()
    assert.true(surface.isConfirmOpen, 'the same surface keeps its dialog')

    owner.thread = surfaceOf('s2')
    await settled()
    assert.false(surface.isConfirmOpen, 'the other surface has no dialog')
    assert.deepEqual(calls, [])
    await a11yAudit()

    // The handler of an action of the second surface answers when the third one shows.
    const pressed = surface.press('ping')
    await waitUntil(() => answer !== none)
    owner.thread = surfaceOf('s3')
    await rerender()
    answer()
    await pressed
    assert.deepEqual(owner.changes, [], 'the action writes no state of the third surface')
  })

  test('with @thread, another reasoning in the same place is closed', async function () {
    const reasoningOf = (id: string, text: string) => threadOf({ type: 'reasoning', id, text })
    class Owner {
      @tracked thread = reasoningOf('r1', 'The first')
    }
    const owner = new Owner()
    const transport = scriptedTransport()
    await render(
      <template>
        <Chat
          @thread={{owner.thread}}
          @transport={{transport}}
          @catalog={{catalog}}
          @registry={{registry}}
        />
      </template>,
    )
    const chat = new ChatHarness()
    await chat.clickOn('[data-test-mq-part="reasoning"] button')
    owner.thread = reasoningOf('r1', 'The first text')
    await settled()
    await chat.textOf('[data-test-mq-part="reasoning"]').should.include('The first text')
    owner.thread = reasoningOf('r2', 'The second text')
    await settled()
    await chat.textOf('[data-test-mq-part="reasoning"]').should.not.include('The second text')
  })

  test('reasoning shows in a closed region', async function (assert) {
    const transport = scriptedTransport([
      [
        start,
        { type: 'reasoning', messageId: 'r', delta: 'The user greets me.' },
        say('Hi!'),
        finish,
      ],
    ])
    await render(
      <template>
        <Chat @transport={{transport}} @catalog={{catalog}} @registry={{registry}} />
      </template>,
    )
    const chat = new ChatHarness()

    await chat.send('Hello')
    assert.deepEqual(chat.messages[1]?.parts, ['reasoning', 'text'])
    await chat.textOf('[data-test-mq-part="reasoning"]').should.not.include('The user greets me.')
    await chat.clickOn('[data-test-mq-part="reasoning"] button')
    await chat.textOf('[data-test-mq-part="reasoning"]').should.include('The user greets me.')
    await a11yAudit()
  })

  test('a stream-error data part shows a notice, other data shows nothing', async function (assert) {
    const transport = scriptedTransport([
      [
        start,
        {
          type: 'data',
          name: 'stream-error',
          data: { line: 3, message: 'The line is not JSON', source: '{oops' },
        },
        { type: 'data', name: 'usage', data: { tokens: 12 } },
        finish,
      ],
    ])
    await render(
      <template>
        <Chat @transport={{transport}} @catalog={{catalog}} @registry={{registry}} />
      </template>,
    )
    const chat = new ChatHarness()

    await chat.send('Hi')
    assert.deepEqual(chat.notices, ['Line 3: The line is not JSON'])
    assert.false(chat.messages[1]!.text.includes('tokens'))
    await a11yAudit()
  })
})
