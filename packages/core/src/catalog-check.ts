import type { ComponentDefinition, Issue, Repair, ValidateOptions } from './catalog'
import { repairResolved, type CatalogLookup } from './catalog-repair'
import { containsExpression, resolveProps, type Scope } from './expressions'
import { getAt, isPlainObject, joinPointer, setOwn } from './pointer'
import { actionCalls, childRefs, type ActionCall, type Spec, type SpecElement } from './spec'

interface VisitContext {
  scope: Scope
  skipProps: boolean
  ancestors: ReadonlySet<string>
}

/** The element with an id. A name that each object inherits, such as `__proto__`, has none. */
function elementOf(spec: Spec, id: string): SpecElement | undefined {
  const element: unknown = Object.hasOwn(spec.elements, id) ? spec.elements[id] : undefined
  return isPlainObject(element) ? (element as unknown as SpecElement) : undefined
}

/** The scope for the children of an element, and whether their props are skipped. */
function childContext(
  spec: Spec,
  element: SpecElement,
  { scope, skipProps }: VisitContext,
): { scope: Scope; skipProps: boolean } {
  const each = element.repeat?.each
  if (typeof each !== 'string') return { scope, skipProps }
  let list: unknown
  try {
    list = getAt(spec.state, each)
  } catch {
    list = undefined
  }
  if (Array.isArray(list) && list.length > 0) {
    const itemScope: Scope = {
      state: spec.state,
      item: list[0],
      index: 0,
      itemPath: `${each}${joinPointer([0])}`,
    }
    return { scope: itemScope, skipProps }
  }
  return { scope, skipProps: true }
}

/** Walks the tree from the root, with the scope that each element resolves against. */
function walk(
  lookup: CatalogLookup,
  spec: Spec,
  visit: (id: string, element: SpecElement, context: VisitContext) => void,
) {
  const seen = new Set<string>()
  const step = (id: string, context: VisitContext) => {
    const element = elementOf(spec, id)
    if (!element || seen.has(id)) return
    seen.add(id)
    visit(id, element, context)
    if (!lookup.component(element.type)) return

    const child = childContext(spec, element, context)
    const ancestors = new Set(context.ancestors).add(id)
    for (const ref of childRefs(element)) {
      if (!ancestors.has(ref.id)) step(ref.id, { ...child, ancestors })
    }
  }
  if (spec.root === null) return
  step(spec.root, { scope: { state: spec.state }, skipProps: false, ancestors: new Set() })
}

/** What a check needs besides the element: the catalog, the spec and the stream state. */
interface Check {
  lookup: CatalogLookup
  spec: Spec
  partial: boolean
}

/** One element that a check reads, with where the walk found it. */
interface Subject {
  check: Check
  id: string
  element: SpecElement
  context: VisitContext
}

function propIssues({ check, id, element, context }: Subject): Issue[] {
  if (context.skipProps) return []
  const resolved = resolveProps(element.props, context.scope).props
  const result = check.lookup.validateProps(element.type, resolved)
  return result.ok ? [] : result.issues.map(issue => ({ ...issue, elementId: id }))
}

function slotIssues({ id, element }: Subject, def: ComponentDefinition): Issue[] {
  const issues: Issue[] = []
  for (const slot of Object.keys(element.slots ?? {})) {
    if (def.slots?.includes(slot)) continue
    issues.push({
      code: 'unknown-slot',
      elementId: id,
      path: ['slots', slot],
      message: `${element.type} has no slot "${slot}"`,
    })
  }
  return issues
}

function refIssues({ check, id, element, context }: Subject): Issue[] {
  const issues: Issue[] = []
  for (const ref of childRefs(element)) {
    if (ref.id === id || context.ancestors.has(ref.id)) {
      issues.push({
        code: 'cycle',
        elementId: id,
        path: ref.path,
        message: `"${ref.id}" contains this element`,
      })
    } else if (!elementOf(check.spec, ref.id) && !check.partial) {
      issues.push({
        code: 'missing-child',
        elementId: id,
        path: ref.path,
        message: `The element "${ref.id}" does not exist`,
      })
    }
  }
  return issues
}

function eventIssues({ check, id, element }: Subject, def: ComponentDefinition): Issue[] {
  const issues: Issue[] = []
  for (const [event, value] of Object.entries(element.on ?? {})) {
    if (!def.events?.includes(event)) {
      issues.push({
        code: 'unknown-event',
        elementId: id,
        path: ['on', event],
        message: `${element.type} has no event "${event}"`,
      })
      continue
    }
    for (const call of actionCalls(value)) {
      if (check.lookup.knownAction(call?.action)) continue
      issues.push({
        code: 'unknown-action',
        elementId: id,
        path: ['on', event],
        message: `"${String(call?.action)}" is not in the catalog`,
      })
    }
  }
  return issues
}

function elementIssues(subject: Subject): Issue[] {
  const { check, id, element } = subject
  const def = check.lookup.component(element.type)
  if (!def) {
    return [
      {
        code: 'unknown-type',
        elementId: id,
        path: ['type'],
        message: `"${String(element.type)}" is not in the catalog`,
      },
    ]
  }
  const issues: Issue[] = propIssues(subject)
  if (element.children?.length && !def.children) {
    issues.push({
      code: 'children-not-allowed',
      elementId: id,
      path: ['children'],
      message: `${element.type} does not accept children`,
    })
  }
  issues.push(...slotIssues(subject, def))
  issues.push(...refIssues(subject))
  issues.push(...eventIssues(subject, def))
  return issues
}

export function validateSpec(
  lookup: CatalogLookup,
  spec: Spec,
  { partial = false }: ValidateOptions = {},
): Issue[] {
  if (spec.root === null || !elementOf(spec, spec.root)) {
    if (partial) return []
    return [{ code: 'no-root', path: ['root'], message: 'The spec has no root element' }]
  }
  const issues: Issue[] = []
  const check: Check = { lookup, spec, partial }
  walk(lookup, spec, (id, element, context) => {
    issues.push(...elementIssues({ check, id, element, context }))
  })
  return issues
}

interface ElementRepair {
  lookup: CatalogLookup
  spec: Spec
  id: string
  def: ComponentDefinition
  context: VisitContext
  partial: boolean
  repairs: Repair[]
}

function keepChild(ctx: ElementRepair, child: string): boolean {
  const cyclic = child === ctx.id || ctx.context.ancestors.has(child)
  const missing = !elementOf(ctx.spec, child) && !ctx.partial
  if (cyclic || missing) {
    ctx.repairs.push({ kind: 'removed-child', elementId: ctx.id, child })
  }
  return !cyclic && !missing
}

function repairChildren(
  ctx: ElementRepair,
  element: SpecElement,
): Partial<SpecElement> | undefined {
  if (!Array.isArray(element.children)) return undefined
  if (!ctx.def.children && element.children.length > 0) {
    for (const child of element.children) {
      ctx.repairs.push({ kind: 'removed-child', elementId: ctx.id, child })
    }
    return { children: [] }
  }
  const children = element.children.filter(child => keepChild(ctx, child))
  return children.length !== element.children.length ? { children } : undefined
}

/** The ids of one slot that stay, or nothing when the component does not have the slot. */
function repairSlot(ctx: ElementRepair, slot: string, ids: unknown): string[] | undefined {
  if (!ctx.def.slots?.includes(slot)) {
    ctx.repairs.push({ kind: 'removed-slot', elementId: ctx.id, slot })
    return undefined
  }
  return Array.isArray(ids) ? ids.filter(child => keepChild(ctx, child)) : []
}

const isSameSize = (kept: string[] | undefined, ids: unknown): boolean =>
  Array.isArray(ids) && kept?.length === ids.length

function repairSlots(ctx: ElementRepair, element: SpecElement): Partial<SpecElement> | undefined {
  if (!isPlainObject(element.slots)) return undefined
  const slots: Record<string, string[]> = {}
  let changed = false
  for (const [slot, ids] of Object.entries(element.slots)) {
    const kept = repairSlot(ctx, slot, ids)
    if (kept) slots[slot] = kept
    if (!isSameSize(kept, ids)) changed = true
  }
  return changed ? { slots } : undefined
}

function keepKnownCalls(ctx: ElementRepair, event: string, calls: ActionCall[]): ActionCall[] {
  return calls.filter(call => {
    const known = ctx.lookup.knownAction(call?.action)
    if (!known) {
      ctx.repairs.push({
        kind: 'removed-action',
        elementId: ctx.id,
        event,
        action: String(call?.action),
      })
    }
    return known
  })
}

/** The calls of one event that stay: the same value when each one stays, or nothing. */
function repairCalls(
  ctx: ElementRepair,
  event: string,
  value: ActionCall | ActionCall[],
): ActionCall | ActionCall[] | undefined {
  const calls = actionCalls(value)
  const kept = keepKnownCalls(ctx, event, calls)
  if (kept.length === calls.length) return value
  return Array.isArray(value) && kept.length > 0 ? kept : undefined
}

function repairEvents(ctx: ElementRepair, element: SpecElement): Partial<SpecElement> | undefined {
  if (!isPlainObject(element.on)) return undefined
  const on: Record<string, ActionCall | ActionCall[]> = {}
  let changed = false
  for (const [event, value] of Object.entries(element.on)) {
    if (!ctx.def.events?.includes(event)) {
      ctx.repairs.push({ kind: 'removed-event', elementId: ctx.id, event })
      changed = true
      continue
    }
    const kept = repairCalls(ctx, event, value)
    if (kept !== value) changed = true
    if (kept !== undefined || kept === value) on[event] = kept as ActionCall | ActionCall[]
  }
  return changed ? { on } : undefined
}

function repairElementProps(
  ctx: ElementRepair,
  element: SpecElement,
): Partial<SpecElement> | undefined {
  if (ctx.context.skipProps || !isPlainObject(element.props)) return undefined
  const raw = element.props
  const locked = new Set(Object.keys(raw).filter(key => containsExpression(raw[key])))
  const resolved = resolveProps(raw, ctx.context.scope).props
  const fixed = repairResolved(
    props => ctx.lookup.validateProps(element.type, props),
    resolved,
    locked,
  )
  if (fixed.repairs.length === 0) return undefined
  const props: Record<string, unknown> = {}
  for (const key of Object.keys(fixed.props)) {
    setOwn(props, key, locked.has(key) ? raw[key] : fixed.props[key])
  }
  for (const item of fixed.repairs) ctx.repairs.push({ ...item, elementId: ctx.id })
  return { props }
}

export function repairSpec(
  lookup: CatalogLookup,
  spec: Spec,
  options: ValidateOptions = {},
): { spec: Spec; repairs: Repair[]; issues: Issue[] } {
  const partial = options.partial ?? false
  const repairs: Repair[] = []
  const elements: Record<string, SpecElement> = { ...spec.elements }
  const fixers = [repairChildren, repairSlots, repairEvents, repairElementProps]

  walk(lookup, spec, (id, original, context) => {
    const def = lookup.component(original.type)
    if (!def) return
    const ctx: ElementRepair = { lookup, spec, id, def, context, partial, repairs }
    let element = original
    for (const fix of fixers) {
      const patch = fix(ctx, element)
      if (patch) element = { ...element, ...patch }
    }
    if (element !== original) elements[id] = element
  })

  const repaired = repairs.length > 0 ? { ...spec, elements } : spec
  return { spec: repaired, repairs, issues: validateSpec(lookup, repaired, options) }
}
