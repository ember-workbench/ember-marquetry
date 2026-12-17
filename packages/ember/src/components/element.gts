import Component from '@glimmer/component'
import { cached } from '@glimmer/tracking'
import type { ComponentLike } from '@glint/template'
import {
  evaluate,
  joinPointer,
  resolveProps,
  safeGetAt,
  type Issue,
  type Scope,
  type SpecElement,
} from '@ember-marquetry/core'
import type { RenderContext, RepeatScope } from '../context.ts'
import { MarquetryError, type MarquetryErrorCode } from '../errors.ts'
import type { ChildComponent, MarquetryComponentSignature, SlotComponent } from '../registry.ts'
import { isObject, Stable } from '../state-store.ts'

const NO_IDS: readonly string[] = Object.freeze([])

/** The ids in a list from a spec. A model can write a value that is not a list of strings. */
function idList(value: unknown): readonly string[] {
  return Array.isArray(value) ? value.filter(id => typeof id === 'string') : NO_IDS
}

interface ChildrenSignature {
  Args: {
    ids: readonly string[]
    /** The element that has the children. Its `repeat` applies to them. */
    parent: SpecElement | undefined
    context: RenderContext
    /** The repeat scope of the parent. */
    repeat: RepeatScope | undefined
    /** The ids from the root to the parent, to find a cycle. */
    ancestors: readonly string[]
  }
}

interface RepeatItem {
  key: string
  repeat: RepeatScope | undefined
}

/** Renders a list of child ids: one time, or one time for each item of a `repeat`. */
class Children extends Component<ChildrenSignature> {
  get items(): RepeatItem[] {
    const repeat: unknown = this.args.parent?.repeat
    if (!isObject(repeat)) return [{ key: '', repeat: this.args.repeat }]
    const each = repeat['each']
    const list = safeGetAt(this.args.context.state, each)
    if (typeof each !== 'string' || !Array.isArray(list)) return []
    const field = repeat['key']
    return list.map((item: unknown, index) => {
      const value = typeof field === 'string' && isObject(item) ? item[field] : undefined
      const keyed = typeof value === 'string' || typeof value === 'number'
      return {
        key: keyed ? `key:${value}` : `${index}`,
        repeat: { item, index, itemPath: each + joinPointer([index]) },
      }
    })
  }

  <template>
    {{#each this.items key="key" as |item|}}
      {{#each @ids as |id|}}
        <MarquetryElement
          @id={{id}}
          @context={{@context}}
          @repeat={{item.repeat}}
          @ancestors={{@ancestors}}
        />
      {{/each}}
    {{/each}}
  </template>
}

/**
 * The base of the component for one slot. `slotComponent` makes a subclass for each slot name,
 * so that `@slots.header` is a component that needs no arguments. A subclass uses the template
 * of this class: no template compiles at runtime.
 */
class Slot extends Component<{ Args: Record<never, never> }> {
  declare host: MarquetryElement
  declare slot: string

  get ids(): readonly string[] {
    const slots: unknown = this.host.element?.slots
    return isObject(slots) && Object.hasOwn(slots, this.slot) ? idList(slots[this.slot]) : NO_IDS
  }

  <template>
    <Children
      @ids={{this.ids}}
      @parent={{this.host.element}}
      @context={{this.host.args.context}}
      @repeat={{this.host.args.repeat}}
      @ancestors={{this.host.below}}
    />
  </template>
}

function slotComponent(host: MarquetryElement, slot: string): SlotComponent {
  return class extends Slot {
    override host = host
    override slot = slot
  }
}

/** The base of the `@child` component. `childComponent` makes one subclass for each host. */
class Child extends Component<{ Args: { id: string } }> {
  declare host: MarquetryElement

  get ids(): readonly string[] {
    return this.host.childIds.includes(this.args.id) ? [this.args.id] : NO_IDS
  }

  <template>
    <Children
      @ids={{this.ids}}
      @parent={{this.host.element}}
      @context={{this.host.args.context}}
      @repeat={{this.host.args.repeat}}
      @ancestors={{this.host.below}}
    />
  </template>
}

function childComponent(host: MarquetryElement): ChildComponent {
  return class extends Child {
    override host = host
  }
}

type Registered = ComponentLike<MarquetryComponentSignature>

/** What an element shows. All fields empty: nothing, because `visible` is false. */
interface Outcome {
  error?: MarquetryError
  skeleton?: boolean
  render?: {
    Component: Registered
    element: SpecElement
    props: Record<string, unknown>
    bindings: Record<string, string>
  }
}

export interface ElementSignature {
  Args: {
    id: string
    context: RenderContext
    repeat?: RepeatScope | undefined
    /** The ids from the root to the parent of this element. */
    ancestors: readonly string[]
  }
}

/** Renders one spec element: its registered component, a skeleton, a fallback or nothing. */
export class MarquetryElement extends Component<ElementSignature> {
  // A state change that gives equal values keeps the same objects.
  readonly props = new Stable<Record<string, unknown>>()
  readonly bindings = new Stable<Record<string, string>>()
  readonly slotNames = new Stable<string[]>()
  readonly slotClasses = new Map<string, SlotComponent>()
  readonly child = childComponent(this)

  get element(): SpecElement | undefined {
    const { elements } = this.args.context.spec
    const element: unknown = Object.hasOwn(elements, this.args.id) ? elements[this.args.id] : null
    return isObject(element) ? (element as unknown as SpecElement) : undefined
  }

  get scope(): Scope {
    return { state: this.args.context.state, ...this.args.repeat }
  }

  @cached
  get below(): readonly string[] {
    return [...this.args.ancestors, this.args.id]
  }

  get childIds(): readonly string[] {
    return idList(this.element?.children)
  }

  /** A component for each slot of the catalog definition and of the spec element. */
  get slots(): Readonly<Record<string, SlotComponent>> {
    const element = this.element
    const type: unknown = element?.type
    const { components } = this.args.context.catalog
    const declared =
      typeof type === 'string' && Object.hasOwn(components, type) ? components[type]?.slots : []
    const inSpec: unknown = element?.slots
    const names = [
      ...new Set([...(declared ?? []), ...Object.keys(isObject(inSpec) ? inSpec : {})]),
    ]
    return this.slotsFor(this.slotNames.keep(names))
  }

  /** One object for each list of names. `slotNames` keeps the list while the names are equal. */
  readonly slotsByNames = new WeakMap<string[], Record<string, SlotComponent>>()

  slotsFor(names: string[]): Record<string, SlotComponent> {
    let slots = this.slotsByNames.get(names)
    if (!slots) {
      slots = Object.fromEntries(names.map(name => [name, this.slotClass(name)]))
      this.slotsByNames.set(names, slots)
    }
    return slots
  }

  slotClass(name: string): SlotComponent {
    let component = this.slotClasses.get(name)
    if (!component) this.slotClasses.set(name, (component = slotComponent(this, name)))
    return component
  }

  @cached
  get outcome(): Outcome {
    const { id, ancestors } = this.args
    if (ancestors.includes(id)) {
      return this.fail('cycle', `The element "${id}" contains itself`)
    }
    const element = this.element
    if (!element) return this.missing()
    if (!evaluate(element.visible, this.scope)) return {}
    return this.resolve(element)
  }

  /** The outcome for an id that is not in the spec. */
  missing(): Outcome {
    const { id, context, ancestors } = this.args
    if (context.streaming) return { skeleton: true }
    return ancestors.length > 0
      ? this.fail('missing-child', `The element "${id}" does not exist`)
      : this.fail('no-root', `The root element "${id}" does not exist`)
  }

  /** Checks the type and the props of a visible element, and finds its component. */
  resolve(element: SpecElement): Outcome {
    const { id, context } = this.args
    const { catalog, registry } = context
    const type: unknown = element.type
    if (typeof type !== 'string' || !Object.hasOwn(catalog.components, type)) {
      return this.fail('unknown-type', `"${String(type)}" is not in the catalog`)
    }
    const resolved = resolveProps(element.props, this.scope)
    let result = catalog.validateProps(type, resolved.props)
    if (!result.ok) {
      const repaired = catalog.repairProps(type, resolved.props)
      // `repairProps` gives the schema output. Do not validate it again: a transform does not
      // accept its own output.
      result =
        repaired.issues.length > 0
          ? { ok: false, issues: repaired.issues }
          : { ok: true, props: repaired.props }
    }
    if (!result.ok) {
      return this.fail('invalid-props', `The props of "${id}" are not valid`, result.issues)
    }
    const Component = Object.hasOwn(registry, type) ? registry[type] : undefined
    if (!Component) {
      return this.fail('missing-component', `The registry has no component for "${type}"`)
    }
    return {
      render: {
        Component: Component as unknown as Registered,
        element,
        props: this.props.keep(result.props),
        bindings: this.bindings.keep(resolved.bindings),
      },
    }
  }

  fail(code: MarquetryErrorCode, message: string, issues?: Issue[]): Outcome {
    const error = new MarquetryError(code, message, { elementId: this.args.id, issues })
    this.args.context.report(error)
    return { error }
  }

  emit = (event: string, detail?: unknown): Promise<void> =>
    this.args.context.emit(this.args.id, event, detail, this.args.repeat)

  report = (message: string, issues?: Issue[]): void =>
    this.args.context.report(
      new MarquetryError('component-error', message, { elementId: this.args.id, issues }),
    )

  update = (prop: string, value: unknown): void => {
    const bindings = this.bindings.current ?? {}
    const path = Object.hasOwn(bindings, prop) ? bindings[prop] : undefined
    if (path !== undefined) this.args.context.write(this.args.id, path, value)
  }

  <template>
    {{#let this.outcome as |outcome|}}
      {{#if outcome.error}}
        <@context.Fallback
          data-test-mq-fallback={{@id}}
          @id={{@id}}
          @error={{outcome.error}}
          @label={{@context.fallbackLabel}}
        />
      {{else if outcome.skeleton}}
        <@context.Skeleton
          data-test-mq-skeleton={{@id}}
          @id={{@id}}
          @label={{@context.skeletonLabel}}
        />
      {{else if outcome.render}}
        <outcome.render.Component
          data-test-mq-element={{@id}}
          @id={{@id}}
          @element={{outcome.render.element}}
          @props={{outcome.render.props}}
          @bindings={{outcome.render.bindings}}
          @emit={{this.emit}}
          @update={{this.update}}
          @slots={{this.slots}}
          @child={{this.child}}
          @report={{this.report}}
        >
          <Children
            @ids={{this.childIds}}
            @parent={{outcome.render.element}}
            @context={{@context}}
            @repeat={{@repeat}}
            @ancestors={{this.below}}
          />
        </outcome.render.Component>
      {{/if}}
    {{/let}}
  </template>
}
