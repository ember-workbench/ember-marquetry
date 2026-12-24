export type Json = Record<string, unknown>

const UNSAFE_IDS = new Set(['__proto__', 'constructor', 'prototype'])

export function isObject(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function isId(value: unknown): value is string {
  return typeof value === 'string' && value !== '' && !UNSAFE_IDS.has(value)
}

/** What a conversion of one message needs: the surface and the list of issues. */
export interface Context {
  surfaceId: string
  issues: string[]
}

/** The context of one component: its id and the shared list of issues. */
export interface Scope extends Context {
  id: string
}
