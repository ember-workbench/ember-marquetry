import {
  applyPatch,
  getAt,
  parsePointer,
  type ActionCall,
  type PatchOp,
  type Spec,
  type SpecElement,
} from '@ember-marquetry/core'

/** The catalog action that sends an A2UI event to the agent. */
export const A2UI_EVENT = 'a2ui.event'
/** The catalog action that opens a URL. The app decides which URLs it permits. */
export const A2UI_OPEN_URL = 'a2ui.openUrl'

const VERSIONS = ['v0.9', 'v0.9.1']
const UNSAFE_IDS = new Set(['__proto__', 'constructor', 'prototype'])
/** The components whose `value` the user changes. */
const INPUTS = new Set(['TextField', 'CheckBox', 'ChoicePicker', 'Slider', 'DateTimeInput'])
/** The component keys that do not become props. */
const STRUCTURE = new Set([
  'id',
  'component',
  'children',
  'child',
  'tabs',
  'trigger',
  'content',
  'action',
  'checks',
])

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

type Json = Record<string, unknown>

function isObject(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isId(value: unknown): value is string {
  return typeof value === 'string' && value !== '' && !UNSAFE_IDS.has(value)
}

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

const UNSUPPORTED = Symbol('unsupported')

/** What a conversion of one message needs: the surface and the list of issues. */
interface Context {
  surfaceId: string
  issues: string[]
}

function isPathOnly(input: Json): input is { path: string } {
  return typeof input.path === 'string' && Object.keys(input).length === 1
}

/** Converts a value that the user changes: a path becomes a two-way binding. */
function convertBound(ctx: Context, input: unknown, where: string): unknown {
  return isObject(input) && isPathOnly(input)
    ? pathValue(input.path, true)
    : convertValue(ctx, input, where)
}

/** The context of one component: its id and the shared list of issues. */
interface Scope extends Context {
  id: string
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
function safeEntries(ctx: Context, input: Json, where: string): [string, unknown][] {
  return Object.entries(input).filter(([key]) => {
    if (key === '__proto__') ctx.issues.push(`${where}.__proto__: this key is not permitted`)
    return key !== '__proto__'
  })
}

function convertValue(ctx: Context, input: unknown, where: string): unknown {
  if (Array.isArray(input)) {
    return input
      .map((item, i) => convertValue(ctx, item, `${where}[${i}]`))
      .filter(v => v !== UNSUPPORTED)
  }
  if (!isObject(input)) return input
  if (isPathOnly(input)) return pathValue(input.path, false)
  if (typeof input.call === 'string') return callValue(ctx, input, where)
  const out: Json = {}
  for (const [key, item] of safeEntries(ctx, input, where)) {
    const converted = convertValue(ctx, item, `${where}.${key}`)
    if (converted !== UNSUPPORTED) out[key] = converted
  }
  return out
}

function eventAction(ctx: Scope, event: Json & { name: string }): ActionCall {
  const params: Json = { name: event.name, surfaceId: ctx.surfaceId, sourceComponentId: ctx.id }
  if (isObject(event.context)) {
    const context = convertValue(ctx, event.context, `${ctx.id}.action.context`)
    if (context !== UNSUPPORTED) params.context = context
  } else if (event.context !== undefined) {
    ctx.issues.push(
      `${ctx.id}: the context ${JSON.stringify(event.context)} of the action is not an object`,
    )
  }
  return { action: A2UI_EVENT, params }
}

/** Returns nothing when the converter cannot convert the URL. The issue is in the list then. */
function openUrlAction(ctx: Scope, args: Json): ActionCall | undefined {
  const url = convertValue(ctx, args.url, `${ctx.id}.action.url`)
  return url === UNSUPPORTED ? undefined : { action: A2UI_OPEN_URL, params: { url } }
}

function convertAction(ctx: Scope, input: unknown): ActionCall | undefined {
  const field = (name: string) =>
    isObject(input) && isObject(input[name]) ? input[name] : undefined
  const event = field('event')
  if (event && typeof event.name === 'string') {
    return eventAction(ctx, { ...event, name: event.name })
  }
  const call = field('functionCall')
  if (call?.call === 'openUrl' && isObject(call.args)) return openUrlAction(ctx, call.args)
  ctx.issues.push(
    `${ctx.id}: the action ${call ? `"${String(call.call)}"` : JSON.stringify(input)} is not supported`,
  )
  return undefined
}

/** Converts a list of child ids, and reports each item that is not an id. */
function listChildren(ctx: Scope, children: unknown[]): string[] {
  for (const bad of children.filter(c => !isId(c))) {
    ctx.issues.push(`${ctx.id}: the child ${JSON.stringify(bad)} is not a component id`)
  }
  return children.filter(isId)
}

function isTemplate(value: unknown): value is { componentId: string; path: string } {
  return isObject(value) && isId(value.componentId) && typeof value.path === 'string'
}

/** Converts a template of children (`componentId` and `path`) to a child and a repeat. */
function templateChildren(ctx: Scope, children: { componentId: string; path: string }) {
  const repeat = children.path.startsWith('/') ? { each: children.path } : undefined
  if (!repeat) ctx.issues.push(`${ctx.id}: a template with a relative path is not supported`)
  return { children: [children.componentId], repeat }
}

/** Picks the children from a list, a template or a single child. */
function pickChildren(ctx: Scope, component: Json, out: SpecElement) {
  const { children, child } = component
  if (Array.isArray(children)) {
    out.children = listChildren(ctx, children)
    return
  }
  if (isTemplate(children)) {
    const template = templateChildren(ctx, children)
    out.children = template.children
    if (template.repeat) out.repeat = template.repeat
    return
  }
  if (isId(child)) out.children = [child]
  if (children !== undefined) {
    ctx.issues.push(`${ctx.id}: "children" is not a list of ids or a template`)
  }
}

function convertChildren(ctx: Scope, component: Json, out: SpecElement) {
  pickChildren(ctx, component, out)
  const { children, child } = component
  if (child === undefined) return
  if (Array.isArray(children) || isTemplate(children)) {
    ctx.issues.push(`${ctx.id}: "child" is not applied, because "children" is there`)
  } else if (!isId(child)) {
    ctx.issues.push(`${ctx.id}: the child ${JSON.stringify(child)} is not a component id`)
  }
}

/** Converts tabs to the titles and the child ids. Returns nothing when there are no tabs. */
function convertTabs(
  ctx: Scope,
  tabs: unknown,
): { titles: { title?: unknown }[]; children: string[] } | undefined {
  if (tabs === undefined) return undefined
  if (!Array.isArray(tabs)) {
    ctx.issues.push(`${ctx.id}: "tabs" is not a list`)
    return undefined
  }
  const list = tabs.filter((tab, i) => {
    if (!isObject(tab)) ctx.issues.push(`${ctx.id}: the tab ${i} is not an object`)
    else if (!isId(tab.child)) ctx.issues.push(`${ctx.id}: the tab ${i} has no child id`)
    else return true
    return false
  })
  return {
    titles: list.map((tab, i) => {
      const title = convertValue(ctx, tab.title, `${ctx.id}.tabs[${i}].title`)
      return title === UNSUPPORTED ? {} : { title }
    }),
    children: list.map(tab => tab.child).filter(isId),
  }
}

/** Makes a list of one id, or an empty list when the value is not an id. */
function idList(value: unknown): string[] {
  return isId(value) ? [value] : []
}

function convertSlots(ctx: Scope, component: Json, out: SpecElement) {
  const { trigger, content } = component
  for (const [name, slot] of Object.entries({ trigger, content })) {
    if (slot !== undefined && !isId(slot)) {
      ctx.issues.push(`${ctx.id}: the ${name} ${JSON.stringify(slot)} is not a component id`)
    }
  }
  if (!isId(trigger) && !isId(content)) return
  out.slots = { trigger: idList(trigger), content: idList(content) }
}

/** Converts the keys of a component that become props. */
function convertProps(ctx: Scope, type: string, component: Json): Json {
  const props: Json = {}
  for (const [key, raw] of safeEntries(ctx, component, ctx.id)) {
    if (STRUCTURE.has(key)) continue
    const where = `${ctx.id}.${key}`
    const converted =
      key === 'value' && INPUTS.has(type)
        ? convertBound(ctx, raw, where)
        : convertValue(ctx, raw, where)
    if (converted !== UNSUPPORTED) props[key] = converted
  }
  return props
}

function convertElement(
  ctx: Context,
  component: Json,
): { id: string; element: SpecElement } | undefined {
  const { id, component: type } = component
  if (!isId(id) || typeof type !== 'string') {
    ctx.issues.push(
      `A component has no valid id or no type: ${JSON.stringify(component).slice(0, 80)}`,
    )
    return undefined
  }
  const scope: Scope = { ...ctx, id }
  const props = convertProps(scope, type, component)
  const out: SpecElement = { type, props }
  convertChildren(scope, component, out)
  const tabs = convertTabs(scope, component.tabs)
  if (tabs) {
    if (out.children) {
      ctx.issues.push(`${id}: the children are not applied, because "tabs" is there`)
    }
    props.tabs = tabs.titles
    out.children = tabs.children
  }
  convertSlots(scope, component, out)
  if (component.action !== undefined) {
    const call = convertAction(scope, component.action)
    if (call) out.on = { action: call }
  }
  if (component.checks !== undefined) ctx.issues.push(`${id}: checks are not supported`)
  return { id, element: out }
}

/** Makes the patches for the `components` of an updateComponents message. */
function componentOps(ctx: Context, components: unknown): PatchOp[] {
  const ops: PatchOp[] = []
  if (!Array.isArray(components)) ctx.issues.push('"components" is not a list')
  for (const component of Array.isArray(components) ? components : []) {
    if (!isObject(component)) {
      ctx.issues.push(`A component is not an object: ${JSON.stringify(component)}`)
      continue
    }
    const converted = convertElement(ctx, component)
    if (converted) {
      ops.push({
        op: 'add',
        path: `/elements/${converted.id.replace(/~/g, '~0').replace(/\//g, '~1')}`,
        value: converted.element,
      })
    }
  }
  return ops
}

/** Makes the patch that replaces the whole data model. */
function wholeModelOps(body: Json, hasValue: boolean, issues: string[]): PatchOp[] {
  if (hasValue && !isObject(body.value)) {
    issues.push('The whole data model must be an object')
    return []
  }
  return [{ op: 'replace', path: '/state', value: hasValue ? body.value : {} }]
}

/** Makes the patch that removes a path. A list keeps its length: the item becomes null. */
function removeOps(spec: Spec, path: string, segments: string[]): PatchOp[] {
  if (getAt(spec.state, path) === undefined) return []
  const parent = getAt(spec.state, path.slice(0, path.lastIndexOf('/')))
  // A2UI keeps the length of a list: the item becomes empty and stays in its place.
  if (Array.isArray(parent) && segments.length > 0) {
    return [{ op: 'replace', path: `/state${path}`, value: null }]
  }
  return [{ op: 'remove', path: `/state${path}` }]
}

function dataOps(spec: Spec, body: Json, issues: string[]): PatchOp[] {
  const path = typeof body.path === 'string' && body.path !== '/' ? body.path : ''
  const hasValue = Object.hasOwn(body, 'value') && body.value !== undefined
  if (path === '') return wholeModelOps(body, hasValue, issues)
  let segments: string[]
  try {
    segments = parsePointer(path)
  } catch {
    issues.push(`"${path}" is not a JSON pointer`)
    return []
  }
  if (hasValue) return [{ op: 'replace', path: `/state${path}`, value: body.value }]
  return removeOps(spec, path, segments)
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
  for (const other of MESSAGE_KEYS) {
    if (other !== key && message[other] !== undefined) {
      issues.push(`"${other}" is not applied: the message has "${key}" too`)
    }
  }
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
    const known = key === 'updateComponents' ? ['components'] : ['path', 'value']
    reportKeys(key, body, known, issues)
    const ops =
      key === 'updateComponents'
        ? componentOps({ surfaceId, issues }, body.components)
        : dataOps(current, body, issues)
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
