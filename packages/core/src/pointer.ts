/** Keys that can reach or change a prototype. No pointer reads or writes them. */
const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype'])

export function isUnsafeKey(key: string): boolean {
  return UNSAFE_KEYS.has(key)
}

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Writes an own key. A plain write of `__proto__` sets the prototype of the object instead. */
export function setOwn(object: Record<string, unknown>, key: string, value: unknown): void {
  if (key !== '__proto__') object[key] = value
  else {
    const descriptor = { value, writable: true, enumerable: true, configurable: true }
    Object.defineProperty(object, key, descriptor)
  }
}

/** Splits an RFC 6901 JSON pointer into its segments. */
export function parsePointer(pointer: string): string[] {
  if (pointer === '') return []
  if (!pointer.startsWith('/')) {
    throw new Error(`A JSON pointer must start with "/": ${JSON.stringify(pointer)}`)
  }
  return pointer
    .slice(1)
    .split('/')
    .map(segment => segment.replace(/~1/g, '/').replace(/~0/g, '~'))
}

/** Makes an RFC 6901 JSON pointer from segments. */
export function joinPointer(segments: readonly (string | number)[]): string {
  return segments
    .map(segment => '/' + String(segment).replace(/~/g, '~0').replace(/\//g, '~1'))
    .join('')
}

/** Reads own properties only. Returns `undefined` for a path that does not exist. */
export function getAt(doc: unknown, pointer: string): unknown {
  let current = doc
  for (const key of parsePointer(pointer)) {
    if (Array.isArray(current)) {
      current = /^(0|[1-9]\d*)$/.test(key) ? current[Number(key)] : undefined
    } else if (isPlainObject(current) && !isUnsafeKey(key) && Object.hasOwn(current, key)) {
      current = current[key]
    } else {
      return undefined
    }
  }
  return current
}

/** `getAt` for pointers from a model: a pointer that is not valid gives `undefined`. */
export function safeGetAt(doc: unknown, pointer: unknown): unknown {
  if (typeof pointer !== 'string') return undefined
  if (pointer !== '' && !pointer.startsWith('/')) return undefined
  return getAt(doc, pointer)
}
