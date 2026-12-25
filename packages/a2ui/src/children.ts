import type { SpecElement } from '@ember-marquetry/core'
import { isId, isObject, type Json, type Scope } from './context'
import { convertValue, UNSUPPORTED } from './values'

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

export function convertChildren(ctx: Scope, component: Json, out: SpecElement) {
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

export function applyTabs(ctx: Scope, component: Json, out: SpecElement) {
  const tabs = convertTabs(ctx, component.tabs)
  if (!tabs) return
  if (out.children) {
    ctx.issues.push(`${ctx.id}: the children are not applied, because "tabs" is there`)
  }
  out.props!.tabs = tabs.titles
  out.children = tabs.children
}

/** Makes a list of one id, or an empty list when the value is not an id. */
function idList(value: unknown): string[] {
  return isId(value) ? [value] : []
}

export function convertSlots(ctx: Scope, component: Json, out: SpecElement) {
  const { trigger, content } = component
  for (const [name, slot] of Object.entries({ trigger, content })) {
    if (slot !== undefined && !isId(slot)) {
      ctx.issues.push(`${ctx.id}: the ${name} ${JSON.stringify(slot)} is not a component id`)
    }
  }
  if (!isId(trigger) && !isId(content)) return
  out.slots = { trigger: idList(trigger), content: idList(content) }
}
