import { beforeEach, describe, expect, it } from 'vitest'
import { runSandboxProxy } from '../src/index'
import { FakeDocument, FakeMeta, FakeWindow } from './fakes'

const HOST = 'https://host.test'
const ready = { jsonrpc: '2.0', method: 'ui/notifications/sandbox-proxy-ready', params: {} }
const resource = (params: Record<string, unknown>) => ({
  jsonrpc: '2.0',
  method: 'ui/notifications/sandbox-resource-ready',
  params,
})

let win: FakeWindow
let parent: FakeWindow
let doc: FakeDocument

beforeEach(() => {
  win = new FakeWindow()
  parent = new FakeWindow()
  win.parent = parent
  win.top = parent
  doc = new FakeDocument()
})

const start = (hostOrigins = [HOST]) =>
  runSandboxProxy({ hostOrigins }, { window: win as never, document: doc as never })

describe('runSandboxProxy', () => {
  it('refuses to run in a top-level window', () => {
    win.parent = win
    win.top = win
    expect(() => start()).toThrow(/frame/)
  })

  it('refuses a list of host origins that is empty or not valid', () => {
    expect(() => start([])).toThrow(/host origin/)
    expect(() => start(['*'])).toThrow(/host origin/)
    expect(() => start(['https://host.test/path'])).toThrow(/host origin/)
  })

  it('tells each permitted host origin that it is ready', () => {
    start([HOST, 'https://other.test'])
    expect(parent.posted).toEqual([
      { data: ready, targetOrigin: HOST },
      { data: ready, targetOrigin: 'https://other.test' },
    ])
  })

  it('makes the app frame with an opaque origin, the CSP and the approved permissions', () => {
    start()
    parent.posted.length = 0
    win.receive(
      resource({
        html: '<!doctype html><p>app</p>',
        csp: { connectDomains: ['https://api.test', "'unsafe-eval'"] },
        permissions: { camera: {}, clipboardWrite: {} },
      }),
      HOST,
      parent,
    )
    const [frame] = doc.frames
    expect(frame!.getAttribute('sandbox')).toBe('allow-scripts')
    expect(frame!.getAttribute('allow')).toBe('camera; clipboard-write')
    expect(frame!.srcdoc).toMatch(
      /^<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none';/,
    )
    expect(frame!.srcdoc).toContain('connect-src https://api.test;')
    expect(frame!.srcdoc).not.toContain('unsafe-eval')
    expect(frame!.srcdoc).toContain('<p>app</p>')
  })

  it('accepts only the sandbox flags that it knows, and never allow-same-origin', () => {
    start()
    win.receive(
      resource({
        html: '',
        sandbox: 'allow-forms allow-same-origin allow-top-navigation allow-popups',
      }),
      HOST,
      parent,
    )
    expect(doc.frames[0]!.getAttribute('sandbox')).toBe('allow-scripts allow-forms allow-popups')
  })

  it('makes the frame one time only', () => {
    start()
    win.receive(resource({ html: 'a' }), HOST, parent)
    win.receive(resource({ html: 'b' }), HOST, parent)
    expect(doc.frames).toHaveLength(1)
    expect(doc.frames[0]!.srcdoc).toContain('a')
  })

  it('drops a message from an origin that is not permitted, or from another window', () => {
    start()
    win.receive(resource({ html: 'x' }), 'https://evil.test', parent)
    win.receive(resource({ html: 'x' }), HOST, new FakeWindow())
    expect(doc.frames).toHaveLength(0)
  })

  it('sends messages from the host to the app, and from the app to the host origin', () => {
    start()
    win.receive(resource({ html: 'x' }), HOST, parent)
    const app = doc.frames[0]!.contentWindow
    parent.posted.length = 0

    const toApp = {
      jsonrpc: '2.0',
      method: 'ui/notifications/tool-input',
      params: { arguments: {} },
    }
    win.receive(toApp, HOST, parent)
    expect(app.posted).toEqual([{ data: toApp, targetOrigin: '*' }])

    const toHost = { jsonrpc: '2.0', id: 1, method: 'ui/initialize', params: {} }
    win.receive(toHost, 'null', app)
    expect(parent.posted).toEqual([{ data: toHost, targetOrigin: HOST }])
  })

  it('drops sandbox messages from the app, so the app cannot act as the proxy', () => {
    start()
    win.receive(resource({ html: 'x' }), HOST, parent)
    const app = doc.frames[0]!.contentWindow
    parent.posted.length = 0
    win.receive(ready, 'null', app)
    win.receive(resource({ html: 'y' }), 'null', app)
    expect(parent.posted).toEqual([])
    expect(doc.frames).toHaveLength(1)
  })

  it('sends a message to the app only from the origin that sent the resource', () => {
    start([HOST, 'https://other.test'])
    win.receive(resource({ html: 'x' }), HOST, parent)
    const app = doc.frames[0]!.contentWindow
    const message = { jsonrpc: '2.0', id: 4, result: {} }
    win.receive(message, 'https://other.test', parent)
    win.receive(resource({ html: 'y' }), HOST, parent)
    win.receive({ jsonrpc: '2.0', method: 'ui/notifications/sandbox-other' }, HOST, parent)
    expect(app.posted).toEqual([])
    win.receive(message, HOST, parent)
    expect(app.data).toEqual([message])
  })

  it('drops messages before the frame exists, and messages that are not JSON-RPC', () => {
    start()
    win.receive({ jsonrpc: '2.0', method: 'ui/notifications/tool-input' }, HOST, parent)
    win.receive(resource({ html: 'x' }), HOST, parent)
    const app = doc.frames[0]!.contentWindow
    win.receive('hello', HOST, parent)
    win.receive({ method: 'x' }, HOST, parent)
    expect(app.posted).toEqual([])
  })

  // The app frame inherits the CSP of this page. A `frame-src` here also limits where the app
  // frame can go: a new document in the frame has no CSP of its own.
  it('gives this page a frame-src with only the approved frame domains, before the app frame', () => {
    start()
    win.receive(resource({ html: 'x' }), HOST, parent)
    const [meta, frame] = doc.added
    expect(meta).toBeInstanceOf(FakeMeta)
    expect(meta).toMatchObject({
      httpEquiv: 'Content-Security-Policy',
      content: "frame-src 'none'",
    })
    expect(frame).toBe(doc.frames[0])

    doc = new FakeDocument()
    win = new FakeWindow()
    win.parent = parent
    win.top = parent
    start()
    win.receive(
      resource({ html: 'x', csp: { frameDomains: ['https://video.test', "'self'"] } }),
      HOST,
      parent,
    )
    expect(doc.added[0]).toMatchObject({ content: 'frame-src https://video.test' })
  })

  it('stops the bridge when the app frame loads a second document', () => {
    start()
    win.receive(resource({ html: 'x' }), HOST, parent)
    const frame = doc.frames[0]!
    const app = frame.contentWindow
    frame.load()
    parent.posted.length = 0
    const request = { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'pay' } }
    win.receive(request, 'null', app)
    expect(parent.posted).toEqual([{ data: request, targetOrigin: HOST }])

    // The app went to another page: that page has no CSP, so it gets no bridge.
    frame.load()
    parent.posted.length = 0
    win.receive(request, 'null', app)
    win.receive({ jsonrpc: '2.0', method: 'ui/notifications/tool-input' }, HOST, parent)
    expect(parent.posted).toEqual([])
    expect(app.posted).toEqual([])
  })

  it('stops when the host calls the returned function', () => {
    const stop = start()
    stop()
    win.receive(resource({ html: 'x' }), HOST, parent)
    expect(doc.frames).toHaveLength(0)
  })
})
