import type { SpecElement } from '@ember-marquetry/core'
import type { MarquetryComponentSignature } from '@ember-marquetry/ember'

type Args = MarquetryComponentSignature['Args']

/**
 * The value for a controlled argument of a Joinery component (`@value`, `@checked`, `@open`).
 * A prop with `$bind` controls the component: the state has the value. Without a binding this
 * is `undefined`, and the component keeps its own state from its `@default…` argument.
 */
export function controlled<T>(
  bindings: Args['bindings'],
  prop: string,
  value: T | undefined,
  fallback: T,
): T | undefined {
  return Object.hasOwn(bindings, prop) ? (value ?? fallback) : undefined
}

/**
 * Writes a new value to the state of a bound prop, then starts the actions of an event. Use
 * it with `fn`: `@onValueChange={{fn change @update @emit "value" "change"}}`.
 */
// skillsaw-exempt CQ-PARAM: Public API. A change of the parameters breaks the callers.
export function change(
  update: Args['update'],
  emit: Args['emit'],
  prop: string,
  event: string,
  value: unknown,
): void {
  update(prop, value)
  void emit(event, value)
}

/** Starts the actions of an event. Use it with `fn` for a DOM event: the event is not a detail. */
export function send(emit: Args['emit'], event: string, detail?: unknown): void {
  void emit(event, detail instanceof Event ? undefined : detail)
}

/** True when the spec element has one child or more in the slot. */
export function filled(element: SpecElement, slot: string): boolean {
  return (element.slots?.[slot]?.length ?? 0) > 0
}
