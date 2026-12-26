import { PageNav } from 'kolay/components'
import { title } from '../titles.ts'
import WorkbenchHeader from '../components/workbench-header.gts'
import WorkbenchFooter from '../components/workbench-footer.gts'
import GuidePalette from '../guide-palette.gts'

/** On phones the contents start collapsed, so the page is not pushed below the fold. */
const WIDE = typeof matchMedia === 'function' && matchMedia('(min-width: 861px)').matches

/** The guide's chrome: header, contents and footer. */
<template>
  <WorkbenchHeader />
  <GuidePalette />

  <div class="guide-layout">
    <details class="guide-sidebar" open={{WIDE}}>
      <summary>Contents</summary>
      <PageNav aria-label="Guide">
        <:page as |x|>
          <x.Link>{{title x.page.name}}</x.Link>
        </:page>
        <:collection as |x|>
          {{#if x.index}}
            <x.index.Link>{{title x.collection.name}}</x.index.Link>
          {{else}}
            {{title x.collection.name}}
          {{/if}}
        </:collection>
      </PageNav>
    </details>

    <main class="guide-main">
      {{outlet}}
    </main>
  </div>

  <WorkbenchFooter />
</template>
