import { isObject, type Context, type Json } from './context'

/** Converts the tokens of a formatString value. Returns `undefined` for a function call. */
function template(value: string): string | undefined {
  let supported = true
  const out = value.replace(/(\\?)\$\{([^}]*)\}/g, (match, escape: string, token: string) => {
    if (escape) return match
    const name = token.trim()
    if (name.includes('(') || name.includes('$')) supported = false
    return name.startsWith('/') ? `\${${name}}` : `\${$item/${name}}`
  })
  return supported ? out : undefined
}

/** The result of a value that the converter cannot convert. The issue is in the list then. */
export const UNSUPPORTED = Symbol('unsupported')

function isPathOnly(input: Json): input is { path: string } {
  return typeof input.path === 'string' && Object.keys(input).length === 1
}

/** Makes a binding or a reference for a value that is only a `path`. */
function pathValue(path: string, bind: boolean): unknown {
  const absolute = path.startsWith('/')
  const pointer = absolute ? path : `/${path}`
  if (absolute) return bind ? { $bind: pointer } : { $state: pointer }
  return bind ? { $bindItem: pointer } : { $item: pointer }
}

/** Converts a function call value. Returns `UNSUPPORTED` and reports it when it cannot. */
function callValue(ctx: Context, input: Json, where: string): unknown {
  const call = String(input.call)
  const text = isObject(input.args) ? input.args.value : undefined
  const converted = call === 'formatString' && typeof text === 'string' ? template(text) : undefined
  if (converted !== undefined) return { $template: converted }
  ctx.issues.push(
    call === 'formatString'
      ? `${where}: this formatString calls a function, which the converter does not support`
      : `${where}: the function "${call}" is not supported`,
  )
  return UNSUPPORTED
}

/** The entries of an object. A write of `__proto__` sets a prototype, so that key is reported. */
export function safeEntries(ctx: Context, input: Json, where: string): [string, unknown][] {
  return Object.entries(input).filter(([key]) => {
    if (key === '__proto__') ctx.issues.push(`${where}.__proto__: this key is not permitted`)
    return key !== '__proto__'
  })
}

const NESTED = Symbol('nested')

/** Converts a value with no parts to convert: a plain value, a path or a call. */
function flatValue(ctx: Context, input: unknown, where: string): unknown {
  if (!isObject(input)) return input
  if (isPathOnly(input)) return pathValue(input.path, false)
  if (typeof input.call === 'string') return callValue(ctx, input, where)
  return NESTED
}

/** Converts a value of a component. The recursion has one function for each level. */
export function convertValue(ctx: Context, input: unknown, where: string): unknown {
  if (Array.isArray(input)) {
    return input
      .map((item, i) => convertValue(ctx, item, `${where}[${i}]`))
      .filter(v => v !== UNSUPPORTED)
  }
  const flat = flatValue(ctx, input, where)
  if (flat !== NESTED) return flat
  const out: Json = {}
  for (const [key, item] of safeEntries(ctx, input as Json, where)) {
    const converted = convertValue(ctx, item, `${where}.${key}`)
    if (converted !== UNSUPPORTED) out[key] = converted
  }
  return out
}

/** Converts a value that the user changes: a path becomes a two-way binding. */
export function convertBound(ctx: Context, input: unknown, where: string): unknown {
  return isObject(input) && isPathOnly(input)
    ? pathValue(input.path, true)
    : convertValue(ctx, input, where)
}
