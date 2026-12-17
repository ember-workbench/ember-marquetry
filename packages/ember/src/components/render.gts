import Component from '@glimmer/component'
import { tracked } from '@glimmer/tracking'
import { isDestroying } from '@ember/destroyable'
import { waitForPromise } from '@ember/test-waiters'
import type { ComponentLike } from '@glint/template'
import {
  actionCalls,
  applyPatch,
  isStateAction,
  resolveAction,
  stateActionPatches,
  type PatchOp,
  type Scope,
  type Spec,
} from '@ember-marquetry/core'
import type { RenderCatalog, RenderContext, RepeatScope } from '../context.ts'
import { MarquetryError } from '../errors.ts'
import { translate } from '../i18n.ts'
import { messages } from '../messages.ts'
import type { Registry } from '../registry.ts'
import { isObject, StateStore, type State } from '../state-store.ts'
import { Confirm, type ConfirmSignature } from './confirm.gts'
import { MarquetryElement } from './element.gts'
import { Fallback, type FallbackSignature } from './fallback.gts'
import { Skeleton, type SkeletonSignature } from './skeleton.gts'

/** What a handler gets with the params. */
export interface ActionContext {
  /** The id of the spec element that started the action. */
  elementId: string
  /** The name of the event. */
  event: string
  /** What the component gave to `@emit`. */
  detail: unknown
  /** The state when the action started. */
  state: State
}

/** A handler for a catalog action. The params are the output of the schema of the action. */
export type ActionHandler = (
  params: Record<string, unknown>,
  context: ActionContext,
) => unknown | Promise<unknown>

/** What `@onAction` gets after each action: `result`, or `error` when the handler failed. */
export interface ActionEvent {
  action: string
  params: Record<string, unknown>
  elementId: string
  event: string
  detail: unknown
  result?: unknown
  error?: unknown
}

export interface RenderSignature {
  Args: {
    spec: Spec
    catalog: RenderCatalog
    registry: Registry
    /** True while the stream is open. An element that did not arrive yet shows a skeleton. */
    streaming?: boolean
    /** Controlled state. Pass it together with `@onStateChange`. */
    state?: State
    /** Uncontrolled state: the first state. Default: the state of the spec. */
    defaultState?: State
    /** Runs after each change, with the new state and the patches that made it. */
    onStateChange?: (state: State, patches: PatchOp[]) => void
    /** Catalog action name to handler. */
    actions?: Record<string, ActionHandler>
    onAction?: (event: ActionEvent) => void
    onError?: (error: MarquetryError) => void
    Fallback?: ComponentLike<FallbackSignature>
    Skeleton?: ComponentLike<SkeletonSignature>
    Confirm?: ComponentLike<ConfirmSignature>
    fallbackLabel?: string
    skeletonLabel?: string
    /** The title of the confirm dialog for an action that has no title in the catalog. */
    confirmTitle?: string
    confirmLabel?: string
    cancelLabel?: string
  }
}

interface PendingConfirm {
  title: string
  description: string | undefined
  action: string
  params: Record<string, unknown>
  resolve: (agreed: boolean) => void
}

type ActionCall = ReturnType<typeof actionCalls>[number]

/** What one `emit` knows about the event that runs the calls. */
interface CallContext {
  id: string
  event: string
  detail: unknown
  repeat: RepeatScope | undefined
}

/** A call that failed: the calls after it do not run. `reported` is what `@onError` gave. */
interface Stop {
  reported: unknown
}

function baseEvent(action: string, cx: CallContext) {
  return { action, elementId: cx.id, event: cx.event, detail: cx.detail }
}

const NO_ANCESTORS: readonly string[] = Object.freeze([])

/**
 * Renders a spec with the components of a registry.
 *
 *   <Render @spec={{this.generation.spec}} @catalog={{catalog}} @registry={{registry}}
 *     @streaming={{this.generation.isStreaming}} @actions={{this.actions}} />
 */
export class Render extends Component<RenderSignature> implements RenderContext {
  // The store is not tracked: `version` tells the readers of a write.
  @tracked version = 0
  // A render reads the state, and the owner can change tracked state in the callback.
  readonly store = new StateStore((state, patches) =>
    this.later(() => this.args.onStateChange?.(state, patches)),
  )

  @tracked pending: PendingConfirm | null = null
  readonly #reported = new Set<string>()

  get spec(): Spec {
    return this.args.spec
  }

  get catalog(): RenderCatalog {
    return this.args.catalog
  }

  get registry(): Registry {
    return this.args.registry
  }

  get streaming(): boolean {
    return this.args.streaming ?? false
  }

  get hasRoot(): boolean {
    return typeof this.spec.root === 'string'
  }

  get rootId(): string {
    return this.spec.root ?? ''
  }

  get Fallback(): ComponentLike<FallbackSignature> {
    return this.args.Fallback ?? Fallback
  }

  get Skeleton(): ComponentLike<SkeletonSignature> {
    return this.args.Skeleton ?? Skeleton
  }

  get Confirm(): ComponentLike<ConfirmSignature> {
    return this.args.Confirm ?? Confirm
  }

  get fallbackLabel(): string {
    return this.args.fallbackLabel ?? translate(this, messages.fallbackLabel)
  }

  get skeletonLabel(): string {
    return this.args.skeletonLabel ?? translate(this, messages.skeletonLabel)
  }

  get confirmLabel(): string {
    return this.args.confirmLabel ?? translate(this, messages.confirmLabel)
  }

  get cancelLabel(): string {
    return this.args.cancelLabel ?? translate(this, messages.cancelLabel)
  }

  /** The state: `@state` when the owner controls it, else the state of this component. */
  get state(): State {
    void this.version
    return this.store.read(this.spec.state, this.args.defaultState, this.args.state)
  }

  /** Runs `callback` after the render. `settled()` waits for it. */
  later(callback: () => void): void {
    void waitForPromise(
      Promise.resolve().then(() => {
        if (!isDestroying(this)) callback()
      }),
    )
  }

  /** Applies patches from the user to the state. Throws when a patch does not fit. */
  commit(patches: PatchOp[]): void {
    if (patches.length === 0) return
    let next: unknown = this.state
    for (const patch of patches) next = applyPatch(next, patch)
    if (!isObject(next)) throw new Error('The state must be an object')
    if (this.args.state === undefined) {
      this.store.write(next)
      this.version++
    }
    this.args.onStateChange?.(next, patches)
  }

  report(error: MarquetryError): void {
    // A component can report more than one problem, so the key of its report has the message.
    const message = error.code === 'component-error' ? error.message : ''
    const key = `${error.elementId ?? ''}\n${error.code}\n${message}`
    if (this.#reported.has(key)) return
    this.#reported.add(key)
    this.later(() => this.args.onError?.(error))
  }

  write(id: string, path: string, value: unknown): void {
    try {
      this.commit([{ op: 'replace', path, value }])
    } catch (cause) {
      this.args.onError?.(
        new MarquetryError('state-failed', `"${id}" cannot write the state at "${path}"`, {
          elementId: id,
          cause,
        }),
      )
    }
  }

  async emit(
    id: string,
    event: string,
    detail: unknown,
    repeat: RepeatScope | undefined,
  ): Promise<void> {
    const cx: CallContext = { id, event, detail, repeat }
    for (const call of this.callsFor(id, event)) {
      if (isDestroying(this)) return
      const stop = isStateAction(String(call?.action))
        ? this.runStateCall(call, cx)
        : await this.runHandlerCall(call, cx)
      // The promise of `emit` follows the result of `@onError`: it waits for it and gets its error.
      if (stop) return stop.reported as void | Promise<void>
    }
  }

  /** The action calls of one event of one element. */
  callsFor(id: string, event: string): ActionCall[] {
    const element = Object.hasOwn(this.spec.elements, id) ? this.spec.elements[id] : undefined
    const on: unknown = element?.on
    return isObject(on) && Object.hasOwn(on, event) ? actionCalls(element?.on?.[event]) : []
  }

  fail(error: MarquetryError): Stop {
    return { reported: this.args.onError?.(error) }
  }

  /** Runs a state action. Gives a `Stop` when the next calls must not run. */
  runStateCall(call: ActionCall, cx: CallContext): Stop | undefined {
    const action = String(call?.action)
    const scope: Scope = { state: this.state, ...cx.repeat }
    // Resolve with the state before this action, as the patches do.
    let params: Record<string, unknown>
    try {
      params = resolveAction(call, scope).params
      this.commit(stateActionPatches(call, scope))
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : `${action} failed`
      return this.fail(
        new MarquetryError('state-failed', message, { elementId: cx.id, action, cause }),
      )
    }
    this.args.onAction?.({ ...baseEvent(action, cx), params, result: undefined })
    return undefined
  }

  /** Runs a catalog action with its handler. Gives a `Stop` when the next calls must not run. */
  async runHandlerCall(call: ActionCall, cx: CallContext): Promise<Stop | undefined> {
    const action = String(call?.action)
    const scope: Scope = { state: this.state, ...cx.repeat }
    const checked = this.validParams(action, resolveAction(call, scope).params, cx.id)
    if ('stop' in checked) return checked.stop
    const { params } = checked
    const handler = this.handlerFor(action)
    if (!handler) {
      return this.fail(
        new MarquetryError('missing-handler', `"${action}" has no handler in @actions`, {
          elementId: cx.id,
          action,
        }),
      )
    }
    const confirm = this.catalog.actions[action]?.confirm
    if (confirm && !(await this.ask(action, params, confirm))) return { reported: undefined }
    return this.invoke(handler, action, params, cx)
  }

  /** The params of the schema of the action, or a `Stop` after a report of the problem. */
  validParams(
    action: string,
    raw: Record<string, unknown>,
    elementId: string,
  ): { params: Record<string, unknown> } | { stop: Stop } {
    const valid = this.catalog.validateAction(action, raw)
    if (valid.ok) return { params: valid.props }
    const unknown = valid.issues[0]?.code === 'unknown-action'
    const stop = this.fail(
      new MarquetryError(
        unknown ? 'unknown-action' : 'invalid-params',
        unknown ? `"${action}" is not in the catalog` : `The params of "${action}" are not valid`,
        { elementId, action, issues: valid.issues },
      ),
    )
    return { stop }
  }

  handlerFor(action: string): ActionHandler | undefined {
    const handlers = this.args.actions
    return handlers && Object.hasOwn(handlers, action) ? handlers[action] : undefined
  }

  async invoke(
    handler: ActionHandler,
    action: string,
    params: Record<string, unknown>,
    cx: CallContext,
  ): Promise<Stop | undefined> {
    const base = baseEvent(action, cx)
    let result: unknown
    try {
      // `settled()` waits for the handler. It does not wait for the answer in the dialog.
      result = await waitForPromise(
        Promise.resolve(
          handler(params, {
            elementId: cx.id,
            event: cx.event,
            detail: cx.detail,
            state: this.state,
          }),
        ),
      )
    } catch (error) {
      this.args.onAction?.({ ...base, params, error })
      return this.fail(
        new MarquetryError('action-failed', `The handler of "${action}" failed`, {
          elementId: cx.id,
          action,
          cause: error,
        }),
      )
    }
    this.args.onAction?.({ ...base, params, result })
    return undefined
  }

  /** Shows the confirm dialog, and resolves with the answer of the user. */
  ask(
    action: string,
    params: Record<string, unknown>,
    confirm: true | { title?: string; description?: string },
  ): Promise<boolean> {
    const options = confirm === true ? {} : confirm
    // One question at a time: a new question refuses the question that waits.
    this.pending?.resolve(false)
    return new Promise(resolve => {
      this.pending = {
        title: options.title ?? this.args.confirmTitle ?? translate(this, messages.confirmTitle),
        description: options.description,
        action,
        params,
        resolve,
      }
    })
  }

  answer(agreed: boolean): void {
    const pending = this.pending
    this.pending = null
    pending?.resolve(agreed)
  }

  agree = () => this.answer(true)
  refuse = () => this.answer(false)

  override willDestroy(): void {
    super.willDestroy()
    this.pending?.resolve(false)
  }

  <template>
    {{#if this.hasRoot}}
      <MarquetryElement @id={{this.rootId}} @context={{this}} @ancestors={{NO_ANCESTORS}} />
    {{else if this.streaming}}
      <this.Skeleton data-test-mq-skeleton="" @id="" @label={{this.skeletonLabel}} />
    {{/if}}
    {{#if this.pending}}
      <this.Confirm
        data-test-mq-confirm
        @title={{this.pending.title}}
        @description={{this.pending.description}}
        @confirmLabel={{this.confirmLabel}}
        @cancelLabel={{this.cancelLabel}}
        @action={{this.pending.action}}
        @params={{this.pending.params}}
        @onConfirm={{this.agree}}
        @onCancel={{this.refuse}}
      />
    {{/if}}
  </template>
}
