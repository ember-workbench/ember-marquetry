import { module, test } from 'qunit'
import { setupRenderingTest } from 'test-app/tests/helpers'
import { render, select, waitUntil } from '@ember/test-helpers'
import { a11yAudit } from 'ember-a11y-testing/test-support'
import { InspectorHarness } from '@ember-marquetry/inspector/test-support'
import { Harness, RenderHarness } from '@ember-marquetry/test-support'
import Playground from 'test-app/components/playground'
import { catalog } from 'test-app/demo/catalog'
import { recordings } from 'test-app/demo/recordings'
import {
  FakeClients,
  anthropicError,
  anthropicText,
  openaiText,
} from '../../unit/demo/fake-clients'
import { FakeBrowser, json } from '../../unit/demo/fake-browser'
import { AUTH_KEYS_URL, MODELS_URL, SIGN_IN_ITEM, codeChallenge } from 'test-app/demo/openrouter'

const KEY = 'sk-test-0123456789-secret'

/** The text of a recording, cut in small deltas, as a model streams it. */
function deltasOf(name: string): string[] {
  const recording = recordings.find(candidate => candidate.name === name)!
  const text = recording.chunks.map(chunk => chunk.text).join('')
  return text.match(/[\s\S]{1,40}/g) ?? []
}

/** Audits the page in light mode, then with Joinery's `.dark` class on `<html>`. */
async function auditLightAndDark(assert: Assert) {
  const root = document.documentElement
  root.classList.remove('dark')
  await a11yAudit()
  root.classList.add('dark')
  try {
    await a11yAudit()
  } finally {
    root.classList.remove('dark')
  }
  assert.ok(true, 'no axe violation in light and dark mode')
}

/** The parts of the playground page. */
class PlaygroundHarness extends Harness {
  /** The element for `css`. Throws when there is none. */
  element(css: string): HTMLElement {
    return this.query(css, `"${css}"`)
  }

  /** The text of the status line. */
  async status(): Promise<string> {
    return this.textOf('[data-test-status]')
  }

  /** True when the control for `css` is disabled. */
  async isDisabled(css: string): Promise<boolean> {
    return this.element(css).matches(':disabled')
  }

  /** Selects `value` in the select for `css`. */
  async choose(css: string, value: string): Promise<void> {
    await select(this.element(css), value)
  }

  /** The value of each option of the model list. */
  async modelOptions(): Promise<string[]> {
    return this.queryAll('#demo-models option').map(option => (option as HTMLOptionElement).value)
  }
}

// A harness made at module load has no `should`: the register in the test setup runs later.
let page: PlaygroundHarness
const status = () => page.element('[data-test-status]').textContent?.trim()
const finished = () => waitUntil(() => status() !== 'Streaming', { timeout: 5000 })

/** Every value in the browser storage, and the URL. */
function storedText(): string {
  const values: string[] = [window.location.href]
  for (const storage of [localStorage, sessionStorage]) {
    for (let index = 0; index < storage.length; index++) {
      const key = storage.key(index)!
      values.push(key, storage.getItem(key) ?? '')
    }
  }
  return values.join('\n')
}

async function useKey(provider: string, baseURL?: string) {
  await page.clickOn('[data-test-mode="key"]')
  await page.choose('[data-test-provider]', provider)
  // A change of the base URL clears the key, so the key comes last.
  if (baseURL !== undefined) await page.fillInto('[data-test-base-url]', baseURL)
  await page.fillInto('[data-test-key]', KEY)
}

module('Integration | demo | playground', function (hooks) {
  setupRenderingTest(hooks)

  hooks.beforeEach(function () {
    page = new PlaygroundHarness()
  })

  hooks.afterEach(function () {
    document.documentElement.classList.remove('dark')
    sessionStorage.clear()
  })

  test('the header and the footer are those of the Workbench sites, with the search and the theme switch', async function (assert) {
    await render(<template><Playground /></template>)

    const site = 'https://ember-workbench.dev/marquetry/'
    await page.textOf('.wb-header .wb-tool').should.equal('Marquetry')
    await page.attributeOf('.wb-header .wb-tool', 'href').should.equal(site)
    await page.textOf(`nav[aria-label="Site"] a[href="${site}guide/"]`).should.equal('Guide')
    await page
      .textOf('nav[aria-label="Site"] a[href="https://github.com/ember-workbench/ember-marquetry"]')
      .should.equal('GitHub')
    await page.countOf('.wb-header [data-workbench-search]').should.equal(1)
    await page.countOf('.wb-footer [data-workbench-search]').should.equal(1)
    await page.countOf('[data-test-theme]').should.equal(3)
    await auditLightAndDark(assert)
  })

  test('the page starts dark, as each Workbench page', async function (assert) {
    await render(<template><Playground /></template>)
    assert.true(document.documentElement.classList.contains('dark'))
    await page.attributeOf('[data-test-theme="dark"]', 'aria-pressed').should.equal('true')
  })

  test('the accent is the teal of the site, in light and dark mode', async function (assert) {
    await render(<template><Playground /></template>)
    await page.clickOn('[data-test-mode="key"]')
    // Joinery's buttons have a transition: read the colour at its end, not on the way.
    const color = (selector: string, property: 'backgroundColor' | 'color') => {
      for (const animation of document.getAnimations()) animation.finish()
      return getComputedStyle(page.element(selector))[property]
    }

    const root = document.documentElement
    root.classList.remove('dark')
    assert.strictEqual(color('[data-test-generate]', 'backgroundColor'), 'rgb(15, 118, 110)')
    assert.strictEqual(color('[data-test-mode="key"]', 'backgroundColor'), 'rgb(15, 118, 110)')
    assert.strictEqual(color('[data-test-mode="key"]', 'color'), 'rgb(255, 255, 255)')
    root.classList.add('dark')
    assert.strictEqual(color('[data-test-generate]', 'backgroundColor'), 'rgb(127, 186, 180)')
    assert.strictEqual(color('[data-test-generate]', 'color'), 'rgb(27, 28, 30)')
    root.classList.remove('dark')
    await auditLightAndDark(assert)
  })

  test('recorded mode lists each recording with its prompt, and needs no key', async function (assert) {
    await render(<template><Playground /></template>)

    await page.countOf('[data-test-recording]').should.equal(recordings.length)
    await page.textOf('[data-test-recording="charts"]').should.equal(recordings[0]!.prompt)
    await page.countOf('[data-test-key]').should.equal(0)
    await page.countOf('[data-test-empty]').should.be.above(0)
    await page.status().should.equal('Ready')
    await auditLightAndDark(assert)
  })

  test('the theme switch puts the page in light, dark or the system mode', async function (assert) {
    await render(<template><Playground /></template>)
    const root = document.documentElement

    await page.clickOn('[data-test-theme="dark"]')
    assert.true(root.classList.contains('dark'))
    await page.attributeOf('[data-test-theme="dark"]', 'aria-pressed').should.equal('true')
    await page.clickOn('[data-test-theme="light"]')
    assert.false(root.classList.contains('dark'))
    await page.clickOn('[data-test-theme="system"]')
    assert.strictEqual(localStorage.getItem('marquetry-demo-theme'), 'system')
    await page.clickOn('[data-test-theme="dark"]')
    assert.strictEqual(
      localStorage.getItem('marquetry-demo-theme'),
      null,
      'dark is the default, so it keeps nothing',
    )
    await auditLightAndDark(assert)
  })

  test('selecting a recording replays it: the UI builds, and the inspector shows the patches', async function (assert) {
    await render(<template><Playground /></template>)
    await page.choose('[data-test-speed]', '4')
    await page.clickOn('[data-test-recording="charts"]')
    await page.attributeOf('[data-test-recording="charts"]', 'aria-pressed').should.equal('true')
    await finished()

    await page.status().should.equal('Done')
    const ui = new RenderHarness()
    await ui.text('visits-card').should.include('Visits')
    await ui.text('browsers-card').should.include('Browsers')
    await page.textOf('[data-test-last-prompt]').should.include(recordings[0]!.prompt)

    const inspector = new InspectorHarness()
    await inspector.select('patches')
    assert.strictEqual(inspector.patches.length, 8)
    assert.deepEqual(inspector.patches[0], { line: 1, op: 'add', path: '/root' })
    await auditLightAndDark(assert)
  })

  test('the sign-up form recording renders a form', async function (assert) {
    await render(<template><Playground /></template>)
    await page.choose('[data-test-speed]', '4')
    await page.clickOn('[data-test-recording="signup-form"]')
    await finished()

    await page.countOf('[data-test-canvas] form').should.be.above(0)
    assert.deepEqual(new RenderHarness().fallbacks, [])
    await auditLightAndDark(assert)
  })

  test('own-key mode shows the warning, and a key field for the selected provider', async function (assert) {
    await render(<template><Playground /></template>)
    await page.clickOn('[data-test-mode="key"]')

    await page.textOf('[data-test-key-warning]').should.include('not for production')
    await page.attributeOf('[data-test-key]', 'type').should.equal('password')
    await page.attributeOf('[data-test-key]', 'name').should.be.null()
    await page.inputValue('[data-test-model]').should.equal('claude-opus-5-5')
    await page.countOf('[data-test-base-url]').should.equal(0)

    await page.choose('[data-test-provider]', 'compatible')
    await page.countOf('[data-test-base-url]').should.be.above(0)
    await page.inputValue('[data-test-model]').should.equal('')
    await auditLightAndDark(assert)
  })

  test('Anthropic: the catalog prompt goes to the model, and the deltas render', async function (assert) {
    const clients = new FakeClients({ anthropic: anthropicText(deltasOf('charts')) })
    await render(<template><Playground @clients={{clients}} /></template>)
    await useKey('anthropic')
    await page.fillInto('[data-test-prompt]', 'Show the visits by device')
    await page.clickOn('[data-test-generate]')
    await finished()

    await page.status().should.equal('Done')
    const call = clients.anthropicCalls[0]!
    assert.strictEqual(call.body.system, catalog.prompt())
    assert.strictEqual(call.body.model, 'claude-opus-5-5')
    assert.deepEqual(call.body.messages, [{ role: 'user', content: 'Show the visits by device' }])
    assert.deepEqual(clients.anthropicOptions, [{ apiKey: KEY, dangerouslyAllowBrowser: true }])
    assert.deepEqual(clients.openaiOptions, [])
    await new RenderHarness().text('visits-card').should.include('Visits')
    await auditLightAndDark(assert)
  })

  test('OpenAI: the catalog prompt goes to the model, and the deltas render', async function (assert) {
    const clients = new FakeClients({ openai: openaiText(deltasOf('signup-form')) })
    await render(<template><Playground @clients={{clients}} /></template>)
    await useKey('openai')
    await page.fillInto('[data-test-prompt]', 'A sign-up form')
    await page.clickOn('[data-test-generate]')
    await finished()

    const call = clients.openaiCalls[0]!
    assert.strictEqual(call.body.model, 'gpt-5.5')
    assert.deepEqual(call.body.messages[0], { role: 'system', content: catalog.prompt() })
    assert.deepEqual(clients.openaiOptions, [{ apiKey: KEY, dangerouslyAllowBrowser: true }])
    assert.deepEqual(clients.anthropicOptions, [])
    await page.countOf('[data-test-canvas] form').should.be.above(0)
    await auditLightAndDark(assert)
  })

  test('OpenAI-compatible: the request goes to the base URL, with the typed model', async function (assert) {
    const clients = new FakeClients({ openai: openaiText(deltasOf('grid-areas')) })
    await render(<template><Playground @clients={{clients}} /></template>)
    await useKey('compatible', 'http://localhost:11434/v1')
    await page.fillInto('[data-test-model]', 'llama-test')
    await page.fillInto('[data-test-prompt]', 'A project page')
    await page.clickOn('[data-test-generate]')
    await finished()

    assert.deepEqual(clients.openaiOptions, [
      { apiKey: KEY, baseURL: 'http://localhost:11434/v1', dangerouslyAllowBrowser: true },
    ])
    assert.strictEqual(clients.openaiCalls[0]?.body.model, 'llama-test')
    assert.deepEqual(clients.openaiCalls[0]?.body.messages[0], {
      role: 'system',
      content: catalog.prompt(),
    })
    await new RenderHarness().text('progress-card').should.include('Progress')
    await auditLightAndDark(assert)
  })

  test('the key is not in the storage or the URL after a run, and "Forget key" clears it', async function (assert) {
    const clients = new FakeClients({ anthropic: anthropicText(deltasOf('charts')) })
    await render(<template><Playground @clients={{clients}} /></template>)
    await useKey('anthropic')
    await page.fillInto('[data-test-prompt]', 'Show the visits')
    await page.clickOn('[data-test-generate]')
    await finished()

    assert.false(storedText().includes(KEY), 'the key is not in the storage or the URL')
    // The key does not show.
    await page.textOf('[data-test-canvas]').should.not.include(KEY)

    await page.clickOn('[data-test-forget-key]')
    await page.inputValue('[data-test-key]').should.equal('')
    // No run without a key.
    await page.isDisabled('[data-test-generate]').should.be.true()
    await auditLightAndDark(assert)
  })

  test('a change of provider clears the key, so a key never goes to another provider', async function (assert) {
    await render(<template><Playground /></template>)
    await useKey('anthropic')
    await page.choose('[data-test-provider]', 'compatible')
    await page.inputValue('[data-test-key]').should.equal('')
    await page.fillInto('[data-test-key]', KEY)
    await page.fillInto('[data-test-base-url]', 'https://openrouter.ai/api/v1')
    // A change of the base URL clears it too.
    await page.inputValue('[data-test-key]').should.equal('')
    await auditLightAndDark(assert)
  })

  test('an HTTP error shows a clear message', async function (assert) {
    const clients = new FakeClients({ anthropic: anthropicError(401, 'invalid x-api-key') })
    await render(<template><Playground @clients={{clients}} /></template>)
    await useKey('anthropic')
    await page.fillInto('[data-test-prompt]', 'A form')
    await page.clickOn('[data-test-generate]')
    await finished()

    await page.status().should.equal('Error')
    await page
      .textOf('[data-test-error]')
      .should.equal('The provider answered with HTTP 401: invalid x-api-key')
    await auditLightAndDark(assert)
  })

  test('a refusal and an empty answer show a clear message', async function (assert) {
    const clients = new FakeClients({ anthropic: anthropicText([], 'refusal') })
    await render(<template><Playground @clients={{clients}} /></template>)
    await useKey('anthropic')
    await page.fillInto('[data-test-prompt]', 'A form')
    await page.clickOn('[data-test-generate]')
    await finished()
    await page
      .textOf('[data-test-error]')
      .should.equal('The model refused this prompt. Try another prompt.')

    clients.scripts.anthropic = anthropicText([])
    await page.clickOn('[data-test-generate]')
    await finished()
    await page
      .textOf('[data-test-error]')
      .should.equal('The model sent an empty answer. Try again.')
    await auditLightAndDark(assert)
  })

  test('Stop aborts the request, and says so', async function (assert) {
    const clients = new FakeClients({
      // Only the root: while the stream is open, the inspector shows its element as "missing".
      anthropic: anthropicText(['{"op":"add","path":"/root","value":"x"}\n'], 'end_turn', {
        hang: true,
      }),
    })
    await render(<template><Playground @clients={{clients}} /></template>)
    await useKey('anthropic')
    await page.fillInto('[data-test-prompt]', 'A form')
    // The click settles only when the run ends, and the fake waits for the abort.
    const generated = page.clickOn('[data-test-generate]')
    await waitUntil(() => clients.anthropicCalls.length === 1)
    await page.clickOn('[data-test-stop]')
    await generated

    await page.status().should.equal('Stopped')
    assert.true(clients.anthropicCalls[0]!.signal!.aborted, 'the request got the abort')
    await page.textOf('[data-test-error]').should.equal('You stopped the answer.')
    await auditLightAndDark(assert)
  })

  module('OpenRouter', function () {
    const OR_KEY = 'sk-or-v1-test-0123456789-secret'
    const MODELS = {
      data: [{ id: 'paid/model' }, { id: 'free/model:free' }, { id: 'other/model' }],
    }
    const models = () => json(MODELS)

    /** A browser that comes back from OpenRouter, after the demo kept the verifier and state. */
    function returning(query: string, exchange?: () => Response) {
      const browser = new FakeBrowser(
        { [MODELS_URL]: models, ...(exchange ? { [AUTH_KEYS_URL]: exchange } : {}) },
        `https://demo.test/marquetry/demo/?${query}#/`,
      )
      browser.items.set(SIGN_IN_ITEM, JSON.stringify({ verifier: 'VERIFIER', state: 'STATE-1' }))
      return browser
    }

    test('with no key, OpenRouter offers a sign-in, says who pays, and lists the models', async function (assert) {
      const browser = new FakeBrowser({ [MODELS_URL]: models })
      await render(<template><Playground @browser={{browser}} /></template>)
      await page.clickOn('[data-test-mode="key"]')
      await page.choose('[data-test-provider]', 'openrouter')

      await page.textOf('[data-test-sign-in]').should.equal('Sign in with OpenRouter')
      await page
        .textOf('[data-test-sign-in-note]')
        .should.include('your own OpenRouter account pays')
      await page.textOf('[data-test-sign-in-note]').should.include('one day')
      await page.textOf('[data-test-sign-in-note]').should.include('$1')
      await page.textOf('[data-test-sign-in-note]').should.include('memory of this page')
      // A pasted key works too.
      await page.countOf('[data-test-key]').should.be.above(0)
      await page.countOf('[data-test-base-url]').should.equal(0)
      await page.attributeOf('[data-test-model]', 'list').should.equal('demo-models')
      await page.modelOptions().should.eql(['free/model:free', 'paid/model', 'other/model'])
      // The first free model.
      await page.inputValue('[data-test-model]').should.equal('free/model:free')

      await page.fillInto('[data-test-key]', OR_KEY)
      // No sign-in when a key is there.
      await page.countOf('[data-test-sign-in]').should.equal(0)
      await auditLightAndDark(assert)
    })

    test('when the model list does not load, the model field is a free text field', async function (assert) {
      const browser = new FakeBrowser({ [MODELS_URL]: () => new TypeError('Failed to fetch') })
      await render(<template><Playground @browser={{browser}} /></template>)
      await page.clickOn('[data-test-mode="key"]')
      await page.choose('[data-test-provider]', 'openrouter')

      await page.attributeOf('[data-test-model]', 'list').should.be.null()
      await page.countOf('#demo-models').should.equal(0)
      await page.fillInto('[data-test-model]', 'typed/model')
      await page.inputValue('[data-test-model]').should.equal('typed/model')
      await auditLightAndDark(assert)
    })

    test('Sign in keeps the verifier and the state, and goes to OpenRouter', async function (assert) {
      const browser = new FakeBrowser({ [MODELS_URL]: models })
      await render(<template><Playground @browser={{browser}} /></template>)
      await page.clickOn('[data-test-mode="key"]')
      await page.choose('[data-test-provider]', 'openrouter')
      await page.clickOn('[data-test-sign-in]')

      const stored = JSON.parse(browser.items.get(SIGN_IN_ITEM)!) as Record<string, string>
      assert.deepEqual(Object.keys(stored).sort(), ['state', 'verifier'])
      const url = new URL(browser.redirects[0]!)
      assert.strictEqual(url.origin + url.pathname, 'https://openrouter.ai/auth')
      assert.deepEqual(Object.fromEntries(url.searchParams), {
        callback_url: 'https://demo.test/marquetry/demo/',
        code_challenge: await codeChallenge(stored['verifier']!),
        code_challenge_method: 'S256',
        state: stored['state']!,
        key_label: 'Marquetry demo',
        expiration: '1-day',
        limit: '1',
      })
      await auditLightAndDark(assert)
    })

    test('the callback gets a key in memory only, cleans the URL, and the key calls OpenRouter', async function (assert) {
      const browser = returning('code=CODE-1&state=STATE-1', () =>
        json({ key: OR_KEY, user_id: 'user-1' }),
      )
      const clients = new FakeClients({ openai: openaiText(deltasOf('signup-form')) })
      await render(<template><Playground @browser={{browser}} @clients={{clients}} /></template>)

      const exchange = browser.calls.find(call => call.url === AUTH_KEYS_URL)!
      assert.deepEqual(exchange.body, {
        code: 'CODE-1',
        code_verifier: 'VERIFIER',
        code_challenge_method: 'S256',
      })
      assert.deepEqual(browser.urls, ['/marquetry/demo/#/'], 'no code or state in the URL')
      await page.attributeOf('[data-test-mode="key"]', 'aria-pressed').should.equal('true')
      await page.inputValue('[data-test-provider]').should.equal('openrouter')
      await page.inputValue('[data-test-key]').should.equal(OR_KEY)
      await page
        .textOf('[data-test-sign-in-message]')
        .should.equal('You signed in with OpenRouter.')
      assert.false(browser.text.includes(OR_KEY), 'the key is not in the fake storage or URL')
      assert.false(storedText().includes(OR_KEY), 'the key is not in the real storage or URL')

      await page.fillInto('[data-test-prompt]', 'A sign-up form')
      await page.clickOn('[data-test-generate]')
      await finished()
      assert.deepEqual(clients.openaiOptions, [
        { apiKey: OR_KEY, baseURL: 'https://openrouter.ai/api/v1', dangerouslyAllowBrowser: true },
      ])
      assert.strictEqual(clients.openaiCalls[0]?.body.model, 'free/model:free')

      await page.clickOn('[data-test-forget-key]')
      await page.inputValue('[data-test-key]').should.equal('')
      await page.countOf('[data-test-sign-in]').should.be.above(0)
      await auditLightAndDark(assert)
    })

    test('a state that does not match shows a message, and sends no code', async function (assert) {
      const browser = returning('code=CODE-1&state=OTHER')
      await render(<template><Playground @browser={{browser}} /></template>)

      await page
        .textOf('[data-test-sign-in-message]')
        .should.equal(
          'The sign-in did not start on this page, so the demo did not use the code. Sign in again.',
        )
      await page.attributeOf('[data-test-sign-in-message]', 'role').should.equal('alert')
      assert.notOk(browser.calls.some(call => call.url === AUTH_KEYS_URL))
      await page.inputValue('[data-test-key]').should.equal('')
      await auditLightAndDark(assert)
    })

    test('a denial shows a message', async function (assert) {
      const browser = returning('')
      await render(<template><Playground @browser={{browser}} /></template>)

      await page
        .textOf('[data-test-sign-in-message]')
        .should.equal('You did not allow the access on OpenRouter, so the demo has no key.')
      await page.countOf('[data-test-sign-in]').should.be.above(0)
      await auditLightAndDark(assert)
    })

    test('a 403 from the exchange shows a clear message', async function (assert) {
      const browser = returning('code=OLD&state=STATE-1', () =>
        json({ error: { code: 403, message: 'Authorization code expired' } }, 403),
      )
      await render(<template><Playground @browser={{browser}} /></template>)

      await page
        .textOf('[data-test-sign-in-message]')
        .should.equal(
          'The sign-in code expired (HTTP 403). A code lasts 10 minutes. Sign in again.',
        )
      await page.inputValue('[data-test-key]').should.equal('')
      await auditLightAndDark(assert)
    })
  })
})
