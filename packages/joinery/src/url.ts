export interface UrlOptions {
  /**
   * The hosts that an absolute URL can have. `*.example.com` permits each subdomain of
   * `example.com`. Without this list, each host is permitted.
   */
  hosts?: readonly string[]
  /**
   * The hosts that an absolute URL can have when the browser loads it with no click: the `src`
   * of an image, a video or an audio player. Without this list, such a URL must be relative.
   * `hosts` does not apply to these URLs.
   */
  mediaHosts?: readonly string[]
}

const SCHEMES = new Set(['http:', 'https:', 'mailto:', 'tel:'])
const HAS_SCHEME = /^[a-z][a-z0-9+.-]*:/i
// The page gives the base of a relative URL. This base lets `new URL` parse the other URLs.
const BASE = 'https://relative.invalid'

/** A browser removes tabs and newlines from a URL, so `java\tscript:` is a script URL. */
function hasControlCharacter(text: string): boolean {
  for (let at = 0; at < text.length; at++) {
    const code = text.charCodeAt(at)
    if (code < 0x20 || code === 0x7f) return true
  }
  return false
}

function hostPermitted(host: string, hosts: readonly string[] | undefined): boolean {
  if (!hosts) return true
  const name = host.toLowerCase()
  return hosts.some(entry => {
    const permitted = entry.toLowerCase()
    return permitted.startsWith('*.')
      ? name.endsWith(permitted.slice(1)) && name.length > permitted.length - 1
      : name === permitted
  })
}

/**
 * The one check for each prop that becomes a URL (`href`, `src`). It permits `http:`, `https:`,
 * `mailto:`, `tel:` and relative URLs. With `hosts`, an absolute URL must have a host of the
 * list.
 */
export function isSafeUrl(value: unknown, options: UrlOptions = {}): value is string {
  return check(value, options.hosts, false)
}

/**
 * The check for each URL that the browser loads with no click (`src`). It permits a relative
 * URL, and an `http:` or `https:` URL with a host of `mediaHosts`. A template can put the state
 * in such a URL, so a URL of any host can send what the user types to that host.
 */
export function isSafeMediaUrl(value: unknown, options: UrlOptions = {}): value is string {
  return check(value, options.mediaHosts ?? [], true)
}

/** True for text that a browser could read as a different URL. */
function isSuspect(text: string): boolean {
  // A browser reads `\` as `/`, so `/\host` goes to a different host.
  return text === '' || hasControlCharacter(text) || text.includes('\\')
}

function parseAbsolute(text: string): URL | null {
  try {
    return new URL(text, BASE)
  } catch {
    return null
  }
}

const isAbsolute = (text: string) => HAS_SCHEME.test(text) || text.startsWith('//')

function check(value: unknown, hosts: readonly string[] | undefined, media: boolean): boolean {
  if (typeof value !== 'string') return false
  const text = value.trim()
  if (isSuspect(text)) return false
  return !isAbsolute(text) || checkAbsolute(text, hosts, media)
}

function checkAbsolute(text: string, hosts: readonly string[] | undefined, media: boolean) {
  const url = parseAbsolute(text)
  if (!url || !SCHEMES.has(url.protocol)) return false
  if (url.protocol === 'mailto:' || url.protocol === 'tel:') return !media
  return url.hostname !== '' && hostPermitted(url.hostname, hosts)
}
