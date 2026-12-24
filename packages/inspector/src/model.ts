import type { Catalog, Repair, Spec, StreamError } from '@ember-marquetry/core'
import type { MarquetryError } from '@ember-marquetry/ember'

/** One element in the tree of the spec. */
export interface InspectorNode {
  id: string
  /** The type of the element. Empty when the element does not exist. */
  type: string
  /** The slot of the parent that has the element. `undefined` for a child. */
  slot: string | undefined
  /** True when an element refers to this id and there is no element with it. */
  missing: boolean
  /** True when the element contains itself. The tree stops there. */
  cycle: boolean
  children: InspectorNode[]
}

/** The part of a catalog that the inspector uses. */
export type InspectorCatalog = Pick<Catalog, 'validate' | 'repair'>

const ids = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string') : []

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** The tree of the spec from its root: the children, then the slots of each element. */
export function specTree(spec: Spec): InspectorNode[] {
  if (typeof spec.root !== 'string') return []
  const visit = (id: string, slot: string | undefined, ancestors: Set<string>): InspectorNode => {
    const element: unknown = Object.hasOwn(spec.elements, id) ? spec.elements[id] : undefined
    const type = isObject(element) ? String(element['type']) : ''
    const cycle = ancestors.has(id)
    const node = { id, type, slot, missing: !isObject(element), cycle, children: [] }
    if (!isObject(element) || cycle) return node
    const below = new Set(ancestors).add(id)
    const slots = isObject(element['slots']) ? Object.entries(element['slots']) : []
    return {
      ...node,
      children: [
        ...ids(element['children']).map(child => visit(child, undefined, below)),
        ...slots.flatMap(([name, list]) => ids(list).map(child => visit(child, name, below))),
      ],
    }
  }
  return [visit(spec.root, undefined, new Set())]
}

export type ProblemSource = 'Stream' | 'Validation' | 'Repair' | 'Render'

/** One problem: where it comes from, where it is, and what it is. */
export interface Problem {
  source: ProblemSource
  /** An element id, or the line of the stream. */
  where: string
  message: string
}

type PartRepair = Extract<Repair, { kind: 'removed-slot' | 'removed-event' | 'removed-action' }>

function partMessage(repair: PartRepair): string {
  switch (repair.kind) {
    case 'removed-slot':
      return `Removed the slot "${repair.slot}"`
    case 'removed-event':
      return `Removed the event "${repair.event}"`
    case 'removed-action':
      return `Removed the action "${repair.action}" of the event "${repair.event}"`
  }
}

function repairMessage(repair: Repair): string {
  switch (repair.kind) {
    case 'removed-prop':
      return `Removed the prop "${repair.prop}"`
    case 'coerced-prop':
      return `Changed the prop "${repair.prop}" from ${JSON.stringify(repair.from)} to ${JSON.stringify(repair.to)}`
    case 'removed-child':
      return `Removed the child "${repair.child}"`
    default:
      return partMessage(repair)
  }
}

export interface ProblemSources {
  spec: Spec
  catalog?: InspectorCatalog | undefined
  streaming?: boolean | undefined
  streamErrors?: readonly StreamError[] | undefined
  errors?: readonly MarquetryError[] | undefined
}

const streamProblem = (error: StreamError): Problem => ({
  source: 'Stream',
  where: `line ${error.line}`,
  message: error.message,
})

const renderProblem = (error: MarquetryError): Problem => ({
  source: 'Render',
  where: error.elementId ?? error.action ?? '',
  message: `${error.code}: ${error.message}`,
})

/** The validation issues, then the repairs. Nothing with no catalog. */
function* catalogProblems(
  catalog: InspectorCatalog | undefined,
  spec: Spec,
  partial: boolean,
): Generator<Problem> {
  if (!catalog) return
  for (const issue of catalog.validate(spec, { partial })) {
    yield { source: 'Validation', where: issue.elementId ?? 'spec', message: issue.message }
  }
  for (const repair of catalog.repair(spec, { partial }).repairs) {
    yield { source: 'Repair', where: repair.elementId, message: repairMessage(repair) }
  }
}

/** Each problem, in this order: the stream, the validation, the repairs, then `@onError`. */
export function problems(sources: ProblemSources): Problem[] {
  const { spec, catalog } = sources
  const partial = sources.streaming ?? false
  const out = (sources.streamErrors ?? []).map(error => streamProblem(error))
  for (const problem of catalogProblems(catalog, spec, partial)) out.push(problem)
  for (const error of sources.errors ?? []) out.push(renderProblem(error))
  return out
}

/** JSON for a `pre` block. The inspector shows the spec as text, never as HTML. */
export const json = (value: unknown): string => JSON.stringify(value, null, 2) ?? 'undefined'
