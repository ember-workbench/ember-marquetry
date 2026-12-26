import Component from '@glimmer/component'
import { tracked } from '@glimmer/tracking'
import { htmlSafe } from '@ember/template'
import { waitForPromise } from '@ember/test-waiters'
import { Render, type MarquetryError } from '@ember-marquetry/ember'
import { Confirm } from '@ember-marquetry/joinery'
import { Table } from '@ember-joinery/ember'
import { highlight } from '../highlight.ts'
import { DEFAULT_THEME, pageIsDark, stageTokens } from '../preview.ts'
import { catalogExamples, guideCatalog, guideRegistry, propsOf } from '../guide-catalog.ts'

interface CatalogComponentSignature {
  Args: {
    /** The name of the component in the catalog: `Button`, `GridAreas`. */
    name: string
  }
}

const SCHEMA = guideCatalog.jsonSchema()
/**
 * The page's own theme, for the example and the props table: Joinery's style sheets apply in a
 * stage only.
 */
const PAGE_DARK = pageIsDark()
const PAGE_TOKENS = htmlSafe(stageTokens({ ...DEFAULT_THEME, dark: PAGE_DARK }))
const noop = () => undefined

/**
 * The page of one catalog component, generated from the catalog: its description, its props
 * (from `catalog.jsonSchema()`), its children, slots and events, and a live example that
 * `<Render>` shows from the spec in catalog-examples.json. A problem that `<Render>` reports
 * shows as an error, and the guide's tests fail on it.
 */
export class CatalogComponent extends Component<CatalogComponentSignature> {
  @tracked specHtml = ''
  @tracked errors: readonly MarquetryError[] = []

  constructor(owner: unknown, args: CatalogComponentSignature['Args']) {
    super(owner as never, args)
    void waitForPromise(this.load())
  }

  async load() {
    const html = await highlight(JSON.stringify(this.example?.spec ?? {}, null, 2), 'json')
    if (!this.isDestroying) this.specHtml = html
  }

  get definition() {
    return guideCatalog.components[this.args.name]
  }

  get example() {
    return catalogExamples[this.args.name]
  }

  get props() {
    return propsOf(SCHEMA, this.args.name)
  }

  get slots() {
    return this.definition?.slots ?? []
  }

  get events() {
    return this.definition?.events ?? []
  }

  /** Each action of the example only shows that it ran: the guide has no app behind it. */
  get actions() {
    return Object.fromEntries(Object.keys(guideCatalog.actions).map(name => [name, noop]))
  }

  get errorText() {
    return this.errors.map(error => `${error.elementId ?? ''}: ${error.message}`).join('; ')
  }

  onError = (error: MarquetryError) => {
    this.errors = [...this.errors, error]
  }

  html = (markup: string) => htmlSafe(markup)

  <template>
    {{#if this.definition}}
      <h1>{{@name}}</h1>
      <p data-test-catalog-description>{{this.definition.description}}</p>

      {{#if this.example}}
        <h2 id="example">Example</h2>
        <figure class="example" data-test-catalog-example={{@name}}>
          <figcaption class="example-bar">
            <span class="example-title">Example</span>
          </figcaption>
          <div
            class="example-preview guide-stage {{if PAGE_DARK 'dark'}}"
            data-style={{DEFAULT_THEME.style}}
            data-full-width="true"
            style={{PAGE_TOKENS}}
          >
            <Render
              @spec={{this.example.spec}}
              @catalog={{guideCatalog}}
              @registry={{guideRegistry}}
              @actions={{this.actions}}
              @Confirm={{Confirm}}
              @onError={{this.onError}}
            />
          </div>
          <div class="example-code" data-test-catalog-spec>{{this.html this.specHtml}}</div>
        </figure>
        {{#if this.errors.length}}
          <div class="guide-error" role="alert">{{this.errorText}}</div>
        {{/if}}
      {{/if}}

      <h2 id="props">Props</h2>
      {{#if this.props.length}}
        <div
          class="catalog-props {{if PAGE_DARK 'dark'}}"
          data-style={{DEFAULT_THEME.style}}
          style={{PAGE_TOKENS}}
        >
          <Table data-test-catalog-props as |t|>
            <t.Header>
              <t.Row>
                <t.Head>Prop</t.Head>
                <t.Head>Type</t.Head>
                <t.Head>Required</t.Head>
                <t.Head>Description</t.Head>
              </t.Row>
            </t.Header>
            <t.Body>
              {{#each this.props as |prop|}}
                <t.Row>
                  <t.Cell><code>{{prop.name}}</code></t.Cell>
                  <t.Cell><code>{{prop.type}}</code></t.Cell>
                  <t.Cell>{{if prop.required "Yes" "No"}}</t.Cell>
                  <t.Cell>{{prop.description}}</t.Cell>
                </t.Row>
              {{/each}}
            </t.Body>
          </Table>
        </div>
      {{else}}
        <p>The component has no props.</p>
      {{/if}}

      <h2 id="children-and-slots">Children and slots</h2>
      <p data-test-catalog-children>
        {{if
          this.definition.children
          "The component renders its children."
          "The component has no children."
        }}
      </p>
      {{#if this.slots.length}}
        <ul data-test-catalog-slots>
          {{#each this.slots as |slot|}}<li><code>{{slot}}</code></li>{{/each}}
        </ul>
      {{else}}
        <p>The component has no slots.</p>
      {{/if}}

      <h2 id="events">Events</h2>
      {{#if this.events.length}}
        <ul data-test-catalog-events>
          {{#each this.events as |event|}}<li><code>{{event}}</code></li>{{/each}}
        </ul>
      {{else}}
        <p>The component starts no actions.</p>
      {{/if}}
    {{else}}
      <div class="guide-error" role="alert">The catalog has no component named “{{@name}}”.</div>
    {{/if}}
  </template>
}
