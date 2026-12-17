import type { TOC } from '@ember/component/template-only'
import { fn } from '@ember/helper'
import { Icon, Toggle as JoineryToggle } from '@ember-joinery/ember'
import type { InputsDefinitions } from '../../catalog/inputs.ts'
import { change, controlled } from '../../helpers.ts'
import { resolveIcon } from '../../icons.ts'
import type { SignatureOf } from '../../types.ts'

export const Toggle: TOC<SignatureOf<InputsDefinitions, 'Toggle'>> = <template>
  {{#let (resolveIcon @props.icon) as |icon|}}
    <JoineryToggle
      @variant={{@props.variant}}
      @size={{@props.size}}
      @disabled={{@props.disabled}}
      @name={{@id}}
      @pressed={{controlled @bindings "pressed" @props.pressed false}}
      @defaultPressed={{@props.pressed}}
      @onPressedChange={{change @update @emit "pressed" "change"}}
      aria-label={{if @props.hideLabel @props.label}}
      ...attributes
    >
      {{#if icon}}<Icon @icon={{icon}} />{{/if}}
      {{#unless @props.hideLabel}}{{@props.label}}{{/unless}}
    </JoineryToggle>
  {{/let}}
</template>
