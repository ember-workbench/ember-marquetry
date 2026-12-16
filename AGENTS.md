# Marquetry

The plan and every decision behind it: the PRD page
`docs/prd/2026-12-01-marquetry-plan/index.html` (see "Plans and decisions"). Change a decision
only with the maintainer's agreement, and record the change in "Changes to decisions", the first
part of the Alternatives section of the plan.

## Skillsaw

When working in this repository, use the Skillsaw skills that apply to your task.

## The gate

Run the gate; do not assume it. Use Node 24: prefix each command with
`volta run --node 24.11.1`.

- `pnpm build`
- `pnpm typecheck`
- `pnpm lint`
- `pnpm format:check`
- `pnpm test` (Vitest: the plain TypeScript packages and the examples)
- `pnpm test:ember` (the Ember packages, in `test-app`)

## Rules

- Write the test first, and see it fail.
- No test calls a model or the network. Use the scripted stream from
  `@ember-marquetry/test-support`, a fake client, or a file from `recordings/`.
- The renderer shows only catalog components. Never render HTML from a spec, and never
  compile a template at runtime.
- An adapter never drops a value silently. It reports what it did not convert.
- A package ships whole: its harness, its tests (each render test ends in an axe audit), its
  guide page with tested examples, and a changeset.
- Write all prose in ASD-STE100 Simplified Technical English.

## Wire formats

Do not write a wire format from memory. The adapters follow these sources:

- A2UI v0.9.1: https://a2ui.org/specification/v0.9-a2ui/
- AG-UI 1.0: https://docs.ag-ui.com/spec/1.0/
- AI SDK UI message stream: https://ai-sdk.dev/docs/ai-sdk-ui/stream-protocol

## Plans and decisions

The plan is a skillsaw PRD page: `docs/prd/2026-12-01-marquetry-plan/index.html`. The HTML is
the source. `docs/index.html` is the knowledge base of the skillsaw pages, on the site at
https://ember-workbench.dev/marquetry/docs/index.html. Do not write a new plan or ADR in
Markdown.

- A new plan: `npx @skillsaw/cli prd new <slug> --title "<Title>" --owner "<Owner>"`. A new
  decision: `npx @skillsaw/cli adr new <slug> --title "<Decision>" --owner "<Deciders>" --prd docs/prd/<dir>`.
- After you edit a page: `npx @skillsaw/cli prd build <file>` (or `adr build`), then
  `npx @skillsaw/cli tree build`. Do not edit `docs/prd/index.html`, `docs/index.html` or
  `docs/*/_assets/`: the CLI writes them.
- `docs/tree.json` places the pages in the knowledge base. Its `up` link goes to the Ember
  Workbench knowledge base.
- `pages.yml` writes the knowledge base as one bundle into `docs/site/docs/` (gitignored), with
  `skillsaw publish tree`. An old page address opens the page in the viewer of the bundle. To see
  the bundle in the site on your computer, run `npx @skillsaw/cli@0.6 publish tree --assets files --out docs/site/docs`.
- The plan came from `MARQUETRY_PLAN.md` and keeps its text. A section that the Markdown file
  did not have says "Not recorded in the original plan", so `prd check` reports those sections.
