import { bindingPath, resolve, type Scope } from './expressions'
import type { PatchOp } from './patch'
import { getAt, parsePointer } from './pointer'
import type { ActionCall } from './spec'

/** Actions that change the state of the spec. Each catalog has them. */
export const STATE_ACTIONS = {
  'state.set': 'Sets the value at `path` to `value`.',
  'state.toggle': 'Changes the boolean at `path` to its opposite.',
  'state.push': 'Adds `value` to the end of the list at `path`.',
  'state.remove': 'Removes the value at `path`.',
} as const

export type StateActionName = keyof typeof STATE_ACTIONS

export function isStateAction(name: string): name is StateActionName {
  return Object.hasOwn(STATE_ACTIONS, name)
}

/** The params of a call, with each expression resolved. */
export function resolveAction(
  call: ActionCall,
  scope: Scope,
): { action: string; params: Record<string, unknown> } {
  return {
    action: call.action,
    params: (resolve(call.params ?? {}, scope) as Record<string, unknown>) ?? {},
  }
}

function statePath(call: ActionCall, scope: Scope): string {
  const raw = call.params?.path
  const path = typeof raw === 'string' ? raw : bindingPath(raw, scope)
  if (typeof path !== 'string' || !path.startsWith('/')) {
    throw new Error(`${call.action} needs a path that is a JSON pointer, for example "/user/name"`)
  }
  parsePointer(path)
  return path
}

/** Adds to the end of a list. A value that is not a list becomes a list with one item. */
function pushPatch(path: string, current: unknown, value: unknown): PatchOp {
  return Array.isArray(current)
    ? { op: 'add', path: `${path}/-`, value }
    : { op: 'replace', path, value: [value] }
}

/**
 * The patches that a state action makes. The paths are relative to the state object. `path`
 * is a JSON pointer, or a `$bind` or `$bindItem` expression.
 */
export function stateActionPatches(call: ActionCall, scope: Scope): PatchOp[] {
  if (!isStateAction(call.action)) throw new Error(`"${call.action}" is not a state action`)
  const path = statePath(call, scope)
  const current = getAt(scope.state, path)
  const value = resolve(call.params?.value, scope)

  switch (call.action) {
    case 'state.set':
      return [{ op: 'replace', path, value }]
    case 'state.toggle':
      return [{ op: 'replace', path, value: !current }]
    case 'state.push':
      return [pushPatch(path, current, value)]
    case 'state.remove':
      return current === undefined ? [] : [{ op: 'remove', path }]
  }
}
