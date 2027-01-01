import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createAppHost, McpAppsError, type AppHostOptions, type DisplayMode } from '../src/index'
import { FakeWindow } from './fakes'

const HOST = 'https://host.test'
const PROXY = 'https://proxy.test'

let win: FakeWindow
let frame: FakeWindow

beforeEach(() => {
  win = new FakeWindow()
  frame = new FakeWindow()
})

function host(options: Partial<AppHostOptions> = {}) {
  const app = createAppHost({
    window: win as never,
    frame: frame as never,
    hostOrigin: HOST,
    proxyOrigin: PROXY,
    resource: { html: '<p>app</p>' },
    ...options,
  })
  app.start()
  return app
}

const fromProxy = (data: unknown) => win.receive(data, PROXY, frame)
const request = (id: number, method: string, params: Record<string, unknown> = {}) =>
  fromProxy({ jsonrpc: '2.0', id, method, params })
const notify = (method: string, params: Record<string, unknown> = {}) =>
  fromProxy({ jsonrpc: '2.0', method, params })
const flush = () => new Promise(resolve => setTimeout(resolve, 0))
/** The response that the host sent for a request id. */
const response = (id: number) =>
  frame.data.find(m => (m as { id?: unknown }).id === id && !('method' in (m as object))) as
    { result?: unknown; error?: { code: number; message: string } } | undefined
const methods = () => frame.data.map(m => (m as { method?: string }).method).filter(Boolean)

async function initialize(
  options: Partial<AppHostOptions> = {},
  app = { availableDisplayModes: ['inline'] },
) {
  const h = host(options)
  notify('ui/notifications/sandbox-proxy-ready')
  request(1, 'ui/initialize', { appCapabilities: app, appInfo: { name: 'App', version: '1' } })
  await flush()
  notify('ui/notifications/initialized')
  return h
}

describe('createAppHost', () => {
  it('refuses a proxy on the origin of the host, because then the sandbox isolates nothing', () => {
    expect(() =>
      createAppHost({
        window: win as never,
        frame: frame as never,
        hostOrigin: HOST,
        proxyOrigin: HOST,
        resource: { html: '' },
      }),
    ).toThrow(McpAppsError)
    expect(() =>
      createAppHost({
        window: win as never,
        frame: frame as never,
        hostOrigin: HOST,
        proxyOrigin: 'proxy.test',
        resource: { html: '' },
      }),
    ).toThrow(/origin/)
  })

  it('sends the resource when the proxy is ready, to the proxy origin only', () => {
    host({
      resource: {
        html: '<p>app</p>',
        meta: { csp: { connectDomains: ['https://api.test', 'bad'] }, permissions: { camera: {} } },
      },
    })
    expect(frame.posted).toEqual([])
    notify('ui/notifications/sandbox-proxy-ready')
    expect(frame.posted).toEqual([
      {
        targetOrigin: PROXY,
        data: {
          jsonrpc: '2.0',
          method: 'ui/notifications/sandbox-resource-ready',
          params: {
            html: '<p>app</p>',
            csp: {
              connectDomains: ['https://api.test'],
              resourceDomains: [],
              frameDomains: [],
              baseUriDomains: [],
            },
            permissions: {},
          },
        },
      },
    ])
  })

  it('gives a permission only when the host approves it, and reports the others', () => {
    const app = host({
      resource: { html: '', meta: { permissions: { camera: {}, microphone: {} } } },
      approvePermissions: requested => requested.filter(name => name === 'microphone'),
    })
    notify('ui/notifications/sandbox-proxy-ready')
    expect((frame.data[0] as { params: { permissions: unknown } }).params.permissions).toEqual({
      microphone: {},
    })
    expect(app.issues.join()).toMatch(/camera/)
  })

  it('reports the parts of the resource that it does not support', () => {
    const app = host({
      resource: { html: '', meta: { domain: 'abc.example.com', csp: { connectDomains: ['x'] } } },
    })
    expect(app.issues.join('\n')).toMatch(/domain/)
    expect(app.issues.join('\n')).toMatch(/connectDomains/)
  })

  it('drops messages from another origin or another window', () => {
    host()
    win.receive(
      { jsonrpc: '2.0', method: 'ui/notifications/sandbox-proxy-ready' },
      'https://evil.test',
      frame,
    )
    win.receive(
      { jsonrpc: '2.0', method: 'ui/notifications/sandbox-proxy-ready' },
      PROXY,
      new FakeWindow(),
    )
    expect(frame.posted).toEqual([])
  })

  it('answers ui/initialize with the context and the capabilities of its handlers', async () => {
    host({
      hostInfo: { name: 'Demo', version: '2' },
      context: { theme: 'dark', locale: 'en-CA' },
      tool: { name: 'chart', inputSchema: { type: 'object' } },
      onOpenLink: () => {},
      resource: { html: '', meta: { csp: { resourceDomains: ['https://cdn.test'] } } },
    })
    notify('ui/notifications/sandbox-proxy-ready')
    request(1, 'ui/initialize', { appCapabilities: {} })
    await flush()
    expect(response(1)).toEqual({
      jsonrpc: '2.0',
      id: 1,
      result: {
        protocolVersion: '2026-01-26',
        hostInfo: { name: 'Demo', version: '2' },
        hostCapabilities: {
          openLinks: {},
          sandbox: {
            permissions: {},
            csp: {
              connectDomains: [],
              resourceDomains: ['https://cdn.test'],
              frameDomains: [],
              baseUriDomains: [],
            },
          },
        },
        hostContext: {
          theme: 'dark',
          locale: 'en-CA',
          platform: 'web',
          displayMode: 'inline',
          availableDisplayModes: ['inline'],
          toolInfo: { tool: { name: 'chart', inputSchema: { type: 'object' } } },
        },
      },
    })
  })

  it('sends only the resource before the app is initialized, then the tool input and the result in order', async () => {
    const app = host()
    app.sendToolInputPartial({ q: 'pa' })
    app.sendToolInput({ q: 'paris' })
    app.sendToolResult({ content: [{ type: 'text', text: 'ok' }] })
    notify('ui/notifications/sandbox-proxy-ready')
    request(1, 'ui/initialize', { appCapabilities: {} })
    await flush()
    expect(methods()).toEqual(['ui/notifications/sandbox-resource-ready'])
    notify('ui/notifications/initialized')
    expect(methods()).toEqual([
      'ui/notifications/sandbox-resource-ready',
      'ui/notifications/tool-input-partial',
      'ui/notifications/tool-input',
      'ui/notifications/tool-result',
    ])
    expect(frame.posted.every(entry => entry.targetOrigin === PROXY)).toBe(true)
  })

  it('sends the tool input one time, and no partial input after it', async () => {
    const app = await initialize()
    app.sendToolInput({ a: 1 })
    app.sendToolInput({ a: 2 })
    app.sendToolInputPartial({ a: 3 })
    expect(methods().filter(m => m?.startsWith('ui/notifications/tool-input'))).toEqual([
      'ui/notifications/tool-input',
    ])
    expect(app.issues.join()).toMatch(/one time/)
  })

  it('sends one end of the tool call: the first result or the first cancel', async () => {
    const ends = () => methods().filter(m => /tool-(result|cancelled)$/.test(String(m)))
    const first = await initialize()
    first.sendToolInput({})
    first.sendToolResult({ content: [] })
    first.sendToolResult({ content: [1] })
    first.sendToolCancelled('late')
    expect(ends()).toEqual(['ui/notifications/tool-result'])

    frame.posted.length = 0
    const second = await initialize()
    second.sendToolInput({})
    second.sendToolCancelled('stop')
    second.sendToolResult({ content: [] })
    second.sendToolCancelled('again')
    expect(ends()).toEqual(['ui/notifications/tool-cancelled'])
  })

  it('sends nothing after it stops, and ignores a response that it did not wait for', async () => {
    const app = await initialize()
    fromProxy({ jsonrpc: '2.0', id: 'unknown', result: {} })
    app.dispose()
    frame.posted.length = 0
    app.sendToolInput({})
    app.setContext({ theme: 'dark' })
    expect(frame.posted).toEqual([])
    expect(app.context.theme).toBe('dark')
  })

  it('takes a message with an id that is undefined as a notification', async () => {
    const onLog = vi.fn()
    await initialize({ onLog })
    fromProxy({ jsonrpc: '2.0', id: undefined, method: 'notifications/message', params: [1] })
    expect(onLog).toHaveBeenCalledWith({})
  })

  it('refuses a tool result before the tool input', async () => {
    const app = await initialize()
    expect(() => app.sendToolResult({ content: [] })).toThrow(/tool input/)
  })

  it('sends a cancel with its reason, and changes to the context', async () => {
    const app = await initialize()
    app.sendToolInput({})
    app.sendToolCancelled('The user stopped it')
    app.setContext({ theme: 'dark' })
    expect(frame.data.slice(-2)).toEqual([
      {
        jsonrpc: '2.0',
        method: 'ui/notifications/tool-cancelled',
        params: { reason: 'The user stopped it' },
      },
      {
        jsonrpc: '2.0',
        method: 'ui/notifications/host-context-changed',
        params: { theme: 'dark' },
      },
    ])
  })

  it('answers ping, and refuses a method that it does not know', async () => {
    await initialize()
    request(2, 'ping')
    request(3, 'sampling/createMessage')
    await flush()
    expect(response(2)).toMatchObject({ result: {} })
    expect(response(3)).toMatchObject({ error: { code: -32601 } })
  })

  it('refuses a method with the name of an inherited property', async () => {
    await initialize()
    request(2, 'constructor')
    request(3, 'toString')
    notify('constructor')
    await flush()
    expect(response(2)).toMatchObject({ error: { code: -32601 } })
    expect(response(3)).toMatchObject({ error: { code: -32601 } })
  })

  describe('requests from the app, which the host refuses unless it has a handler', () => {
    it('ui/open-link opens only an http or https URL, through the handler', async () => {
      const onOpenLink = vi.fn()
      await initialize({ onOpenLink })
      request(2, 'ui/open-link', { url: 'https://example.com/a' })
      request(3, 'ui/open-link', { url: 'javascript:alert(1)' })
      request(4, 'ui/open-link', { url: 7 })
      await flush()
      expect(onOpenLink).toHaveBeenCalledTimes(1)
      expect(onOpenLink).toHaveBeenCalledWith('https://example.com/a')
      expect(response(2)).toMatchObject({ result: {} })
      expect(response(3)).toMatchObject({ error: { code: -32000 } })
      expect(response(4)).toMatchObject({ error: { code: -32602 } })
    })

    it('refuses ui/open-link, ui/message, ui/update-model-context, tools/call and resources/read with no handler', async () => {
      await initialize()
      request(2, 'ui/open-link', { url: 'https://a.test' })
      request(3, 'ui/message', { role: 'user', content: { type: 'text', text: 'hi' } })
      request(4, 'ui/update-model-context', { content: [] })
      request(5, 'tools/call', { name: 'x', arguments: {} })
      request(6, 'resources/read', { uri: 'ui://x' })
      await flush()
      for (const id of [2, 3, 4, 5, 6])
        expect(response(id), String(id)).toMatchObject({ error: { code: -32000 } })
    })

    it('ui/message and ui/update-model-context go to their handlers', async () => {
      const onMessage = vi.fn()
      const onUpdateModelContext = vi.fn()
      await initialize({ onMessage, onUpdateModelContext })
      const message = { role: 'user', content: { type: 'text', text: 'hi' } }
      request(2, 'ui/message', message)
      request(3, 'ui/update-model-context', { structuredContent: { a: 1 } })
      await flush()
      expect(onMessage).toHaveBeenCalledWith(message)
      expect(onUpdateModelContext).toHaveBeenCalledWith({ structuredContent: { a: 1 } })
      expect(response(2)).toMatchObject({ result: {} })
    })

    it('tools/call runs only a tool of the server whose visibility has "app"', async () => {
      const onCallTool = vi.fn(async () => ({ content: [{ type: 'text', text: 'done' }] }))
      await initialize({
        onCallTool,
        serverTools: [
          { name: 'refresh', _meta: { ui: { visibility: ['app'] } } },
          { name: 'secret', _meta: { ui: { visibility: ['model'] } } },
          { name: 'both' },
        ],
      })
      request(2, 'tools/call', { name: 'refresh', arguments: { a: 1 } })
      request(3, 'tools/call', { name: 'secret', arguments: {} })
      request(4, 'tools/call', { name: 'other-server-tool', arguments: {} })
      request(5, 'tools/call', { name: 'both' })
      await flush()
      expect(onCallTool.mock.calls).toEqual([
        ['refresh', { a: 1 }],
        ['both', {}],
      ])
      expect(response(2)).toMatchObject({ result: { content: [{ type: 'text', text: 'done' }] } })
      expect(response(3)).toMatchObject({ error: { code: -32000 } })
      expect(response(4)).toMatchObject({ error: { code: -32000 } })
    })

    it('resources/read gives the URI to the handler', async () => {
      await initialize({ onReadResource: async uri => ({ contents: [uri] }) })
      request(2, 'resources/read', { uri: 'ui://x' })
      request(3, 'resources/read', {})
      await flush()
      expect(response(2)).toMatchObject({ result: { contents: ['ui://x'] } })
      expect(response(3)).toMatchObject({ error: { code: -32602 } })
    })

    it('gives an error response when a handler fails, with no detail from the error', async () => {
      await initialize({
        onCallTool: async () => {
          throw new Error('secret detail')
        },
        serverTools: [{ name: 't' }],
      })
      request(2, 'tools/call', { name: 't', arguments: {} })
      await flush()
      expect(response(2)).toMatchObject({ error: { code: -32000 } })
      expect(JSON.stringify(response(2))).not.toContain('secret')
    })

    it('gives an error response when the frame cannot copy the result of a handler', async () => {
      await initialize({
        onCallTool: async () => ({ content: [() => 'a function'] }),
        serverTools: [{ name: 't' }],
      })
      const post = frame.postMessage.bind(frame)
      frame.postMessage = (data, targetOrigin) => post(structuredClone(data), targetOrigin)
      request(2, 'tools/call', { name: 't', arguments: {} })
      await flush()
      expect(response(2)).toEqual({
        jsonrpc: '2.0',
        id: 2,
        error: { code: -32000, message: 'The host could not complete the request' },
      })
    })

    it('ui/request-display-mode changes only to a mode that the host and the app both have', async () => {
      const onDisplayMode = vi.fn((mode: DisplayMode) => mode)
      const app = await initialize(
        { onDisplayMode, context: { availableDisplayModes: ['inline', 'fullscreen'] } },
        { availableDisplayModes: ['inline', 'fullscreen', 'pip'] },
      )
      request(2, 'ui/request-display-mode', { mode: 'fullscreen' })
      request(3, 'ui/request-display-mode', { mode: 'pip' })
      await flush()
      expect(response(2)).toMatchObject({ result: { mode: 'fullscreen' } })
      expect(response(3)).toMatchObject({ result: { mode: 'fullscreen' } })
      expect(onDisplayMode).toHaveBeenCalledTimes(1)
      expect(app.context.displayMode).toBe('fullscreen')
      app.dispose()

      // The host has this mode, and the app does not.
      const other = await initialize(
        { onDisplayMode, context: { availableDisplayModes: ['inline', 'fullscreen'] } },
        { availableDisplayModes: ['inline'] },
      )
      request(4, 'ui/request-display-mode', { mode: 'fullscreen' })
      await flush()
      expect(response(4)).toMatchObject({ result: { mode: 'inline' } })
      expect(onDisplayMode).toHaveBeenCalledTimes(1)
      expect(other.context.displayMode).toBe('inline')
    })
  })

  describe('requests that come in one task', () => {
    /** The ids of the responses, in the order in which the host sent them. */
    const order = () =>
      frame.data
        .filter(m => !('method' in (m as object)) && (m as { id: number }).id > 1)
        .map(m => (m as { id: number }).id)

    it('calls onDisplayMode as a method of the options, so that it can use this', async () => {
      const seen: unknown[] = []
      const options = {
        label: 'options',
        context: { availableDisplayModes: ['inline', 'fullscreen'] },
        onDisplayMode(this: { label?: string }, mode: DisplayMode) {
          seen.push(this.label)
          return mode
        },
      } as Partial<AppHostOptions>
      await initialize(options, { availableDisplayModes: ['inline', 'fullscreen'] })
      request(2, 'ui/request-display-mode', { mode: 'fullscreen' })
      await flush()
      expect(seen).toEqual(['options'])
      expect(response(2)).toMatchObject({ result: { mode: 'fullscreen' } })
    })

    it('answers ui/open-link with no handler before a ping that follows it', async () => {
      await initialize()
      request(2, 'ui/open-link', { url: 'https://example.com/' })
      request(3, 'ping')
      await flush()
      expect(order()).toEqual([2, 3])
    })

    it('answers ui/message and ui/update-model-context in the order of the answer chain', async () => {
      await initialize({ onMessage: () => undefined, onUpdateModelContext: () => undefined })
      request(2, 'ui/message', { content: [] })
      request(3, 'ping')
      request(4, 'ui/update-model-context', {})
      request(5, 'ui/open-link', { url: 'https://example.com/' })
      request(6, 'ping')
      await flush()
      expect(order()).toEqual([3, 5, 6, 2, 4])
    })
  })

  describe('notifications from the app', () => {
    it('clamps a size change to the container dimensions', async () => {
      const onSizeChange = vi.fn()
      await initialize({
        onSizeChange,
        context: { containerDimensions: { maxHeight: 600, width: 400 } },
      })
      notify('ui/notifications/size-changed', { width: 900, height: 2000 })
      notify('ui/notifications/size-changed', { width: 'x', height: 50 })
      notify('ui/notifications/size-changed', { width: -1, height: 50 })
      notify('ui/notifications/size-changed', { width: 50, height: Number.NaN })
      expect(onSizeChange.mock.calls).toEqual([[{ width: 400, height: 600 }]])
    })

    it('gives log messages to the handler', async () => {
      const onLog = vi.fn()
      await initialize({ onLog })
      notify('notifications/message', { level: 'info', data: 'hi' })
      expect(onLog).toHaveBeenCalledWith({ level: 'info', data: 'hi' })
    })
  })

  describe('teardown', () => {
    it('asks the app to tear down, waits for the answer, then stops', async () => {
      const app = await initialize()
      const done = app.teardown('closed', 1000)
      const sent = frame.data.at(-1) as { id: number; method: string; params: unknown }
      expect(sent).toMatchObject({ method: 'ui/resource-teardown', params: { reason: 'closed' } })
      fromProxy({ jsonrpc: '2.0', id: sent.id, result: {} })
      await done
      expect(app.state).toBe('closed')
      request(9, 'ping')
      await flush()
      expect(response(9)).toBeUndefined()
    })

    it('stops after the timeout when the app does not answer', async () => {
      vi.useFakeTimers()
      try {
        const app = await (async () => {
          const h = host()
          notify('ui/notifications/sandbox-proxy-ready')
          request(1, 'ui/initialize', { appCapabilities: {} })
          await vi.runAllTimersAsync()
          notify('ui/notifications/initialized')
          return h
        })()
        const done = app.teardown('closed', 500)
        await vi.advanceTimersByTimeAsync(499)
        expect(app.state).not.toBe('closed')
        await vi.advanceTimersByTimeAsync(1)
        await done
        expect(app.state).toBe('closed')
      } finally {
        vi.useRealTimers()
      }
    })

    it('ends at once when the host stops before the answer', async () => {
      vi.useFakeTimers()
      try {
        const app = host()
        notify('ui/notifications/initialized')
        const ended = vi.fn()
        void app.teardown('closed').then(() => ended('first'))
        void app.teardown('closed again').then(() => ended('second'))
        app.dispose()
        await vi.advanceTimersByTimeAsync(0)
        expect(ended.mock.calls).toEqual([['first'], ['second']])
        expect(vi.getTimerCount()).toBe(0)
      } finally {
        vi.useRealTimers()
      }
    })

    it('stops at once when the app is not initialized', async () => {
      const app = host()
      await app.teardown('closed')
      expect(app.state).toBe('closed')
      expect(methods()).toEqual([])
    })
  })
})
