import Component from '@glimmer/component'
import { fn } from '@ember/helper'
import { Command as JoineryCommand, Icon } from '@ember-joinery/ember'
import { translate } from '@ember-marquetry/ember'
import type { MenusDefinitions } from '../../catalog/menus.ts'
import { change } from '../../helpers.ts'
import { resolveIcon } from '../../icons.ts'
import { messages } from '../../messages.ts'
import type { SignatureOf } from '../../types.ts'

// The search matches the value and the label of an item.
const keywords = (label: string): string[] => [label]

/**
 * A command menu. A selection writes the value of the item to `selected`, then starts the
 * `select` event with the value as its detail.
 */
export class Command extends Component<SignatureOf<MenusDefinitions, 'Command'>> {
  get emptyText(): string {
    return this.args.props.emptyText ?? translate(this, messages.commandEmpty)
  }

  get label(): string {
    return this.args.props.label ?? translate(this, messages.commandLabel)
  }

  <template>
    <JoineryCommand
      @name={{@id}}
      @label={{this.label}}
      @onSelect={{change @update @emit "selected" "select"}}
      ...attributes
      as |command|
    >
      <command.Input placeholder={{@props.placeholder}} />
      <command.List>
        <command.Empty>{{this.emptyText}}</command.Empty>
        {{#each @props.groups as |group index|}}
          {{#if index}}<command.Separator />{{/if}}
          <command.Group @heading={{group.label}}>
            {{#each group.items as |item|}}
              <command.Item
                @value={{item.value}}
                @keywords={{keywords item.label}}
                @disabled={{item.disabled}}
              >
                {{#let (resolveIcon item.icon) as |icon|}}
                  {{#if icon}}<Icon @icon={{icon}} />{{/if}}
                {{/let}}
                {{item.label}}
                {{#if item.shortcut}}<command.Shortcut>{{item.shortcut}}</command.Shortcut>{{/if}}
              </command.Item>
            {{/each}}
          </command.Group>
        {{/each}}
      </command.List>
    </JoineryCommand>
  </template>
}
