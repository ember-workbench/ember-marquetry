import type { ComponentDefinition } from '@ember-marquetry/core'
import { z } from 'zod'
import type { CatalogContext } from '../options.ts'
import type { Definitions } from '../types.ts'

/** The items of a menu, in groups. Each menu component and Command use it. */
function menuGroups(context: CatalogContext) {
  const item = z.strictObject({
    label: z.string(),
    value: z.string().describe('The value that `selected` gets, and the detail of `select`.'),
    icon: context.icon.optional(),
    shortcut: z.string().optional().describe('The text of a keyboard shortcut, such as "⌘K".'),
    disabled: z.boolean().optional(),
    variant: z.enum(['default', 'destructive']).optional(),
  })
  const group = z.strictObject({
    label: z.string().optional().describe('A heading above the items of the group.'),
    items: z.array(item).min(1),
  })
  return z.array(group).min(1).describe('A separator shows between two groups.')
}

const selected = z
  .string()
  .optional()
  .describe('Bind it: a selection writes the value of the item here, then starts `select`.')

type Groups = ReturnType<typeof menuGroups>

function dropdownMenuDefinition(groups: Groups) {
  return {
    description:
      'A menu of actions that opens from its trigger. Put one Button in the `trigger` slot. Its `select` event starts an action; read the value from `selected` with $state.',
    props: z.strictObject({
      groups,
      selected,
      open: z.boolean().optional().describe('Bind it with $bind.'),
    }),
    slots: ['trigger'],
    events: ['select', 'openChange'],
  } satisfies ComponentDefinition
}

function contextMenuDefinition(groups: Groups) {
  return {
    description:
      'A menu of actions that opens on a right click or a long press on its children. Its `select` event starts an action; read the value from `selected` with $state.',
    props: z.strictObject({ groups, selected }),
    children: true,
    events: ['select', 'openChange'],
  } satisfies ComponentDefinition
}

function menubarDefinition(groups: Groups) {
  return {
    description:
      'A bar of menus, as in a desktop app. Its `select` event starts an action; read the value from `selected` with $state.',
    props: z.strictObject({
      menus: z
        .array(z.strictObject({ label: z.string(), groups }))
        .min(1)
        .describe('Each menu has a label in the bar, and groups of items.'),
      selected,
    }),
    events: ['select'],
  } satisfies ComponentDefinition
}

function navigationMenuDefinition(context: CatalogContext) {
  const link = z.strictObject({
    label: z.string(),
    href: context.url,
    description: z.string().optional(),
  })
  return {
    description:
      'The links to the pages of a site. An item with `links` opens a panel of links. An item with `href` is one link.',
    props: z.strictObject({
      items: z
        .array(
          z
            .strictObject({
              label: z.string(),
              href: context.url.optional().describe('Give `href` or `links`, not both.'),
              links: z.array(link).min(1).optional(),
            })
            .refine(item => (item.href === undefined) !== (item.links === undefined), {
              error: 'An item has an href or links, not both',
            }),
        )
        .min(1),
      label: z.string().optional().describe('The accessible name of the navigation.'),
    }),
  } satisfies ComponentDefinition
}

function commandDefinition(groups: Groups) {
  return {
    description:
      'A search box with a list of commands that the search filters. Its `select` event starts an action; read the value from `selected` with $state.',
    props: z.strictObject({
      groups,
      selected,
      label: z
        .string()
        .optional()
        .describe('The accessible name of the search box. Default: "Search commands".'),
      placeholder: z.string().optional(),
      emptyText: z.string().optional().describe('Default: "No results."'),
    }),
    events: ['select'],
  } satisfies ComponentDefinition
}

/** The menus and the navigation components. */
export function menusDefinitions(context: CatalogContext) {
  const groups = menuGroups(context)
  return {
    DropdownMenu: dropdownMenuDefinition(groups),
    ContextMenu: contextMenuDefinition(groups),
    Menubar: menubarDefinition(groups),
    NavigationMenu: navigationMenuDefinition(context),
    Command: commandDefinition(groups),
  } satisfies Definitions
}

export type MenusDefinitions = ReturnType<typeof menusDefinitions>
