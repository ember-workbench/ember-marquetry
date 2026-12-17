import type { ComponentDefinition, Issue, PropsResult } from './catalog'

/** What the checks need from a catalog. */
export interface CatalogLookup {
  component(type: unknown): ComponentDefinition | undefined
  knownAction(name: unknown): boolean
  validateProps(type: string, props: unknown): PropsResult
}

type PropRepair = {
  kind: 'removed-prop' | 'coerced-prop'
  prop: string
  from: unknown
  to?: unknown
}

type ResolvedRepair = {
  props: Record<string, unknown>
  repairs: PropRepair[]
  issues: Issue[]
}

function coercions(value: unknown): unknown[] {
  if (typeof value === 'string') {
    const out: unknown[] = []
    const text = value.trim()
    if (text !== '' && Number.isFinite(Number(text))) out.push(Number(text))
    if (text === 'true') out.push(true)
    if (text === 'false') out.push(false)
    return out
  }
  if (typeof value === 'number' || typeof value === 'boolean') return [String(value)]
  return []
}

function issuesFor(result: PropsResult, key: string): number {
  return result.ok ? 0 : result.issues.filter(issue => issue.path[0] === key).length
}

interface RepairState {
  validate: (props: Record<string, unknown>) => PropsResult
  locked: ReadonlySet<string>
  props: Record<string, unknown>
  result: PropsResult
  repairs: PropRepair[]
}

/** Tries the coercions of one prop. It keeps the first one that clears the issues of the prop. */
function coerceProp(state: RepairState, key: string) {
  for (const candidate of coercions(state.props[key])) {
    const attempt = { ...state.props, [key]: candidate }
    const next = state.validate(attempt)
    if (issuesFor(next, key) === 0) {
      state.repairs.push({ kind: 'coerced-prop', prop: key, from: state.props[key], to: candidate })
      state.props = attempt
      state.result = next
      return
    }
  }
}

function coerceProps(state: RepairState) {
  if (state.result.ok) return
  for (const key of new Set(state.result.issues.map(issue => issue.path[0]))) {
    if (typeof key !== 'string' || state.locked.has(key) || !Object.hasOwn(state.props, key))
      continue
    coerceProp(state, key)
  }
}

function removeProps(state: RepairState) {
  const { locked } = state
  for (const key of Object.keys(state.props)) {
    if (state.result.ok) break
    if (locked.has(key)) continue
    const { [key]: removed, ...attempt } = state.props
    const next = state.validate(attempt)
    const fewer = next.ok || (!state.result.ok && next.issues.length < state.result.issues.length)
    if (fewer) {
      state.repairs.push({ kind: 'removed-prop', prop: key, from: removed })
      state.props = attempt
      state.result = next
    }
  }
}

/**
 * Repairs resolved props. `locked` names the props that the caller cannot change, because
 * their raw value is an expression.
 */
export function repairResolved(
  validate: (props: Record<string, unknown>) => PropsResult,
  props: Record<string, unknown>,
  locked: ReadonlySet<string>,
): ResolvedRepair {
  const result = validate(props)
  if (result.ok || result.issues[0]?.code === 'unknown-type') {
    return { props, repairs: [], issues: result.ok ? [] : result.issues }
  }
  const state: RepairState = { validate, locked, props, result, repairs: [] }
  coerceProps(state)
  removeProps(state)
  return {
    props: state.props,
    repairs: state.repairs,
    issues: state.result.ok ? [] : state.result.issues,
  }
}
