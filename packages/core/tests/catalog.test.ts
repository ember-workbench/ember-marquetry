import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { compileSpec, defineCatalog, mergeCatalogs, type Spec } from '../src/index'

/** The shape of `catalog.jsonSchema()` that these tests read. */
interface SpecSchema {
  type: string
  required: string[]
  properties: {
    elements: {
      additionalProperties: {
        anyOf: {
          properties: {
            type: { const: string }
            props: { title?: string; properties: Record<string, unknown> }
            children?: unknown
            slots: { properties: Record<string, unknown> }
          }
        }[]
      }
    }
  }
}

const catalog = defineCatalog({
  components: {
    Text: {
      description: 'A line of text.',
      props: z.strictObject({ text: z.string(), size: z.enum(['sm', 'md', 'lg']).optional() }),
    },
    Stack: {
      description: 'Children in a column or a row.',
      props: z.strictObject({ gap: z.number().optional(), wrap: z.boolean().optional() }),
      children: true,
    },
    Page: {
      description: 'A page with a header and a body.',
      props: z.strictObject({ title: z.string() }),
      slots: ['header', 'body'],
    },
    Button: {
      description: 'A button.',
      props: z.strictObject({ label: z.string() }),
      events: ['press'],
    },
  },
  actions: {
    saveUser: {
      description: 'Saves the user.',
      params: z.strictObject({ id: z.string() }),
      confirm: true,
    },
    refresh: { description: 'Loads the data again.' },
  },
})

const spec = (elements: Spec['elements'], root: string | null = 'root', state = {}): Spec => ({
  root,
  elements,
  state,
})

describe('defineCatalog', () => {
  it('lists its components and actions', () => {
    expect(Object.keys(catalog.components)).toEqual(['Text', 'Stack', 'Page', 'Button'])
    expect(Object.keys(catalog.actions)).toEqual(['saveUser', 'refresh'])
  })

  it('refuses an action name in the reserved state namespace', () => {
    expect(() =>
      defineCatalog({ components: {}, actions: { 'state.set': { description: 'x' } } }),
    ).toThrow(/reserved/)
  })
})

describe('catalog.validate', () => {
  it('accepts a valid spec', () => {
    const issues = catalog.validate(
      spec({
        root: { type: 'Stack', props: { gap: 2 }, children: ['t'] },
        t: { type: 'Text', props: { text: 'Hi' } },
      }),
    )
    expect(issues).toEqual([])
  })

  it('reports a spec with no root', () => {
    expect(catalog.validate(spec({}, null))).toMatchObject([{ code: 'no-root' }])
    expect(catalog.validate(spec({}, 'gone'))).toMatchObject([{ code: 'no-root' }])
  })

  it('reports a type that the catalog does not have', () => {
    const issues = catalog.validate(spec({ root: { type: 'Script', props: {} } }))
    expect(issues).toMatchObject([{ code: 'unknown-type', elementId: 'root' }])
  })

  it('reports props that the schema refuses, with the path of each one', () => {
    const issues = catalog.validate(spec({ root: { type: 'Text', props: { text: 3 } } }))
    expect(issues).toMatchObject([{ code: 'invalid-props', elementId: 'root', path: ['text'] }])
  })

  it('validates props after it resolves expressions against the state', () => {
    const el = { type: 'Text', props: { text: { $state: '/name' } } }
    expect(catalog.validate(spec({ root: el }, 'root', { name: 'Ada' }))).toEqual([])
    expect(catalog.validate(spec({ root: el }, 'root', { name: 7 }))).toMatchObject([
      { code: 'invalid-props' },
    ])
  })

  it('does not check the props of an element inside a repeat with no items', () => {
    const issues = catalog.validate(
      spec(
        {
          root: { type: 'Stack', children: ['row'], repeat: { each: '/rows' } },
          row: { type: 'Text', props: { text: { $item: '/label' } } },
        },
        'root',
        { rows: [] },
      ),
    )
    expect(issues).toEqual([])
  })

  it('checks the props of an element inside a repeat against the first item', () => {
    const issues = catalog.validate(
      spec(
        {
          root: { type: 'Stack', children: ['row'], repeat: { each: '/rows' } },
          row: { type: 'Text', props: { text: { $item: '/label' } } },
        },
        'root',
        { rows: [{ label: 5 }] },
      ),
    )
    expect(issues).toMatchObject([{ code: 'invalid-props', elementId: 'row' }])
  })

  it('reports a child that does not exist', () => {
    const issues = catalog.validate(spec({ root: { type: 'Stack', children: ['gone'] } }))
    expect(issues).toMatchObject([
      { code: 'missing-child', elementId: 'root', path: ['children', 0] },
    ])
  })

  it('reports a child with the name of an inherited property', () => {
    for (const id of ['__proto__', 'constructor']) {
      const bad = spec({ root: { type: 'Stack', children: [id] } })
      expect(catalog.validate(bad)).toMatchObject([{ code: 'missing-child', elementId: 'root' }])
      expect(catalog.repair(bad).spec.elements.root!.children).toEqual([])
      expect(catalog.validate(spec({}, id))).toMatchObject([{ code: 'no-root' }])
    }
  })

  it('keeps the prop __proto__ as a key in a repair, and does not set a prototype', () => {
    const loose = defineCatalog({
      components: { Text: { description: 'x', props: z.looseObject({ size: z.number() }) } },
    })
    const props = JSON.parse('{"size":"5","__proto__":{"text":"x"}}') as Record<string, unknown>
    const fixed = loose.repair(spec({ root: { type: 'Text', props } })).spec.elements.root!.props!
    expect(fixed.size).toBe(5)
    expect(Object.getPrototypeOf(fixed)).toBe(Object.prototype)
    expect(Object.keys(fixed)).toEqual(['size', '__proto__'])
  })

  it('does not report a child that does not exist while the stream is open', () => {
    const issues = catalog.validate(spec({ root: { type: 'Stack', children: ['gone'] } }), {
      partial: true,
    })
    expect(issues).toEqual([])
  })

  it('reports children on a component that accepts none', () => {
    const issues = catalog.validate(
      spec({
        root: { type: 'Text', props: { text: 'a' }, children: ['t'] },
        t: { type: 'Text', props: { text: 'b' } },
      }),
    )
    expect(issues).toMatchObject([{ code: 'children-not-allowed', elementId: 'root' }])
  })

  it('reports a slot that the component does not have', () => {
    const issues = catalog.validate(
      spec({
        root: { type: 'Page', props: { title: 'T' }, slots: { header: ['t'], aside: ['t'] } },
        t: { type: 'Text', props: { text: 'b' } },
      }),
    )
    expect(issues).toMatchObject([
      { code: 'unknown-slot', elementId: 'root', path: ['slots', 'aside'] },
    ])
  })

  it('reports a cycle', () => {
    const issues = catalog.validate(
      spec({ root: { type: 'Stack', children: ['a'] }, a: { type: 'Stack', children: ['root'] } }),
    )
    expect(issues.map(i => i.code)).toContain('cycle')
  })

  it('reports an event that the component does not have', () => {
    const issues = catalog.validate(
      spec({
        root: { type: 'Button', props: { label: 'x' }, on: { hover: { action: 'refresh' } } },
      }),
    )
    expect(issues).toMatchObject([{ code: 'unknown-event', path: ['on', 'hover'] }])
  })

  it('reports an action that the catalog does not have', () => {
    const issues = catalog.validate(
      spec({
        root: { type: 'Button', props: { label: 'x' }, on: { press: { action: 'deleteAll' } } },
      }),
    )
    expect(issues).toMatchObject([{ code: 'unknown-action', path: ['on', 'press'] }])
  })

  it('accepts catalog actions, state actions and a list of actions', () => {
    const issues = catalog.validate(
      spec({
        root: {
          type: 'Button',
          props: { label: 'x' },
          on: {
            press: [
              { action: 'state.set', params: { path: '/saved', value: true } },
              { action: 'saveUser', params: { id: { $state: '/id' } } },
            ],
          },
        },
      }),
    )
    expect(issues).toEqual([])
  })

  it('does not report elements that the root cannot reach as errors of the tree', () => {
    const issues = catalog.validate(
      spec({
        root: { type: 'Text', props: { text: 'a' } },
        orphan: { type: 'Stack', children: ['gone'] },
      }),
    )
    expect(issues).toEqual([])
  })
})

describe('catalog.validateProps and validateAction', () => {
  it('returns the output of the schema', () => {
    expect(catalog.validateProps('Text', { text: 'a' })).toEqual({ ok: true, props: { text: 'a' } })
    expect(catalog.validateProps('Text', {})).toMatchObject({
      ok: false,
      issues: [{ path: ['text'] }],
    })
    expect(catalog.validateProps('Nope', {})).toMatchObject({
      ok: false,
      issues: [{ code: 'unknown-type' }],
    })
  })

  it('validates the params of an action', () => {
    expect(catalog.validateAction('saveUser', { id: '1' })).toMatchObject({ ok: true })
    expect(catalog.validateAction('saveUser', {})).toMatchObject({ ok: false })
    expect(catalog.validateAction('refresh', undefined)).toMatchObject({ ok: true })
    expect(catalog.validateAction('nope', {})).toMatchObject({
      ok: false,
      issues: [{ code: 'unknown-action' }],
    })
  })
})

describe('catalog.repair', () => {
  it('returns the same spec when nothing is wrong', () => {
    const s = spec({ root: { type: 'Text', props: { text: 'a' } } })
    const out = catalog.repair(s)
    expect(out.spec).toBe(s)
    expect(out.repairs).toEqual([])
    expect(out.issues).toEqual([])
  })

  it('removes props that the schema does not know', () => {
    const out = catalog.repair(
      spec({ root: { type: 'Text', props: { text: 'a', colour: 'red' } } }),
    )
    expect(out.spec.elements.root.props).toEqual({ text: 'a' })
    expect(out.repairs).toMatchObject([{ kind: 'removed-prop', elementId: 'root', prop: 'colour' }])
    expect(out.issues).toEqual([])
  })

  it('coerces simple types', () => {
    const out = catalog.repair(
      spec({
        root: { type: 'Stack', props: { gap: '4', wrap: 'true' }, children: ['t'] },
        t: { type: 'Text', props: { text: 12 } },
      }),
    )
    expect(out.spec.elements.root.props).toEqual({ gap: 4, wrap: true })
    expect(out.spec.elements.t.props).toEqual({ text: '12' })
    expect(out.repairs.map(r => r.kind)).toEqual(['coerced-prop', 'coerced-prop', 'coerced-prop'])
  })

  it('removes an optional prop that stays invalid', () => {
    const out = catalog.repair(spec({ root: { type: 'Text', props: { text: 'a', size: 'huge' } } }))
    expect(out.spec.elements.root.props).toEqual({ text: 'a' })
    expect(out.issues).toEqual([])
  })

  it('keeps an element that it cannot repair, and reports it', () => {
    const out = catalog.repair(spec({ root: { type: 'Text', props: { size: 'sm' } } }))
    expect(out.issues).toMatchObject([{ code: 'invalid-props', elementId: 'root', path: ['text'] }])
  })

  it('does not change a prop that is an expression', () => {
    const el = { type: 'Text', props: { text: { $state: '/n' } } }
    const out = catalog.repair(spec({ root: el }, 'root', { n: 5 }))
    expect(out.spec.elements.root.props).toEqual({ text: { $state: '/n' } })
    expect(out.issues).toMatchObject([{ code: 'invalid-props' }])
  })

  it('removes children that do not exist, and children that make a cycle', () => {
    const out = catalog.repair(
      spec({
        root: { type: 'Stack', children: ['a', 'gone'] },
        a: { type: 'Stack', children: ['root'] },
      }),
    )
    expect(out.spec.elements.root.children).toEqual(['a'])
    expect(out.spec.elements.a.children).toEqual([])
    expect(out.repairs.map(r => r.kind).sort()).toEqual(['removed-child', 'removed-child'])
    expect(out.issues).toEqual([])
  })

  it('removes events and actions that the catalog does not have', () => {
    const out = catalog.repair(
      spec({
        root: {
          type: 'Button',
          props: { label: 'x' },
          on: {
            hover: { action: 'refresh' },
            press: [{ action: 'deleteAll' }, { action: 'refresh' }],
          },
        },
      }),
    )
    expect(out.spec.elements.root.on).toEqual({ press: [{ action: 'refresh' }] })
    expect(out.issues).toEqual([])
  })

  it('removes the children of a component that accepts none', () => {
    const out = catalog.repair(
      spec({
        root: { type: 'Text', props: { text: 'a' }, children: ['a', 'b'] },
        a: { type: 'Text', props: { text: 'a' } },
        b: { type: 'Text', props: { text: 'b' } },
      }),
    )
    expect(out.spec.elements.root.children).toEqual([])
    expect(out.repairs).toEqual([
      { kind: 'removed-child', elementId: 'root', child: 'a' },
      { kind: 'removed-child', elementId: 'root', child: 'b' },
    ])
  })

  it('removes a slot that the component does not have, and keeps the others', () => {
    const out = catalog.repair(
      spec({
        root: { type: 'Page', props: { title: 'x' }, slots: { body: ['a'], footer: ['a'] } },
        a: { type: 'Text', props: { text: 'a' } },
      }),
    )
    expect(out.spec.elements.root.slots).toEqual({ body: ['a'] })
    expect(out.repairs).toEqual([{ kind: 'removed-slot', elementId: 'root', slot: 'footer' }])
  })

  it('removes the ids of a slot that do not exist, and a slot that is not a list', () => {
    const out = catalog.repair(
      spec({
        root: {
          type: 'Page',
          props: { title: 'x' },
          slots: { body: ['a', 'gone'], header: 'a' as unknown as string[] },
        },
        a: { type: 'Text', props: { text: 'a' } },
      }),
    )
    expect(out.spec.elements.root.slots).toEqual({ body: ['a'], header: [] })
    expect(out.repairs).toEqual([{ kind: 'removed-child', elementId: 'root', child: 'gone' }])
  })

  it('keeps a child that has not arrived while the stream is open', () => {
    const s = spec({ root: { type: 'Stack', children: ['later'] } })
    const out = catalog.repair(s, { partial: true })
    expect(out.spec).toBe(s)
    expect(out.repairs).toEqual([])
  })

  it('keeps the other actions of an event after it removes one', () => {
    const out = catalog.repair(
      spec({
        root: {
          type: 'Button',
          props: { label: 'x' },
          on: { press: [{ action: 'deleteAll' }, { action: 'refresh' }] },
        },
      }),
    )
    expect(out.spec.elements.root.on).toEqual({ press: [{ action: 'refresh' }] })
    expect(out.repairs).toEqual([
      { kind: 'removed-action', elementId: 'root', event: 'press', action: 'deleteAll' },
    ])
  })

  it('drops an event when no action of it stays', () => {
    const out = catalog.repair(
      spec({
        root: { type: 'Button', props: { label: 'x' }, on: { press: { action: 'nope' } } },
      }),
    )
    expect(out.spec.elements.root.on).toStrictEqual({})
    expect(out.repairs).toEqual([
      { kind: 'removed-action', elementId: 'root', event: 'press', action: 'nope' },
    ])
  })

  it('keeps an event that is a single known call', () => {
    const s = spec({
      root: { type: 'Button', props: { label: 'x' }, on: { press: { action: 'refresh' } } },
    })
    expect(catalog.repair(s).spec).toBe(s)
  })

  it('does not change the input', () => {
    const s = spec({ root: { type: 'Text', props: { text: 'a', colour: 'red' } } })
    catalog.repair(s)
    expect(s.elements.root.props).toEqual({ text: 'a', colour: 'red' })
  })
})

describe('catalog.repairProps', () => {
  const withDefault = defineCatalog({
    components: {
      Text: {
        description: 'x',
        props: z.strictObject({ text: z.string(), size: z.string().default('md') }),
      },
    },
  })

  it('returns the output of the schema, with its defaults', () => {
    expect(withDefault.repairProps('Text', { text: 'a' })).toEqual({
      props: { text: 'a', size: 'md' },
      repairs: [],
      issues: [],
    })
  })

  it('returns the output of the schema after a repair', () => {
    const out = withDefault.repairProps('Text', { text: 5, colour: 'red' })
    expect(out.props).toEqual({ text: '5', size: 'md' })
    expect(out.repairs.map(r => r.kind)).toEqual(['coerced-prop', 'removed-prop'])
    expect(out.issues).toEqual([])
  })

  it('returns the input props when issues stay', () => {
    const out = withDefault.repairProps('Text', { size: 'lg' })
    expect(out.props).toEqual({ size: 'lg' })
    expect(out.issues).toHaveLength(1)
  })
})

describe('catalog.pick and mergeCatalogs', () => {
  it('picks a subset of the components, and keeps the actions', () => {
    const small = catalog.pick(['Text'])
    expect(Object.keys(small.components)).toEqual(['Text'])
    expect(Object.keys(small.actions)).toEqual(['saveUser', 'refresh'])
    // @ts-expect-error the types refuse a name that the catalog does not have
    expect(() => catalog.pick(['Nope'])).toThrow(/Nope/)
  })

  it('merges catalogs, and the last one wins', () => {
    const extra = defineCatalog({
      components: {
        Text: { description: 'Mine.', props: z.object({}) },
        Badge: { description: 'A badge.', props: z.object({}) },
      },
    })
    const merged = mergeCatalogs(catalog, extra)
    expect(Object.keys(merged.components)).toEqual(['Text', 'Stack', 'Page', 'Button', 'Badge'])
    expect(merged.components.Text.description).toBe('Mine.')
    expect(Object.keys(merged.actions)).toEqual(['saveUser', 'refresh'])
  })
})

describe('catalog.jsonSchema', () => {
  it('describes a spec whose elements are limited to the catalog', () => {
    const schema = catalog.jsonSchema() as unknown as SpecSchema
    expect(schema.type).toBe('object')
    expect(schema.required).toEqual(['root', 'elements'])
    const variants = schema.properties.elements.additionalProperties.anyOf
    expect(variants.map(v => v.properties.type.const)).toEqual(['Text', 'Stack', 'Page', 'Button'])
    const text = variants[0]
    expect(text.properties.props.properties.text).toMatchObject({ type: 'string' })
    expect(text.properties.children).toBeUndefined()
    expect(variants[1].properties.children).toMatchObject({ type: 'array' })
    expect(Object.keys(variants[2].properties.slots.properties)).toEqual(['header', 'body'])
  })

  it('uses the jsonSchema of a component definition before the one from the schema', () => {
    const c = defineCatalog({
      components: {
        Text: {
          description: 'x',
          props: z.object({}),
          jsonSchema: { type: 'object', title: 'Mine' },
        },
      },
    })
    const schema = c.jsonSchema() as unknown as SpecSchema
    expect(schema.properties.elements.additionalProperties.anyOf[0].properties.props.title).toBe(
      'Mine',
    )
  })
})

describe('catalog.prompt', () => {
  const prompt = catalog.prompt({ rules: ['Use at most 20 elements.'] })

  it('explains the stream format', () => {
    expect(prompt).toContain('RFC 6902')
    expect(prompt).toContain('{"op":"add","path":"/root"')
  })

  it('lists each component with its description, props, children and events', () => {
    expect(prompt).toContain('### Text')
    expect(prompt).toContain('A line of text.')
    expect(prompt).toContain('"text"')
    expect(prompt).toMatch(/### Stack[\s\S]*Children: yes/)
    expect(prompt).toMatch(/### Page[\s\S]*Slots: header, body/)
    expect(prompt).toMatch(/### Button[\s\S]*Events: press/)
  })

  it('lists the actions, and marks the ones that ask the user first', () => {
    expect(prompt).toMatch(/saveUser[^\n]*Saves the user\.[^\n]*asks the user/)
    expect(prompt).toContain('state.set')
  })

  it('explains the expressions', () => {
    for (const name of ['$state', '$bind', '$item', '$cond', '$template', 'visible', 'repeat']) {
      expect(prompt).toContain(name)
    }
  })

  it('adds the rules of the caller', () => {
    expect(prompt).toContain('- Use at most 20 elements.')
  })

  /** The spec that the patches of the example make. */
  const example = (prompt: string) =>
    compileSpec(
      prompt
        .split('\n')
        .filter(row => row.startsWith('{"op"'))
        .join('\n'),
    ).spec

  it('gives an example with no children when no component accepts them', () => {
    const leaves = defineCatalog({
      components: { Text: { description: 'x', props: z.object({}) } },
    })
    expect(example(leaves.prompt()).elements).toEqual({ main: { type: 'Text', props: {} } })
    expect(leaves.validate(example(leaves.prompt()))).toEqual([])
    expect(example(catalog.prompt()).elements).toEqual({
      main: { type: 'Stack', props: {}, children: ['first'] },
      first: { type: 'Text', props: { text: 'Example' } },
    })
  })

  it('gives an example that the catalog accepts', () => {
    const tiny = defineCatalog({
      components: { Text: { description: 'x', props: z.object({ text: z.string() }) } },
    })
    expect(example(tiny.prompt()).elements).toEqual({
      main: { type: 'Text', props: { text: 'Example' } },
    })
    expect(tiny.validate(example(tiny.prompt()))).toEqual([])
    expect(catalog.validate(example(catalog.prompt()))).toEqual([])
  })

  it('gives each required prop of the example a value of its schema', () => {
    const props = z.strictObject({
      size: z.enum(['sm', 'lg']),
      kind: z.literal('note'),
      count: z.number().min(3),
      step: z.int(),
      open: z.boolean(),
      rows: z.array(z.strictObject({ id: z.string() })).min(2),
      value: z.union([z.string(), z.number()]),
      none: z.null(),
      any: z.unknown(),
      hint: z.string().optional(),
    })
    const wide = defineCatalog({ components: { Wide: { description: 'x', props } } })
    const spec = example(wide.prompt())
    expect(spec.elements.main!.props).toEqual({
      size: 'sm',
      kind: 'note',
      count: 3,
      step: expect.any(Number),
      open: true,
      rows: [{ id: 'Example' }, { id: 'Example' }],
      value: 'Example',
      none: null,
      any: 'Example',
    })
    expect(wide.validate(spec)).toEqual([])
  })

  /** The props of the example of a catalog with one component, which has this JSON Schema. */
  const sampleProps = (properties: Record<string, unknown>, required = Object.keys(properties)) => {
    const jsonSchema = { type: 'object', properties, required }
    const one = defineCatalog({
      components: { One: { description: 'x', props: z.looseObject({}), jsonSchema } },
    })
    return example(one.prompt()).elements.main!.props
  }

  it('gives a required prop the default or the first example of its schema', () => {
    expect(
      sampleProps({
        tone: { type: 'string', default: 'calm' },
        name: { type: 'string', examples: ['Ada', 'Grace'] },
        size: { enum: ['sm', 'lg'], examples: ['lg'] },
      }),
    ).toEqual({ tone: 'calm', name: 'Ada', size: 'sm' })
  })

  it('gives a number prop its minimum, or 1 when it has none', () => {
    expect(
      sampleProps({
        columns: { type: 'integer', minimum: 2 },
        index: { type: 'integer', minimum: 0 },
        rows: { type: ['integer', 'null'] },
        ratio: { type: 'number' },
      }),
    ).toEqual({ columns: 2, index: 0, rows: 1, ratio: 1 })
  })

  it('gives a prop with a choice of schemas a value of the first one', () => {
    expect(
      sampleProps({
        width: { anyOf: [{ type: 'number', minimum: 5 }, { type: 'string' }] },
        open: { oneOf: [{ type: 'boolean' }, { type: 'string' }] },
      }),
    ).toEqual({ width: 5, open: true })
  })

  it('gives a text to a required prop that has no schema', () => {
    expect(sampleProps({}, ['title'])).toEqual({ title: 'Example' })
  })

  it('shows the model how to write the state', () => {
    expect(example(catalog.prompt()).state).toEqual({ count: 0 })
  })

  it('gives an example of the format for a catalog with no components', () => {
    expect(example(defineCatalog({ components: {} }).prompt()).elements).toEqual({
      main: { type: 'Component', props: {} },
    })
  })

  it('leaves out a component that refuses the values of the example, when another accepts them', () => {
    const strict = { description: 'x', props: z.object({ url: z.url() }) }
    const both = defineCatalog({
      components: { Link: strict, Text: { description: 'x', props: z.object({}) } },
    })
    expect(example(both.prompt()).elements.main!.type).toBe('Text')
    const only = defineCatalog({ components: { Link: strict } })
    expect(example(only.prompt()).elements.main!.type).toBe('Link')
  })
})
