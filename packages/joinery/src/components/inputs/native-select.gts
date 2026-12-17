import type { TOC } from '@ember/component/template-only'
import { fn } from '@ember/helper'
import { NativeSelect as JoineryNativeSelect } from '@ember-joinery/ember'
import type { InputsDefinitions } from '../../catalog/inputs.ts'
import { change, controlled } from '../../helpers.ts'
import type { SignatureOf } from '../../types.ts'
import { ControlField } from './control-field.gts'

export const NativeSelect: TOC<SignatureOf<InputsDefinitions, 'NativeSelect'>> = <template>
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
    <JoineryNativeSelect
      id={{control.id}}
      disabled={{@props.disabled}}
      required={{@props.required}}
      aria-describedby={{control.describedBy}}
      aria-invalid={{control.invalid}}
      @name={{@id}}
      @size={{@props.size}}
      @value={{controlled @bindings "value" @props.value ""}}
      @defaultValue={{@props.value}}
      @onValueChange={{change @update @emit "value" "change"}}
      as |select|
    >
      {{#if @props.placeholder}}<select.Option @value="">{{@props.placeholder}}</select.Option>{{/if}}
      {{#each @props.options as |option|}}
        <select.Option @value={{option.value}} disabled={{option.disabled}}>
          {{option.label}}
        </select.Option>
      {{/each}}
    </JoineryNativeSelect>
  </ControlField>
</template>
