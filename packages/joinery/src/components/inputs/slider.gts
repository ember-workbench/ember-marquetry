import type { TOC } from '@ember/component/template-only'
import { fn } from '@ember/helper'
import { Slider as JoinerySlider } from '@ember-joinery/ember'
import type { InputsDefinitions } from '../../catalog/inputs.ts'
import { change, controlled } from '../../helpers.ts'
import type { SignatureOf } from '../../types.ts'
import { ControlField } from './control-field.gts'

// The label names the root, which is not a control. The thumb gets the label as its name.
const thumbLabel = (label: string) => (): string => label

export const Slider: TOC<SignatureOf<InputsDefinitions, 'Slider'>> = <template>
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
    <JoinerySlider
      id={{control.id}}
      aria-describedby={{control.describedBy}}
      @name={{@id}}
      @min={{@props.min}}
      @max={{@props.max}}
      @step={{@props.step}}
      @orientation={{@props.orientation}}
      @disabled={{@props.disabled}}
      @getThumbLabel={{thumbLabel @props.label}}
      @value={{controlled @bindings "value" @props.value 0}}
      @defaultValue={{@props.value}}
      @onValueChange={{change @update @emit "value" "change"}}
    />
  </ControlField>
</template>
