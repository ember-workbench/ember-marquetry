import { getAt, isPlainObject, isUnsafeKey, parsePointer } from './pointer'

/** An RFC 6902 JSON Patch operation. */
export type PatchOp =
  | { op: 'add' | 'replace' | 'test'; path: string; value: unknown }
  | { op: 'remove'; path: string }
  | { op: 'move' | 'copy'; from: string; path: string }

export class PatchError extends Error {
  override name = 'PatchError'
}

const INDEX = /^(0|[1-9]\d*)$/

function arrayIndex(key: string, length: number, allowEnd: boolean): number {
  if (key === '-' && allowEnd) return length
  if (!INDEX.test(key)) throw new PatchError(`"${key}" is not an array index`)
  const index = Number(key)
  if (index > length || (index === length && !allowEnd)) {
    throw new PatchError(`The array index ${index} is out of range`)
  }
  return index
}

function safeKey(key: string): string {
  if (isUnsafeKey(key)) throw new PatchError(`The key "${key}" is not permitted`)
  return key
}

function setInArray(doc: unknown[], segments: string[], value: unknown, insert: boolean) {
  const [key, ...rest] = segments as [string, ...string[]]
  const last = rest.length === 0
  const index = arrayIndex(key, doc.length, last)
  const copy = doc.slice()
  if (!last) copy[index] = setIn(doc[index], rest, value, insert)
  else if (insert) copy.splice(index, 0, value)
  else copy[index] = value
  return copy
}

function setInObject(
  doc: Record<string, unknown>,
  segments: string[],
  value: unknown,
  insert: boolean,
) {
  const [key, ...rest] = segments as [string, ...string[]]
  safeKey(key)
  const child = Object.hasOwn(doc, key) ? doc[key] : undefined
  return { ...doc, [key]: setIn(child, rest, value, insert) }
}

/**
 * Writes `value` at `segments` and returns a new document. Branches that the write does not
 * touch keep their identity. A parent that does not exist becomes an object: models often
 * send a child before its parent.
 */
function setIn(doc: unknown, segments: string[], value: unknown, insert: boolean): unknown {
  if (segments.length === 0) return value
  const [key, ...rest] = segments as [string, ...string[]]

  if (Array.isArray(doc)) return setInArray(doc, segments, value, insert)
  if (doc === undefined || doc === null) {
    if (key === '-' && rest.length === 0) return [value]
    return { [safeKey(key)]: setIn(undefined, rest, value, insert) }
  }
  if (isPlainObject(doc)) return setInObject(doc, segments, value, insert)
  throw new PatchError(`Cannot write "${key}" on a value that is not an object or an array`)
}

function removeIn(doc: unknown, segments: string[]): unknown {
  const [key, ...rest] = segments as [string, ...string[]]
  const last = rest.length === 0

  if (Array.isArray(doc)) {
    const index = arrayIndex(key, doc.length, false)
    const copy = doc.slice()
    if (last) copy.splice(index, 1)
    else copy[index] = removeIn(doc[index], rest)
    return copy
  }
  if (isPlainObject(doc) && !isUnsafeKey(key) && Object.hasOwn(doc, key)) {
    const copy = { ...doc }
    if (last) delete copy[key]
    else copy[key] = removeIn(doc[key], rest)
    return copy
  }
  throw new PatchError(`The path segment "${key}" does not exist`)
}

function removeAt(doc: unknown, segments: string[]): unknown {
  if (segments.length === 0) throw new PatchError('Cannot remove the whole document')
  return removeIn(doc, segments)
}

export function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((item, i) => deepEqual(item, b[i]))
  }
  if (isPlainObject(a) && isPlainObject(b)) {
    const keys = Object.keys(a)
    return (
      keys.length === Object.keys(b).length &&
      keys.every(key => Object.hasOwn(b, key) && deepEqual(a[key], b[key]))
    )
  }
  return false
}

function pointerOf(op: PatchOp, field: 'path' | 'from'): string[] {
  const pointer = (op as Record<string, unknown>)[field]
  if (typeof pointer !== 'string') throw new PatchError(`The operation has no "${field}"`)
  try {
    return parsePointer(pointer)
  } catch (error) {
    throw new PatchError((error as Error).message)
  }
}

/** The value of an operation. A model can leave it out, and then the operation is not valid. */
function valueOf(op: Extract<PatchOp, { value: unknown }>): unknown {
  if (!Object.hasOwn(op, 'value')) throw new PatchError('The operation has no "value"')
  return op.value
}

function transfer(doc: unknown, op: Extract<PatchOp, { from: string }>): unknown {
  const from = pointerOf(op, 'from')
  const path = pointerOf(op, 'path')
  const value = getAt(doc, op.from)
  if (value === undefined) throw new PatchError(`The path "${op.from}" does not exist`)
  const base = op.op === 'move' ? removeIn(doc, from) : doc
  return setIn(base, path, value, true)
}

function testValue(doc: unknown, op: Extract<PatchOp, { value: unknown }>): unknown {
  pointerOf(op, 'path')
  if (!deepEqual(getAt(doc, op.path), valueOf(op))) {
    throw new PatchError(`The test of "${op.path}" failed`)
  }
  return doc
}

/**
 * Applies one RFC 6902 operation and returns the new document. The input does not change.
 *
 * Two rules are less strict than the RFC, because models make these errors often: an `add`
 * creates the parents that do not exist, and a `replace` of a key that does not exist is an
 * `add`.
 */
export function applyPatch(doc: unknown, op: PatchOp): unknown {
  switch (op.op) {
    case 'add':
      return setIn(doc, pointerOf(op, 'path'), valueOf(op), true)
    case 'replace':
      return setIn(doc, pointerOf(op, 'path'), valueOf(op), false)
    case 'remove':
      return removeAt(doc, pointerOf(op, 'path'))
    case 'move':
    case 'copy':
      return transfer(doc, op)
    case 'test':
      return testValue(doc, op)
    default:
      throw new PatchError(`"${String((op as { op: unknown }).op)}" is not a patch operation`)
  }
}
