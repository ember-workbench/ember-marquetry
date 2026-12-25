import { compileJsonSchema, type StandardSchema } from '@ember-marquetry/core'
import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { combineValidators, rulesSchema } from '../src/validation.ts'

type Result = {
  value?: unknown
  issues?: readonly { message: string; path?: readonly unknown[] }[]
}

const run = async (validator: StandardSchema, value: unknown) =>
  (await validator['~standard'].validate(value)) as Result

const segment = (part: unknown) =>
  typeof part === 'object' && part !== null ? String((part as { key: unknown }).key) : String(part)

const messages = (result: Result) =>
  (result.issues ?? []).map(issue => [(issue.path ?? []).map(segment).join('.'), issue.message])

describe('rulesSchema', () => {
  it('makes a JSON Schema fragment for the rules of each field', () => {
    expect(
      rulesSchema([
        { path: 'email', rules: { required: true, format: 'email', maxLength: 80 } },
        { path: 'age', rules: { min: 18, max: 120, step: 1 } },
        { path: 'name', rules: { minLength: 2 } },
      ]),
    ).toEqual({
      type: 'object',
      required: ['email'],
      properties: {
        email: { format: 'email', maxLength: 80 },
        age: { minimum: 18, maximum: 120 },
        name: { minLength: 2 },
      },
    })
  })

  it('nests a dot path, and puts required on the parent object', () => {
    expect(rulesSchema([{ path: 'address.city', rules: { required: true } }])).toEqual({
      type: 'object',
      properties: {
        address: { type: 'object', required: ['city'], properties: { city: {} } },
      },
    })
  })

  it('makes no minimum or maximum from a text bound, such as the min of a date', () => {
    expect(rulesSchema([{ path: 'day', rules: { min: '2026-01-01', max: '2026-12-31' } }])).toEqual(
      { type: 'object', properties: { day: {} } },
    )
  })

  it('merges the rules of two fields with one path', () => {
    expect(
      rulesSchema([
        { path: 'name', rules: { minLength: 2 } },
        { path: 'name', rules: { required: true, maxLength: 9 } },
      ]),
    ).toEqual({
      type: 'object',
      required: ['name'],
      properties: { name: { minLength: 2, maxLength: 9 } },
    })
  })

  it('makes own properties for the names that each object inherits', async () => {
    const paths = ['toString.x', '__proto__.x', 'a.valueOf.b', '__proto__']
    try {
      for (const path of paths) {
        const schema = rulesSchema([{ path, rules: { required: true, minLength: 2 } }])
        let node = schema as Record<string, unknown>
        for (const key of path.split('.')) {
          const properties = node['properties'] as Record<string, unknown>
          expect(Object.keys(properties), path).toEqual([key])
          expect(Object.getPrototypeOf(properties), path).toBe(Object.prototype)
          node = Object.getOwnPropertyDescriptor(properties, key)!.value
        }
        expect(node, path).toEqual({ minLength: 2 })
      }
      for (const shared of [
        Object.prototype,
        Object.prototype.toString,
        Object.prototype.valueOf,
      ]) {
        expect(Object.keys(shared)).toEqual([])
      }
    } finally {
      for (const shared of [
        Object.prototype,
        Object.prototype.toString,
        Object.prototype.valueOf,
      ]) {
        for (const key of Object.keys(shared)) delete (shared as Record<string, unknown>)[key]
      }
    }

    const { validator } = compileJsonSchema(
      rulesSchema([{ path: 'toString.x', rules: { minLength: 2 } }]),
    )
    expect(messages(await run(validator, { toString: { x: 'a' } }))).toEqual([
      ['toString.x', 'Use at least 2 characters'],
    ])
    expect(await run(validator, {})).toEqual({ value: {} })
  })

  it('gives a schema that compileJsonSchema reads with no issues', async () => {
    const { validator, issues } = compileJsonSchema(
      rulesSchema([
        { path: 'email', rules: { required: true, format: 'email' } },
        { path: 'address.city', rules: { minLength: 2 } },
      ]),
    )
    expect(issues).toEqual([])
    expect(messages(await run(validator, { email: 'x', address: { city: 'A' } }))).toEqual([
      ['email', 'Use a valid email address'],
      ['address.city', 'Use at least 2 characters'],
    ])
  })
})

describe('combineValidators', () => {
  const app = z.object({
    email: z.string().refine(value => value !== 'taken@example.com', 'Taken'),
  })
  const schema = compileJsonSchema({
    type: 'object',
    properties: { email: { type: 'string', format: 'email' }, age: { minimum: 18 } },
  }).validator
  const rules = compileJsonSchema(
    rulesSchema([
      { path: 'email', rules: { required: true, minLength: 30 } },
      { path: 'name', rules: { required: true } },
    ]),
  ).validator

  it('runs each source and keeps the first message for a path, in the order of the sources', async () => {
    const result = await run(combineValidators([app, schema, rules]), {
      email: 'taken@example.com',
      age: 3,
      name: '',
    })
    expect(messages(result)).toEqual([
      ['email', 'Taken'],
      ['age', 'Use a number of 18 or more'],
      ['name', 'This is required'],
    ])
  })

  it('takes the message of the next source when an earlier source has none for the path', async () => {
    const result = await run(combineValidators([app, schema, rules]), {
      email: 'ada@example',
      age: 20,
      name: 'Ada',
    })
    expect(messages(result)).toEqual([['email', 'Use a valid email address']])

    const third = await run(combineValidators([app, schema, rules]), {
      email: 'ada@example.com',
      age: 20,
      name: 'Ada',
    })
    expect(messages(third)).toEqual([['email', 'Use at least 30 characters']])
  })

  it('gives the value when no source has an issue, and skips a missing source', async () => {
    const value = { email: 'ada.lovelace.and.babbage@example.com', age: 36, name: 'Ada' }
    expect(await run(combineValidators([undefined, schema, rules]), value)).toEqual({ value })
  })

  it('waits for a source that validates asynchronously', async () => {
    const slow: StandardSchema = {
      '~standard': {
        version: 1,
        vendor: 'test',
        validate: async () => ({ issues: [{ message: 'Slow', path: [{ key: 'name' }] }] }),
      },
    }
    const result = combineValidators([slow, rules])['~standard'].validate({ email: 'x', name: '' })
    expect(result).toBeInstanceOf(Promise)
    expect(messages(await result)).toEqual([
      ['name', 'Slow'],
      ['email', 'Use at least 30 characters'],
    ])
  })
})
