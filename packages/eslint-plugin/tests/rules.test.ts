import { RuleTester } from 'eslint'
import { describe, expect, it } from 'vitest'
import plugin from '../src/index'

RuleTester.describe = describe
RuleTester.it = it
RuleTester.itOnly = it.only

const tester = new RuleTester({ languageOptions: { ecmaVersion: 2022, sourceType: 'module' } })

const good = `
  defineCatalog({
    components: {
      Text: { description: 'A line of text.', props: z.strictObject({ text: z.string() }) },
    },
    actions: { save: { description: 'Saves the form.' } },
  })
`

tester.run('require-description', plugin.rules['require-description'], {
  valid: [
    good,
    // A call of another function is not a catalog.
    `other({ components: { Text: { props: z.strictObject({}) } } })`,
    // A value that the rule cannot read is not reported.
    `defineCatalog({ components: { Text: textDefinition, ...more } })`,
    `defineCatalog({ components: { Text: { description: describe('text'), props: p } } })`,
    // A template with an expression is not readable, so it passes.
    'defineCatalog({ components: { Text: { description: `a ${x}`, props: p } } })',
    // A key that is computed has no name, so the entry is skipped.
    `defineCatalog({ components: { [name]: {} } })`,
    // The catalog definition must be an object literal.
    `defineCatalog(definition)`,
  ],
  invalid: [
    {
      code: `defineCatalog({ components: { Text: { props: z.strictObject({}) } } })`,
      errors: [{ messageId: 'missing', data: { kind: 'component', name: 'Text' } }],
    },
    {
      code: `defineCatalog({ components: { Text: { description: '  ', props: p } } })`,
      errors: [{ messageId: 'missing', data: { kind: 'component', name: 'Text' } }],
    },
    {
      code: 'defineCatalog({ components: {}, actions: { save: { description: `` } } })',
      errors: [{ messageId: 'missing', data: { kind: 'action', name: 'save' } }],
    },
    {
      code: `catalogs.defineCatalog({ components: { Text: {} } })`,
      errors: [{ messageId: 'missing', data: { kind: 'component', name: 'Text' } }],
    },
    {
      code: `defineCatalog({ components: { 7: {} } })`,
      errors: [{ messageId: 'missing', data: { kind: 'component', name: '7' } }],
    },
    {
      code: `createJoineryCatalog({ components: { 'My-Card': {} } })`,
      options: [{ functions: ['createJoineryCatalog'] }],
      errors: [{ messageId: 'missing', data: { kind: 'component', name: 'My-Card' } }],
    },
  ],
})

tester.run('strict-props', plugin.rules['strict-props'], {
  valid: [
    good,
    `defineCatalog({ components: { Text: { description: 'x', props: z.object({}).strict() } } })`,
    `defineCatalog({ components: { Text: { description: 'x', props: v.strictObject({}) } } })`,
    `defineCatalog({ components: { Text: { description: 'x', props: schema } } })`,
    `defineCatalog({ components: { Text: { description: 'x', props: z.strictObject({}).refine(check) } } })`,
    `defineCatalog({ components: { Text: { description: 'x' } } })`,
    // z.object outside a catalog is not reported.
    `const user = z.object({ name: z.string() })`,
  ],
  invalid: [
    {
      code: `defineCatalog({ components: { Text: { description: 'x', props: z.object({ text: z.string() }) } } })`,
      errors: [{ messageId: 'loose', data: { name: 'Text' } }],
      output: `defineCatalog({ components: { Text: { description: 'x', props: z.strictObject({ text: z.string() }) } } })`,
    },
    {
      code: `defineCatalog({ components: { Text: { description: 'x', props: z.looseObject({}) } } })`,
      errors: [{ messageId: 'loose', data: { name: 'Text' } }],
      output: `defineCatalog({ components: { Text: { description: 'x', props: z.strictObject({}) } } })`,
    },
    {
      code: `defineCatalog({ components: { Text: { description: 'x', props: z.object({}).passthrough() } } })`,
      errors: [{ messageId: 'loose', data: { name: 'Text' } }],
      output: null,
    },
    {
      code: `defineCatalog({ components: { Text: { description: 'x', props: z.strictObject({}).loose() } } })`,
      errors: [{ messageId: 'loose', data: { name: 'Text' } }],
      output: null,
    },
    {
      code: `defineCatalog({ components: { Text: { description: 'x', props: z.strictObject({}).catchall(z.any()) } } })`,
      errors: [{ messageId: 'loose', data: { name: 'Text' } }],
      output: null,
    },
  ],
})

tester.run('no-reserved-action-name', plugin.rules['no-reserved-action-name'], {
  valid: [good, `defineCatalog({ components: {}, actions: { stateSet: { description: 'x' } } })`],
  invalid: [
    {
      code: `defineCatalog({ components: {}, actions: { 'state.set': { description: 'x' } } })`,
      errors: [{ messageId: 'reserved', data: { name: 'state.set' } }],
    },
  ],
})

tester.run('no-html-props', plugin.rules['no-html-props'], {
  valid: [
    good,
    `defineCatalog({ components: { Text: { description: 'x', props: z.strictObject({ htmlFor: z.string() }) } } })`,
    `defineCatalog({ components: { Text: { description: 'x', props: z.strictObject({ ...shared, [dynamic]: z.string() }) } } })`,
    `defineCatalog({ components: { Text: { description: 'x', props: z.strictObject(shape) } } })`,
  ],
  invalid: [
    {
      code: `defineCatalog({ components: { Raw: { description: 'x', props: z.strictObject({ html: z.string(), innerHTML: z.string() }) } } })`,
      errors: [
        { messageId: 'html', data: { name: 'Raw', prop: 'html' } },
        { messageId: 'html', data: { name: 'Raw', prop: 'innerHTML' } },
      ],
    },
    {
      code: `defineCatalog({ components: { Raw: { description: 'x', props: z.object({ 'outerHTML': z.string() }) } } })`,
      errors: [{ messageId: 'html', data: { name: 'Raw', prop: 'outerHTML' } }],
    },
    {
      code: `defineCatalog({ components: { Raw: { description: 'x', props: z.strictObject({ dangerouslySetInnerHTML: z.any() }) } } })`,
      errors: [{ messageId: 'html', data: { name: 'Raw', prop: 'dangerouslySetInnerHTML' } }],
    },
  ],
})

describe('the plugin', () => {
  it('has a recommended config with each rule as an error', () => {
    const rules = plugin.configs.recommended.rules
    expect(Object.keys(rules).sort()).toEqual(
      Object.keys(plugin.rules)
        .map(name => `marquetry/${name}`)
        .sort(),
    )
    expect(new Set(Object.values(rules))).toEqual(new Set(['error']))
    expect(plugin.configs.recommended.plugins.marquetry).toBe(plugin)
  })

  it('has a name and docs for each rule', () => {
    expect(plugin.meta.name).toBe('@ember-marquetry/eslint-plugin')
    for (const rule of Object.values(plugin.rules)) {
      expect(rule.meta?.docs?.description).toBeTruthy()
    }
  })
})
