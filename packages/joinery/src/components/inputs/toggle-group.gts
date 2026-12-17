import type { TOC } from '@ember/component/template-only'
import { fn } from '@ember/helper'
import { Icon, ToggleGroup as JoineryToggleGroup } from '@ember-joinery/ember'
import type { InputsDefinitions } from '../../catalog/inputs.ts'
import { change, controlled } from '../../helpers.ts'
import { resolveIcon } from '../../icons.ts'
import type { SignatureOf } from '../../types.ts'
import { ControlField } from './control-field.gts'

type Value = string | string[] | undefined

/** A value of the wrong shape for the type becomes the empty value of the type. */
const single = (value: Value): string | undefined => (typeof value === 'string' ? value : undefined)
const multiple = (value: Value): string[] | undefined => (Array.isArray(value) ? value : undefined)
const NONE: string[] = []
const isMultiple = (type: string): boolean => type === 'multiple'

// The group is a `div`, so `aria-labelledby` names it, not the `for` of the label.
export const ToggleGroup: TOC<SignatureOf<InputsDefinitions, 'ToggleGroup'>> = <template>
  <ControlField
    @id={{@id}}
    @label={{@props.label}}
    @hideLabel={{@props.hideLabel}}
    @description={{@props.description}}
    @error={{@props.error}}
    @disabled={{@props.disabled}}
    ...attributes
    as |control|
  >
    {{#if (isMultiple @props.type)}}
      <JoineryToggleGroup
        id={{control.id}}
        aria-labelledby={{control.labelId}}
        aria-describedby={{control.describedBy}}
        @type="multiple"
        @name={{@id}}
        @variant={{@props.variant}}
        @size={{@props.size}}
        @orientation={{@props.orientation}}
        @disabled={{@props.disabled}}
        @value={{controlled @bindings "value" (multiple @props.value) NONE}}
        @defaultValue={{multiple @props.value}}
        @onValueChange={{change @update @emit "value" "change"}}
        as |group|
      >
        {{#each @props.options as |option|}}
          <group.Item @value={{option.value}} @disabled={{option.disabled}}>
            {{#let (resolveIcon option.icon) as |icon|}}{{#if icon}}<Icon @icon={{icon}} />{{/if}}{{/let}}
            {{option.label}}
          </group.Item>
        {{/each}}
      </JoineryToggleGroup>
    {{else}}
      <JoineryToggleGroup
        id={{control.id}}
        aria-labelledby={{control.labelId}}
        aria-describedby={{control.describedBy}}
        @type="single"
        @name={{@id}}
        @variant={{@props.variant}}
        @size={{@props.size}}
        @orientation={{@props.orientation}}
        @disabled={{@props.disabled}}
        @value={{controlled @bindings "value" (single @props.value) ""}}
        @defaultValue={{single @props.value}}
        @onValueChange={{change @update @emit "value" "change"}}
        as |group|
      >
        {{#each @props.options as |option|}}
          <group.Item @value={{option.value}} @disabled={{option.disabled}}>
            {{#let (resolveIcon option.icon) as |icon|}}{{#if icon}}<Icon @icon={{icon}} />{{/if}}{{/let}}
            {{option.label}}
          </group.Item>
        {{/each}}
      </JoineryToggleGroup>
    {{/if}}
  </ControlField>
</template>
