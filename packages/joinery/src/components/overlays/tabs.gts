import Component from '@glimmer/component'
import { tracked } from '@glimmer/tracking'
import { fn } from '@ember/helper'
import type { TOC } from '@ember/component/template-only'
import { Tabs as JoineryTabs, type TabsYield } from '@ember-joinery/ember'
import { modifier } from 'ember-modifier'
import type { OverlaysDefinitions } from '../../catalog/overlays.ts'
import { Consume, ContextKey, Provide } from '../../context.gts'
import { change, controlled } from '../../helpers.ts'
import type { SignatureOf } from '../../types.ts'

type Signature<Name extends keyof OverlaysDefinitions> = SignatureOf<OverlaysDefinitions, Name>

interface TabsContext {
  parts: TabsYield
  /** The tab list. Each `Tab` renders its trigger in it. */
  list: HTMLElement | undefined
}

const TABS = new ContextKey<TabsContext>('Tabs')
const context = (parts: TabsYield, list: HTMLElement | undefined): TabsContext => ({ parts, list })

export class Tabs extends Component<Signature<'Tabs'>> {
  @tracked list: HTMLElement | undefined

  capture = modifier((element: HTMLElement) => {
    this.list = element
  })

  /** Without a value, the first `Tab` child is the selected tab. Its value is its id. */
  get defaultValue(): string | undefined {
    return this.args.props.value ?? this.args.element.children?.[0]
  }

  <template>
    <JoineryTabs
      @name={{@id}}
      @orientation={{@props.orientation}}
      @value={{controlled @bindings "value" @props.value ""}}
      @defaultValue={{this.defaultValue}}
      @onValueChange={{change @update @emit "value" "change"}}
      ...attributes
      as |tabs|
    >
      <tabs.List @variant={{@props.variant}} aria-label={{@props.label}} {{this.capture}} />
      <Provide @key={{TABS}} @value={{context tabs this.list}}>{{yield}}</Provide>
    </JoineryTabs>
  </template>
}

const or = (value: string | undefined, fallback: string): string => value ?? fallback

export const Tab: TOC<Signature<'Tab'>> = <template>
  <Consume @key={{TABS}} as |tabs|>
    {{#let (or @props.value @id) as |value|}}
      {{#if tabs.list}}
        {{#in-element tabs.list insertBefore=null}}
          <tabs.parts.Trigger @value={{value}} @disabled={{@props.disabled}}>
            {{@props.label}}
          </tabs.parts.Trigger>
        {{/in-element}}
      {{/if}}
      <tabs.parts.Content @value={{value}} ...attributes>{{yield}}</tabs.parts.Content>
    {{/let}}
  </Consume>
</template>
