const SCHEMES = new Set(['http', 'https', 'mailto', 'tel'])

/** A browser removes these characters from each part of a URL. */
const IGNORED = new Set(['\t', '\n', '\r'])

/** The URL as a browser reads its scheme: no leading control characters or spaces, no tabs or line ends. */
function cleaned(url: string): string {
  let start = 0
  while (start < url.length && url.charCodeAt(start) <= 0x20) start++
  let out = ''
  for (const char of url.slice(start)) {
    if (!IGNORED.has(char)) out += char
  }
  return out
}

/** True for an `http:`, `https:`, `mailto:` or `tel:` URL, and for a relative URL. */
export function isSafeUrl(url: string): boolean {
  const value = cleaned(url)
  const colon = value.indexOf(':')
  if (colon === -1) return true
  if (value.startsWith('#')) return true
  const separator = value.search(/[/?]/)
  // A colon after the first "/" or "?" is part of the path or the query. Before it, the text is
  // a scheme, and an unknown scheme is refused, also when a browser would read it as a path.
  if (separator !== -1 && separator < colon) return true
  return SCHEMES.has(value.slice(0, colon).toLowerCase())
}

/**
 * True for a relative URL with no scheme and no host: a path, a query or a fragment. The default
 * check for an image, because the browser loads an image with no click.
 */
export function isRelativeUrl(url: string): boolean {
  const value = cleaned(url)
  // A browser reads "\" as "/", so "/\host" and "\\host" go to a host.
  if (value === '' || value.startsWith('//') || value.includes('\\')) return false
  const colon = value.indexOf(':')
  const separator = value.search(/[/?#]/)
  return colon === -1 || (separator !== -1 && separator < colon)
}
