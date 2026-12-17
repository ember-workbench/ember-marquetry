import type { TOC } from '@ember/component/template-only'
import { fn } from '@ember/helper'
import { Textarea as JoineryTextarea } from '@ember-joinery/ember'
import type { InputsDefinitions } from '../../catalog/inputs.ts'
import { change, controlled } from '../../helpers.ts'
import type { SignatureOf } from '../../types.ts'
import { ControlField } from './control-field.gts'

export const Textarea: TOC<SignatureOf<InputsDefinitions, 'Textarea'>> = <template>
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
    <JoineryTextarea
      id={{control.id}}
      placeholder={{@props.placeholder}}
      rows={{@props.rows}}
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
