import { describe, expect, it } from 'vitest'
import { buildCsp, insertCsp, isCspSource } from '../src/index'

describe('isCspSource', () => {
  it('accepts a scheme, a host and a port, with an optional "*." before the host', () => {
    for (const source of [
      'https://api.example.com',
      'https://*.example.com',
      'wss://live.example.com:8443',
      'http://localhost:3000',
      'https://xn--bcher-kva.example',
    ]) {
      expect(isCspSource(source), source).toBe(true)
    }
  })

  it('refuses keywords, paths, other schemes and text that could add a directive', () => {
    for (const source of [
      "'unsafe-inline'",
      "'unsafe-eval'",
      '*',
      'https:',
      'data:',
      'blob:',
      'javascript:alert(1)',
      'example.com',
      'https://example.com/path',
      'https://example.com; script-src *',
      'https://example.com\nscript-src *',
      'https://exa mple.com',
      'https://example.com"',
      "https://example.com'",
      'https://*example.com',
      'https://a.*.example.com',
      'https://example.com:99999',
      'ftp://example.com',
    ]) {
      expect(isCspSource(source), JSON.stringify(source)).toBe(false)
    }
  })
})

describe('buildCsp', () => {
  it('gives the restrictive default when the app declares nothing', () => {
    const { policy, issues } = buildCsp()
    expect(policy).toBe(
      [
        "default-src 'none'",
        "script-src 'self' 'unsafe-inline'",
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data:",
        "font-src 'self'",
        "media-src 'self' data:",
        "connect-src 'none'",
        "frame-src 'none'",
        "base-uri 'self'",
        "object-src 'none'",
        "form-action 'none'",
      ].join('; '),
    )
    expect(issues).toEqual([])
  })

  it('adds the declared domains to their directives', () => {
    const { policy } = buildCsp({
      connectDomains: ['https://api.example.com'],
      resourceDomains: ['https://cdn.example.com', 'https://*.fonts.example'],
      frameDomains: ['https://www.youtube.com'],
      baseUriDomains: ['https://example.com'],
    })
    expect(policy).toContain(
      "script-src 'self' 'unsafe-inline' https://cdn.example.com https://*.fonts.example",
    )
    expect(policy).toContain("style-src 'self' 'unsafe-inline' https://cdn.example.com")
    expect(policy).toContain("img-src 'self' data: https://cdn.example.com")
    expect(policy).toContain("font-src 'self' https://cdn.example.com")
    expect(policy).toContain('connect-src https://api.example.com')
    expect(policy).toContain('frame-src https://www.youtube.com')
    expect(policy).toContain('base-uri https://example.com')
    expect(policy).not.toContain('unsafe-eval')
  })

  it('removes a domain that is not valid, and reports it', () => {
    const { policy, issues } = buildCsp({
      connectDomains: ['https://ok.example', "'unsafe-eval'", 'https://x.example; script-src *'],
    })
    expect(policy).toContain('connect-src https://ok.example;')
    expect(policy).not.toContain('unsafe-eval')
    expect(policy).not.toContain('script-src *')
    expect(issues).toHaveLength(2)
  })

  it('uses only the domains that the host approves', () => {
    const { policy, csp } = buildCsp(
      { connectDomains: ['https://a.example', 'https://b.example'] },
      source => source === 'https://a.example',
    )
    expect(policy).toContain('connect-src https://a.example;')
    expect(csp.connectDomains).toEqual(['https://a.example'])
  })

  it('names the key and the reason of each domain that it removes, and keeps a domain once', () => {
    const asked: string[] = []
    const { csp, issues } = buildCsp(
      { frameDomains: ['https://a.example', 7 as never, 'https://b.example', 'https://a.example'] },
      (source, key) => {
        asked.push(`${key} ${source}`)
        return source === 'https://a.example'
      },
    )
    expect(csp.frameDomains).toEqual(['https://a.example'])
    expect(issues).toEqual([
      'csp.frameDomains: 7 is not a valid source',
      'csp.frameDomains: the host does not approve https://b.example',
    ])
    expect(asked).toEqual([
      'frameDomains https://a.example',
      'frameDomains https://b.example',
      'frameDomains https://a.example',
    ])
  })

  it('reports a value that is not a list', () => {
    expect(buildCsp({ connectDomains: 'https://a.example' as never }).issues).toHaveLength(1)
  })
})

describe('insertCsp', () => {
  const policy = "default-src 'none'"
  const meta = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'">`

  it('puts a doctype and the meta at offset 0, before each byte of the app', () => {
    expect(insertCsp('<!DOCTYPE html><html><head><script>x()</script></head></html>', policy)).toBe(
      `<!doctype html>${meta}<!DOCTYPE html><html><head><script>x()</script></head></html>`,
    )
    expect(insertCsp('<script>x()</script>', policy)).toBe(
      `<!doctype html>${meta}<script>x()</script>`,
    )
  })

  // The HTML parser and a regular expression do not agree on where a document starts. Each of
  // these inputs put the meta after a script, or in the body, where the browser ignores it.
  it('does not parse the HTML, so leading text or comments cannot move the meta', () => {
    for (const html of [
      '\u00a0<script>x()</script>',
      '<!--><script>x()</script>--><p>app</p>',
      '<!---><script>x()</script>--><p>app</p>',
      '<!-- x --!><script>x()</script> --><!doctype html><p>app</p>',
      '\ufeff<!doctype html><script>x()</script>',
    ]) {
      expect(insertCsp(html, policy), JSON.stringify(html)).toBe(`<!doctype html>${meta}${html}`)
    }
  })

  it('escapes the policy in the attribute', () => {
    expect(insertCsp('', `a"b&<`)).toBe(
      '<!doctype html><meta http-equiv="Content-Security-Policy" content="a&quot;b&amp;&lt;">',
    )
  })
})
