// @vitest-environment node
// The plugin runs at build time in Node (it reads its template through a file: URL).
import { describe, expect, it } from 'vitest'
import { serviceWorkerPlugin } from './plugin.ts'

type Emitted = { fileName: string; source: string }

function build(files: string[]): Emitted {
  const plugin = serviceWorkerPlugin()
  const emitted: Emitted[] = []
  const bundle = Object.fromEntries(files.map((file) => [file, {}]))
  const hook = plugin.generateBundle as (this: unknown, options: unknown, bundle: unknown) => void
  hook.call({ emitFile: (file: Emitted) => emitted.push(file) }, {}, bundle)
  const sw = emitted[0]
  if (!sw) throw new Error('sw.js was not emitted')
  return sw
}

describe('serviceWorkerPlugin', () => {
  it('emits sw.js precaching the hashed assets and the app shell, without source maps', () => {
    const sw = build([
      'index.html',
      'assets/index-abc.js',
      'assets/index-abc.js.map',
      'assets/geist-1.woff2',
    ])
    expect(sw.fileName).toBe('sw.js')
    const precache = JSON.parse(
      /const PRECACHE = (\[.*?\])/.exec(sw.source)?.[1] ?? '[]',
    ) as string[]
    expect(precache).toEqual(
      expect.arrayContaining([
        '/index.html',
        '/assets/index-abc.js',
        '/assets/geist-1.woff2',
        '/manifest.webmanifest',
      ]),
    )
    expect(precache.some((file) => file.endsWith('.map'))).toBe(false)
    expect(sw.source).not.toContain('__VERSION__')
  })

  it('leaves the streaming engine out: it is useless offline and Apple devices never load it', () => {
    const sw = build(['assets/index-abc.js', 'assets/PlayerScreen-x.js', 'assets/hls-y.js'])
    expect(sw.source).toContain('/assets/PlayerScreen-x.js')
    expect(sw.source).not.toContain('/assets/hls-y.js')
  })

  it('changes the cache version whenever the assets change (fresh shell on every deploy)', () => {
    const version = (files: string[]) => /const VERSION = "(\w+)"/.exec(build(files).source)?.[1]
    expect(version(['assets/a-1.js'])).toBe(version(['assets/a-1.js']))
    expect(version(['assets/a-1.js'])).not.toBe(version(['assets/a-2.js']))
  })
})
