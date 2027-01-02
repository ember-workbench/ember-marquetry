# @ember-marquetry/markdown

## 2.0.2

### Patch Changes

- 2d601ac: A long run of spaces in a heading or at a line, or of punctuation in a bare URL, does not slow the parser. Before, a stream of 12,000 characters could stop the page for seconds.
- d45ec5b: A line after a list or a quote that ends with a code block, a heading or a rule is a new block. A rule such as `* * *` ends a list with the marker `*`. A link in the label of a link is text. A hard break after a code span has no empty text node before it. A stream takes a chunk with very many blocks.

## 2.0.1

### Patch Changes

- a5ffa7b: The homepage and the docs links are now on https://ember-workbench.dev/.

## 2.0.0

### Patch Changes

- 8c811bd: Publish through OIDC trusted publishing only, with the Ember Workbench release kit. Each version from this release on has npm provenance.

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
