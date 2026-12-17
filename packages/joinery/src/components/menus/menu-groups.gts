import type { TOC } from '@ember/component/template-only'
import { fn } from '@ember/helper'
import { Icon, type DropdownMenuBlockParams } from '@ember-joinery/ember'
import type { MarquetryComponentSignature } from '@ember-marquetry/ember'
import type { MenusDefinitions } from '../../catalog/menus.ts'
import { change } from '../../helpers.ts'
import { resolveIcon } from '../../icons.ts'
import type { SignatureOf } from '../../types.ts'

type Args = MarquetryComponentSignature['Args']

/** The groups of items, as the schema gives them. */
export type Groups = SignatureOf<MenusDefinitions, 'DropdownMenu'>['Args']['props']['groups']

/** The parts that DropdownMenu, ContextMenu and each menu of a Menubar yield. */
export type MenuParts = Pick<
  DropdownMenuBlockParams,
  'Group' | 'Label' | 'Item' | 'Separator' | 'Shortcut'
>

interface MenuGroupsSignature {
  Args: { menu: MenuParts; groups: Groups; update: Args['update']; emit: Args['emit'] }
}

/**
 * The items of a menu. A selection writes the value of the item to `selected`, then starts the
 * `select` event with the value as its detail.
 */
export const MenuGroups: TOC<MenuGroupsSignature> = <template>
  {{#each @groups as |group index|}}
    {{#if index}}<@menu.Separator />{{/if}}
    <@menu.Group>
      {{#if group.label}}<@menu.Label>{{group.label}}</@menu.Label>{{/if}}
      {{#each group.items as |item|}}
        <@menu.Item
          @disabled={{item.disabled}}
          @variant={{item.variant}}
          @onSelect={{fn (change @update @emit "selected" "select") item.value}}
        >
          {{#let (resolveIcon item.icon) as |icon|}}
            {{#if icon}}<Icon @icon={{icon}} />{{/if}}
          {{/let}}
          {{item.label}}
          {{#if item.shortcut}}<@menu.Shortcut>{{item.shortcut}}</@menu.Shortcut>{{/if}}
        </@menu.Item>
      {{/each}}
    </@menu.Group>
  {{/each}}
</template>
