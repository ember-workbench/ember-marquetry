import Component from '@glimmer/component'
import { tracked } from '@glimmer/tracking'
import { fn } from '@ember/helper'
import { on } from '@ember/modifier'
import { Pagination as JoineryPagination } from '@ember-joinery/ember'
import type { DisplayDefinitions } from '../../catalog/display.ts'
import { change } from '../../helpers.ts'
import type { SignatureOf } from '../../types.ts'

/**
 * The pages to show: the first, the last, and the current page with its two neighbours. `null`
 * is a gap, which shows as an ellipsis.
 */
export function pageWindow(page: number, count: number): (number | null)[] {
  const pages = [...new Set([1, page - 1, page, page + 1, count])]
    .filter(each => each >= 1 && each <= count)
    .sort((a, b) => a - b)
  const result: (number | null)[] = []
  for (const each of pages) {
    const last = result.at(-1)
    if (typeof last === 'number' && each - last > 1) result.push(null)
    result.push(each)
  }
  return result
}

const isCurrent = (page: number | null, current: number): boolean => page === current
const isFirst = (page: number): boolean => page <= 1
const isAtEnd = (page: number, count: number): boolean => page >= count
const before = (page: number): number => page - 1
const after = (page: number): number => page + 1

export class Pagination extends Component<SignatureOf<DisplayDefinitions, 'Pagination'>> {
  /** The page without a binding. */
  @tracked own: number | undefined

  get page(): number {
    const { bindings, props } = this.args
    const page = Object.hasOwn(bindings, 'page') ? props.page : (this.own ?? props.page)
    return Math.min(Math.max(page ?? 1, 1), props.pageCount)
  }

  go = (page: number): void => {
    // A move to the page before the first or after the last does nothing.
    if (page < 1 || page > this.args.props.pageCount || page === this.page) return
    this.own = page
    change(this.args.update, this.args.emit, 'page', 'change')(page)
  }

  <template>
    <JoineryPagination @label={{@props.label}} @name={{@id}} ...attributes as |pagination|>
      <pagination.Content>
        <pagination.Item>
          <pagination.Previous
            @as="button"
            type="button"
            aria-disabled={{if (isFirst this.page) "true"}}
            {{on "click" (fn this.go (before this.page))}}
          />
        </pagination.Item>
        {{#each (pageWindow this.page @props.pageCount) as |page|}}
          <pagination.Item>
            {{#if page}}
              <pagination.Link
                @as="button"
                @isActive={{isCurrent page this.page}}
                type="button"
                {{on "click" (fn this.go page)}}
              >{{page}}</pagination.Link>
            {{else}}
              <pagination.Ellipsis />
            {{/if}}
          </pagination.Item>
        {{/each}}
        <pagination.Item>
          <pagination.Next
            @as="button"
            type="button"
            aria-disabled={{if (isAtEnd this.page @props.pageCount) "true"}}
            {{on "click" (fn this.go (after this.page))}}
          />
        </pagination.Item>
      </pagination.Content>
    </JoineryPagination>
  </template>
}
