import type { TOC } from '@ember/component/template-only'
import { fn } from '@ember/helper'
import {
  ContextMenu as JoineryContextMenu,
  DropdownMenu as JoineryDropdownMenu,
  Menubar as JoineryMenubar,
} from '@ember-joinery/ember'
import type { MenusDefinitions } from '../../catalog/menus.ts'
import { change, controlled, send } from '../../helpers.ts'
import type { SignatureOf } from '../../types.ts'
import { TriggerSlot } from '../trigger.gts'
import { MenuGroups } from './menu-groups.gts'

type Signature<Name extends keyof MenusDefinitions> = SignatureOf<MenusDefinitions, Name>

export const DropdownMenu: TOC<Signature<'DropdownMenu'>> = <template>
  <JoineryDropdownMenu
    @name={{@id}}
    @open={{controlled @bindings "open" @props.open false}}
    @defaultOpen={{@props.open}}
    @onOpenChange={{change @update @emit "open" "openChange"}}
    ...attributes
    as |menu|
  >
    <TriggerSlot @trigger={{menu.trigger}}><@slots.trigger /></TriggerSlot>
    <menu.Content>
      <MenuGroups @menu={{menu}} @groups={{@props.groups}} @update={{@update}} @emit={{@emit}} />
    </menu.Content>
  </JoineryDropdownMenu>
</template>

export const ContextMenu: TOC<Signature<'ContextMenu'>> = <template>
  <JoineryContextMenu @name={{@id}} @onOpenChange={{fn send @emit "openChange"}} ...attributes as |menu|>
    <menu.Trigger>{{yield}}</menu.Trigger>
    <menu.Content>
      <MenuGroups @menu={{menu}} @groups={{@props.groups}} @update={{@update}} @emit={{@emit}} />
    </menu.Content>
  </JoineryContextMenu>
</template>

export const Menubar: TOC<Signature<'Menubar'>> = <template>
  <JoineryMenubar @name={{@id}} ...attributes as |bar|>
    {{#each @props.menus as |entry|}}
      <bar.Menu as |menu|>
        <menu.Trigger>{{entry.label}}</menu.Trigger>
        <menu.Content>
          <MenuGroups @menu={{menu}} @groups={{entry.groups}} @update={{@update}} @emit={{@emit}} />
        </menu.Content>
      </bar.Menu>
    {{/each}}
  </JoineryMenubar>
</template>
