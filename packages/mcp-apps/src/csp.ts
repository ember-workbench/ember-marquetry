import type { UiCsp } from './types'

/**
 * A CSP source that the host accepts: a scheme (`https`, `http`, `wss`, `ws`), a host with an
 * optional `*.` before it, and an optional port. No keywords, no paths, no other schemes.
 */
const SOURCE =
  /^(?:https?|wss?):\/\/(?:\*\.)?(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)*[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?::(\d{1,5}))?$/

export function isCspSource(source: string): boolean {
  const match = SOURCE.exec(source)
  if (!match) return false
  return match[1] === undefined || Number(match[1]) <= 65535
}

const KEYS = ['connectDomains', 'resourceDomains', 'frameDomains', 'baseUriDomains'] as const

export interface BuiltCsp {
  /** The policy for the `Content-Security-Policy` meta of the app document. */
  policy: string
  /** The domains that the policy allows, for `hostCapabilities.sandbox.csp`. */
  csp: Required<UiCsp>
  /** The domains that the host removed, and why. */
  issues: string[]
}

/**
 * Builds the CSP of an app from its declared domains. With no domains, the policy is the
 * restrictive default of the MCP Apps spec (2026-01-26), with `object-src`, `frame-src` and
 * `form-action` closed. A domain that is not a valid source, or that `approve` refuses, is
 * removed and reported.
 */
export function buildCsp(
  declared: UiCsp = {},
  approve: (source: string, key: (typeof KEYS)[number]) => boolean = () => true,
): BuiltCsp {
  const issues: string[] = []
  const csp = {
    connectDomains: [],
    resourceDomains: [],
    frameDomains: [],
    baseUriDomains: [],
  } as Required<UiCsp>
  const sink = { csp, approve, issues }
  for (const key of KEYS) collectDomains(key, declared[key], sink)
  return { policy: policyOf(csp), csp, issues }
}

interface DomainSink {
  csp: Required<UiCsp>
  approve: (source: string, key: (typeof KEYS)[number]) => boolean
  issues: string[]
}

/** Checks the domains of one key and adds the accepted ones to `csp`. */
function collectDomains(
  key: (typeof KEYS)[number],
  list: unknown,
  { csp, approve, issues }: DomainSink,
): void {
  if (list === undefined) return
  if (!Array.isArray(list)) {
    issues.push(`csp.${key} is not a list`)
    return
  }
  for (const source of list) {
    const refusal = refusalOf(source, key, approve)
    if (refusal !== undefined) issues.push(`csp.${key}: ${refusal}`)
    else if (!csp[key].includes(source)) csp[key].push(source)
  }
}

/** Why the policy cannot have a domain, or `undefined` when it can. */
function refusalOf(
  source: unknown,
  key: (typeof KEYS)[number],
  approve: DomainSink['approve'],
): string | undefined {
  if (typeof source !== 'string' || !isCspSource(source)) {
    return `${JSON.stringify(source)} is not a valid source`
  }
  return approve(source, key) ? undefined : `the host does not approve ${source}`
}

const joinSources = (base: string, extra: string[]) => [base, ...extra].filter(Boolean).join(' ')
const orDefault = (domains: string[], fallback: string) =>
  domains.length ? domains.join(' ') : fallback

function policyOf(csp: Required<UiCsp>): string {
  const resources = csp.resourceDomains
  return [
    "default-src 'none'",
    `script-src ${joinSources("'self' 'unsafe-inline'", resources)}`,
    `style-src ${joinSources("'self' 'unsafe-inline'", resources)}`,
    `img-src ${joinSources("'self' data:", resources)}`,
    `font-src ${joinSources("'self'", resources)}`,
    `media-src ${joinSources("'self' data:", resources)}`,
    `connect-src ${orDefault(csp.connectDomains, "'none'")}`,
    `frame-src ${orDefault(csp.frameDomains, "'none'")}`,
    `base-uri ${orDefault(csp.baseUriDomains, "'self'")}`,
    "object-src 'none'",
    "form-action 'none'",
  ].join('; ')
}

/**
 * Puts a doctype and a CSP meta at offset 0 of the HTML of an app. The function does not parse
 * the HTML: a regular expression and the HTML parser do not agree on where a document starts,
 * and leading text or a comment could move the meta after a script. A second doctype in the app
 * is a parse error that the parser ignores.
 */
export function insertCsp(html: string, policy: string): string {
  const content = policy.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')
  return `<!doctype html><meta http-equiv="Content-Security-Policy" content="${content}">${html}`
}
