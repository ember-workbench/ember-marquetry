import type { StandardSchema } from './catalog'
import { deepEqual } from './patch'

/** The messages of the validator. Each one gets the value of its keyword. */
export interface JsonSchemaMessages {
  required: () => string
  type: (type: string) => string
  minLength: (limit: number) => string
  maxLength: (limit: number) => string
  minimum: (limit: number) => string
  maximum: (limit: number) => string
  exclusiveMinimum: (limit: number) => string
  exclusiveMaximum: (limit: number) => string
  multipleOf: (step: number) => string
  enum: () => string
  minItems: (limit: number) => string
  maxItems: (limit: number) => string
  uniqueItems: () => string
  format: (format: string) => string
  additionalProperties: () => string
}

const TYPE_NAMES: Record<string, string> = {
  string: 'text',
  number: 'number',
  integer: 'whole number',
  boolean: 'yes or no value',
  object: 'group of values',
  array: 'list',
  null: 'empty value',
}

const FORMAT_NAMES: Record<string, string> = {
  email: 'email address',
  uri: 'web address',
  date: 'date',
  'date-time': 'date and time',
  time: 'time',
}

export const defaultJsonSchemaMessages: JsonSchemaMessages = {
  required: () => 'This is required',
  type: type => `Use a ${TYPE_NAMES[type] ?? type}`,
  minLength: limit => `Use at least ${limit} characters`,
  maxLength: limit => `Use ${limit} characters or fewer`,
  minimum: limit => `Use a number of ${limit} or more`,
  maximum: limit => `Use a number of ${limit} or less`,
  exclusiveMinimum: limit => `Use a number more than ${limit}`,
  exclusiveMaximum: limit => `Use a number less than ${limit}`,
  multipleOf: step => `Use a multiple of ${step}`,
  enum: () => 'Use one of the permitted values',
  minItems: limit => `Select at least ${limit}`,
  maxItems: limit => `Select ${limit} or fewer`,
  uniqueItems: () => 'Use each value one time only',
  format: format => `Use a valid ${FORMAT_NAMES[format] ?? format}`,
  additionalProperties: () => 'This value is not permitted',
}

const SUPPORTED = new Set([
  'type',
  'required',
  'properties',
  'additionalProperties',
  'items',
  'enum',
  'const',
  'minLength',
  'maxLength',
  'minimum',
  'maximum',
  'exclusiveMinimum',
  'exclusiveMaximum',
  'multipleOf',
  'minItems',
  'maxItems',
  'uniqueItems',
  'format',
])

const ANNOTATIONS = new Set([
  'title',
  'description',
  'default',
  'examples',
  '$schema',
  '$id',
  '$comment',
  'readOnly',
  'writeOnly',
  'deprecated',
])

const MAX_DEPTH = 32

type Path = (string | number)[]
type Issue = { message: string; path: Path }
type Check = (value: unknown, path: Path, issues: Issue[]) => void

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const own = (object: Record<string, unknown>, key: string) => Object.hasOwn(object, key)

function validDate(text: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text)
  if (!match) return false
  const [year, month, day] = match.slice(1).map(Number) as [number, number, number]
  const date = new Date(Date.UTC(year, month - 1, day))
  return (
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  )
}

/**
 * One "@", no space, and a "." in the domain with text on each side. A loop, not a regular
 * expression: the expression was super-linear on a long domain. 254 characters is the longest
 * address that SMTP accepts.
 */
function validEmail(text: string): boolean {
  if (text.length > 254 || /\s/.test(text)) return false
  const parts = text.split('@')
  if (parts.length !== 2) return false
  const [local, domain] = parts as [string, string]
  return local !== '' && domain.slice(1, -1).includes('.')
}

/** A key that is the same for two values that `deepEqual` finds equal: object keys are sorted. */
function stableKey(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableKey).join(',')}]`
  if (isObject(value)) {
    const keys = Object.keys(value).sort()
    return `{${keys.map(key => `${JSON.stringify(key)}:${stableKey(value[key])}`).join(',')}}`
  }
  return JSON.stringify(value) ?? 'undefined'
}

const FORMATS: Record<string, (text: string) => boolean> = {
  email: validEmail,
  uri: text => URL.canParse(text) && ['http:', 'https:'].includes(new URL(text).protocol),
  date: validDate,
  'date-time': text =>
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/.test(text) &&
    validDate(text.slice(0, 10)) &&
    !Number.isNaN(Date.parse(text)),
  time: text => /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(text),
}

const TYPE_TESTS: Record<string, (value: unknown) => boolean> = {
  string: value => typeof value === 'string',
  number: value => typeof value === 'number' && Number.isFinite(value),
  integer: value => typeof value === 'number' && Number.isInteger(value),
  boolean: value => typeof value === 'boolean',
  object: isObject,
  array: Array.isArray,
  null: value => value === null,
}

const isKnownType = (type: string) => Object.hasOwn(TYPE_TESTS, type)

const formatTest = (format: string) =>
  Object.hasOwn(FORMATS, format) ? FORMATS[format] : undefined

const empty = (value: unknown) => value === undefined || value === null || value === ''

class TooDeep extends Error {}

interface Context {
  messages: JsonSchemaMessages
  issues: string[]
}

type Node = Record<string, unknown>

const where = (path: Path) => (path.length === 0 ? 'the root' : path.join('.'))

function reportKeywords(node: Node, path: Path, issues: string[]) {
  for (const key of Object.keys(node)) {
    if (SUPPORTED.has(key) || ANNOTATIONS.has(key)) continue
    issues.push(
      key === 'pattern'
        ? `"pattern" at ${where(path)} is not supported: a regular expression from a model can stop the page`
        : `"${key}" at ${where(path)} is not supported`,
    )
  }
}

function reportUnsupported(node: Node, path: Path, issues: string[]) {
  reportKeywords(node, path, issues)
  if (typeof node.format === 'string' && !formatTest(node.format)) {
    issues.push(`The format "${node.format}" at ${where(path)} is not supported`)
  }
  for (const type of typesOf(node)) {
    if (!isKnownType(type)) issues.push(`The type "${type}" at ${where(path)} is not supported`)
  }
}

/** The types of a node, as text. */
function typesOf({ type }: Node): string[] {
  if (Array.isArray(type)) return type.map(String)
  return typeof type === 'string' ? [type] : []
}

function typeChecks(node: Node, { messages }: Context): Check[] {
  const types = typesOf(node)
  // A type that is not known can permit each value, so a list with one has no check.
  if (types.length === 0 || !types.every(isKnownType)) return []
  return [
    (value, at, out) => {
      if (!types.some(type => TYPE_TESTS[type]!(value))) {
        out.push({ message: messages.type(types[0]!), path: at })
      }
    },
  ]
}

function valueChecks(node: Node, { messages }: Context): Check[] {
  const checks: Check[] = []
  if (Array.isArray(node.enum)) {
    const values = node.enum
    checks.push((value, at, out) => {
      if (!values.some(item => deepEqual(item, value)))
        out.push({ message: messages.enum(), path: at })
    })
  }
  if (own(node, 'const')) {
    const expected = node.const
    checks.push((value, at, out) => {
      if (!deepEqual(expected, value)) out.push({ message: messages.enum(), path: at })
    })
  }
  return checks
}

type LimitKey =
  | 'minimum'
  | 'maximum'
  | 'exclusiveMinimum'
  | 'exclusiveMaximum'
  | 'multipleOf'
  | 'minLength'
  | 'maxLength'
  | 'minItems'
  | 'maxItems'

/** A keyword with a number: `measure` reads the number of a value, or nothing if it does not apply. */
interface LimitRule {
  key: LimitKey
  measure: (value: unknown) => number | undefined
  fails: (measured: number, limit: number) => boolean
}

const numberOf = (value: unknown) => (typeof value === 'number' ? value : undefined)
const lengthOfText = (value: unknown) => (typeof value === 'string' ? [...value].length : undefined)
const lengthOfList = (value: unknown) => (Array.isArray(value) ? value.length : undefined)

const SCALAR_RULES: LimitRule[] = [
  { key: 'minimum', measure: numberOf, fails: (value, limit) => value < limit },
  { key: 'maximum', measure: numberOf, fails: (value, limit) => value > limit },
  { key: 'exclusiveMinimum', measure: numberOf, fails: (value, limit) => value <= limit },
  { key: 'exclusiveMaximum', measure: numberOf, fails: (value, limit) => value >= limit },
  {
    key: 'multipleOf',
    measure: numberOf,
    fails: (value, step) => {
      if (step <= 0) return false
      const ratio = value / step
      return Math.abs(ratio - Math.round(ratio)) > 1e-9
    },
  },
  { key: 'minLength', measure: lengthOfText, fails: (size, limit) => size < limit },
  { key: 'maxLength', measure: lengthOfText, fails: (size, limit) => size > limit },
]

const LIST_RULES: LimitRule[] = [
  { key: 'minItems', measure: lengthOfList, fails: (size, limit) => size < limit },
  { key: 'maxItems', measure: lengthOfList, fails: (size, limit) => size > limit },
]

function limitChecks(node: Node, rules: LimitRule[], { messages }: Context): Check[] {
  const checks: Check[] = []
  for (const { key, measure, fails } of rules) {
    const limit = node[key]
    if (typeof limit !== 'number') continue
    const message = messages[key] as (limit: number) => string
    checks.push((value, at, out) => {
      const measured = measure(value)
      if (measured !== undefined && fails(measured, limit)) {
        out.push({ message: message(limit), path: at })
      }
    })
  }
  return checks
}

function formatChecks(node: Node, { messages }: Context): Check[] {
  const { format } = node
  const test = typeof format === 'string' ? formatTest(format) : undefined
  if (typeof format !== 'string' || !test) return []
  return [
    (value, at, out) => {
      if (typeof value === 'string' && !test(value))
        out.push({ message: messages.format(format), path: at })
    },
  ]
}

function uniqueChecks(node: Node, { messages }: Context): Check[] {
  if (node.uniqueItems !== true) return []
  return [
    (value, at, out) => {
      if (Array.isArray(value) && new Set(value.map(stableKey)).size !== value.length) {
        out.push({ message: messages.uniqueItems(), path: at })
      }
    },
  ]
}

/** Where a node is: its path and its depth. */
interface Place {
  path: Path
  depth: number
}

function itemChecks(node: Node, { path, depth }: Place, context: Context): Check[] {
  if (Array.isArray(node.items)) {
    context.issues.push(`"items" as a list at ${where(path)} is not supported`)
  }
  if (!isObject(node.items)) return []
  const item = compileNode(node.items, [...path, '*'], depth + 1, context)
  return [
    (value, at, out) => {
      if (Array.isArray(value)) value.forEach((entry, index) => item(entry, [...at, index], out))
    },
  ]
}

/** The checks of an object: the required keys, the known keys and the other keys. */
interface ObjectRules {
  required: string[]
  children: (readonly [string, Check])[]
  known: Set<string>
  closed: boolean
  extra: Check | undefined
  messages: JsonSchemaMessages
}

/** The object that a check reads, where it is in the document, and where the issues go. */
interface Target {
  value: Node
  at: Path
  out: Issue[]
}

function checkRequired(rules: ObjectRules, { value, at, out }: Target) {
  for (const key of rules.required) {
    if (!own(value, key) || empty(value[key]))
      out.push({ message: rules.messages.required(), path: [...at, key] })
  }
}

function checkOthers(rules: ObjectRules, { value, at, out }: Target) {
  const { known, extra, messages } = rules
  for (const key of Object.keys(value)) {
    if (known.has(key)) continue
    if (extra) extra(value[key], [...at, key], out)
    else out.push({ message: messages.additionalProperties(), path: [...at, key] })
  }
}

function checkObject(rules: ObjectRules): Check {
  const { children, closed, extra } = rules
  return (value, at, out) => {
    if (!isObject(value)) return
    checkRequired(rules, { value, at, out })
    for (const [key, check] of children) {
      // An optional property with no value has nothing to check.
      if (own(value, key) && !empty(value[key])) check(value[key], [...at, key], out)
    }
    if (closed || extra) checkOthers(rules, { value, at, out })
  }
}

const requiredKeys = ({ required }: Node): string[] =>
  Array.isArray(required) ? required.filter(key => typeof key === 'string') : []

function propertyChecks(node: Node, { path, depth }: Place, context: Context): Check[] {
  const properties = isObject(node.properties) ? node.properties : {}
  const required = requiredKeys(node)
  const children = Object.entries(properties).map(
    ([key, child]) => [key, compileNode(child, [...path, key], depth + 1, context)] as const,
  )
  const extra = isObject(node.additionalProperties)
    ? compileNode(node.additionalProperties, [...path, '*'], depth + 1, context)
    : undefined
  const closed = node.additionalProperties === false
  if (required.length === 0 && children.length === 0 && !closed && !extra) return []
  const known = new Set(Object.keys(properties))
  return [checkObject({ required, children, known, closed, extra, messages: context.messages })]
}

function compileNode(node: unknown, path: Path, depth: number, context: Context): Check {
  if (depth > MAX_DEPTH) throw new TooDeep()
  if (!isObject(node)) return () => {}

  reportUnsupported(node, path, context.issues)
  const place: Place = { path, depth }
  const checks: Check[] = [
    ...typeChecks(node, context),
    ...valueChecks(node, context),
    ...limitChecks(node, SCALAR_RULES, context),
    ...formatChecks(node, context),
    ...limitChecks(node, LIST_RULES, context),
    ...uniqueChecks(node, context),
    ...itemChecks(node, place, context),
    ...propertyChecks(node, place, context),
  ]
  return (value, at, out) => {
    for (const check of checks) check(value, at, out)
  }
}

/**
 * Compiles a subset of JSON Schema to a Standard Schema validator, for forms that a model
 * writes. It does not support `pattern` (a regular expression from a model can stop the page),
 * references or combinators. Each keyword that it does not support is in `issues`, and the
 * validator then does not check it. The server must validate the data again.
 */
export function compileJsonSchema(
  schema: unknown,
  options: { messages?: Partial<JsonSchemaMessages> } = {},
): { validator: StandardSchema<unknown>; issues: string[] } {
  const messages = { ...defaultJsonSchemaMessages, ...options.messages }
  const issues: string[] = []
  const context: Context = { messages, issues }

  let root: Check = () => {}
  if (!isObject(schema)) {
    issues.push('The schema is not an object')
  } else {
    try {
      root = compileNode(schema, [], 1, context)
    } catch (error) {
      if (!(error instanceof TooDeep)) throw error
      issues.length = 0
      issues.push(`The schema is deeper than ${MAX_DEPTH} levels`)
    }
  }

  const validator: StandardSchema<unknown> = {
    '~standard': {
      version: 1,
      vendor: 'marquetry-json-schema',
      validate(value) {
        const found: Issue[] = []
        root(value, [], found)
        return found.length === 0 ? { value } : { issues: found }
      },
    },
  }
  return { validator, issues }
}
