import Component from '@glimmer/component'
import type { TOC } from '@ember/component/template-only'
import { fn } from '@ember/helper'
import { Accordion as JoineryAccordion, type AccordionYield } from '@ember-joinery/ember'
import type { OverlaysDefinitions } from '../../catalog/overlays.ts'
import { Consume, ContextKey, Provide } from '../../context.gts'
import { change, controlled } from '../../helpers.ts'
import type { SignatureOf } from '../../types.ts'

type Signature<Name extends keyof OverlaysDefinitions> = SignatureOf<OverlaysDefinitions, Name>
type Value = string | string[]

const ACCORDION = new ContextKey<AccordionYield<'single' | 'multiple'>>('Accordion')

export class Accordion extends Component<Signature<'Accordion'>> {
  get type(): 'single' | 'multiple' {
    return this.args.props.type ?? 'single'
  }

  /** A single accordion has one string. A multiple accordion has a list of strings. */
  normal(value: Value | undefined): Value | undefined {
    if (value === undefined) return undefined
    if (this.type === 'single') return Array.isArray(value) ? (value[0] ?? '') : value
    return Array.isArray(value) ? value : [value]
  }

  get value(): Value | undefined {
    const empty = this.type === 'single' ? '' : []
    return this.normal(controlled(this.args.bindings, 'value', this.args.props.value, empty))
  }

  get defaultValue(): Value | undefined {
    return this.normal(this.args.props.value)
  }

  <template>
    <JoineryAccordion
      @name={{@id}}
      @type={{this.type}}
      @collapsible={{true}}
      @orientation={{@props.orientation}}
      @disabled={{@props.disabled}}
      @value={{this.value}}
      @defaultValue={{this.defaultValue}}
      @onValueChange={{change @update @emit "value" "change"}}
      ...attributes
      as |accordion|
    >
      <Provide @key={{ACCORDION}} @value={{accordion}}>{{yield}}</Provide>
    </JoineryAccordion>
  </template>
}

const or = (value: string | undefined, fallback: string): string => value ?? fallback

export const AccordionItem: TOC<Signature<'AccordionItem'>> = <template>
  <Consume @key={{ACCORDION}} as |accordion|>
    <accordion.Item @value={{or @props.value @id}} @disabled={{@props.disabled}} ...attributes as |item|>
      <item.Trigger>{{@props.title}}</item.Trigger>
      <item.Content>{{yield}}</item.Content>
    </accordion.Item>
  </Consume>
</template>
