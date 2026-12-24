import { applyPatch, type PatchOp, type Spec } from '@ember-marquetry/core'
import { componentOps } from './components'
import { isId, isObject, type Context, type Json } from './context'
import { dataOps } from './data-model'

export { A2UI_EVENT, A2UI_OPEN_URL } from './actions'

const VERSIONS = ['v0.9', 'v0.9.1']

export interface A2uiResult {
  surfaceId?: string
  /** Patches to the Marquetry spec of the surface. */
  ops: PatchOp[]
  deleted?: boolean
  /** What the converter did not convert. Nothing is dropped without an issue. */
  issues: string[]
}

export interface A2uiConverter {
  /** Converts one A2UI server message. */
  push(message: unknown): A2uiResult
  /** The spec of a surface after the messages so far. */
  spec(surfaceId: string): Spec | undefined
  readonly surfaceIds: string[]
}

export interface A2uiEventParams {
  name: string
  surfaceId: string
  sourceComponentId: string
  context?: Record<string, unknown>
}

const MESSAGE_KEYS = ['createSurface', 'updateComponents', 'updateDataModel', 'deleteSurface']

/** Reports each key of the body of a message that the converter does not read. */
function reportKeys(kind: string, body: Json, known: string[], issues: string[]) {
  for (const key of Object.keys(body)) {
    if (key !== 'surfaceId' && !known.includes(key)) {
      issues.push(`${kind}: "${key}" is not applied`)
    }
  }
}

/** Reports each other kind of message. The converter applies one kind only. */
function reportOtherKinds(message: Json, key: string, issues: string[]) {
  for (const other of MESSAGE_KEYS) {
    if (other !== key && message[other] !== undefined) {
      issues.push(`"${other}" is not applied: the message has "${key}" too`)
    }
  }
}

/** Finds the kind of a message and its body. Reports a message that has none. */
function parseMessage(
  message: Json,
  issues: string[],
): { key: string; body: Json; surfaceId: string } | undefined {
  if (!VERSIONS.includes(message.version as string)) {
    issues.push(`The version ${JSON.stringify(message.version)} is not v0.9 or v0.9.1`)
  }
  const key = MESSAGE_KEYS.find(name => isObject(message[name]))
  const body = key ? (message[key] as Json) : undefined
  if (!key || !body || !isId(body.surfaceId)) {
    issues.push('The message is not an A2UI v0.9 server message with a surfaceId')
    return undefined
  }
  reportOtherKinds(message, key, issues)
  return { key, body, surfaceId: body.surfaceId }
}

function createSurface(surfaces: Map<string, Spec>, ctx: Context, body: Json): A2uiResult {
  const { surfaceId, issues } = ctx
  if (surfaces.has(surfaceId)) {
    issues.push(`The surface "${surfaceId}" already exists`)
    return { surfaceId, ops: [], issues }
  }
  // The converter makes a spec only. A theme and the data model of client messages are for the app.
  reportKeys('createSurface', body, ['catalogId'], issues)
  const spec: Spec = { root: 'root', elements: {}, state: {} }
  surfaces.set(surfaceId, spec)
  return { surfaceId, ops: [{ op: 'replace', path: '', value: spec }], issues }
}

/** Applies each op to the spec. An op that does not apply is reported and left out. */
function applyOps(
  spec: Spec,
  ops: PatchOp[],
  issues: string[],
): { next: Spec; applied: PatchOp[] } {
  let next: unknown = spec
  const applied: PatchOp[] = []
  for (const op of ops) {
    try {
      next = applyPatch(next, op)
      applied.push(op)
    } catch (error) {
      issues.push(`The patch to "${op.path}" does not apply: ${(error as Error).message}`)
    }
  }
  return { next: next as Spec, applied }
}

/** Makes the patches for a message that changes a surface. */
function updateOps(key: string, ctx: Context, current: Spec, body: Json): PatchOp[] {
  if (key === 'updateComponents') {
    reportKeys(key, body, ['components'], ctx.issues)
    return componentOps(ctx, body.components)
  }
  reportKeys(key, body, ['path', 'value'], ctx.issues)
  return dataOps(current, body, ctx.issues)
}

/**
 * Converts A2UI v0.9 server messages to Marquetry spec patches. The element types keep the
 * A2UI component names (`Text`, `Column`, `Button`), so the app needs a catalog and a registry
 * for those names.
 */
export function createA2uiConverter(): A2uiConverter {
  const surfaces = new Map<string, Spec>()

  function push(message: unknown): A2uiResult {
    const issues: string[] = []
    if (!isObject(message)) return { ops: [], issues: ['The message is not an object'] }
    const parsed = parseMessage(message, issues)
    if (!parsed) return { ops: [], issues }
    const { key, body, surfaceId } = parsed
    if (key === 'createSurface') return createSurface(surfaces, { surfaceId, issues }, body)
    const current = surfaces.get(surfaceId)
    if (!current) {
      issues.push(`The surface "${surfaceId}" does not exist`)
      return { surfaceId, ops: [], issues }
    }
    if (key === 'deleteSurface') {
      reportKeys(key, body, [], issues)
      surfaces.delete(surfaceId)
      return { surfaceId, ops: [], deleted: true, issues }
    }
    const ops = updateOps(key, { surfaceId, issues }, current, body)
    const { next, applied } = applyOps(current, ops, issues)
    surfaces.set(surfaceId, next)
    return { surfaceId, ops: applied, issues }
  }

  return {
    push,
    spec: surfaceId => surfaces.get(surfaceId),
    get surfaceIds() {
      return [...surfaces.keys()]
    },
  }
}

/** Reads JSONL text. A line that is not JSON is reported and left out. */
function parseJsonl(text: string, issues: string[]): unknown[] {
  const messages: unknown[] = []
  for (const line of text.split(/\r?\n/)) {
    if (line.trim() === '') continue
    try {
      messages.push(JSON.parse(line))
    } catch {
      issues.push(`A line is not JSON: ${line.slice(0, 80)}`)
    }
  }
  return messages
}

/**
 * Copies the messages of a list. A value that is not iterable gives the TypeError of a spread
 * call, as before. The copy is not a spread call, so a long list does not fill the stack.
 */
function copyList(input: readonly unknown[]): unknown[] {
  const method: unknown = (input as { [Symbol.iterator]?: unknown } | null | undefined)?.[
    Symbol.iterator
  ]
  if (typeof method === 'function') {
    return [...{ [Symbol.iterator]: () => method.call(input) as Iterator<unknown> }]
  }
  const sink: unknown[] = []
  sink.push(...input)
  return sink
}

/** Converts a list of messages, or JSONL text, to the spec of each surface. */
export function convertA2ui(input: string | readonly unknown[]): {
  specs: Record<string, Spec>
  issues: string[]
} {
  const converter = createA2uiConverter()
  const issues: string[] = []
  const messages = typeof input === 'string' ? parseJsonl(input, issues) : copyList(input)
  for (const message of messages) issues.push(...converter.push(message).issues)
  const specs: Record<string, Spec> = {}
  for (const id of converter.surfaceIds) specs[id] = converter.spec(id)!
  return { specs, issues }
}

/** Makes the A2UI client message for the resolved params of an `a2ui.event` action. */
export function toA2uiAction(params: A2uiEventParams, now: Date = new Date()) {
  return {
    version: 'v0.9.1' as const,
    action: {
      name: params.name,
      surfaceId: params.surfaceId,
      sourceComponentId: params.sourceComponentId,
      timestamp: now.toISOString(),
      context: params.context ?? {},
    },
  }
}
