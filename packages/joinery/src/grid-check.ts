import type { Spec } from '@ember-marquetry/core'
import { BREAKPOINTS, cascade, type Responsive } from './responsive.ts'
import { areaNames, checkAreas } from './tracks.ts'

/** A `GridArea` child that names an area that its `GridAreas` parent does not have. */
export interface GridAreaIssue {
  /** The id of the `GridAreas` element. */
  elementId: string
  /** The id of the `GridArea` child. */
  child: string
  area: string
  message: string
}

/** True for rows, or for an object with a breakpoint for each key. An expression is not. */
function isPlainAreas(areas: unknown): boolean {
  if (Array.isArray(areas)) return true
  const keys = typeof areas !== 'object' || areas === null ? [] : Object.keys(areas)
  // An expression is an object with a key that is not a breakpoint.
  return keys.length > 0 && keys.every(key => (BREAKPOINTS as readonly string[]).includes(key))
}

/** The area names of a `GridAreas` element in each breakpoint, or `null` for props to skip. */
function declared(areas: unknown): Set<string> | null {
  if (!isPlainAreas(areas)) return null
  const names = new Set<string>()
  const rows = cascade(areas as Responsive<string[][]>, [])
  for (const breakpoint of BREAKPOINTS) {
    const value: unknown = rows[breakpoint]
    // An expression, or rows that the schema refuses: the catalog reports those.
    if (!Array.isArray(value) || (value.length > 0 && checkAreas(value) !== null)) return null
    for (const name of areaNames(value)) names.add(name)
  }
  return names
}

/** The area that a `GridArea` child names, or `undefined` for a different element. */
function areaOf(spec: Spec, child: string): string | undefined {
  const part = Object.hasOwn(spec.elements, child) ? spec.elements[child] : undefined
  const area = part?.props?.['area']
  return part?.type === 'GridArea' && typeof area === 'string' ? area : undefined
}

/**
 * Finds each `GridArea` child that names an area that does not exist. The schema of one
 * element cannot see its parent, so the catalog does not find these. At render, such a child
 * does not show.
 */
export function validateGridAreas(spec: Spec): GridAreaIssue[] {
  const issues: GridAreaIssue[] = []
  for (const [elementId, element] of Object.entries(spec.elements)) {
    if (element?.type !== 'GridAreas' || !Array.isArray(element.children)) continue
    const names = declared(element.props?.['areas'])
    if (!names) continue
    for (const child of element.children) {
      const area = areaOf(spec, child)
      if (area === undefined || names.has(area)) continue
      issues.push({
        elementId,
        child,
        area,
        message: `"${child}" names the area "${area}", and "${elementId}" has no such area`,
      })
    }
  }
  return issues
}

/** Removes each child that `validateGridAreas` reports. The input does not change. */
export function repairGridAreas(spec: Spec): { spec: Spec; removed: GridAreaIssue[] } {
  const removed = validateGridAreas(spec)
  if (removed.length === 0) return { spec, removed }
  const elements = { ...spec.elements }
  for (const issue of removed) {
    const element = elements[issue.elementId]!
    elements[issue.elementId] = {
      ...element,
      children: element.children?.filter(id => id !== issue.child),
    }
  }
  return { spec: { ...spec, elements }, removed }
}
