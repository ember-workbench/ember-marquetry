import { getAt, parsePointer, type PatchOp, type Spec } from '@ember-marquetry/core'
import { isObject, type Json } from './context'

/** Makes the patch that replaces the whole data model. */
function wholeModelOps(body: Json, hasValue: boolean, issues: string[]): PatchOp[] {
  if (hasValue && !isObject(body.value)) {
    issues.push('The whole data model must be an object')
    return []
  }
  return [{ op: 'replace', path: '/state', value: hasValue ? body.value : {} }]
}

/** Makes the patch that removes a path. A path that has no value gives no patch. */
function removeOps(spec: Spec, path: string): PatchOp[] {
  if (getAt(spec.state, path) === undefined) return []
  const parent = getAt(spec.state, path.slice(0, path.lastIndexOf('/')))
  // A2UI keeps the length of a list: the item becomes empty and stays in its place.
  if (Array.isArray(parent)) return [{ op: 'replace', path: `/state${path}`, value: null }]
  return [{ op: 'remove', path: `/state${path}` }]
}

/** The path of the message. The whole data model has the path "". */
function dataPath(body: Json): string {
  return typeof body.path === 'string' && body.path !== '/' ? body.path : ''
}

function isPointer(path: string): boolean {
  try {
    parsePointer(path)
    return true
  } catch {
    return false
  }
}

/** Makes the patches for an updateDataModel message. */
export function dataOps(spec: Spec, body: Json, issues: string[]): PatchOp[] {
  const path = dataPath(body)
  const hasValue = Object.hasOwn(body, 'value') && body.value !== undefined
  if (path === '') return wholeModelOps(body, hasValue, issues)
  if (!isPointer(path)) {
    issues.push(`"${path}" is not a JSON pointer`)
    return []
  }
  if (hasValue) return [{ op: 'replace', path: `/state${path}`, value: body.value }]
  return removeOps(spec, path)
}
