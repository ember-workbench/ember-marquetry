import type { TOC } from '@ember/component/template-only'
import { fn } from '@ember/helper'
import { Checkbox as JoineryCheckbox } from '@ember-joinery/ember'
import type { InputsDefinitions } from '../../catalog/inputs.ts'
import { change, controlled } from '../../helpers.ts'
import type { SignatureOf } from '../../types.ts'
import { ControlField } from './control-field.gts'

export const Checkbox: TOC<SignatureOf<InputsDefinitions, 'Checkbox'>> = <template>
  <ControlField
    @id={{@id}}
    @label={{@props.label}}
    @hideLabel={{@props.hideLabel}}
    @description={{@props.description}}
    @error={{@props.error}}
    @disabled={{@props.disabled}}
    @orientation="horizontal"
    ...attributes
    as |control|
  >
    <JoineryCheckbox
      id={{control.id}}
      aria-describedby={{control.describedBy}}
      aria-invalid={{control.invalid}}
      @name={{@id}}
      @disabled={{@props.disabled}}
      @required={{@props.required}}
      @checked={{controlled @bindings "checked" @props.checked false}}
      @defaultChecked={{@props.checked}}
      @onCheckedChange={{change @update @emit "checked" "change"}}
    />
  </ControlField>
</template>
