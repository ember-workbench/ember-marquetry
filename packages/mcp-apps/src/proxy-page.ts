import { readFile } from 'node:fs/promises'
import { isOriginList } from './shared'
import type { SandboxProxyConfig } from './proxy'

/**
 * Writes the HTML of the sandbox proxy page. Serve it on an origin that is not the origin of
 * your app, for example `https://apps.example.com/sandbox.html`. A static host is enough: the
 * page needs no server code and no special headers.
 *
 * Run it in Node, at build time. `script` is for tests; the default is the built proxy script.
 */
export async function createProxyPage(
  config: SandboxProxyConfig,
  script?: string,
): Promise<string> {
  const origins = config.hostOrigins
  if (!isOriginList(origins)) {
    throw new Error(
      'hostOrigins must be a list of origins, for example ["https://app.example.com"]',
    )
  }
  const code = script ?? (await readFile(new URL('./proxy.global.js', import.meta.url), 'utf8'))
  const json = JSON.stringify({ hostOrigins: origins }).replace(/</g, '\\u003c')
  const safe = code.replace(/<\/(script)/gi, '<\\/$1')
  return [
    '<!doctype html>',
    '<html>',
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="referrer" content="no-referrer">',
    '<title>Sandbox</title>',
    '<style>html,body{margin:0;height:100%;overflow:hidden}</style>',
    '</head>',
    '<body>',
    `<script>window.__MARQUETRY_PROXY__ = ${json}</script>`,
    `<script>${safe}</script>`,
    '</body>',
    '</html>',
    '',
  ].join('\n')
}
