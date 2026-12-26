# @ember-marquetry/test-support

## 2.0.2

No changes in this release.

## 2.0.1

### Patch Changes

- a5ffa7b: The homepage and the docs links are now on https://ember-workbench.dev/.
- 154c19c: The base `Harness` reads elements with a `should`: `textOf`, `attributeOf`, `tagNameOf`,
  `inputValue`, `isFocused` and `countOf`. Each takes an element or a CSS selector in the scope of
  the harness. `clickOn` and `fillInto` are now public, and `fillInto` types into the first form
  control of an element. `elementAt` gives the element for a selector. The new `the(value)` gives a plain value a `should`. `PageHarness` gets
  `titleElement`.
- e74dd1a: Accept Switchyard 0.8 and Harnessed 0.11. An app on these versions now gets one copy of each.

  - `@ember-marquetry/ember` accepts `@switchyard-ts/core` and `@switchyard-ts/ember` at `>=0.5.0 <0.9.0`.
  - `@ember-marquetry/test-support` accepts `@harnessed-ts/core` and `@harnessed-ts/ember` at `^0.10.0 || ^0.11.0`.

  The ranges keep the old versions, so an app on Switchyard 0.5 or Harnessed 0.10 continues to work. The gate passes with Switchyard 0.8.0 and Harnessed 0.11.0, with no change to the code. The maintainer can change the ranges to accept only the new versions.

## 2.0.0

### Major Changes

- 7e5ccde: The harnesses are now Harnessed harnesses: `Harness` extends `ComponentHarness` of
  `@harnessed-ts/core`. The API stays the same.

  **Breaking change.** `@testing-library/dom` is now a required peer dependency. Add it to your
  dev dependencies. Your own harness subclasses now inherit the members of `ComponentHarness`
  (such as `count()`, `map()` and `read()`). If a subclass has a member with one of these names,
  rename it.

  - With `@harnessed-ts/should/register` in the test setup, each harness method has a `should`.
  - `read(key, ...args)` gives a getter or a method a `should`:
    `await spec.read('fallbacks').should.eql([])`.
  - `RenderHarness` has `text(id)`, `texts(id)`, `isDisabled(id)` and `press(id)`.
  - A harness also takes the env of Harnessed, so a Jig story can name it as its harness.
  - `ConfirmHarness` has the host `alertdialog`, so `await confirm.should.be.absent()` works.
  - A harness takes `HarnessInit`: `{ within }` or the env of Harnessed. With the env of a Jig
    story, the actions click and type as a user, and a child harness (the confirm dialog, a
    message, a tool call) gets the same env. A subclass uses `clickOn`, `fillInto` and `within`.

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
