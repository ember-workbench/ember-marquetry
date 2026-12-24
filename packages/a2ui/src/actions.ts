import type { ActionCall } from '@ember-marquetry/core'
import { isObject, type Json, type Scope } from './context'
import { convertValue, UNSUPPORTED } from './values'

/** The catalog action that sends an A2UI event to the agent. */
export const A2UI_EVENT = 'a2ui.event'
/** The catalog action that opens a URL. The app decides which URLs it permits. */
export const A2UI_OPEN_URL = 'a2ui.openUrl'

function eventAction(ctx: Scope, event: Json & { name: string }): ActionCall {
  const params: Json = { name: event.name, surfaceId: ctx.surfaceId, sourceComponentId: ctx.id }
  if (isObject(event.context)) {
    const context = convertValue(ctx, event.context, `${ctx.id}.action.context`)
    if (context !== UNSUPPORTED) params.context = context
  } else if (event.context !== undefined) {
    ctx.issues.push(
      `${ctx.id}: the context ${JSON.stringify(event.context)} of the action is not an object`,
    )
  }
  return { action: A2UI_EVENT, params }
}

/** Returns nothing when the converter cannot convert the URL. The issue is in the list then. */
function openUrlAction(ctx: Scope, args: Json): ActionCall | undefined {
  const url = convertValue(ctx, args.url, `${ctx.id}.action.url`)
  return url === UNSUPPORTED ? undefined : { action: A2UI_OPEN_URL, params: { url } }
}

export function convertAction(ctx: Scope, input: unknown): ActionCall | undefined {
  const field = (name: string) =>
    isObject(input) && isObject(input[name]) ? input[name] : undefined
  const event = field('event')
  if (event && typeof event.name === 'string') {
    return eventAction(ctx, { ...event, name: event.name })
  }
  const call = field('functionCall')
  if (call?.call === 'openUrl' && isObject(call.args)) return openUrlAction(ctx, call.args)
  ctx.issues.push(
    `${ctx.id}: the action ${call ? `"${String(call.call)}"` : JSON.stringify(input)} is not supported`,
  )
  return undefined
}
