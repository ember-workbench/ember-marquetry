import type { TOC } from '@ember/component/template-only'
import { fn } from '@ember/helper'
import {
  InputOTP as JoineryInputOTP,
  REGEXP_ONLY_DIGITS,
  REGEXP_ONLY_DIGITS_AND_CHARS,
} from '@ember-joinery/ember'
import type { InputsDefinitions } from '../../catalog/inputs.ts'
import { change, controlled, send } from '../../helpers.ts'
import type { SignatureOf } from '../../types.ts'
import { ControlField } from './control-field.gts'

// The model names a pattern. It never gives a regular expression.
const patternOf = (pattern: string | undefined): string =>
  pattern === 'alphanumeric' ? REGEXP_ONLY_DIGITS_AND_CHARS : REGEXP_ONLY_DIGITS

const indexes = (count: number): number[] => Array.from({ length: count }, (_, index) => index)

export const InputOTP: TOC<SignatureOf<InputsDefinitions, 'InputOTP'>> = <template>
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
    <JoineryInputOTP
      id={{control.id}}
      disabled={{@props.disabled}}
      required={{@props.required}}
      aria-describedby={{control.describedBy}}
      aria-invalid={{control.invalid}}
      @name={{@id}}
      @maxLength={{@props.maxLength}}
      @pattern={{patternOf @props.pattern}}
      @value={{controlled @bindings "value" @props.value ""}}
      @defaultValue={{@props.value}}
      @onValueChange={{change @update @emit "value" "change"}}
      @onComplete={{fn send @emit "complete"}}
      as |otp|
    >
      <otp.Group>
        {{#each (indexes @props.maxLength) as |index|}}<otp.Slot @index={{index}} />{{/each}}
      </otp.Group>
    </JoineryInputOTP>
  </ControlField>
</template>
