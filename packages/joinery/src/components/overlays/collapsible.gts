import type { TOC } from '@ember/component/template-only'
import { fn } from '@ember/helper'
import { Collapsible as JoineryCollapsible } from '@ember-joinery/ember'
import type { OverlaysDefinitions } from '../../catalog/overlays.ts'
import { change, controlled } from '../../helpers.ts'
import type { SignatureOf } from '../../types.ts'
import { TriggerSlot } from '../trigger.gts'

export const Collapsible: TOC<SignatureOf<OverlaysDefinitions, 'Collapsible'>> = <template>
  <JoineryCollapsible
    @name={{@id}}
    @open={{controlled @bindings "open" @props.open false}}
    @defaultOpen={{@props.open}}
    @disabled={{@props.disabled}}
    @onOpenChange={{change @update @emit "open" "openChange"}}
    ...attributes
    as |collapsible|
  >
    <TriggerSlot @trigger={{collapsible.trigger}}><@slots.trigger /></TriggerSlot>
    <collapsible.Content>{{yield}}</collapsible.Content>
  </JoineryCollapsible>
</template>
