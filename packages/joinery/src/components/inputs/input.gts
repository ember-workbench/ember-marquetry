import type { TOC } from '@ember/component/template-only'
import { fn } from '@ember/helper'
import { Input as JoineryInput } from '@ember-joinery/ember'
import type { InputsDefinitions } from '../../catalog/inputs.ts'
import { change, controlled } from '../../helpers.ts'
import type { SignatureOf } from '../../types.ts'
import { ControlField } from './control-field.gts'

export const Input: TOC<SignatureOf<InputsDefinitions, 'Input'>> = <template>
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
    <JoineryInput
      id={{control.id}}
      type={{@props.type}}
      placeholder={{@props.placeholder}}
      disabled={{@props.disabled}}
      required={{@props.required}}
      readonly={{@props.readOnly}}
      aria-describedby={{control.describedBy}}
      aria-invalid={{control.invalid}}
      @name={{@id}}
      @value={{controlled @bindings "value" @props.value ""}}
      @defaultValue={{@props.value}}
      @onValueChange={{change @update @emit "value" "change"}}
    />
  </ControlField>
</template>
