import type { TOC } from '@ember/component/template-only'
import { fn } from '@ember/helper'
import { Dialog as JoineryDialog } from '@ember-joinery/ember'
import type { OverlaysDefinitions } from '../../catalog/overlays.ts'
import { change, controlled, filled } from '../../helpers.ts'
import type { SignatureOf } from '../../types.ts'
import { TriggerSlot } from '../trigger.gts'

export const Dialog: TOC<SignatureOf<OverlaysDefinitions, 'Dialog'>> = <template>
  <JoineryDialog
    @name={{@id}}
    @open={{controlled @bindings "open" @props.open false}}
    @defaultOpen={{@props.open}}
    @onOpenChange={{change @update @emit "open" "openChange"}}
    ...attributes
    as |dialog|
  >
    <TriggerSlot @trigger={{dialog.trigger}}><@slots.trigger /></TriggerSlot>
    <dialog.Content>
      <dialog.Header>
        <dialog.Title>{{@props.title}}</dialog.Title>
        {{#if @props.description}}
          <dialog.Description>{{@props.description}}</dialog.Description>
        {{/if}}
      </dialog.Header>
      {{yield}}
      {{#if (filled @element "footer")}}<dialog.Footer><@slots.footer /></dialog.Footer>{{/if}}
    </dialog.Content>
  </JoineryDialog>
</template>
