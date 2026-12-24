import type { PatchOp, SpecElement } from '@ember-marquetry/core'
import { convertAction } from './actions'
import { applyTabs, convertChildren, convertSlots } from './children'
import { isId, isObject, type Context, type Json, type Scope } from './context'
import { convertBound, convertValue, safeEntries, UNSUPPORTED } from './values'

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

function applyAction(ctx: Scope, action: unknown, out: SpecElement) {
  if (action === undefined) return
  const call = convertAction(ctx, action)
  if (call) out.on = { action: call }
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
  applyTabs(scope, component, out)
  convertSlots(scope, component, out)
  applyAction(scope, component.action, out)
  if (component.checks !== undefined) ctx.issues.push(`${id}: checks are not supported`)
  return { id, element: out }
}

/** Makes the patches for the `components` of an updateComponents message. */
export function componentOps(ctx: Context, components: unknown): PatchOp[] {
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
