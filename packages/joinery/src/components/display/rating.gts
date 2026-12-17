import type { TOC } from '@ember/component/template-only'
import { fn } from '@ember/helper'
import { Rating as JoineryRating } from '@ember-joinery/ember'
import type { DisplayDefinitions } from '../../catalog/display.ts'
import { change, controlled } from '../../helpers.ts'
import type { SignatureOf } from '../../types.ts'

export const Rating: TOC<SignatureOf<DisplayDefinitions, 'Rating'>> = <template>
  <JoineryRating
    @value={{controlled @bindings "value" @props.value 0}}
    @defaultValue={{@props.value}}
    @onValueChange={{change @update @emit "value" "change"}}
    @max={{@props.max}}
    @step={{@props.step}}
    @readonly={{@props.readonly}}
    @disabled={{@props.disabled}}
    @size={{@props.size}}
    @name={{@id}}
    aria-label={{@props.label}}
    ...attributes
  />
</template>
