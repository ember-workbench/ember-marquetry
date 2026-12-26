import { module, test } from 'qunit'
import { setupRenderingTest } from 'test-app/tests/helpers'
import { render, settled, waitUntil } from '@ember/test-helpers'
import { tracked } from '@glimmer/tracking'
import { a11yAudit } from 'ember-a11y-testing/test-support'
import { emptyThread, type AgentEvent, type MessagePart, type Thread } from '@ember-marquetry/core'
import type { PermissionName, UiTool } from '@ember-marquetry/mcp-apps'
import { Chat, McpApp, type McpAppResource, type McpAppsConfig } from '@ember-marquetry/chat'
import { ChatHarness, McpAppHarness, scriptedTransport } from '@ember-marquetry/chat/test-support'
import { catalog, registry } from '@ember-marquetry/joinery'

type ToolPart = Extract<MessagePart, { type: 'tool' }>

// The other name of the test server is another origin. `mq-echo.html` is in `test-app/public`.
// On the second origin, it sends each message of the host back in `{ mqEcho }`, which the host
// ignores, and sends `{ mqSend }` to the host. The tests play the proxy.
const otherHost = location.hostname === 'localhost' ? '127.0.0.1' : 'localhost'
const proxyOrigin = `${location.protocol}//${otherHost}:${location.port}`
const proxyUrl = `${proxyOrigin}/mq-echo.html`

const weather: UiTool = {
  name: 'weather',
  _meta: { ui: { resourceUri: 'ui://weather/app.html' } },
}

const part: ToolPart = {
  type: 'tool',
  toolCallId: 'w1',
  toolName: 'weather',
  status: 'input-available',
  inputText: '',
  input: { city: 'Oslo' },
}

/** Sends a message to the host as if it came from `source`, on `origin`. */
function postFrom(source: Window | null, origin: string, data: unknown) {
  window.dispatchEvent(new MessageEvent('message', { data, origin, source }))
}

const openLink = (url: string, id = 1) => ({
  jsonrpc: '2.0',
  id,
  method: 'ui/open-link',
  params: { url },
})

/** Records what the host sends to the echo page in the proxy frame. */
function recordEchoes() {
  const echoes: unknown[] = []
  const listen = (event: MessageEvent) => {
    const data = event.data as { mqEcho?: unknown } | null
    if (event.origin === proxyOrigin && data && 'mqEcho' in data) echoes.push(data.mqEcho)
  }
  window.addEventListener('message', listen)
  return {
    echoes,
    find: (match: (echo: Record<string, unknown>) => boolean) =>
      echoes.find(echo => typeof echo === 'object' && echo !== null && match(echo as never)) as
        Record<string, unknown> | undefined,
    stop: () => window.removeEventListener('message', listen),
  }
}

const isResource = (echo: Record<string, unknown>) =>
  echo.method === 'ui/notifications/sandbox-resource-ready'

module('Integration | chat | McpApp', function (hooks) {
  setupRenderingTest(hooks)

  test('the app cannot call again a tool whose call needed the approval of the user', async function (assert) {
    const calls: unknown[] = []
    const onCallTool = (name: string, args: Record<string, unknown>) => {
      calls.push([name, args])
      return Promise.resolve({ content: [] })
    }
    const approved: ToolPart = { ...part, status: 'approval-responded', approvalId: 'a1' }
    const loadResource = () => Promise.resolve({ html: '<p>Weather</p>' })
    const echo = recordEchoes()
    await render(
      <template>
        <McpApp
          @part={{approved}}
          @tool={{weather}}
          @proxyUrl={{proxyUrl}}
          @loadResource={{loadResource}}
          @onCallTool={{onCallTool}}
        />
      </template>,
    )
    await waitUntil(() => echo.echoes.includes('loaded'))
    const frame = new McpAppHarness('w1').frame!.contentWindow
    postFrom(frame, proxyOrigin, {
      jsonrpc: '2.0',
      id: 7,
      method: 'tools/call',
      params: { name: 'weather', arguments: { city: 'Paris' } },
    })
    await waitUntil(() => echo.find(e => e.id === 7))
    echo.stop()

    assert.deepEqual(calls, [], 'the handler did not run')
    const reply = echo.find(e => e.id === 7) as { error?: { code: number } }
    assert.strictEqual(reply.error?.code, -32000)
    await a11yAudit()
  })

  test('the app gets no CSP domain unless @approveDomain approves it', async function (assert) {
    const loadResource = () =>
      Promise.resolve({
        html: '<p>Weather</p>',
        csp: { connectDomains: ['https://api.example.com', 'https://other.example.com'] },
      })
    const send = (frame: Window) =>
      frame.postMessage(
        { mqSend: { jsonrpc: '2.0', method: 'ui/notifications/sandbox-proxy-ready', params: {} } },
        proxyOrigin,
      )

    let echo = recordEchoes()
    await render(
      <template>
        <McpApp
          @part={{part}}
          @tool={{weather}}
          @proxyUrl={{proxyUrl}}
          @loadResource={{loadResource}}
        />
      </template>,
    )
    await waitUntil(() => echo.echoes.includes('loaded'))
    send(new McpAppHarness('w1').frame!.contentWindow!)
    await waitUntil(() => echo.find(isResource))
    echo.stop()
    let params = echo.find(isResource)!.params as { csp: { connectDomains: string[] } }
    assert.deepEqual(params.csp.connectDomains, [], 'by default, the host refuses each domain')

    const approveDomain = (source: string) => source === 'https://api.example.com'
    echo = recordEchoes()
    await render(
      <template>
        <McpApp
          @part={{part}}
          @tool={{weather}}
          @proxyUrl={{proxyUrl}}
          @loadResource={{loadResource}}
          @approveDomain={{approveDomain}}
        />
      </template>,
    )
    await waitUntil(() => echo.echoes.includes('loaded'))
    send(new McpAppHarness('w1').frame!.contentWindow!)
    await waitUntil(() => echo.find(isResource))
    echo.stop()
    params = echo.find(isResource)!.params as { csp: { connectDomains: string[] } }
    assert.deepEqual(params.csp.connectDomains, ['https://api.example.com'])
    await a11yAudit()
  })

  test('it loads the resource and shows the proxy frame', async function (assert) {
    const loaded: string[] = []
    const loadResource = (uri: string): Promise<McpAppResource> => {
      loaded.push(uri)
      return Promise.resolve({ html: '<p>Weather</p>' })
    }
    await render(
      <template>
        <McpApp
          @part={{part}}
          @tool={{weather}}
          @proxyUrl={{proxyUrl}}
          @loadResource={{loadResource}}
        />
      </template>,
    )
    const app = new McpAppHarness('w1')

    assert.deepEqual(loaded, ['ui://weather/app.html'])
    assert.strictEqual(app.error, '')
    assert.strictEqual(app.frame?.getAttribute('src'), proxyUrl)
    assert.strictEqual(app.frame?.getAttribute('title'), 'weather')
    // The proxy is on its own origin, so it keeps that origin. The proxy makes the app frame
    // without `allow-same-origin`.
    assert.strictEqual(app.frame?.getAttribute('sandbox'), 'allow-scripts allow-same-origin')
    await a11yAudit()
  })

  test('it refuses a proxy on the origin of the host', async function (assert) {
    const sameOrigin = `${location.origin}/sandbox.html`
    const loadResource = () => Promise.resolve({ html: '<p>Weather</p>' })
    await render(
      <template>
        <McpApp
          @part={{part}}
          @tool={{weather}}
          @proxyUrl={{sameOrigin}}
          @loadResource={{loadResource}}
        />
      </template>,
    )
    const app = new McpAppHarness('w1')

    assert.strictEqual(app.frame, null)
    assert.true(app.error.includes('another origin'), app.error)
    await a11yAudit()
  })

  test('it shows an error when the resource does not load', async function (assert) {
    const loadResource = () => Promise.reject(new Error('Not found'))
    await render(
      <template>
        <McpApp
          @part={{part}}
          @tool={{weather}}
          @proxyUrl={{proxyUrl}}
          @loadResource={{loadResource}}
        />
      </template>,
    )
    const app = new McpAppHarness('w1')

    assert.strictEqual(app.frame, null)
    assert.strictEqual(app.error, 'The app could not load: Not found')
    await a11yAudit()
  })

  test('a request of the app reaches a handler only through the proxy frame', async function (assert) {
    const opened: string[] = []
    const onOpenLink = (url: string) => void opened.push(url)
    const loadResource = () => Promise.resolve({ html: '<p>Weather</p>' })
    await render(
      <template>
        <McpApp
          @part={{part}}
          @tool={{weather}}
          @proxyUrl={{proxyUrl}}
          @loadResource={{loadResource}}
          @onOpenLink={{onOpenLink}}
        />
      </template>,
    )
    const frame = new McpAppHarness('w1').frame!.contentWindow

    postFrom(frame, 'https://evil.example', openLink('https://example.com/wrong-origin'))
    postFrom(window, proxyOrigin, openLink('https://example.com/wrong-source'))
    postFrom(frame, proxyOrigin, openLink('https://example.com/forecast'))
    await waitUntil(() => opened.length > 0)
    await settled()

    assert.deepEqual(opened, ['https://example.com/forecast'])
    await a11yAudit()
  })

  test('the app sets the height of its frame', async function (assert) {
    const loadResource = () => Promise.resolve({ html: '<p>Weather</p>' })
    await render(
      <template>
        <McpApp
          @part={{part}}
          @tool={{weather}}
          @proxyUrl={{proxyUrl}}
          @loadResource={{loadResource}}
        />
      </template>,
    )
    const app = new McpAppHarness('w1')

    postFrom(app.frame!.contentWindow, proxyOrigin, {
      jsonrpc: '2.0',
      method: 'ui/notifications/size-changed',
      params: { width: 300, height: 240 },
    })
    await settled()
    assert.strictEqual(app.frame?.style.height, '240px')
    await a11yAudit()
  })

  test('it sends the resource, then the tool input, then the result', async function (assert) {
    const echoes: unknown[] = []
    const listen = (event: MessageEvent) => {
      const data = event.data as { mqEcho?: unknown } | null
      if (event.origin === proxyOrigin && data && 'mqEcho' in data) echoes.push(data.mqEcho)
    }
    window.addEventListener('message', listen)
    const methods = () =>
      echoes.map(echo => (echo as { method?: string }).method ?? echo).filter(Boolean)

    class Holder {
      @tracked part: ToolPart = part
    }
    const holder = new Holder()
    const loadResource = () => Promise.resolve({ html: '<p>Weather</p>' })
    await render(
      <template>
        <McpApp
          @part={{holder.part}}
          @tool={{weather}}
          @proxyUrl={{proxyUrl}}
          @loadResource={{loadResource}}
        />
      </template>,
    )
    const frame = new McpAppHarness('w1').frame!.contentWindow!
    const send = (message: object) => frame.postMessage({ mqSend: message }, proxyOrigin)
    await waitUntil(() => echoes.includes('loaded'))

    send({ jsonrpc: '2.0', method: 'ui/notifications/sandbox-proxy-ready', params: {} })
    await waitUntil(() => methods().includes('ui/notifications/sandbox-resource-ready'))
    const resource = echoes.find(
      echo => (echo as { method?: string }).method === 'ui/notifications/sandbox-resource-ready',
    ) as { params: { html: string } }
    assert.strictEqual(resource.params.html, '<p>Weather</p>')

    send({ jsonrpc: '2.0', method: 'ui/notifications/initialized', params: {} })
    await waitUntil(() => methods().includes('ui/notifications/tool-input'))
    holder.part = { ...part, status: 'output-available', output: { temp: 3 } }
    await waitUntil(() => methods().includes('ui/notifications/tool-result'))
    window.removeEventListener('message', listen)

    assert.deepEqual(methods(), [
      'loaded',
      'ui/notifications/sandbox-resource-ready',
      'ui/notifications/tool-input',
      'ui/notifications/tool-result',
    ])
    const [input, result] = echoes.slice(2) as { params: unknown }[]
    assert.deepEqual(input?.params, { arguments: { city: 'Oslo' } })
    assert.deepEqual(result?.params, {
      content: [{ type: 'text', text: '{"temp":3}' }],
      structuredContent: { temp: 3 },
    })
    await a11yAudit()
  })

  test('another tool starts its own app, which gets the input one time', async function (assert) {
    class Holder {
      @tracked tool: UiTool = weather
    }
    const holder = new Holder()
    const loaded: string[] = []
    const loadResource = (uri: string) => {
      loaded.push(uri)
      return Promise.resolve({ html: `<p>${uri}</p>` })
    }
    const echo = recordEchoes()
    await render(
      <template>
        <McpApp
          @part={{part}}
          @tool={{holder.tool}}
          @proxyUrl={{proxyUrl}}
          @loadResource={{loadResource}}
        />
      </template>,
    )
    // The same tool in a new object is the same app.
    holder.tool = { ...weather }
    await settled()
    assert.deepEqual(loaded, ['ui://weather/app.html'])
    await waitUntil(() => echo.echoes.includes('loaded'))
    echo.echoes.length = 0

    holder.tool = { name: 'weather', _meta: { ui: { resourceUri: 'ui://weather/map.html' } } }
    await settled()
    assert.deepEqual(loaded, ['ui://weather/app.html', 'ui://weather/map.html'])
    await waitUntil(() => echo.echoes.includes('loaded'))
    const frame = new McpAppHarness('w1').frame!.contentWindow!
    const send = (method: string) =>
      frame.postMessage({ mqSend: { jsonrpc: '2.0', method, params: {} } }, proxyOrigin)
    send('ui/notifications/sandbox-proxy-ready')
    send('ui/notifications/initialized')
    const sent = (method: string) =>
      echo.echoes.filter(e => (e as { method?: string }).method === method)
    await waitUntil(() => sent('ui/notifications/tool-input').length > 0)
    echo.stop()

    const resources = echo.echoes.filter(e => isResource(e as never)) as {
      params: { html: string }
    }[]
    assert.deepEqual(
      resources.map(resource => resource.params.html),
      ['<p>ui://weather/map.html</p>'],
      'the first app stopped',
    )
    assert.strictEqual(sent('ui/notifications/tool-input').length, 1)
  })

  test('after a change of the tool, only the new app is connected', async function (assert) {
    class Holder {
      @tracked tool: UiTool = weather
      @tracked part: ToolPart = part
    }
    const holder = new Holder()
    const map: UiTool = {
      name: 'weather',
      _meta: { ui: { resourceUri: 'ui://weather/map.html' } },
    }
    let giveMap!: (resource: McpAppResource) => void
    const loadResource = (uri: string): Promise<McpAppResource> =>
      uri === 'ui://weather/map.html'
        ? new Promise(resolve => (giveMap = resolve))
        : Promise.resolve({ html: '<p>Weather</p>', permissions: { camera: {} } })
    const approvePermissions = (names: PermissionName[]) => names
    const opened: string[] = []
    const onOpenLink = (url: string) => void opened.push(url)
    const echo = recordEchoes()
    await render(
      <template>
        <McpApp
          @part={{holder.part}}
          @tool={{holder.tool}}
          @proxyUrl={{proxyUrl}}
          @loadResource={{loadResource}}
          @approvePermissions={{approvePermissions}}
          @onOpenLink={{onOpenLink}}
        />
      </template>,
    )
    const app = new McpAppHarness('w1')
    const send = (message: object) =>
      app.frame!.contentWindow!.postMessage({ mqSend: message }, proxyOrigin)
    const sent = (method: string) => echo.find(e => e.method === method)
    await waitUntil(() => echo.echoes.includes('loaded'))
    assert.strictEqual(app.frame!.getAttribute('allow'), 'camera')
    send({ jsonrpc: '2.0', method: 'ui/notifications/initialized', params: {} })
    await waitUntil(() => sent('ui/notifications/tool-input'))

    // The first app does not answer the teardown, and the second resource is slow.
    holder.tool = map
    holder.part = { ...part, status: 'output-available', output: { temp: 3 } }
    await waitUntil(() => sent('ui/resource-teardown'))
    assert.strictEqual(sent('ui/notifications/tool-result'), undefined, 'not to the first app')
    echo.echoes.length = 0
    giveMap({ html: '<p>Map</p>' })
    await waitUntil(() => echo.echoes.includes('loaded'))
    assert.false(app.frame!.hasAttribute('allow'))

    send(openLink('https://example.com/map', 9))
    await waitUntil(() => echo.find(e => e.id === 9))
    await settled()
    assert.deepEqual(opened, ['https://example.com/map'], 'one host answers')
    send({ jsonrpc: '2.0', method: 'ui/notifications/initialized', params: {} })
    await waitUntil(() => sent('ui/notifications/tool-result'))
    assert.ok(sent('ui/notifications/tool-input'), 'the new app gets the input too')
    echo.stop()
  })

  test('a tool that comes back while it loads starts one app', async function (assert) {
    const map: UiTool = { name: 'map', _meta: { ui: { resourceUri: 'ui://weather/map.html' } } }
    class Holder {
      @tracked tool: UiTool = weather
    }
    const holder = new Holder()
    const gives: ((resource: McpAppResource) => void)[] = []
    const loadResource = () => new Promise<McpAppResource>(resolve => gives.push(resolve))
    const opened: string[] = []
    const onOpenLink = (url: string) => void opened.push(url)
    void render(
      <template>
        <McpApp
          @part={{part}}
          @tool={{holder.tool}}
          @proxyUrl={{proxyUrl}}
          @loadResource={{loadResource}}
          @onOpenLink={{onOpenLink}}
        />
      </template>,
    )
    await waitUntil(() => gives.length === 1)
    holder.tool = map
    await waitUntil(() => gives.length === 2)
    holder.tool = weather
    await waitUntil(() => gives.length === 3)
    for (const give of gives) give({ html: '<p>Weather</p>' })
    await settled()

    const frame = new McpAppHarness('w1').frame!.contentWindow
    postFrom(frame, proxyOrigin, openLink('https://example.com/forecast'))
    await waitUntil(() => opened.length > 0)
    await settled()
    assert.deepEqual(opened, ['https://example.com/forecast'], 'one host answers')
  })

  test('a load that fails after a change of the tool shows no error', async function (assert) {
    class Holder {
      @tracked tool: UiTool = weather
    }
    const holder = new Holder()
    let fail!: (error: Error) => void
    const loadResource = (uri: string): Promise<McpAppResource> =>
      uri === 'ui://weather/app.html'
        ? new Promise((_resolve, reject) => (fail = reject))
        : Promise.resolve({ html: '<p>Map</p>' })
    void render(
      <template>
        <McpApp
          @part={{part}}
          @tool={{holder.tool}}
          @proxyUrl={{proxyUrl}}
          @loadResource={{loadResource}}
        />
      </template>,
    )
    await waitUntil(() => fail)
    holder.tool = { name: 'weather', _meta: { ui: { resourceUri: 'ui://weather/map.html' } } }
    await waitUntil(() => new McpAppHarness('w1').frame?.getAttribute('src'))
    fail(new Error('Too late'))
    await settled()
    assert.strictEqual(new McpAppHarness('w1').error, '')
    assert.strictEqual(new McpAppHarness('w1').frame?.getAttribute('src'), proxyUrl)
  })

  test('in a chat, another call in the same place gets its own app', async function (assert) {
    const threadOf = (call: ToolPart): Thread => ({
      ...emptyThread(),
      messages: [{ id: 'm1', role: 'assistant', status: 'done', parts: [call] }],
    })
    class Owner {
      @tracked thread = threadOf(part)
    }
    const owner = new Owner()
    const transport = scriptedTransport()
    let loads = 0
    const mcpApps: McpAppsConfig = {
      tools: [weather],
      proxyUrl,
      loadResource: () => {
        loads++
        return Promise.resolve({ html: '<p>Weather</p>' })
      },
    }
    await render(
      <template>
        <Chat
          @thread={{owner.thread}}
          @transport={{transport}}
          @catalog={{catalog}}
          @registry={{registry}}
          @mcpApps={{mcpApps}}
        />
      </template>,
    )
    const { frame } = new McpAppHarness('w1')
    owner.thread = threadOf({ ...part, toolCallId: 'w2', input: { city: 'Rome' } })
    await settled()
    assert.notStrictEqual(new McpAppHarness('w2').frame, frame, 'the call has a new frame')
    assert.strictEqual(loads, 2)
    await a11yAudit()
  })

  test('in a chat, an MCP App shows only after the user approves the call', async function (assert) {
    const calls: string[] = []
    const pay: UiTool = { name: 'pay' }
    const mcpApps: McpAppsConfig = {
      tools: [weather],
      proxyUrl,
      serverTools: [weather, pay],
      loadResource: () => Promise.resolve({ html: '<p>Weather</p>' }),
      onCallTool: name => {
        calls.push(name)
        return Promise.resolve({ content: [] })
      },
    }
    const start: AgentEvent = { type: 'run-start' }
    const transport = scriptedTransport([
      [
        start,
        { type: 'tool-call', toolCallId: 'w1', toolName: 'weather', input: { city: 'Oslo' } },
        { type: 'tool-approval-request', toolCallId: 'w1', approvalId: 'a1' },
        { type: 'finish' },
      ],
      [start, { type: 'tool-result', toolCallId: 'w1', output: { temp: 3 } }, { type: 'finish' }],
    ])
    await render(
      <template>
        <Chat
          @transport={{transport}}
          @catalog={{catalog}}
          @registry={{registry}}
          @mcpApps={{mcpApps}}
        />
      </template>,
    )
    const chat = new ChatHarness()

    await chat.send('Weather in Oslo')
    assert.true(chat.tool('w1').waitsForApproval)
    assert
      .dom('[data-test-mq-mcp-app="w1"]')
      .doesNotExist('the app gets no input before the answer')
    await a11yAudit()

    const echo = recordEchoes()
    await chat.tool('w1').approve()
    assert.strictEqual(transport.threads.length, 2, 'the approval starts a new run')
    assert.strictEqual(new McpAppHarness('w1').frame?.getAttribute('src'), proxyUrl)

    // The app calls the approved tool again, with other arguments, and then a tool that needs
    // no approval.
    await waitUntil(() => echo.echoes.includes('loaded'))
    const frame = new McpAppHarness('w1').frame!.contentWindow
    const call = (id: number, name: string) =>
      postFrom(frame, proxyOrigin, {
        jsonrpc: '2.0',
        id,
        method: 'tools/call',
        params: { name, arguments: { city: 'Paris' } },
      })
    call(8, 'weather')
    call(9, 'pay')
    await waitUntil(() => echo.find(e => e.id === 8) && echo.find(e => e.id === 9))
    echo.stop()
    assert.deepEqual(calls, ['pay'], 'only the tool with no approval ran')
    assert.strictEqual((echo.find(e => e.id === 8)?.error as { code: number }).code, -32000)
    await a11yAudit()
  })

  test('in a chat, the app cannot call a tool that needed an approval earlier in the thread', async function (assert) {
    const calls: string[] = []
    const pay: UiTool = { name: 'pay' }
    const mcpApps: McpAppsConfig = {
      tools: [weather, pay],
      proxyUrl,
      serverTools: [weather, pay],
      loadResource: () => Promise.resolve({ html: '<p>Weather</p>' }),
      onCallTool: name => {
        calls.push(name)
        return Promise.resolve({ content: [] })
      },
    }
    const start: AgentEvent = { type: 'run-start' }
    const transport = scriptedTransport([
      [
        start,
        { type: 'tool-call', toolCallId: 'p1', toolName: 'pay', input: { amount: 5 } },
        { type: 'tool-approval-request', toolCallId: 'p1', approvalId: 'a1' },
        { type: 'finish' },
      ],
      [
        start,
        { type: 'tool-result', toolCallId: 'p1', output: 'paid' },
        { type: 'tool-call', toolCallId: 'w1', toolName: 'weather', input: { city: 'Oslo' } },
        { type: 'finish' },
      ],
    ])
    await render(
      <template>
        <Chat
          @transport={{transport}}
          @catalog={{catalog}}
          @registry={{registry}}
          @mcpApps={{mcpApps}}
        />
      </template>,
    )
    const chat = new ChatHarness()
    await chat.send('Pay 5, then show the weather')
    const echo = recordEchoes()
    await chat.tool('p1').approve()
    await waitUntil(() => echo.echoes.includes('loaded'))

    const frame = new McpAppHarness('w1').frame!.contentWindow
    const call = (id: number, name: string) =>
      postFrom(frame, proxyOrigin, { jsonrpc: '2.0', id, method: 'tools/call', params: { name } })
    call(10, 'pay')
    call(11, 'weather')
    await waitUntil(() => echo.find(e => e.id === 10) && echo.find(e => e.id === 11))
    echo.stop()

    assert.deepEqual(calls, ['weather'], 'the app cannot pay again without an approval')
    assert.strictEqual((echo.find(e => e.id === 10)?.error as { code: number }).code, -32000)
    await a11yAudit()
  })

  test('in a chat, a tool with a ui:// resource shows as an MCP App', async function (assert) {
    const mcpApps: McpAppsConfig = {
      tools: [weather, { name: 'search' }],
      proxyUrl,
      loadResource: () => Promise.resolve({ html: '<p>Weather</p>' }),
    }
    const start: AgentEvent = { type: 'run-start' }
    const transport = scriptedTransport([
      [
        start,
        { type: 'tool-call', toolCallId: 'w1', toolName: 'weather', input: { city: 'Oslo' } },
        { type: 'tool-call', toolCallId: 's1', toolName: 'search', input: { q: 'Oslo' } },
        { type: 'finish' },
      ],
    ])
    await render(
      <template>
        <Chat
          @transport={{transport}}
          @catalog={{catalog}}
          @registry={{registry}}
          @mcpApps={{mcpApps}}
        />
      </template>,
    )
    const chat = new ChatHarness()

    await chat.send('Weather in Oslo')
    assert.strictEqual(new McpAppHarness('w1').frame?.getAttribute('src'), proxyUrl)
    assert.strictEqual(chat.tool('s1').status, 'input-available')
    await chat.countOf('[data-test-mq-mcp-app="s1"]').should.equal(0)
    await a11yAudit()
  })

  test('in a chat, an MCP App keeps its frame when the result of the tool arrives', async function (assert) {
    const transport = scriptedTransport()
    transport.push(
      { type: 'run-start' },
      { type: 'tool-call', toolCallId: 'w1', toolName: 'weather', input: { city: 'Oslo' } },
    )
    let loads = 0
    const mcpApps: McpAppsConfig = {
      tools: [weather],
      proxyUrl,
      loadResource: () => {
        loads++
        return Promise.resolve({ html: '<p>Weather</p>' })
      },
    }
    await render(
      <template>
        <Chat
          @transport={{transport}}
          @catalog={{catalog}}
          @registry={{registry}}
          @mcpApps={{mcpApps}}
        />
      </template>,
    )
    const chat = new ChatHarness()
    const sent = chat.send('Weather?')
    await waitUntil(() => document.querySelector('[data-test-mq-mcp-app="w1"] iframe[src]'))
    const { frame } = new McpAppHarness('w1')

    transport.push(
      { type: 'tool-result', toolCallId: 'w1', output: { temp: 3 } },
      { type: 'finish' },
    )
    transport.end()
    await sent
    assert.strictEqual(chat.tool('w1').status, 'output-available')
    assert.strictEqual(new McpAppHarness('w1').frame, frame, 'the frame is the same element')
    assert.strictEqual(loads, 1, 'the resource loads one time')
    await a11yAudit()
  })
})
