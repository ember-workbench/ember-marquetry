# @ember-marquetry/chat

## 2.0.2

### Patch Changes

- 59dcb42: A part of a message keeps its element while the reply streams, so an MCP App does not load again when the result of its tool arrives, and an open reasoning region stays open. `McpApp` starts again only for another tool call, tool, resource or proxy page. It stops the app before, and the new app gets nothing from it.
- Updated dependencies [1c81a3c]
- Updated dependencies [107bb82]
- Updated dependencies [2d601ac]
- Updated dependencies [d45ec5b]
- Updated dependencies [5743f85]
  - @ember-marquetry/core@2.0.2
  - @ember-marquetry/markdown@2.0.2
  - @ember-marquetry/mcp-apps@2.0.2
  - @ember-marquetry/ember@2.0.2
  - @ember-marquetry/test-support@2.0.2

## 2.0.1

### Patch Changes

- a5ffa7b: The homepage and the docs links are now on https://ember-workbench.dev/.
- Updated dependencies [a5ffa7b]
- Updated dependencies [154c19c]
- Updated dependencies [e74dd1a]
- Updated dependencies [a11f0f0]
  - @ember-marquetry/core@2.0.1
  - @ember-marquetry/ember@2.0.1
  - @ember-marquetry/markdown@2.0.1
  - @ember-marquetry/mcp-apps@2.0.1
  - @ember-marquetry/test-support@2.0.1

## 2.0.0

### Minor Changes

- 7e5ccde: The harnesses of these packages extend the Harnessed `Harness` of
  `@ember-marquetry/test-support`, so each one has `read()` and a `should` on each method. The
  chat test support has a new `MarkdownHarness`: `headings()`, `bold()`, `tables()`,
  `scripts()`, `links()` and `text()`. The READMEs, the guide and the skill show tests with
  `should` assertions.

### Patch Changes

- 8c811bd: Publish through OIDC trusted publishing only, with the Ember Workbench release kit. Each version from this release on has npm provenance.
- Updated dependencies [7e5ccde]
- Updated dependencies [8c811bd]
  - @ember-marquetry/test-support@2.0.0
  - @ember-marquetry/core@2.0.0
  - @ember-marquetry/ember@2.0.0
  - @ember-marquetry/markdown@2.0.0
  - @ember-marquetry/mcp-apps@2.0.0

## 1.0.0

### Major Changes

- 8f2790b: The first release of Marquetry: generative UI for Ember.

  - `core`: the spec format, the JSONL patch stream, expressions, actions, the catalog, agent events, chat threads and stream replay.
  - `ember`: the `<Render>` component and the `Generation` state machine.
  - `joinery`: a catalog of 69 Joinery components, with layout templates and the chart, data table and code block add-ons. The `/a2ui` subpath is the A2UI v0.9.1 basic catalog on Joinery components, for the specs of `a2ui`.
  - `chat`: a chat thread on Joinery components, with streamed markdown, agent surfaces, tool calls, approvals and MCP Apps.
  - `formwright`: forms with validation from a JSON Schema, field rules and named validators.
  - `inspector`: a dev panel for `<Render>` that shows the spec, the patches with their line numbers, the state and the problems.
  - `ai-sdk`, `ag-ui`, `a2ui` and `sse`: adapters and chat transports for the AI SDK, AG-UI 1.0, A2UI v0.9.1 and plain JSONL or SSE endpoints.
  - `markdown`: a streamed markdown parser that makes no HTML.
  - `mcp-apps`: a host for MCP Apps in a sandbox frame on a second origin.
  - `eslint-plugin`, `skills`, `test-support` and the `ember-marquetry` CLI: tools for catalog authors and app developers.

  Safety defaults in 1.0:

  - `joinery`: a URL that the browser loads with no click (the `src` of `Image` and `Avatar`, the `image` of `Attachment`, and the `url` of the A2UI `Image`, `Video` and `AudioPlayer`) must be relative, unless `urls.mediaHosts` lists its host. `isSafeMediaUrl` is the check. `urls.hosts` applies only to links.
  - `markdown` and `chat`: an image must pass `isSafeImageUrl` (`<Chat @isSafeImageUrl>`, `<Markdown @isSafeImageUrl>`). The default, `isRelativeUrl`, accepts only a relative URL. A block of more than 20,000 characters is plain text.
  - `chat`: `<McpApp>` and `McpAppsConfig` have `approveDomain`. Without it, the app gets no domain that it declares in its CSP. An app cannot call a tool that needs the approval of the user (`@needsApproval`).
  - `mcp-apps`: the proxy puts the CSP meta at offset 0 of the app HTML, and gives its own page a `frame-src` with only the approved frame domains.
  - `ai-sdk` and `ag-ui`: a problem in one item is a `data` event named `stream-error`, and a value that the reader does not convert is a `data` event named `unconverted`. `error` is only for a failed run.

### Patch Changes

- Updated dependencies [8f2790b]
  - @ember-marquetry/core@1.0.0
  - @ember-marquetry/ember@1.0.0
  - @ember-marquetry/markdown@1.0.0
  - @ember-marquetry/mcp-apps@1.0.0
  - @ember-marquetry/test-support@1.0.0
