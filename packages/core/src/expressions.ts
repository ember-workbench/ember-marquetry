import { isPlainObject, joinPointer, parsePointer, safeGetAt, setOwn } from './pointer'

/** What an expression reads: the state, and the item of the nearest repeat. */
export interface Scope {
  state: unknown
  item?: unknown
  index?: number
  /** The state pointer of the item, so that a control can bind to a field of the item. */
  itemPath?: string
}

export type Condition =
  | boolean
  | { eq: [unknown, unknown] }
  | { neq: [unknown, unknown] }
  | { gt: [unknown, unknown] }
  | { gte: [unknown, unknown] }
  | { lt: [unknown, unknown] }
  | { lte: [unknown, unknown] }
  | { and: Condition[] }
  | { or: Condition[] }
  | { not: Condition }
  | Record<string, unknown>

const EXPRESSION_KEYS = ['$state', '$bind', '$item', '$bindItem', '$index', '$cond', '$template']

/** True for an object that the renderer resolves, and not a literal. */
export function isExpression(value: unknown): value is Record<string, unknown> {
  return isPlainObject(value) && EXPRESSION_KEYS.some(key => Object.hasOwn(value, key))
}

/** True when a value is an expression or has one inside it. */
export function containsExpression(value: unknown): boolean {
  if (isExpression(value)) return true
  if (Array.isArray(value)) return value.some(containsExpression)
  if (isPlainObject(value)) return Object.values(value).some(containsExpression)
  return false
}

function templateText(value: unknown): string {
  if (value === undefined || value === null) return ''
  if (typeof value === 'object') return JSON.stringify(value)
  return String(value)
}

function fillTemplate(template: string, scope: Scope): string {
  // A backslash before "${" makes the token literal text.
  return template.replace(/(\\?)\$\{([^}]*)\}/g, (match: string, escape: string, token: string) => {
    if (escape) return match.slice(1)
    const name = token.trim()
    if (name === '$index') return templateText(scope.index)
    if (name.startsWith('$item')) return templateText(safeGetAt(scope.item, name.slice(5)))
    return templateText(safeGetAt(scope.state, name))
  })
}

type Reader = (value: Record<string, unknown>, scope: Scope) => unknown

/** How to read each expression key. The first key that the object has is the one that counts. */
const READERS: readonly (readonly [string, Reader])[] = [
  ['$state', (value, scope) => safeGetAt(scope.state, value.$state)],
  ['$bind', (value, scope) => safeGetAt(scope.state, value.$bind)],
  ['$item', (value, scope) => safeGetAt(scope.item, value.$item)],
  ['$bindItem', (value, scope) => safeGetAt(scope.item, value.$bindItem)],
  ['$index', (_value, scope) => scope.index],
  [
    '$cond',
    (value, scope) => {
      const branch = evaluate(value.$cond as Condition, scope) ? value.$then : value.$else
      return resolve(branch, scope)
    },
  ],
  [
    '$template',
    (value, scope) =>
      typeof value.$template === 'string' ? fillTemplate(value.$template, scope) : undefined,
  ],
]

/**
 * Resolves a value from a spec against a scope. Expressions are data: this function reads the
 * state and never runs code from the model.
 */
export function resolve(value: unknown, scope: Scope): unknown {
  if (Array.isArray(value)) return value.map(item => resolve(item, scope))
  if (!isPlainObject(value)) return value

  const reader = READERS.find(([key]) => Object.hasOwn(value, key))
  if (reader) return reader[1](value, scope)

  const out: Record<string, unknown> = {}
  for (const [key, item] of Object.entries(value)) setOwn(out, key, resolve(item, scope))
  return out
}

/** The state pointer that a `$bind` or `$bindItem` expression writes to. */
export function bindingPath(value: unknown, scope: Scope): string | undefined {
  if (!isPlainObject(value)) return undefined
  try {
    if (typeof value.$bind === 'string') {
      return joinPointer(parsePointer(value.$bind))
    }
    if (typeof value.$bindItem === 'string' && scope.itemPath !== undefined) {
      return scope.itemPath + joinPointer(parsePointer(value.$bindItem))
    }
  } catch {
    return undefined
  }
  return undefined
}

/** Resolves the props of an element, and lists the props that bind to the state. */
export function resolveProps(
  props: Record<string, unknown> | undefined,
  scope: Scope,
): { props: Record<string, unknown>; bindings: Record<string, string> } {
  const resolved: Record<string, unknown> = {}
  const bindings: Record<string, string> = {}
  if (!isPlainObject(props)) return { props: resolved, bindings }
  for (const [name, value] of Object.entries(props)) {
    setOwn(resolved, name, resolve(value, scope))
    const path = bindingPath(value, scope)
    if (path !== undefined) setOwn(bindings, name, path)
  }
  return { props: resolved, bindings }
}

function ordered(pair: unknown, scope: Scope, test: (a: never, b: never) => boolean): boolean {
  if (!Array.isArray(pair)) return false
  const a = resolve(pair[0], scope)
  const b = resolve(pair[1], scope)
  const comparable =
    (typeof a === 'number' && typeof b === 'number') ||
    (typeof a === 'string' && typeof b === 'string')
  return comparable && test(a as never, b as never)
}

function equal(pair: unknown, scope: Scope): boolean {
  if (!Array.isArray(pair)) return false
  return resolve(pair[0], scope) === resolve(pair[1], scope)
}

type Operator = (operand: unknown, scope: Scope) => boolean

/** The operators with two values. The first key that the condition has is the one that counts. */
const COMPARISONS: readonly (readonly [string, Operator])[] = [
  ['eq', (pair, scope) => equal(pair, scope)],
  ['neq', (pair, scope) => !equal(pair, scope)],
  ['gt', (pair, scope) => ordered(pair, scope, (a, b) => a > b)],
  ['gte', (pair, scope) => ordered(pair, scope, (a, b) => a >= b)],
  ['lt', (pair, scope) => ordered(pair, scope, (a, b) => a < b)],
  ['lte', (pair, scope) => ordered(pair, scope, (a, b) => a <= b)],
]

function evaluateLogic(c: Record<string, unknown>, scope: Scope): boolean {
  if (Array.isArray(c.and)) return c.and.every(item => evaluate(item as Condition, scope))
  if (Array.isArray(c.or)) return c.or.some(item => evaluate(item as Condition, scope))
  if (Object.hasOwn(c, 'not')) return !evaluate(c.not as Condition, scope)
  return Boolean(resolve(c, scope))
}

/** Evaluates a condition. A condition that does not exist is true. */
export function evaluate(condition: Condition | undefined, scope: Scope): boolean {
  if (condition === undefined) return true
  if (!isPlainObject(condition)) return Boolean(condition)
  const c: Record<string, unknown> = condition

  const comparison = COMPARISONS.find(([key]) => Object.hasOwn(c, key))
  if (comparison) return comparison[1](c[comparison[0]], scope)
  return evaluateLogic(c, scope)
}
