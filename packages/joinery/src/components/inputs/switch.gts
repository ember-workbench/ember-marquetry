import type { TOC } from '@ember/component/template-only'
import { fn } from '@ember/helper'
import { Switch as JoinerySwitch } from '@ember-joinery/ember'
import type { InputsDefinitions } from '../../catalog/inputs.ts'
import { change, controlled } from '../../helpers.ts'
import type { SignatureOf } from '../../types.ts'
import { ControlField } from './control-field.gts'

export const Switch: TOC<SignatureOf<InputsDefinitions, 'Switch'>> = <template>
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
    <JoinerySwitch
      id={{control.id}}
      aria-describedby={{control.describedBy}}
      aria-invalid={{control.invalid}}
      @name={{@id}}
      @size={{@props.size}}
      @disabled={{@props.disabled}}
      @required={{@props.required}}
      @checked={{controlled @bindings "checked" @props.checked false}}
      @defaultChecked={{@props.checked}}
      @onCheckedChange={{change @update @emit "checked" "change"}}
    />
  </ControlField>
</template>
