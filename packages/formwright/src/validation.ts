import type { JsonSchema, StandardSchema } from '@ember-marquetry/core'

/** The rule props of a `Field`. */
export interface FieldRules {
  required?: boolean | undefined
  min?: number | string | undefined
  max?: number | string | undefined
  step?: number | undefined
  minLength?: number | undefined
  maxLength?: number | undefined
  format?: string | undefined
}

/** A field of a form: the dot path of its value, and its rules. */
export interface RuledField {
  path: string
  rules: FieldRules
}

type Node = { type?: string; required?: string[]; properties?: Record<string, Node> } & Record<
  string,
  unknown
>

/** The rules that go to the schema as a number keyword, and the keyword of each. */
const NUMBER_KEYWORDS = [
  ['min', 'minimum'],
  ['max', 'maximum'],
] as const

/** The rules that go to the schema as they are, and the keyword of each. */
const PLAIN_KEYWORDS = [
  ['minLength', 'minLength'],
  ['maxLength', 'maxLength'],
  ['format', 'format'],
] as const

/** The JSON Schema keywords of the rules for one value. */
function fragment(rules: FieldRules): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  // A text bound, such as the min of a date control, goes to the control only.
  for (const [rule, keyword] of NUMBER_KEYWORDS) {
    const value = rules[rule]
    if (typeof value === 'number') out[keyword] = value
  }
  for (const [rule, keyword] of PLAIN_KEYWORDS) {
    if (rules[rule] !== undefined) out[keyword] = rules[rule]
  }
  return out
}

/** The schema of a property. A name that each object inherits, such as `toString`, has none. */
function propertyOf(node: Node, key: string): Node | undefined {
  const { properties } = node
  return properties && Object.hasOwn(properties, key) ? properties[key] : undefined
}

/** Sets the schema of a property. A plain write of `__proto__` sets the prototype instead. */
function setProperty(node: Node, key: string, value: Node): Node {
  const descriptor = { value, writable: true, enumerable: true, configurable: true }
  Object.defineProperty((node.properties ??= {}), key, descriptor)
  return value
}

/** Finds the object of the parent of a dot path, and makes the objects on the way. */
function parentOf(root: Node, keys: readonly string[]): Node {
  let parent = root
  for (const key of keys) {
    parent = propertyOf(parent, key) ?? setProperty(parent, key, { type: 'object' })
  }
  return parent
}

/**
 * Makes one JSON Schema for the model from the rules of its fields. A dot path makes nested
 * objects, and `required` goes on the parent object. `step` goes to the control only.
 */
export function rulesSchema(fields: readonly RuledField[]): JsonSchema {
  const root: Node = { type: 'object' }
  for (const { path, rules } of fields) {
    const keys = path.split('.')
    const last = keys.pop()!
    const parent = parentOf(root, keys)
    setProperty(parent, last, { ...propertyOf(parent, last), ...fragment(rules) })
    if (rules.required && !parent.required?.includes(last)) {
      parent.required = [...(parent.required ?? []), last]
    }
  }
  return root
}

type Settled = Awaited<ReturnType<StandardSchema['~standard']['validate']>>
type Issue = NonNullable<Settled['issues']>[number]

/** The key of an issue path: `['address', { key: 'city' }]` is `address.city`. */
function pathKey(issue: Issue): string {
  return (issue.path ?? [])
    .map(part => String(typeof part === 'object' && part !== null ? part.key : part))
    .join('.')
}

function merge(value: unknown, results: readonly Settled[]): Settled {
  const seen = new Set<string>()
  const issues: Issue[] = []
  for (const result of results) {
    for (const issue of result.issues ?? []) {
      const key = pathKey(issue)
      if (seen.has(key)) continue
      seen.add(key)
      issues.push(issue)
    }
  }
  return issues.length === 0 ? { value } : { issues }
}

/**
 * Makes one Standard Schema from many. It runs each validator in order, and keeps the first
 * message for each path. The result is a promise when a validator gives a promise.
 */
export function combineValidators(
  validators: readonly (StandardSchema | undefined)[],
): StandardSchema {
  return {
    '~standard': {
      version: 1,
      vendor: 'marquetry-formwright',
      validate(value) {
        const results = validators.flatMap(validator =>
          validator ? [validator['~standard'].validate(value)] : [],
        )
        const sync = results.filter((result): result is Settled => !(result instanceof Promise))
        if (sync.length === results.length) return merge(value, sync)
        return Promise.all(results).then(all => merge(value, all))
      },
    },
  }
}
