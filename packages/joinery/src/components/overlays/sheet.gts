import type { TOC } from '@ember/component/template-only'
import { fn } from '@ember/helper'
import { Drawer as JoineryDrawer, Sheet as JoinerySheet } from '@ember-joinery/ember'
import type { OverlaysDefinitions } from '../../catalog/overlays.ts'
import { change, controlled, filled } from '../../helpers.ts'
import type { SignatureOf } from '../../types.ts'
import { TriggerSlot } from '../trigger.gts'

type Signature<Name extends keyof OverlaysDefinitions> = SignatureOf<OverlaysDefinitions, Name>

export const Sheet: TOC<Signature<'Sheet'>> = <template>
  <JoinerySheet
    @name={{@id}}
    @open={{controlled @bindings "open" @props.open false}}
    @defaultOpen={{@props.open}}
    @onOpenChange={{change @update @emit "open" "openChange"}}
    ...attributes
    as |sheet|
  >
    <TriggerSlot @trigger={{sheet.trigger}}><@slots.trigger /></TriggerSlot>
    <sheet.Content @side={{@props.side}}>
      <sheet.Header>
        <sheet.Title>{{@props.title}}</sheet.Title>
        {{#if @props.description}}
          <sheet.Description>{{@props.description}}</sheet.Description>
        {{/if}}
      </sheet.Header>
      <div class="mq-sheet-body">{{yield}}</div>
      {{#if (filled @element "footer")}}<sheet.Footer><@slots.footer /></sheet.Footer>{{/if}}
    </sheet.Content>
  </JoinerySheet>
</template>

export const Drawer: TOC<Signature<'Drawer'>> = <template>
  <JoineryDrawer
    @name={{@id}}
    @direction={{@props.direction}}
    @open={{controlled @bindings "open" @props.open false}}
    @defaultOpen={{@props.open}}
    @onOpenChange={{change @update @emit "open" "openChange"}}
    ...attributes
    as |drawer|
  >
    <TriggerSlot @trigger={{drawer.trigger}}><@slots.trigger /></TriggerSlot>
    <drawer.Content>
      <drawer.Header>
        <drawer.Title>{{@props.title}}</drawer.Title>
        {{#if @props.description}}
          <drawer.Description>{{@props.description}}</drawer.Description>
        {{/if}}
      </drawer.Header>
      <div class="mq-sheet-body">{{yield}}</div>
      {{#if (filled @element "footer")}}<drawer.Footer><@slots.footer /></drawer.Footer>{{/if}}
    </drawer.Content>
  </JoineryDrawer>
</template>
