import type { TOC } from '@ember/component/template-only'
import { fn } from '@ember/helper'
import {
  HoverCard as JoineryHoverCard,
  Popover as JoineryPopover,
  Tooltip as JoineryTooltip,
} from '@ember-joinery/ember'
import type { OverlaysDefinitions } from '../../catalog/overlays.ts'
import { change, controlled } from '../../helpers.ts'
import type { SignatureOf } from '../../types.ts'
import { TriggerSlot } from '../trigger.gts'

type Signature<Name extends keyof OverlaysDefinitions> = SignatureOf<OverlaysDefinitions, Name>

const either = (a: string | undefined, b: string | undefined): boolean => Boolean(a || b)

export const Popover: TOC<Signature<'Popover'>> = <template>
  <JoineryPopover
    @name={{@id}}
    @open={{controlled @bindings "open" @props.open false}}
    @defaultOpen={{@props.open}}
    @onOpenChange={{change @update @emit "open" "openChange"}}
    ...attributes
    as |popover|
  >
    <TriggerSlot @trigger={{popover.trigger}}><@slots.trigger /></TriggerSlot>
    <popover.Content @side={{@props.side}} @align={{@props.align}}>
      {{#if (either @props.title @props.description)}}
        <popover.Header>
          {{#if @props.title}}<popover.Title>{{@props.title}}</popover.Title>{{/if}}
          {{#if @props.description}}
            <popover.Description>{{@props.description}}</popover.Description>
          {{/if}}
        </popover.Header>
      {{/if}}
      {{yield}}
    </popover.Content>
  </JoineryPopover>
</template>

export const Tooltip: TOC<Signature<'Tooltip'>> = <template>
  <JoineryTooltip
    @name={{@id}}
    @open={{controlled @bindings "open" @props.open false}}
    @defaultOpen={{@props.open}}
    @onOpenChange={{change @update @emit "open" "openChange"}}
    ...attributes
    as |tooltip|
  >
    <TriggerSlot @trigger={{tooltip.trigger}}><@slots.trigger /></TriggerSlot>
    <tooltip.Content @side={{@props.side}}>{{@props.text}}</tooltip.Content>
  </JoineryTooltip>
</template>

export const HoverCard: TOC<Signature<'HoverCard'>> = <template>
  <JoineryHoverCard
    @name={{@id}}
    @openDelay={{@props.openDelay}}
    @closeDelay={{@props.closeDelay}}
    @open={{controlled @bindings "open" @props.open false}}
    @defaultOpen={{@props.open}}
    @onOpenChange={{change @update @emit "open" "openChange"}}
    ...attributes
    as |card|
  >
    <TriggerSlot @trigger={{card.trigger}}><@slots.trigger /></TriggerSlot>
    <card.Content @side={{@props.side}} @align={{@props.align}}>{{yield}}</card.Content>
  </JoineryHoverCard>
</template>
