import { describe, expect, it } from 'vitest'
import { bindingPath, evaluate, isExpression, resolve, resolveProps } from '../src/index'

const scope = {
  state: { user: { name: 'Ada', age: 36, admin: false }, todos: [{ title: 'One', done: true }] },
}
const itemScope = { ...scope, item: { title: 'One', done: true }, index: 0, itemPath: '/todos/0' }

describe('resolve', () => {
  it('returns literals unchanged', () => {
    expect(resolve('text', scope)).toBe('text')
    expect(resolve(3, scope)).toBe(3)
    expect(resolve(null, scope)).toBeNull()
  })

  it('reads state with $state', () => {
    expect(resolve({ $state: '/user/name' }, scope)).toBe('Ada')
    expect(resolve({ $state: '/user/none' }, scope)).toBeUndefined()
  })

  it('reads state with $bind, and gives the path for the write', () => {
    expect(resolve({ $bind: '/user/name' }, scope)).toBe('Ada')
    expect(bindingPath({ $bind: '/user/name' }, scope)).toBe('/user/name')
    expect(bindingPath('literal', scope)).toBeUndefined()
  })

  it('reads the item and the index of a repeat', () => {
    expect(resolve({ $item: '/title' }, itemScope)).toBe('One')
    expect(resolve({ $item: '' }, itemScope)).toEqual({ title: 'One', done: true })
    expect(resolve({ $index: true }, itemScope)).toBe(0)
    expect(resolve({ $item: '/title' }, scope)).toBeUndefined()
  })

  it('binds to a field of the item', () => {
    expect(resolve({ $bindItem: '/done' }, itemScope)).toBe(true)
    expect(bindingPath({ $bindItem: '/done' }, itemScope)).toBe('/todos/0/done')
    expect(bindingPath({ $bindItem: '/done' }, scope)).toBeUndefined()
  })

  it('selects with $cond', () => {
    const value = { $cond: { $state: '/user/admin' }, $then: 'Admin', $else: 'Member' }
    expect(resolve(value, scope)).toBe('Member')
    expect(resolve({ $cond: { not: { $state: '/user/admin' } }, $then: 'x' }, scope)).toBe('x')
    expect(resolve({ $cond: { $state: '/user/admin' }, $then: 'x' }, scope)).toBeUndefined()
  })

  it('fills a template from state and from the item', () => {
    expect(resolve({ $template: 'Hi ${/user/name}, ${/user/age}' }, scope)).toBe('Hi Ada, 36')
    expect(resolve({ $template: '${$index}: ${$item/title}' }, itemScope)).toBe('0: One')
    expect(resolve({ $template: 'x${/none}y' }, scope)).toBe('xy')
  })

  it('keeps a template token that a backslash escapes', () => {
    expect(resolve({ $template: 'Cost \\${/user/age} and ${/user/age}' }, scope)).toBe(
      'Cost ${/user/age} and 36',
    )
  })

  it('resolves expressions inside arrays and objects', () => {
    expect(resolve({ rows: [{ label: { $state: '/user/name' } }] }, scope)).toEqual({
      rows: [{ label: 'Ada' }],
    })
  })

  it('knows what an expression is', () => {
    expect(isExpression({ $state: '/a' })).toBe(true)
    expect(isExpression({ state: '/a' })).toBe(false)
    expect(isExpression('x')).toBe(false)
  })

  it('keeps the key __proto__ as a key, and does not set a prototype', () => {
    const value = JSON.parse('{"a":{"__proto__":{"b":{"$state":"/user/name"}}}}')
    const out = resolve(value, scope) as { a: object }
    expect(Object.getPrototypeOf(out.a)).toBe(Object.prototype)
    expect(JSON.stringify(out)).toBe('{"a":{"__proto__":{"b":"Ada"}}}')
    const { props, bindings } = resolveProps(JSON.parse('{"__proto__":{"$bind":"/user"}}'), scope)
    expect(Object.getPrototypeOf(props)).toBe(Object.prototype)
    expect(Object.keys(props)).toEqual(['__proto__'])
    expect(Object.keys(bindings)).toEqual(['__proto__'])
  })

  it('treats an object with an unknown $ key as a literal', () => {
    expect(resolve({ $unknown: 1 }, scope)).toEqual({ $unknown: 1 })
  })

  it('returns undefined for a pointer that is not valid, and does not throw', () => {
    expect(resolve({ $state: 'user/name' }, scope)).toBeUndefined()
  })
})

describe('resolveProps', () => {
  it('resolves each prop and lists the bindings', () => {
    const out = resolveProps(
      { label: 'Name', value: { $bind: '/user/name' }, hint: { $state: '/user/age' } },
      scope,
    )
    expect(out.props).toEqual({ label: 'Name', value: 'Ada', hint: 36 })
    expect(out.bindings).toEqual({ value: '/user/name' })
  })

  it('accepts an element with no props', () => {
    expect(resolveProps(undefined, scope)).toEqual({ props: {}, bindings: {} })
  })
})

describe('evaluate', () => {
  it('is true for a missing condition', () => {
    expect(evaluate(undefined, scope)).toBe(true)
  })

  it('uses truthiness for a value', () => {
    expect(evaluate({ $state: '/user/name' }, scope)).toBe(true)
    expect(evaluate({ $state: '/user/admin' }, scope)).toBe(false)
    expect(evaluate(true, scope)).toBe(true)
    expect(evaluate(false, scope)).toBe(false)
  })

  it('compares values', () => {
    expect(evaluate({ eq: [{ $state: '/user/name' }, 'Ada'] }, scope)).toBe(true)
    expect(evaluate({ neq: [{ $state: '/user/name' }, 'Ada'] }, scope)).toBe(false)
    expect(evaluate({ gt: [{ $state: '/user/age' }, 30] }, scope)).toBe(true)
    expect(evaluate({ gte: [{ $state: '/user/age' }, 36] }, scope)).toBe(true)
    expect(evaluate({ lt: [{ $state: '/user/age' }, 36] }, scope)).toBe(false)
    expect(evaluate({ lte: [{ $state: '/user/age' }, 36] }, scope)).toBe(true)
  })

  it('is false when it compares the order of values that are not numbers or strings', () => {
    expect(evaluate({ gt: [{ $state: '/user' }, 1] }, scope)).toBe(false)
  })

  it('combines conditions', () => {
    const admin = { $state: '/user/admin' }
    const named = { $state: '/user/name' }
    expect(evaluate({ and: [named, admin] }, scope)).toBe(false)
    expect(evaluate({ or: [named, admin] }, scope)).toBe(true)
    expect(evaluate({ not: admin }, scope)).toBe(true)
    expect(evaluate({ and: [] }, scope)).toBe(true)
    expect(evaluate({ or: [] }, scope)).toBe(false)
  })
})
