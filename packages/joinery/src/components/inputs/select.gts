import type { TOC } from '@ember/component/template-only'
import { fn } from '@ember/helper'
import { Select as JoinerySelect } from '@ember-joinery/ember'
import type { InputsDefinitions } from '../../catalog/inputs.ts'
import { change, controlled } from '../../helpers.ts'
import type { SignatureOf } from '../../types.ts'
import { ControlField } from './control-field.gts'

export const Select: TOC<SignatureOf<InputsDefinitions, 'Select'>> = <template>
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
    <JoinerySelect
      @name={{@id}}
      @disabled={{@props.disabled}}
      @required={{@props.required}}
      @value={{controlled @bindings "value" @props.value ""}}
      @defaultValue={{@props.value}}
      @onValueChange={{change @update @emit "value" "change"}}
      as |select|
    >
      <select.Trigger
        id={{control.id}}
        @size={{@props.size}}
        aria-describedby={{control.describedBy}}
        aria-invalid={{control.invalid}}
      >
        <select.Value @placeholder={{@props.placeholder}} />
      </select.Trigger>
      <select.Content>
        {{#each @props.options as |option|}}
          <select.Item @value={{option.value}} @disabled={{option.disabled}}>
            {{option.label}}
          </select.Item>
        {{/each}}
      </select.Content>
    </JoinerySelect>
  </ControlField>
</template>
