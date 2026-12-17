import type { TOC } from '@ember/component/template-only'
import { fn } from '@ember/helper'
import { on } from '@ember/modifier'
import { Button as JoineryButton, Input as JoineryInput } from '@ember-joinery/ember'
import { Checkbox } from '../../components/inputs/checkbox.gts'
import { ControlField } from '../../components/inputs/control-field.gts'
import { Input } from '../../components/inputs/input.gts'
import { RadioGroup } from '../../components/inputs/radio-group.gts'
import { Slider as JoinerySlider } from '../../components/inputs/slider.gts'
import { Textarea } from '../../components/inputs/textarea.gts'
import { ToggleGroup } from '../../components/inputs/toggle-group.gts'
import { noTrigger, TRIGGER } from '../../components/trigger.gts'
import { Lookup } from '../../context.gts'
import { change, controlled, send } from '../../helpers.ts'
import type { SignatureOf } from '../../types.ts'
import type { A2uiDefinitions } from './catalog.ts'
import {
  bindAs,
  checkboxProps,
  dateTimeType,
  field,
  grow,
  inputProps,
  inputValue,
  isLongText,
  reportZone,
  isRadio,
  radioProps,
  sliderProps,
  textareaProps,
  toggleProps,
  writeAs,
  writeList,
} from './props.ts'

type Signature<Name extends keyof A2uiDefinitions> = SignatureOf<A2uiDefinitions, Name>

const VARIANT = { default: 'outline', primary: 'default', borderless: 'link' } as const
const variant = (name: keyof typeof VARIANT | undefined) => VARIANT[name ?? 'default']

// The child (usually a Text) is the content of the button. In the `trigger` slot of a Modal,
// the button opens the Modal, and it also sends its action.
export const Button: TOC<Signature<'Button'>> = <template>
  <Lookup @key={{TRIGGER}} as |trigger|>
    <JoineryButton
      type="button"
      @variant={{variant @props.variant}}
      @name={{@id}}
      aria-label={{@props.accessibility.label}}
      {{on "click" (fn send @emit "action")}}
      {{(if trigger trigger noTrigger)}}
      {{grow @props.weight}}
      ...attributes
    >{{yield}}</JoineryButton>
  </Lookup>
</template>

export const TextField: TOC<Signature<'TextField'>> = <template>
  {{#if (isLongText @props)}}
    <Textarea
      @props={{textareaProps @props}}
      @id={{@id}}
      @element={{@element}}
      @emit={{@emit}}
      @update={{@update}}
      @bindings={{@bindings}}
      @slots={{@slots}}
      @child={{@child}}
      @report={{@report}}
      {{grow @props.weight}}
      ...attributes
    />
  {{else}}
    <Input
      @props={{inputProps @props}}
      @id={{@id}}
      @element={{@element}}
      @emit={{@emit}}
      @update={{@update}}
      @bindings={{@bindings}}
      @slots={{@slots}}
      @child={{@child}}
      @report={{@report}}
      {{grow @props.weight}}
      ...attributes
    />
  {{/if}}
</template>

// The A2UI prop is `value`. The Joinery Checkbox reads and writes `checked`.
export const CheckBox: TOC<Signature<'CheckBox'>> = <template>
  <Checkbox
    @props={{checkboxProps @props}}
    @id={{@id}}
    @element={{@element}}
    @emit={{@emit}}
    @update={{writeAs @update "value"}}
    @bindings={{bindAs @bindings "value" "checked"}}
    @slots={{@slots}}
    @child={{@child}}
    @report={{@report}}
    {{grow @props.weight}}
    ...attributes
  />
</template>

// One value as a list of options is a RadioGroup. Chips, and more than one value, are a
// ToggleGroup. The A2UI value is always a list.
export const ChoicePicker: TOC<Signature<'ChoicePicker'>> = <template>
  {{#if (isRadio @props)}}
    <RadioGroup
      @props={{radioProps @props}}
      @id={{@id}}
      @element={{@element}}
      @emit={{@emit}}
      @update={{writeList @update}}
      @bindings={{@bindings}}
      @slots={{@slots}}
      @child={{@child}}
      @report={{@report}}
      {{grow @props.weight}}
      ...attributes
    />
  {{else}}
    <ToggleGroup
      @props={{toggleProps @props}}
      @id={{@id}}
      @element={{@element}}
      @emit={{@emit}}
      @update={{writeList @update}}
      @bindings={{@bindings}}
      @slots={{@slots}}
      @child={{@child}}
      @report={{@report}}
      {{grow @props.weight}}
      ...attributes
    />
  {{/if}}
</template>

export const Slider: TOC<Signature<'Slider'>> = <template>
  <JoinerySlider
    @props={{sliderProps @props}}
    @id={{@id}}
    @element={{@element}}
    @emit={{@emit}}
    @update={{@update}}
    @bindings={{@bindings}}
    @slots={{@slots}}
    @child={{@child}}
    @report={{@report}}
    {{grow @props.weight}}
    ...attributes
  />
</template>

// The input of the browser for a date, a time, or both. Its value is ISO 8601 text.
export const DateTimeInput: TOC<Signature<'DateTimeInput'>> = <template>
  {{reportZone @report @props.value}}
  {{#let (field @props) (dateTimeType @props) as |label type|}}
    <ControlField
      @id={{@id}}
      @label={{label.label}}
      @hideLabel={{label.hideLabel}}
      @description={{label.description}}
      {{grow @props.weight}}
      ...attributes
      as |control|
    >
      <JoineryInput
        id={{control.id}}
        type={{type}}
        min={{inputValue @props.min type}}
        max={{inputValue @props.max type}}
        aria-describedby={{control.describedBy}}
        @name={{@id}}
        @value={{controlled @bindings "value" (inputValue @props.value type) ""}}
        @defaultValue={{inputValue @props.value type}}
        @onValueChange={{change @update @emit "value" "change"}}
      />
    </ControlField>
  {{/let}}
</template>
