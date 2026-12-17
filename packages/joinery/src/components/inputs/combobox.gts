import Component from '@glimmer/component'
import { fn } from '@ember/helper'
import { Combobox as JoineryCombobox } from '@ember-joinery/ember'
import { translate } from '@ember-marquetry/ember'
import type { InputsDefinitions } from '../../catalog/inputs.ts'
import { change, controlled } from '../../helpers.ts'
import { messages } from '../../messages.ts'
import type { SignatureOf } from '../../types.ts'
import { ControlField } from './control-field.gts'

/** The items of the Joinery combobox are the option values. The labels come from the options. */
export class Combobox extends Component<SignatureOf<InputsDefinitions, 'Combobox'>> {
  get items(): string[] {
    return this.args.props.options.map(option => option.value)
  }

  get emptyText(): string {
    return translate(this, messages.comboboxEmpty)
  }

  labelOf = (value: unknown): string =>
    this.args.props.options.find(option => option.value === value)?.label ?? String(value)

  isDisabled = (value: unknown): boolean =>
    this.args.props.options.find(option => option.value === value)?.disabled ?? false

  <template>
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
      <JoineryCombobox
        @items={{this.items}}
        @itemToStringLabel={{this.labelOf}}
        @value={{controlled @bindings "value" @props.value null}}
        @defaultValue={{@props.value}}
        @onValueChange={{change @update @emit "value" "change"}}
        @disabled={{@props.disabled}}
        @required={{@props.required}}
        @name={{@id}}
        as |combobox|
      >
        <combobox.Input
          id={{control.id}}
          placeholder={{@props.placeholder}}
          aria-describedby={{control.describedBy}}
          aria-invalid={{control.invalid}}
        />
        <combobox.Content>
          <combobox.Empty>{{this.emptyText}}</combobox.Empty>
          <combobox.List as |item|>
            <combobox.Item @value={{item}} @disabled={{this.isDisabled item}}>
              {{this.labelOf item}}
            </combobox.Item>
          </combobox.List>
        </combobox.Content>
      </JoineryCombobox>
    </ControlField>
  </template>
}
