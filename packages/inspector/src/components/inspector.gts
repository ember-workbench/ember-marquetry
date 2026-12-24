import Component from '@glimmer/component'
import type { TOC } from '@ember/component/template-only'
import { Badge, ScrollArea, Table, Tabs } from '@ember-joinery/ember'
import type { Spec, StreamError } from '@ember-marquetry/core'
import { translate, type GenerationPatch, type MarquetryError } from '@ember-marquetry/ember'
import { messages } from '../messages.ts'
import {
  json,
  problems,
  specTree,
  type InspectorCatalog,
  type InspectorNode,
  type Problem,
} from '../model.ts'

export interface InspectorSignature {
  Element: HTMLElement
  Args: {
    /** The spec that `<Render>` shows. */
    spec: Spec
    /** With a catalog, the inspector shows the validation issues and the repairs. */
    catalog?: InspectorCatalog
    /** True while the stream is open. Then the validation accepts a partial spec. */
    streaming?: boolean
    /** The patches with their line numbers: `generation.patches`. */
    patches?: readonly GenerationPatch[]
    /** The lines that are not valid patches: `generation.errors`. */
    streamErrors?: readonly StreamError[]
    /** The state from `@onStateChange` of `<Render>`. Default: the state of the spec. */
    state?: Record<string, unknown>
    /** The errors that `<Render>` gave to `@onError`. */
    errors?: readonly MarquetryError[]
    /** The accessible name of the panel. Default: "Marquetry inspector". */
    label?: string
  }
}

const NONE: readonly never[] = []
const next = (depth: number): number => depth + 1
const value = (patch: GenerationPatch): string => ('value' in patch.op ? json(patch.op.value) : '')

type Translate = (message: (typeof messages)[keyof typeof messages]) => string

interface NodeSignature {
  Args: { node: InspectorNode; depth: number; t: Translate }
}

/** The slot that has an element. It shows nothing for a child. */
const SlotName: TOC<{ Args: { slot: string | undefined; t: Translate } }> =
  <template>{{#if @slot}}<span>{{@t messages.inSlot}} <code>{{@slot}}</code></span>{{/if}}</template>

/**
 * One element of the tree, and its children in a list below it. "missing" and "cycle" use the
 * outline badge: the destructive badge of Joinery is under 4.5:1 in dark mode
 * (docs/prd/2026-12-01-marquetry-plan/index.html, Risks).
 */
const TreeNode: TOC<NodeSignature> = <template>
    <li data-test-mq-inspector-node={{@node.id}} data-depth={{@depth}}>
      <code>{{@node.id}}</code>
      {{#if @node.missing}}
        <Badge @variant="outline">{{@t messages.missing}}</Badge>
      {{else}}
        <Badge @variant="secondary" data-test-mq-inspector-type>{{@node.type}}</Badge>
      {{/if}}
      <SlotName @slot={{@node.slot}} @t={{@t}} />
      {{#if @node.cycle}}<Badge @variant="outline">{{@t messages.cycle}}</Badge>{{/if}}
      {{#if @node.children.length}}
        <ul>
          {{#each @node.children as |child|}}
            <TreeNode @node={{child}} @depth={{next @depth}} @t={{@t}} />
          {{/each}}
        </ul>
      {{/if}}
    </li>
</template>

const Roots: TOC<{ Args: { nodes: InspectorNode[]; t: Translate } }> =
  <template>{{#each @nodes as |node|}}<TreeNode @node={{node}} @depth={{0}} @t={{@t}} />{{/each}}</template>

const Empty: TOC<{ Blocks: { default: [] } }> = <template>
  <p style="margin: 0.5rem 0;">{{yield}}</p>
</template>

/**
 * A dev panel for `<Render>`: the tree of the spec, the patches with their line numbers, the
 * state, and the problems. Each value shows as text. The panel never renders HTML from a spec.
 *
 *   <Inspector @spec={{g.spec}} @catalog={{catalog}} @streaming={{g.isStreaming}}
 *     @patches={{g.patches}} @streamErrors={{g.errors}} @state={{this.state}}
 *     @errors={{this.errors}} />
 */
export class Inspector extends Component<InspectorSignature> {
  get label(): string {
    return this.args.label ?? this.t(messages.label)
  }

  t: Translate = message => translate(this, message)

  get tree(): InspectorNode[] {
    return specTree(this.args.spec)
  }

  get patches(): readonly GenerationPatch[] {
    return this.args.patches ?? NONE
  }

  get state(): Record<string, unknown> {
    return this.args.state ?? this.args.spec.state
  }

  get problems(): Problem[] {
    return problems({
      spec: this.args.spec,
      catalog: this.args.catalog,
      streaming: this.args.streaming,
      streamErrors: this.args.streamErrors,
      errors: this.args.errors,
    })
  }

  <template>
    <section class="mq-inspector" aria-label={{this.label}} data-test-mq-inspector ...attributes>
      <Tabs @defaultValue="spec" as |tabs|>
        <tabs.List aria-label={{this.label}}>
          <tabs.Trigger @value="spec" data-test-mq-inspector-tab="spec">{{this.t messages.spec}}</tabs.Trigger>
          <tabs.Trigger @value="patches" data-test-mq-inspector-tab="patches">
            {{this.t messages.patches}} ({{this.patches.length}})
          </tabs.Trigger>
          <tabs.Trigger @value="state" data-test-mq-inspector-tab="state">{{this.t messages.state}}</tabs.Trigger>
          <tabs.Trigger @value="problems" data-test-mq-inspector-tab="problems">
            {{this.t messages.problems}} ({{this.problems.length}})
          </tabs.Trigger>
        </tabs.List>

        <tabs.Content @value="spec">
          <ScrollArea style="height: 24rem;">
            {{#if this.tree.length}}
              <ul data-test-mq-inspector-tree>
                <Roots @nodes={{this.tree}} @t={{this.t}} />
              </ul>
            {{else}}
              <Empty>{{this.t messages.noRoot}}</Empty>
            {{/if}}
            <pre data-test-mq-inspector-json="spec" style="margin: 0; font-size: 0.75rem; white-space: pre-wrap; overflow-wrap: anywhere;">{{json @spec}}</pre>
          </ScrollArea>
        </tabs.Content>

        <tabs.Content @value="patches">
          <ScrollArea style="height: 24rem;">
            {{#if this.patches.length}}
              <Table as |table|>
                <table.Caption>{{this.t messages.patchesCaption}}</table.Caption>
                <table.Header>
                  <table.Row>
                    <table.Head>{{this.t messages.line}}</table.Head>
                    <table.Head>{{this.t messages.operation}}</table.Head>
                    <table.Head>{{this.t messages.path}}</table.Head>
                    <table.Head>{{this.t messages.value}}</table.Head>
                  </table.Row>
                </table.Header>
                <table.Body>
                  {{#each this.patches as |patch|}}
                    <table.Row data-test-mq-inspector-patch>
                      <table.Cell data-test-line>{{patch.line}}</table.Cell>
                      <table.Cell data-test-op>{{patch.op.op}}</table.Cell>
                      <table.Cell data-test-path><code>{{patch.op.path}}</code></table.Cell>
                      <table.Cell><pre style="margin: 0; font-size: 0.75rem; white-space: pre-wrap; overflow-wrap: anywhere;">{{value patch}}</pre></table.Cell>
                    </table.Row>
                  {{/each}}
                </table.Body>
              </Table>
            {{else}}
              <Empty>{{this.t messages.noPatches}}</Empty>
            {{/if}}
          </ScrollArea>
        </tabs.Content>

        <tabs.Content @value="state">
          <ScrollArea style="height: 24rem;">
            <pre data-test-mq-inspector-json="state" style="margin: 0; font-size: 0.75rem; white-space: pre-wrap; overflow-wrap: anywhere;">{{json this.state}}</pre>
          </ScrollArea>
        </tabs.Content>

        <tabs.Content @value="problems">
          <ScrollArea style="height: 24rem;">
            {{#if this.problems.length}}
              <Table as |table|>
                <table.Caption>{{this.t messages.problemsCaption}}</table.Caption>
                <table.Header>
                  <table.Row>
                    <table.Head>{{this.t messages.source}}</table.Head>
                    <table.Head>{{this.t messages.where}}</table.Head>
                    <table.Head>{{this.t messages.message}}</table.Head>
                  </table.Row>
                </table.Header>
                <table.Body>
                  {{#each this.problems as |problem|}}
                    <table.Row data-test-mq-inspector-problem>
                      <table.Cell data-test-source>
                        <Badge @variant="outline">{{problem.source}}</Badge>
                      </table.Cell>
                      <table.Cell data-test-where><code>{{problem.where}}</code></table.Cell>
                      <table.Cell data-test-message>{{problem.message}}</table.Cell>
                    </table.Row>
                  {{/each}}
                </table.Body>
              </Table>
            {{else}}
              <Empty>{{this.t messages.noProblems}}</Empty>
            {{/if}}
          </ScrollArea>
        </tabs.Content>
      </Tabs>
    </section>
  </template>
}
