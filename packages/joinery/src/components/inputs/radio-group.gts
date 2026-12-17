import type { TOC } from '@ember/component/template-only'
import { concat, fn } from '@ember/helper'
import { FieldLabel, RadioGroup as JoineryRadioGroup } from '@ember-joinery/ember'
import type { InputsDefinitions } from '../../catalog/inputs.ts'
import { change, controlled } from '../../helpers.ts'
import type { SignatureOf } from '../../types.ts'
import { ControlField } from './control-field.gts'

// The group is a `div`, so `aria-labelledby` names it, not the `for` of the label.
export const RadioGroup: TOC<SignatureOf<InputsDefinitions, 'RadioGroup'>> = <template>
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
    <JoineryRadioGroup
      id={{control.id}}
      aria-labelledby={{control.labelId}}
      aria-describedby={{control.describedBy}}
      aria-invalid={{control.invalid}}
      @name={{@id}}
      @disabled={{@props.disabled}}
      @required={{@props.required}}
      @orientation={{@props.orientation}}
      @value={{controlled @bindings "value" @props.value null}}
      @defaultValue={{@props.value}}
      @onValueChange={{change @update @emit "value" "change"}}
      as |group|
    >
      {{#each @props.options as |option|}}
        <div class="mq-radio-option">
          <group.Item
            id={{concat control.id "-" option.value}}
            @value={{option.value}}
            @disabled={{option.disabled}}
          />
          <FieldLabel for={{concat control.id "-" option.value}}>{{option.label}}</FieldLabel>
        </div>
      {{/each}}
    </JoineryRadioGroup>
  </ControlField>
</template>
