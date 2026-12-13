import Component from '@glimmer/component'
import { tracked } from '@glimmer/tracking'
import { fn } from '@ember/helper'
import { on } from '@ember/modifier'
import type Owner from '@ember/owner'
import { waitForPromise } from '@ember/test-waiters'
import {
  Alert,
  Badge,
  Button,
  Input,
  Label,
  NativeSelect,
  Spinner,
  Textarea,
} from '@ember-joinery/ember'
import { replayChunks } from '@ember-marquetry/core'
import { Generation, GenerationState, Render, type MarquetryError } from '@ember-marquetry/ember'
import { Inspector } from '@ember-marquetry/inspector'
import { actions, catalog, registry } from 'test-app/demo/catalog'
import {
  PROVIDERS,
  describeError,
  providerSource,
  type ClientFactories,
  type Provider,
  type ProviderId,
} from 'test-app/demo/providers'
import {
  finishSignIn,
  loadModels,
  startSignIn,
  windowBrowser,
  type Browser,
} from 'test-app/demo/openrouter'
import config from 'test-app/config/environment'
import { recordings, type Recording } from 'test-app/demo/recordings'
import { Theme, type ThemeChoice } from 'test-app/demo/theme'

interface PlaygroundSignature {
  Args: {
    /** The SDK clients. Tests give fakes. */
    clients?: ClientFactories
    /** The URL, the session storage, `fetch` and the redirect. Tests give a fake. */
    browser?: Browser
  }
}

const THEMES: { value: ThemeChoice; label: string }[] = [
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
  { value: 'system', label: 'System' },
]

const SPEEDS = ['0.5', '1', '2', '4']

const pressed = (choice: unknown, value: unknown) => String(choice === value)
const eq = (a: unknown, b: unknown) => a === b

/**
 * The Marquetry playground: a prompt, the interface that a model builds from the stream, and
 * the inspector. A recorded stream needs no key. With their own key, a visitor calls a model
 * from the browser. The key stays in a tracked field in memory only.
 */
export default class Playground extends Component<PlaygroundSignature> {
  generation = new Generation({ owner: this, catalog })
  theme = new Theme(this)

  themes = THEMES
  /** The logo of the site: public/logo.svg is a copy of docs/site/logo.svg. */
  logo = `${config.rootURL}logo.svg`
  speeds = SPEEDS
  providers = PROVIDERS
  recordings = recordings
  catalog = catalog
  registry = registry
  actions = actions

  @tracked mode: 'recorded' | 'key' = 'recorded'
  @tracked selected: Recording | undefined
  @tracked speed = '1'
  @tracked lastPrompt = ''

  @tracked providerId: ProviderId = 'anthropic'
  /** In memory only: never in storage, a URL or a log. */
  @tracked apiKey = ''
  @tracked model = PROVIDERS[0]!.model
  @tracked baseURL = ''
  @tracked prompt = ''

  /** The ids of the OpenRouter models. Empty: the model field is a free text field. */
  @tracked models: readonly string[] = []
  @tracked signIn: { text: string; alert: boolean } | undefined

  @tracked state: Record<string, unknown> | undefined
  @tracked errors: readonly MarquetryError[] = []

  browser: Browser
  #modelsLoaded = false

  constructor(owner: Owner, args: PlaygroundSignature['Args']) {
    super(owner, args)
    this.theme.apply()
    this.browser = args.browser ?? windowBrowser()
    void waitForPromise(this.#finishSignIn())
  }

  // The answer of OpenRouter after "Sign in with OpenRouter", when the page loads again.
  async #finishSignIn() {
    const result = await finishSignIn(this.browser)
    if (!result) return
    this.mode = 'key'
    this.setProvider('openrouter')
    if ('key' in result) {
      this.apiKey = result.key
      this.signIn = { text: 'You signed in with OpenRouter.', alert: false }
    } else {
      this.signIn = { text: result.error, alert: true }
    }
  }

  get modelList(): boolean {
    return this.providerId === 'openrouter' && this.models.length > 0
  }

  get canSignIn(): boolean {
    return this.providerId === 'openrouter' && this.apiKey === ''
  }

  startSignIn = () => {
    void waitForPromise(startSignIn(this.browser))
  }

  async #loadModels() {
    if (this.#modelsLoaded) return
    this.#modelsLoaded = true
    this.models = await loadModels(this.browser)
    if (this.providerId === 'openrouter' && this.model === '') {
      this.model = this.models.find(id => id.endsWith(':free')) ?? ''
    }
  }

  get provider(): Provider {
    return PROVIDERS.find(provider => provider.id === this.providerId)!
  }

  setMode = (mode: string) => {
    this.mode = mode === 'key' ? 'key' : 'recorded'
  }

  setSpeed = (speed: string) => {
    this.speed = speed
  }

  // A key is for one provider and one endpoint. A change clears it.
  setProvider = (id: string) => {
    const provider = PROVIDERS.find(candidate => candidate.id === id)
    if (!provider) return
    this.providerId = provider.id
    this.model = provider.model
    this.apiKey = ''
    this.signIn = undefined
    if (provider.id === 'openrouter') void waitForPromise(this.#loadModels())
  }

  setBaseURL = (value: string) => {
    this.baseURL = value
    this.apiKey = ''
  }

  setKey = (value: string) => {
    this.apiKey = value
  }

  setModel = (value: string) => {
    this.model = value
  }

  setPrompt = (value: string) => {
    this.prompt = value
  }

  forgetKey = () => {
    this.apiKey = ''
    this.signIn = undefined
  }

  onStateChange = (state: Record<string, unknown>) => {
    this.state = state
  }

  onError = (error: MarquetryError) => {
    this.errors = [...this.errors, error]
  }

  #start(prompt: string) {
    this.lastPrompt = prompt
    this.state = undefined
    this.errors = []
  }

  play = (recording: Recording) => {
    this.selected = recording
    this.#start(recording.prompt)
    this.generation.run(replayChunks(recording.chunks, { speed: Number(this.speed) }))
  }

  get canGenerate(): boolean {
    return (
      !this.generation.isStreaming &&
      this.apiKey.trim() !== '' &&
      this.model.trim() !== '' &&
      this.prompt.trim() !== '' &&
      (!this.provider.needsBaseURL || this.baseURL.trim() !== '')
    )
  }

  generate = (event: Event) => {
    // A form must never submit: a GET submit puts its fields in the URL.
    event.preventDefault()
    if (!this.canGenerate) return
    const prompt = this.prompt.trim()
    this.#start(prompt)
    this.generation.run(
      providerSource(
        {
          provider: this.providerId,
          apiKey: this.apiKey.trim(),
          model: this.model.trim(),
          baseURL: this.baseURL,
          system: catalog.prompt(),
          prompt,
        },
        this.args.clients,
      ),
    )
  }

  submitOnShortcut = (event: KeyboardEvent) => {
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) this.generate(event)
  }

  stop = () => this.generation.abort()

  get message(): { text: string; alert: boolean } | undefined {
    if (this.generation.status === GenerationState.Aborted) {
      return { text: 'You stopped the answer.', alert: false }
    }
    if (this.generation.status === GenerationState.Error) {
      return { text: describeError(this.generation.error), alert: true }
    }
    return undefined
  }

  get hasResult(): boolean {
    return typeof this.generation.spec.root === 'string'
  }

  get status() {
    switch (this.generation.status) {
      case GenerationState.Streaming:
        return { text: 'Streaming', variant: 'default' as const }
      case GenerationState.Error:
        // Joinery's destructive badge is under 4.5:1
        // (docs/prd/2026-12-01-marquetry-plan/index.html, Risks).
        return { text: 'Error', variant: 'outline' as const }
      case GenerationState.Aborted:
        return { text: 'Stopped', variant: 'outline' as const }
      case GenerationState.Done:
        return { text: 'Done', variant: 'outline' as const }
      default:
        return { text: 'Ready', variant: 'outline' as const }
    }
  }

  <template>
    <div class="demo">
      {{! The band is dark in the two schemes, as the hero of the site: it has the dark tokens. }}
      <header class="demo-band dark" data-test-band>
        <nav class="demo-nav" aria-label="Site">
          <a href="../" class="demo-brand" data-test-brand>
            <img src={{this.logo}} alt="" width="28" height="28" />
            <span>Marquetry</span>
          </a>
          <ul>
            <li><a href="../guide/">Guide</a></li>
            <li><a href="https://github.com/ember-workbench/ember-marquetry">GitHub</a></li>
            <li>
              <div class="demo-theme" role="group" aria-label="Color theme">
                {{#each this.themes as |option|}}
                  <button
                    type="button"
                    class="demo-theme-option"
                    aria-pressed={{pressed this.theme.choice option.value}}
                    data-test-theme={{option.value}}
                    {{on "click" (fn this.theme.set option.value)}}
                  >{{option.label}}</button>
                {{/each}}
              </div>
            </li>
          </ul>
        </nav>
        <div class="demo-header">
          <div>
            <h1>Marquetry playground</h1>
            <p class="demo-muted">
              A model streams a spec as JSON patches. The page renders each patch with the Joinery
              catalog as it arrives.
            </p>
          </div>
          <Badge @variant={{this.status.variant}} role="status" data-test-status>
            {{this.status.text}}
          </Badge>
        </div>
      </header>

      <div class="demo-body">
        <section class="demo-panel" aria-labelledby="demo-prompt-title">
          <h2 id="demo-prompt-title">Prompt</h2>
          <div class="demo-modes" role="group" aria-label="Source of the stream">
            <button
              type="button"
              class="demo-theme-option"
              aria-pressed={{pressed this.mode "recorded"}}
              data-test-mode="recorded"
              {{on "click" (fn this.setMode "recorded")}}
            >Recordings</button>
            <button
              type="button"
              class="demo-theme-option"
              aria-pressed={{pressed this.mode "key"}}
              data-test-mode="key"
              {{on "click" (fn this.setMode "key")}}
            >Your key</button>
          </div>

          {{#if (eq this.mode "recorded")}}
            <p class="demo-muted">
              Recorded streams play at the speed of the model, with no key and no network.
            </p>
            <div class="demo-field">
              <Label for="demo-speed">Speed</Label>
              <NativeSelect
                id="demo-speed"
                @value={{this.speed}}
                @onValueChange={{this.setSpeed}}
                data-test-speed
                as |s|
              >
                {{#each this.speeds as |speed|}}
                  <s.Option @value={{speed}}>{{speed}}×</s.Option>
                {{/each}}
              </NativeSelect>
            </div>
            <ul class="demo-recordings" aria-label="Recordings">
              {{#each this.recordings as |recording|}}
                <li>
                  <button
                    type="button"
                    class="demo-recording"
                    aria-pressed={{pressed this.selected recording}}
                    data-test-recording={{recording.name}}
                    {{on "click" (fn this.play recording)}}
                  >{{recording.prompt}}</button>
                </li>
              {{/each}}
            </ul>
          {{else}}
            <Alert data-test-key-warning as |a|>
              <a.Title>A key in a browser is for a demo, not for production.</a.Title>
              <a.Description>
                The key stays in the memory of this page, and goes only to the provider that you
                select. A reload forgets it. In an app, call the model from your server.
              </a.Description>
            </Alert>
            <form class="demo-form" {{on "submit" this.generate}}>
              <div class="demo-field">
                <Label for="demo-provider">Provider</Label>
                <NativeSelect
                  id="demo-provider"
                  @value={{this.providerId}}
                  @onValueChange={{this.setProvider}}
                  data-test-provider
                  as |s|
                >
                  {{#each this.providers as |provider|}}
                    <s.Option @value={{provider.id}}>{{provider.label}}</s.Option>
                  {{/each}}
                </NativeSelect>
              </div>
              {{#if this.provider.needsBaseURL}}
                <div class="demo-field">
                  <Label for="demo-base-url">Base URL</Label>
                  <Input
                    id="demo-base-url"
                    type="url"
                    placeholder="https://openrouter.ai/api/v1"
                    autocomplete="off"
                    @value={{this.baseURL}}
                    @onValueChange={{this.setBaseURL}}
                    data-test-base-url
                  />
                </div>
              {{/if}}
              {{#if this.canSignIn}}
                <div class="demo-sign-in">
                  <Button type="button" data-test-sign-in {{on "click" this.startSignIn}}>
                    Sign in with OpenRouter
                  </Button>
                  <p class="demo-muted" data-test-sign-in-note>
                    No key? Sign in, and your own OpenRouter account pays for the requests. The key
                    lasts one day and has a $1 limit, which you can change on OpenRouter. It stays
                    in the memory of this page. Or paste a key below.
                  </p>
                </div>
              {{/if}}
              {{#if this.signIn}}
                {{#if this.signIn.alert}}
                  <p class="demo-message" role="alert" data-test-sign-in-message>
                    {{this.signIn.text}}
                  </p>
                {{else}}
                  <p class="demo-message" role="status" data-test-sign-in-message>
                    {{this.signIn.text}}
                  </p>
                {{/if}}
              {{/if}}
              <div class="demo-field">
                <Label for="demo-key">API key</Label>
                <Input
                  id="demo-key"
                  type="password"
                  autocomplete="off"
                  spellcheck="false"
                  @value={{this.apiKey}}
                  @onValueChange={{this.setKey}}
                  data-test-key
                />
              </div>
              <div class="demo-field">
                <Label for="demo-model">Model</Label>
                <Input
                  id="demo-model"
                  autocomplete="off"
                  spellcheck="false"
                  placeholder={{this.provider.modelHint}}
                  list={{if this.modelList "demo-models"}}
                  @value={{this.model}}
                  @onValueChange={{this.setModel}}
                  data-test-model
                />
                {{#if this.modelList}}
                  <datalist id="demo-models">
                    {{#each this.models as |id|}}
                      <option value={{id}}></option>
                    {{/each}}
                  </datalist>
                {{/if}}
              </div>
              <div class="demo-field">
                <Label for="demo-prompt">What do you want to see?</Label>
                <Textarea
                  id="demo-prompt"
                  rows="4"
                  placeholder="Describe a page, a form or a dashboard"
                  @value={{this.prompt}}
                  @onValueChange={{this.setPrompt}}
                  data-test-prompt
                  {{on "keydown" this.submitOnShortcut}}
                />
              </div>
              <div class="demo-actions">
                <Button
                  type="submit"
                  disabled={{if this.canGenerate false true}}
                  data-test-generate
                >
                  Generate
                </Button>
                {{#if this.generation.isStreaming}}
                  <Button
                    type="button"
                    @variant="outline"
                    data-test-stop
                    {{on "click" this.stop}}
                  >Stop</Button>
                {{/if}}
                <Button
                  type="button"
                  @variant="ghost"
                  data-test-forget-key
                  {{on "click" this.forgetKey}}
                >Forget key</Button>
              </div>
            </form>
          {{/if}}

          {{#if this.message}}
            {{#if this.message.alert}}
              <p class="demo-message" role="alert" data-test-error>{{this.message.text}}</p>
            {{else}}
              <p class="demo-message" role="status" data-test-error>{{this.message.text}}</p>
            {{/if}}
          {{/if}}
        </section>

        <section class="demo-canvas" aria-label="The generated interface" data-test-canvas>
          {{#if this.hasResult}}
            <p class="demo-last-prompt" data-test-last-prompt>“{{this.lastPrompt}}”</p>
            <div class="demo-surface">
              <Render
                @spec={{this.generation.spec}}
                @catalog={{this.catalog}}
                @registry={{this.registry}}
                @streaming={{this.generation.isStreaming}}
                @actions={{this.actions}}
                @onStateChange={{this.onStateChange}}
                @onError={{this.onError}}
              />
            </div>
          {{else if this.generation.isStreaming}}
            <div class="demo-empty"><Spinner /> Waiting for the first patch…</div>
          {{else}}
            <div class="demo-empty" data-test-empty>
              The generated interface shows here. Select a recording, or use your own key.
            </div>
          {{/if}}
        </section>

        <Inspector
          class="demo-inspector"
          @spec={{this.generation.spec}}
          @catalog={{this.catalog}}
          @streaming={{this.generation.isStreaming}}
          @patches={{this.generation.patches}}
          @streamErrors={{this.generation.errors}}
          @state={{this.state}}
          @errors={{this.errors}}
        />
      </div>
    </div>
  </template>
}
