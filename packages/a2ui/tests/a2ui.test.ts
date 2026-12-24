import { describe, expect, it } from 'vitest'
import {
  A2UI_EVENT,
  A2UI_OPEN_URL,
  convertA2ui,
  createA2uiConverter,
  toA2uiAction,
} from '../src/index'

const V = 'v0.9.1'
const create = { version: V, createSurface: { surfaceId: 's', catalogId: 'basic' } }
const components = (...list: Record<string, unknown>[]) => ({
  version: V,
  updateComponents: { surfaceId: 's', components: list },
})
const specOf = (...messages: unknown[]) => {
  const out = convertA2ui([create, ...messages])
  return { spec: out.specs.s!, issues: out.issues }
}

describe('createA2uiConverter', () => {
  it('makes an empty spec with the root "root" for createSurface', () => {
    const converter = createA2uiConverter()
    const result = converter.push(create)
    expect(result).toMatchObject({ surfaceId: 's', issues: [] })
    expect(converter.spec('s')).toEqual({ root: 'root', elements: {}, state: {} })
    expect(result.ops.length).toBeGreaterThan(0)
  })

  it('gives patches that make the same spec when a client applies them', async () => {
    const { applyPatch, emptySpec } = await import('@ember-marquetry/core')
    const converter = createA2uiConverter()
    let doc: unknown = emptySpec()
    for (const message of [
      create,
      components({ id: 'root', component: 'Text', text: 'Hi' }),
      { version: V, updateDataModel: { surfaceId: 's', path: '/user', value: { name: 'Ada' } } },
    ]) {
      for (const op of converter.push(message).ops) doc = applyPatch(doc, op)
    }
    expect(doc).toEqual(converter.spec('s'))
  })

  it('reports a message for a surface that does not exist, and makes no patch', () => {
    const converter = createA2uiConverter()
    const result = converter.push(components({ id: 'root', component: 'Text', text: 'x' }))
    expect(result.ops).toEqual([])
    expect(result.issues[0]).toMatch(/surface "s"/)
  })

  it('reports a second createSurface for the same surface', () => {
    const converter = createA2uiConverter()
    converter.push(create)
    expect(converter.push(create).issues[0]).toMatch(/already exists/)
  })

  it('deletes a surface', () => {
    const converter = createA2uiConverter()
    converter.push(create)
    expect(converter.push({ version: V, deleteSurface: { surfaceId: 's' } })).toMatchObject({
      surfaceId: 's',
      deleted: true,
    })
    expect(converter.spec('s')).toBeUndefined()
  })

  it('reports a version that it does not know, and still converts', () => {
    const converter = createA2uiConverter()
    const result = converter.push({ ...create, version: 'v0.8' })
    expect(result.issues[0]).toMatch(/version/)
    expect(converter.spec('s')).toBeDefined()
  })

  it('reports a message with no known key', () => {
    expect(createA2uiConverter().push({ version: V, beginRendering: {} }).issues[0]).toMatch(
      /message/,
    )
  })
})

describe('components', () => {
  it('moves the properties of a component into props', () => {
    const { spec } = specOf(
      components({ id: 'root', component: 'Text', text: 'Hello', variant: 'h1', weight: 2 }),
    )
    expect(spec.elements.root).toEqual({
      type: 'Text',
      props: { text: 'Hello', variant: 'h1', weight: 2 },
    })
  })

  it('keeps a static list of children', () => {
    const { spec } = specOf(components({ id: 'root', component: 'Column', children: ['a', 'b'] }))
    expect(spec.elements.root).toEqual({ type: 'Column', props: {}, children: ['a', 'b'] })
  })

  it('converts a template to a repeat', () => {
    const { spec } = specOf(
      components(
        { id: 'root', component: 'List', children: { componentId: 'row', path: '/people' } },
        { id: 'row', component: 'Text', text: { path: 'name' } },
      ),
    )
    expect(spec.elements.root).toEqual({
      type: 'List',
      props: {},
      children: ['row'],
      repeat: { each: '/people' },
    })
    expect(spec.elements.row!.props).toEqual({ text: { $item: '/name' } })
  })

  it('reports a template with a relative path, because a nested repeat is not supported', () => {
    const { issues } = specOf(
      components({ id: 'root', component: 'List', children: { componentId: 'r', path: 'tags' } }),
    )
    expect(issues.join()).toMatch(/relative/)
  })

  it('converts the single child of a Card and of a Button', () => {
    const { spec } = specOf(
      components(
        { id: 'root', component: 'Card', child: 'b' },
        { id: 'b', component: 'Button', child: 'label', action: { event: { name: 'go' } } },
      ),
    )
    expect(spec.elements.root!.children).toEqual(['b'])
    expect(spec.elements.b!.children).toEqual(['label'])
  })

  it('converts tabs to a prop for the titles and children for the panels', () => {
    const { spec } = specOf(
      components({
        id: 'root',
        component: 'Tabs',
        tabs: [
          { title: 'One', child: 'p1' },
          { title: { path: '/t2' }, child: 'p2' },
        ],
      }),
    )
    expect(spec.elements.root).toEqual({
      type: 'Tabs',
      props: { tabs: [{ title: 'One' }, { title: { $state: '/t2' } }] },
      children: ['p1', 'p2'],
    })
  })

  it('converts the trigger and the content of a Modal to slots', () => {
    const { spec } = specOf(
      components({ id: 'root', component: 'Modal', trigger: 't', content: 'c' }),
    )
    expect(spec.elements.root).toEqual({
      type: 'Modal',
      props: {},
      slots: { trigger: ['t'], content: ['c'] },
    })
  })

  it('replaces a component that arrives again with the same id', () => {
    const { spec } = specOf(
      components({ id: 'root', component: 'Text', text: 'One' }),
      components({ id: 'root', component: 'Text', text: 'Two' }),
    )
    expect(spec.elements.root!.props).toEqual({ text: 'Two' })
  })

  it('reports a component with no id or no type, and continues', () => {
    const { spec, issues } = specOf(
      components({ component: 'Text', text: 'x' }, { id: 'root', component: 'Text', text: 'ok' }),
    )
    expect(issues).toHaveLength(1)
    expect(Object.keys(spec.elements)).toEqual(['root'])
  })

  it('refuses an id that can change a prototype', () => {
    const { spec, issues } = specOf(components({ id: '__proto__', component: 'Text', text: 'x' }))
    expect(issues).toHaveLength(1)
    expect(Object.keys(spec.elements)).toEqual([])
  })
})

describe('values', () => {
  it('converts an absolute binding to $state', () => {
    const { spec } = specOf(components({ id: 'root', component: 'Text', text: { path: '/a/b' } }))
    expect(spec.elements.root!.props).toEqual({ text: { $state: '/a/b' } })
  })

  it('binds the value of an input in two directions', () => {
    const { spec } = specOf(
      components(
        { id: 'root', component: 'TextField', label: 'Name', value: { path: '/name' } },
        { id: 'c', component: 'CheckBox', label: 'Done', value: { path: 'done' } },
      ),
    )
    expect(spec.elements.root!.props).toEqual({ label: 'Name', value: { $bind: '/name' } })
    expect(spec.elements.c!.props).toEqual({ label: 'Done', value: { $bindItem: '/done' } })
  })

  it('converts bindings inside lists and objects', () => {
    const { spec } = specOf(
      components({
        id: 'root',
        component: 'ChoicePicker',
        value: { path: '/picked' },
        options: [{ label: { path: '/l' }, value: 'a' }],
        accessibility: { label: { path: '/aria' } },
      }),
    )
    expect(spec.elements.root!.props).toEqual({
      value: { $bind: '/picked' },
      options: [{ label: { $state: '/l' }, value: 'a' }],
      accessibility: { label: { $state: '/aria' } },
    })
  })

  it('converts formatString to a template', () => {
    const { spec } = specOf(
      components({
        id: 'root',
        component: 'Text',
        text: { call: 'formatString', args: { value: 'Hi ${/user/name}, ${title} \\${x}' } },
      }),
    )
    expect(spec.elements.root!.props).toEqual({
      text: { $template: 'Hi ${/user/name}, ${$item/title} \\${x}' },
    })
  })

  it('reports a function that it cannot convert, and removes the prop', () => {
    const { spec, issues } = specOf(
      components({
        id: 'root',
        component: 'Text',
        text: { call: 'formatDate', args: { value: { path: '/d' }, format: 'yyyy' } },
        variant: 'body',
      }),
    )
    expect(spec.elements.root!.props).toEqual({ variant: 'body' })
    expect(issues.join()).toMatch(/formatDate/)
  })

  it('reports a formatString that calls a function inside it', () => {
    const { issues } = specOf(
      components({
        id: 'root',
        component: 'Text',
        text: { call: 'formatString', args: { value: 'At ${now()}' } },
      }),
    )
    expect(issues.join()).toMatch(/formatString/)
  })

  it('reports checks, and does not copy them', () => {
    const { spec, issues } = specOf(
      components({
        id: 'root',
        component: 'TextField',
        label: 'x',
        checks: [
          { condition: { call: 'required', args: { value: { path: '/x' } } }, message: 'Required' },
        ],
      }),
    )
    expect(spec.elements.root!.props).toEqual({ label: 'x' })
    expect(issues.join()).toMatch(/checks/)
  })
})

describe('actions', () => {
  it('converts a server event to the a2ui.event action', () => {
    const { spec } = specOf(
      components({
        id: 'root',
        component: 'Button',
        child: 'l',
        action: { event: { name: 'submit', context: { id: { path: '/id' }, n: 1 } } },
      }),
    )
    expect(spec.elements.root!.on).toEqual({
      action: {
        action: A2UI_EVENT,
        params: {
          name: 'submit',
          surfaceId: 's',
          sourceComponentId: 'root',
          context: { id: { $state: '/id' }, n: 1 },
        },
      },
    })
    expect(spec.elements.root!.props).toEqual({})
  })

  it('converts openUrl to the a2ui.openUrl action', () => {
    const { spec } = specOf(
      components({
        id: 'root',
        component: 'Button',
        child: 'l',
        action: { functionCall: { call: 'openUrl', args: { url: { path: '/url' } } } },
      }),
    )
    expect(spec.elements.root!.on).toEqual({
      action: { action: A2UI_OPEN_URL, params: { url: { $state: '/url' } } },
    })
  })

  it('reports an action that it cannot convert', () => {
    const { spec, issues } = specOf(
      components({
        id: 'root',
        component: 'Button',
        child: 'l',
        action: { functionCall: { call: 'launch', args: {} } },
      }),
    )
    expect(spec.elements.root!.on).toBeUndefined()
    expect(issues.join()).toMatch(/launch/)
  })

  it('makes the client message for an event', () => {
    const message = toA2uiAction(
      { name: 'submit', surfaceId: 's', sourceComponentId: 'root', context: { id: 7 } },
      new Date('2026-12-01T10:00:00.000Z'),
    )
    expect(message).toEqual({
      version: 'v0.9.1',
      action: {
        name: 'submit',
        surfaceId: 's',
        sourceComponentId: 'root',
        timestamp: '2026-12-01T10:00:00.000Z',
        context: { id: 7 },
      },
    })
  })
})

describe('updateDataModel', () => {
  const data = (path: string | undefined, value?: unknown) => ({
    version: V,
    updateDataModel: {
      surfaceId: 's',
      ...(path === undefined ? {} : { path }),
      ...(value === undefined ? {} : { value }),
    },
  })

  it('replaces the whole model when there is no path, or the path is "/"', () => {
    expect(specOf(data(undefined, { a: 1 })).spec.state).toEqual({ a: 1 })
    expect(specOf(data('/', { a: 1 }), data('/', { b: 2 })).spec.state).toEqual({ b: 2 })
  })

  it('sets a value at a path, and makes the parents', () => {
    expect(specOf(data('/user/name', 'Ada')).spec.state).toEqual({ user: { name: 'Ada' } })
  })

  it('removes the key when there is no value', () => {
    expect(specOf(data('/', { a: 1, b: 2 }), data('/a')).spec.state).toEqual({ b: 2 })
    expect(specOf(data('/none')).issues).toEqual([])
  })

  it('keeps the length of a list when it removes an item', () => {
    expect(specOf(data('/', { l: [1, 2, 3] }), data('/l/1')).spec.state).toEqual({
      l: [1, null, 3],
    })
  })

  it('empties the model when it removes the root', () => {
    expect(specOf(data('/', { a: 1 }), data('/')).spec.state).toEqual({})
  })

  it('reports a whole model that is not an object', () => {
    const { spec, issues } = specOf(data('/', [1, 2]))
    expect(spec.state).toEqual({})
    expect(issues.join()).toMatch(/object/)
  })
})

describe('convertA2ui', () => {
  it('reads JSONL text', () => {
    const text = [create, components({ id: 'root', component: 'Text', text: 'Hi' })]
      .map(m => JSON.stringify(m))
      .join('\n')
    const out = convertA2ui(text + '\nnot json\n')
    expect(out.specs.s!.elements.root).toEqual({ type: 'Text', props: { text: 'Hi' } })
    expect(out.issues).toHaveLength(1)
  })
})

describe('values that the converter does not apply', () => {
  it('reports theme and sendDataModel on createSurface', () => {
    const converter = createA2uiConverter()
    const result = converter.push({
      version: V,
      createSurface: {
        surfaceId: 's',
        catalogId: 'basic',
        theme: { primaryColor: '#ff0000' },
        sendDataModel: true,
      },
    })
    expect(result.issues).toEqual([
      'createSurface: "theme" is not applied',
      'createSurface: "sendDataModel" is not applied',
    ])
    expect(converter.spec('s')).toEqual({ root: 'root', elements: {}, state: {} })
  })

  it('reports a child id that is not valid', () => {
    const { spec, issues } = specOf(
      components({ id: 'root', component: 'Column', children: ['a', 7, ''] }),
    )
    expect(spec.elements.root!.children).toEqual(['a'])
    expect(issues).toEqual([
      'root: the child 7 is not a component id',
      'root: the child "" is not a component id',
    ])
  })

  it('reports a tab that is not an object, or that has no child id', () => {
    const { spec, issues } = specOf(
      components({
        id: 'root',
        component: 'Tabs',
        tabs: [{ title: 'One', child: 'a' }, 'bad', { title: 'Two' }],
      }),
    )
    expect(spec.elements.root!.children).toEqual(['a'])
    expect(issues).toEqual(['root: the tab 1 is not an object', 'root: the tab 2 has no child id'])
  })
})

describe('the converter does not stop or drop silently', () => {
  it('reports a data model patch that does not apply, and continues', () => {
    const out = convertA2ui([
      create,
      { version: V, updateDataModel: { surfaceId: 's', path: '/items', value: [] } },
      { version: V, updateDataModel: { surfaceId: 's', path: '/items/3', value: 'x' } },
      { version: V, updateDataModel: { surfaceId: 's', path: '/name', value: 'Ada' } },
    ])
    expect(out.issues).toHaveLength(1)
    expect(out.issues[0]).toMatch(/\/items\/3/)
    expect(out.specs.s!.state).toEqual({ items: [], name: 'Ada' })
  })

  it('reports children with no path, and a child, trigger or content that is not an id', () => {
    const { issues } = specOf(
      components(
        { id: 'root', component: 'List', children: { componentId: 'row' } },
        { id: 'b', component: 'Button', child: 5 },
        { id: 'm', component: 'Modal', trigger: 7, content: 'c' },
        { id: 't', component: 'Tabs', tabs: 'one' },
      ),
    )
    expect(issues).toEqual([
      'root: "children" is not a list of ids or a template',
      'b: the child 5 is not a component id',
      'm: the trigger 7 is not a component id',
      't: "tabs" is not a list',
    ])
  })
})

describe('input that is not valid', () => {
  it('reports a data path that is not a JSON pointer, and makes no patch', () => {
    const { spec, issues } = specOf({
      version: V,
      updateDataModel: { surfaceId: 's', path: 'name', value: 'Ada' },
    })
    expect(spec.state).toEqual({})
    expect(issues).toEqual(['"name" is not a JSON pointer'])
  })

  it('reports a component that is not an object, and continues', () => {
    const { spec, issues } = specOf(components('text' as never, { id: 'a', component: 'Text' }))
    expect(issues).toEqual(['A component is not an object: "text"'])
    expect(Object.keys(spec.elements)).toEqual(['a'])
  })

  it('reports a function that is not formatString', () => {
    const { issues } = specOf(
      components({ id: 'a', component: 'Text', text: { call: 'now', args: {} } }),
    )
    expect(issues).toEqual(['a.text: the function "now" is not supported'])
  })
})

describe('convertA2ui with an input that is not a list', () => {
  const convert = (input: unknown) => () => convertA2ui(input as never)
  const spread = 'Spread syntax requires ...iterable[Symbol.iterator] to be a function'

  it('throws the TypeError of a spread, with the message of the spread', () => {
    expect(convert(5)).toThrow(new TypeError(spread))
    expect(convert(true)).toThrow(new TypeError(spread))
    expect(convert({ length: 1, 0: {} })).toThrow(new TypeError(spread))
    expect(convert(undefined)).toThrow(
      new TypeError('input is not iterable (cannot read property undefined)'),
    )
    expect(convert(null)).toThrow(
      new TypeError('input is not iterable (cannot read property null)'),
    )
  })

  it('reads the iterator of a list one time, and accepts any iterable', () => {
    let reads = 0
    const iterable = {
      get [Symbol.iterator]() {
        reads += 1
        return function* () {
          yield { version: 'v0.9.1', createSurface: { surfaceId: 's', catalogId: 'c' } }
        }
      },
    }
    expect(Object.keys(convertA2ui(iterable as never).specs)).toEqual(['s'])
    expect(reads).toBe(1)
  })
})

describe('a value that the converter leaves out', () => {
  const action = (value: unknown) =>
    specOf(components({ id: 'root', component: 'Button', action: value }))
  const root = (component: Record<string, unknown>) =>
    specOf(components({ id: 'root', component: 'Card', ...component }))
  const call = { call: 'formatDate', args: {} }

  it('makes no openUrl action when it cannot convert the URL', () => {
    const { spec, issues } = action({ functionCall: { call: 'openUrl', args: { url: call } } })
    expect(spec.elements.root!.on).toBeUndefined()
    expect(issues).toEqual(['root.action.url: the function "formatDate" is not supported'])
  })

  it('makes an event with no context when it cannot convert the context', () => {
    const { spec, issues } = action({ event: { name: 'go', context: call } })
    expect(spec.elements.root!.on!.action).toEqual({
      action: A2UI_EVENT,
      params: { name: 'go', surfaceId: 's', sourceComponentId: 'root' },
    })
    expect(issues).toEqual(['root.action.context: the function "formatDate" is not supported'])
  })

  it('makes a tab with no title when it cannot convert the title', () => {
    const { spec, issues } = root({ tabs: [{ title: call, child: 'a' }] })
    expect(spec.elements.root!.props).toStrictEqual({ tabs: [{}] })
    expect(issues).toEqual(['root.tabs[0].title: the function "formatDate" is not supported'])
  })

  it('reports a context of an event that is not an object', () => {
    const { spec, issues } = action({ event: { name: 'go', context: 'x' } })
    expect(spec.elements.root!.on!.action).toMatchObject({ params: { name: 'go' } })
    expect(issues).toEqual(['root: the context "x" of the action is not an object'])
  })

  it('reports a child next to a list or a template of children', () => {
    const list = root({ children: ['a'], child: 'b' })
    expect(list.spec.elements.root!.children).toEqual(['a'])
    expect(list.issues).toEqual(['root: "child" is not applied, because "children" is there'])
    const template = root({ children: { componentId: 'r', path: '/l' }, child: 'b' })
    expect(template.spec.elements.root!.children).toEqual(['r'])
    expect(template.issues).toEqual(['root: "child" is not applied, because "children" is there'])
  })

  it('reports children that are not valid, also when there is a child', () => {
    const { spec, issues } = root({ children: 5, child: 'b' })
    expect(spec.elements.root!.children).toEqual(['b'])
    expect(issues).toEqual(['root: "children" is not a list of ids or a template'])
  })

  it('reports children that the panels of the tabs replace', () => {
    const { spec, issues } = root({ children: ['a'], tabs: [{ title: 'T', child: 'p' }] })
    expect(spec.elements.root!.children).toEqual(['p'])
    expect(issues).toEqual(['root: the children are not applied, because "tabs" is there'])
  })

  it('reports each other kind in one message', () => {
    const converter = createA2uiConverter()
    const { issues } = converter.push({ ...create, updateDataModel: { surfaceId: 's', value: {} } })
    expect(issues).toEqual([
      '"updateDataModel" is not applied: the message has "createSurface" too',
    ])
  })

  it('reports a key that a message of its kind does not use', () => {
    const converter = createA2uiConverter()
    converter.push(create)
    const issuesOf = (kind: string, body: object) =>
      converter.push({ version: V, [kind]: { surfaceId: 's', ...body } }).issues
    expect(issuesOf('updateDataModel', { path: '/a', value: 1, contents: [] })).toEqual([
      'updateDataModel: "contents" is not applied',
    ])
    expect(issuesOf('updateComponents', { components: [], root: 'a' })).toEqual([
      'updateComponents: "root" is not applied',
    ])
    expect(issuesOf('deleteSurface', { reason: 'x' })).toEqual([
      'deleteSurface: "reason" is not applied',
    ])
  })

  it('reports a key that can change a prototype', () => {
    const { spec, issues } = specOf(
      components(
        JSON.parse(
          '{"id":"root","component":"Text","__proto__":{"text":"a"},"o":{"__proto__":{"b":1},"c":2}}',
        ),
      ),
    )
    const props = spec.elements.root!.props!
    expect(Object.getPrototypeOf(props)).toBe(Object.prototype)
    expect(Object.getPrototypeOf(props.o)).toBe(Object.prototype)
    expect(props).toEqual({ o: { c: 2 } })
    expect(issues).toEqual([
      'root.__proto__: this key is not permitted',
      'root.o.__proto__: this key is not permitted',
    ])
  })
})
