import { describe, expect, it } from 'vitest'
import { compileJsonSchema } from '../src/index'

const check = (schema: unknown, value: unknown) => {
  const { validator } = compileJsonSchema(schema)
  return validator['~standard'].validate(value) as {
    value?: unknown
    issues?: { message: string; path?: (string | number)[] }[]
  }
}
const paths = (result: ReturnType<typeof check>) =>
  (result.issues ?? []).map(issue => (issue.path ?? []).join('.'))

const profile = {
  type: 'object',
  required: ['name', 'email'],
  properties: {
    name: { type: 'string', minLength: 2, maxLength: 20 },
    email: { type: 'string', format: 'email' },
    age: { type: 'integer', minimum: 18, maximum: 120 },
    plan: { enum: ['free', 'pro'] },
    tags: { type: 'array', items: { type: 'string' }, maxItems: 2 },
    address: {
      type: 'object',
      properties: { city: { type: 'string', minLength: 1 } },
      required: ['city'],
    },
  },
}

describe('compileJsonSchema', () => {
  it('accepts a valid value, and gives it back', () => {
    const value = {
      name: 'Ada',
      email: 'ada@example.com',
      age: 36,
      plan: 'pro',
      tags: ['a'],
      address: { city: 'X' },
    }
    expect(check(profile, value)).toEqual({ value })
  })

  it('reports each issue with its path', () => {
    const result = check(profile, {
      name: 'A',
      email: 'not-an-email',
      age: 17.5,
      plan: 'gold',
      tags: ['a', 'b', 'c'],
      address: {},
    })
    expect(paths(result).sort()).toEqual(
      ['address.city', 'age', 'age', 'email', 'name', 'plan', 'tags'].sort(),
    )
  })

  it('reports a required property that is missing, empty or null', () => {
    expect(paths(check(profile, { email: 'a@b.co', name: '' }))).toEqual(['name'])
    expect(paths(check(profile, { email: 'a@b.co', name: null }))).toEqual(['name'])
    expect(paths(check(profile, {}))).toEqual(['name', 'email'])
  })

  it('does not check an optional property that has no value', () => {
    expect(
      check(profile, { name: 'Ada', email: 'a@b.co', age: undefined, plan: null }),
    ).toMatchObject({
      value: expect.anything(),
    })
  })

  it('gives readable messages', () => {
    const [issue] = check(
      { type: 'object', properties: { n: { type: 'string', minLength: 3 } } },
      { n: 'ab' },
    ).issues!
    expect(issue!.message).toBe('Use at least 3 characters')
    const messages = (schema: unknown, value: unknown) =>
      check(schema, value).issues!.map(i => i.message)
    expect(messages({ type: 'number', maximum: 5 }, 9)).toEqual(['Use a number of 5 or less'])
    expect(messages({ type: 'string', format: 'email' }, 'x')).toEqual([
      'Use a valid email address',
    ])
    expect(messages({ type: 'object', required: ['a'] }, {})).toEqual(['This is required'])
  })

  it('takes messages from the caller', () => {
    const { validator } = compileJsonSchema(
      { type: 'object', required: ['a'] },
      { messages: { required: () => 'Obligatoire' } },
    )
    expect(
      (validator['~standard'].validate({}) as { issues: { message: string }[] }).issues[0]!.message,
    ).toBe('Obligatoire')
  })

  it('checks types, const, multipleOf, exclusive bounds, array length and unique items', () => {
    expect(paths(check({ type: 'boolean' }, 'yes'))).toEqual([''])
    expect(paths(check({ type: ['string', 'null'] }, null))).toEqual([])
    expect(paths(check({ const: 'x' }, 'y'))).toEqual([''])
    expect(paths(check({ type: 'number', multipleOf: 0.5 }, 1.25))).toEqual([''])
    expect(paths(check({ type: 'number', multipleOf: 0.1 }, 0.3))).toEqual([])
    expect(paths(check({ type: 'number', exclusiveMinimum: 0 }, 0))).toEqual([''])
    expect(paths(check({ type: 'array', minItems: 2 }, [1]))).toEqual([''])
    expect(paths(check({ type: 'array', uniqueItems: true }, [1, 1]))).toEqual([''])
    expect(paths(check({ type: 'number' }, Number.NaN))).toEqual([''])
  })

  it('checks the formats uri, date, date-time and time', () => {
    expect(paths(check({ type: 'string', format: 'uri' }, 'https://a.dev/x'))).toEqual([])
    expect(paths(check({ type: 'string', format: 'uri' }, 'javascript:alert(1)'))).toEqual([''])
    expect(paths(check({ type: 'string', format: 'date' }, '2026-02-30'))).toEqual([''])
    expect(paths(check({ type: 'string', format: 'date' }, '2026-02-28'))).toEqual([])
    expect(paths(check({ type: 'string', format: 'date-time' }, '2026-02-28T10:00:00Z'))).toEqual(
      [],
    )
    expect(paths(check({ type: 'string', format: 'time' }, '25:00'))).toEqual([''])
  })

  it('refuses properties that the schema does not have, with additionalProperties false', () => {
    expect(
      paths(
        check(
          { type: 'object', properties: { a: {} }, additionalProperties: false },
          { a: 1, b: 2 },
        ),
      ),
    ).toEqual(['b'])
  })

  it('checks the other properties with the schema of additionalProperties', () => {
    const schema = {
      type: 'object',
      properties: { name: { type: 'string' } },
      additionalProperties: { type: 'number' },
    }
    expect(compileJsonSchema(schema).issues).toEqual([])
    expect(paths(check(schema, { name: 'Ada', age: 'old', size: 3 }))).toEqual(['age'])
  })

  it('reports the tuple form of items, which it does not check', () => {
    expect(compileJsonSchema({ type: 'array', items: [{ type: 'number' }] }).issues).toEqual([
      '"items" as a list at the root is not supported',
    ])
  })

  it('reports the keywords that it does not support, and ignores annotations', () => {
    const { issues } = compileJsonSchema({
      type: 'object',
      title: 'Profile',
      description: 'x',
      properties: { code: { type: 'string', pattern: '^(a+)+$' }, other: { $ref: '#/x' } },
      oneOf: [],
    })
    expect(issues).toEqual([
      '"oneOf" at the root is not supported',
      '"pattern" at code is not supported: a regular expression from a model can stop the page',
      '"$ref" at other is not supported',
    ])
  })

  it('reports a type that it does not know, and does not check it', () => {
    const { validator, issues } = compileJsonSchema({
      type: 'object',
      properties: { a: { type: 'text' }, b: { type: ['toString', 'number'] }, c: { type: [] } },
    })
    expect(issues).toEqual([
      'The type "text" at a is not supported',
      'The type "toString" at b is not supported',
    ])
    expect(validator['~standard'].validate({ a: 'x', b: 1, c: 1 })).toEqual({
      value: { a: 'x', b: 1, c: 1 },
    })
    // The list has a type that the validator does not know, so no value is wrong for sure.
    expect(validator['~standard'].validate({ b: 'x' })).toEqual({ value: { b: 'x' } })
  })

  it('does not check a list of types in which it does not know one', () => {
    const { validator, issues } = compileJsonSchema({
      type: 'object',
      properties: { name: { type: ['text', 'null'] }, age: { type: ['number', 'null'] } },
    })
    expect(issues).toEqual(['The type "text" at name is not supported'])
    expect(validator['~standard'].validate({ name: 'Ada' })).toEqual({ value: { name: 'Ada' } })
    expect(validator['~standard'].validate({ age: 'x' })).toEqual({
      issues: [{ message: 'Use a number', path: ['age'] }],
    })
  })

  it('reports a format with the name of an inherited property', () => {
    for (const format of ['constructor', 'hasOwnProperty', '__defineGetter__', '__proto__']) {
      const { validator, issues } = compileJsonSchema({ type: 'string', format })
      expect(issues).toEqual([`The format "${format}" at the root is not supported`])
      expect(validator['~standard'].validate('x')).toEqual({ value: 'x' })
    }
  })

  it('reports a schema that is not an object, and accepts each value', () => {
    const { validator, issues } = compileJsonSchema('nope')
    expect(issues).toEqual(['The schema is not an object'])
    expect(validator['~standard'].validate(1)).toEqual({ value: 1 })
  })

  it('stops at a depth limit, so a deep schema cannot stop the page', () => {
    let schema: Record<string, unknown> = { type: 'string' }
    for (let i = 0; i < 40; i++) schema = { type: 'object', properties: { a: schema } }
    expect(compileJsonSchema(schema).issues).toEqual(['The schema is deeper than 32 levels'])
  })

  it('does not read the prototype of the value', () => {
    expect(paths(check({ type: 'object', required: ['constructor'] }, {}))).toEqual(['constructor'])
  })
})

describe('the cost of a check', () => {
  // Before the fix, the email check took about 1 s on this text, and uniqueItems compared each
  // pair of items. The bound is generous, but a quadratic check fails it.
  it('checks a long text against the email format in linear time', () => {
    const start = performance.now()
    expect(
      check({ type: 'string', format: 'email' }, 'a@' + '.'.repeat(40000) + ' ').issues,
    ).toHaveLength(1)
    expect(
      check({ type: 'string', format: 'email' }, 'a@' + 'b'.repeat(400) + '.co').issues,
    ).toHaveLength(1)
    expect(performance.now() - start).toBeLessThan(200)
  })

  it('keeps the meaning of the email format', () => {
    const valid = (text: string) =>
      check({ type: 'string', format: 'email' }, text).issues === undefined
    for (const text of ['a@b.co', 'ada.l@mail.example.com', 'x@a.b.c'])
      expect(valid(text), text).toBe(true)
    for (const text of [
      'a@b',
      'a@.co',
      'a@b.',
      '@b.co',
      'a@@b.co',
      'a@b@c.co',
      'a b@c.co',
      'a@b .co',
    ]) {
      expect(valid(text), text).toBe(false)
    }
  })

  it('checks uniqueItems in linear time, and compares objects with keys in any order', () => {
    const items = Array.from({ length: 20000 }, (_, n) => ({ id: n, tags: ['a', n] }))
    const start = performance.now()
    expect(check({ type: 'array', uniqueItems: true }, items).issues).toBeUndefined()
    expect(performance.now() - start).toBeLessThan(1000)
    expect(
      check({ type: 'array', uniqueItems: true }, [
        { a: 1, b: [2] },
        { b: [2], a: 1 },
      ]).issues,
    ).toHaveLength(1)
    expect(
      check({ type: 'array', uniqueItems: true }, [1, '1', [1], { 1: 1 }]).issues,
    ).toBeUndefined()
  })
})
